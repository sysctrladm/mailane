//! All on-disk mailbox connections must be keyed before any schema access.
//! The database key is independent of the mail credential vault.
use crate::{err, write_credential, Res};
use base64::{engine::general_purpose::STANDARD, Engine as _};
use rand_core::{OsRng, RngCore};
use rusqlite::{Connection, OpenFlags};
use security_framework::passwords::{generic_password, PasswordOptions};
use std::{
    fs::{self, File, OpenOptions},
    io::Read,
    os::unix::fs::{OpenOptionsExt, PermissionsExt},
    path::Path,
    time::Duration,
};
use zeroize::Zeroizing;

const SERVICE: &str = "Mailane - Database Encryption";
const ACCOUNT: &str = "mailbox-key-v1";
const HEADER: &[u8] = b"SQLite format 3\0";
pub(crate) type DatabaseKey = Zeroizing<[u8; 32]>;

pub(crate) fn random_key() -> Res<DatabaseKey> {
    let mut key = Zeroizing::new([0; 32]);
    OsRng
        .try_fill_bytes(&mut *key)
        .map_err(|_| "Database key generation failed".to_string())?;
    Ok(key)
}

// Refuse legacy data without writing, truncating, or generating a replacement key.
fn existing_database(path: &Path) -> Res<bool> {
    let metadata = match fs::symlink_metadata(path) {
        Ok(value) => value,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => {
            for suffix in ["-wal", "-shm", "-journal"] {
                let mut sidecar = path.as_os_str().to_os_string();
                sidecar.push(suffix);
                match fs::symlink_metadata(sidecar) {
                    Ok(_) => return Err("Mailbox database is missing but journal files remain. Restore the complete database before opening Mailane.".into()),
                    Err(e) if e.kind() == std::io::ErrorKind::NotFound => (),
                    Err(e) => return Err(err(e)),
                }
            }
            return Ok(false);
        }
        Err(e) => return Err(err(e)),
    };
    if !metadata.is_file() {
        return Err("Mailbox database must be a regular file".into());
    }
    if metadata.len() > 0 {
        let mut header = [0; 16];
        File::open(path)
            .and_then(|mut file| file.read_exact(&mut header))
            .map_err(|_| "Mailbox database header could not be read".to_string())?;
        if header.as_slice() == HEADER {
            return Err("Legacy unencrypted mailbox detected. A clean installation is required; the original database was not changed.".into());
        }
    }
    Ok(true)
}

fn decode_key(bytes: Zeroizing<Vec<u8>>) -> Res<DatabaseKey> {
    if bytes.len() != 32 {
        return Err("Invalid database encryption key in macOS Keychain".into());
    }
    let mut key = Zeroizing::new([0; 32]);
    key.copy_from_slice(&bytes);
    Ok(key)
}

// Caller holds the directory's single-instance lock. No key is created when
// an existing database cannot be unlocked, even if its Keychain item is missing.
pub(crate) fn keychain_key(path: &Path) -> Res<DatabaseKey> {
    let exists = existing_database(path)?;
    let read = || generic_password(PasswordOptions::new_generic_password(SERVICE, ACCOUNT));
    match read() {
        Ok(bytes) => decode_key(Zeroizing::new(bytes)),
        Err(e) if e.code() == -25300 && !exists => {
            let key = random_key()?;
            write_credential(SERVICE, ACCOUNT, &key[..], false)
                .map_err(|_| "Could not save database encryption key in macOS Keychain".to_string())?;
            let verified = decode_key(Zeroizing::new(read().map_err(|_| {
                "Could not read back database encryption key from macOS Keychain".to_string()
            })?))?;
            if key[..] != verified[..] {
                return Err("Database encryption key verification failed".into());
            }
            Ok(verified)
        }
        Err(e) if e.code() == -25300 => {
            Err("Mailbox encryption key is missing. Restore the original Keychain item; the database was not changed.".into())
        }
        Err(_) => Err("Cannot access mailbox encryption key in macOS Keychain. Unlock the Keychain and retry.".into()),
    }
}

pub(crate) fn open(path: &Path, key: &DatabaseKey, create: bool) -> Res<Connection> {
    if !existing_database(path)? {
        if !create {
            return Err("Mailbox database does not exist".into());
        }
        OpenOptions::new()
            .write(true)
            .create_new(true)
            .mode(0o600)
            .open(path)
            .map_err(err)?;
    }
    fs::set_permissions(path, fs::Permissions::from_mode(0o600)).map_err(err)?;
    let db = Connection::open_with_flags(path, OpenFlags::SQLITE_OPEN_READ_WRITE).map_err(err)?;
    // The random 256-bit secret is encoded as a passphrase; SQLCipher handles
    // per-database salt and key derivation. Never interpolate a key into logs.
    let passphrase = Zeroizing::new(STANDARD.encode(&key[..]));
    db.pragma_update(None, "key", passphrase.as_str())
        .map_err(|_| "Could not configure mailbox encryption".to_string())?;
    let version: String = db
        .query_row("PRAGMA cipher_version", [], |row| row.get(0))
        .map_err(|_| "SQLCipher is unavailable".to_string())?;
    if !version.starts_with("4.20.") || rusqlite::version_number() < 3_054_001 {
        return Err("Unsupported or unpatched database encryption engine".into());
    }
    db.busy_timeout(Duration::from_secs(5)).map_err(err)?;
    // This read forces key validation for existing encrypted pages.
    db.query_row("SELECT count(*) FROM sqlite_master", [], |row| {
        row.get::<_, i64>(0)
    })
    .map_err(|_| {
        "Cannot unlock mailbox database; check the original Keychain item. No reset was performed."
            .to_string()
    })?;
    for query in ["PRAGMA cipher_status", "PRAGMA cipher_use_hmac"] {
        let enabled = db
            .query_row(query, [], |row| {
                Ok(match row.get_ref(0)? {
                    rusqlite::types::ValueRef::Integer(1) => true,
                    rusqlite::types::ValueRef::Text(value) => value == b"1",
                    _ => false,
                })
            })
            .map_err(err)?;
        if !enabled {
            return Err("Mailbox encryption or page authentication is not active".into());
        }
    }
    db.execute_batch("PRAGMA temp_store=MEMORY; PRAGMA secure_delete=ON; PRAGMA synchronous=FULL;")
        .map_err(err)?;
    let temp: i64 = db
        .query_row("PRAGMA temp_store", [], |row| row.get(0))
        .map_err(err)?;
    if temp != 2 {
        return Err("Database temporary storage is not restricted to memory".into());
    }
    Ok(db)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn legacy_plaintext_is_rejected_without_changing_bytes() {
        let path = std::env::temp_dir().join(format!("mailane-legacy-{}", uuid::Uuid::new_v4()));
        let plain = Connection::open(&path).unwrap();
        plain
            .execute_batch("CREATE TABLE old(data TEXT); INSERT INTO old VALUES('old mail');")
            .unwrap();
        drop(plain);
        let bytes = fs::read(&path).unwrap();
        assert!(bytes.starts_with(HEADER));
        assert!(open(&path, &random_key().unwrap(), true).is_err());
        assert_eq!(fs::read(&path).unwrap(), bytes);
        fs::remove_file(path).unwrap();
    }

    #[test]
    fn encrypted_pages_and_wal_and_wrong_key() {
        let dir = std::env::temp_dir().join(format!("mailane-db-{}", uuid::Uuid::new_v4()));
        fs::create_dir(&dir).unwrap();
        let path = dir.join("mailane.sqlite3");
        let key = random_key().unwrap();
        let marker = "PRIVATE_SYNTHETIC_MAILANE_TEST_DATA";
        let db = open(&path, &key, true).unwrap();
        db.execute_batch("CREATE TABLE private(data TEXT NOT NULL); PRAGMA journal_mode=WAL; PRAGMA wal_autocheckpoint=0;").unwrap();
        db.execute("INSERT INTO private VALUES (?1)", [marker])
            .unwrap();
        let wal = fs::read(dir.join("mailane.sqlite3-wal")).unwrap();
        assert!(!wal.is_empty());
        assert!(!wal.windows(marker.len()).any(|w| w == marker.as_bytes()));
        let second = open(&path, &key, false).unwrap();
        assert_eq!(
            second
                .query_row("SELECT data FROM private", [], |r| r.get::<_, String>(0))
                .unwrap(),
            marker
        );
        drop(second);
        drop(db);
        let bytes = fs::read(&path).unwrap();
        assert!(!bytes.starts_with(HEADER));
        assert!(!bytes.windows(marker.len()).any(|w| w == marker.as_bytes()));
        assert!(open(&path, &random_key().unwrap(), false).is_err());
        let unkeyed = Connection::open_with_flags(&path, OpenFlags::SQLITE_OPEN_READ_ONLY).unwrap();
        assert!(unkeyed
            .query_row("SELECT count(*) FROM sqlite_master", [], |r| r
                .get::<_, i64>(0))
            .is_err());
        drop(unkeyed);
        let reopened = open(&path, &key, false).unwrap();
        assert_eq!(
            reopened
                .query_row("PRAGMA integrity_check", [], |r| r.get::<_, String>(0))
                .unwrap(),
            "ok"
        );
        assert_eq!(
            reopened
                .query_row("SELECT data FROM private", [], |r| r.get::<_, String>(0))
                .unwrap(),
            marker
        );
        drop(reopened);
        fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn missing_database_with_orphaned_wal_is_not_recreated() {
        let dir = std::env::temp_dir().join(format!("mailane-orphan-{}", uuid::Uuid::new_v4()));
        fs::create_dir(&dir).unwrap();
        let path = dir.join("mailane.sqlite3");
        fs::write(dir.join("mailane.sqlite3-wal"), b"orphaned journal").unwrap();
        assert!(open(&path, &random_key().unwrap(), true).is_err());
        assert!(!path.exists());
        fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn invalid_key_lengths_are_rejected() {
        for size in [0, 31, 33] {
            assert!(decode_key(Zeroizing::new(vec![0; size])).is_err());
        }
    }
}

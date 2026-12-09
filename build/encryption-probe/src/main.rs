//! CI-only migration experiment. Never accepts a user database or real keys.
use rusqlite::{params, types::ValueRef, Connection, OpenFlags};
use std::{error::Error, fs, os::unix::fs::DirBuilderExt, path::PathBuf};

type Result<T> = std::result::Result<T, Box<dyn Error>>;
const KEY: &str = "synthetic-ci-only-key-never-use-for-real-data";
const MARKER: &str = "MAILANE_SYNTHETIC_PRIVATE_MAIL_260609";
const SOURCE_WAL_MARKER: &str = "MAILANE_SYNTHETIC_SOURCE_WAL_260609";
const WAL_MARKER: &str = "MAILANE_SYNTHETIC_PRIVATE_WAL_260609";
// Representative current tables, including unsent draft and accepted recovery payload.
const TABLES: &[&str] = &[
    "state", "app_meta", "accounts", "folders", "mailboxes", "messages", "drafts",
    "credential_labels", "deliveries",
];
const SCHEMA: &str = "
CREATE TABLE state(id INTEGER PRIMARY KEY CHECK(id=1), data TEXT NOT NULL);
CREATE TABLE app_meta(key TEXT PRIMARY KEY, data TEXT NOT NULL);
CREATE TABLE accounts(id TEXT PRIMARY KEY, position INTEGER NOT NULL, data TEXT NOT NULL);
CREATE TABLE folders(account TEXT PRIMARY KEY, data TEXT NOT NULL);
CREATE TABLE mailboxes(bucket TEXT PRIMARY KEY, data TEXT NOT NULL);
CREATE TABLE messages(bucket TEXT NOT NULL, identity TEXT NOT NULL, uid INTEGER NOT NULL, data TEXT NOT NULL, PRIMARY KEY(bucket,identity));
CREATE INDEX messages_uid ON messages(bucket,uid DESC);
CREATE TABLE drafts(id TEXT PRIMARY KEY, account TEXT NOT NULL, updated TEXT NOT NULL, data TEXT NOT NULL);
CREATE INDEX drafts_account ON drafts(account,updated);
CREATE TABLE credential_labels(account TEXT PRIMARY KEY);
CREATE TABLE deliveries(id TEXT PRIMARY KEY,account TEXT NOT NULL,endpoint TEXT NOT NULL,state TEXT NOT NULL,created INTEGER NOT NULL,raw BLOB,attempts INTEGER NOT NULL DEFAULT 0,retry_after INTEGER NOT NULL DEFAULT 0);
CREATE INDEX delivery_pending ON deliveries(account,state,created);";

struct Scratch(PathBuf);
impl Drop for Scratch {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.0);
    }
}

fn assert_no_marker(bytes: &[u8], marker: &str) {
    assert!(!bytes.windows(marker.len()).any(|w| w == marker.as_bytes()));
}

// SQLCipher exposes some numeric PRAGMAs as TEXT rather than INTEGER.
// Accept only the exact enabled value; missing rows and all other values fail.
fn require_cipher_enabled(connection: &Connection) -> Result<()> {
    for query in ["PRAGMA cipher_status", "PRAGMA cipher_use_hmac"] {
        let enabled = connection.query_row(query, [], |row| {
            Ok(match row.get_ref(0)? {
                ValueRef::Integer(1) => true,
                ValueRef::Text(value) => value == b"1",
                _ => false,
            })
        })?;
        assert!(enabled, "{query} did not return 1");
    }
    Ok(())
}

// The first public release can use a fresh database. Test that path separately
// from the synthetic export above; no plaintext source or migration is needed.
fn check_fresh_database(scratch: &Scratch) -> Result<()> {
    let target = scratch.0.join("fresh.sqlite");
    let fresh = Connection::open(&target)?;
    fresh.pragma_update(None, "key", KEY)?;
    require_cipher_enabled(&fresh)?;
    fresh.execute_batch(SCHEMA)?;
    fresh.execute("INSERT INTO drafts VALUES('d','a','2026-12-09',?1)", [MARKER])?;
    assert_eq!(fresh.query_row("PRAGMA integrity_check", [], |r| r.get::<_, String>(0))?, "ok");
    drop(fresh);

    let bytes = fs::read(&target)?;
    assert!(!bytes.starts_with(b"SQLite format 3\0"));
    assert_no_marker(&bytes, MARKER);
    for bad in [None, Some("wrong-key")] {
        let c = Connection::open_with_flags(&target, OpenFlags::SQLITE_OPEN_READ_ONLY)?;
        if let Some(key) = bad {
            c.pragma_update(None, "key", key)?;
        }
        assert!(c.query_row("SELECT count(*) FROM sqlite_master", [], |r| r.get::<_, i64>(0)).is_err(), "Missing/wrong key opened fresh encrypted database");
    }
    let reopened = Connection::open_with_flags(&target, OpenFlags::SQLITE_OPEN_READ_ONLY)?;
    reopened.pragma_update(None, "key", KEY)?;
    require_cipher_enabled(&reopened)?;
    assert_eq!(reopened.query_row("SELECT data FROM drafts WHERE id='d'", [], |r| r.get::<_, String>(0))?, MARKER);
    println!("Fresh encrypted database, draft persistence and wrong-key checks passed");
    Ok(())
}

fn main() -> Result<()> {
    assert_eq!(std::env::args_os().count(), 1, "No external input is permitted");
    let scratch = std::env::temp_dir().join(format!("mailane-cipher-probe-{}", std::process::id()));
    fs::DirBuilder::new().mode(0o700).create(&scratch)?;
    let scratch = Scratch(scratch);
    let source = scratch.0.join("source.sqlite");
    let target = scratch.0.join("encrypted.sqlite");
    let plain = Connection::open(&source)?;
    let version: String = plain.query_row("PRAGMA cipher_version", [], |r| r.get(0))?;
    println!("SQLCipher {version}; SQLite {}", rusqlite::version());
    assert!(version.starts_with("4.20."), "Unexpected SQLCipher version");
    assert!(rusqlite::version_number() >= 3_054_001, "Patched SQLite required");
    plain.execute_batch(SCHEMA)?;
    plain.execute("INSERT INTO state VALUES(1,?1)", [MARKER])?;
    plain.execute("INSERT INTO app_meta VALUES('schema','1')", [])?;
    plain.execute("INSERT INTO accounts VALUES('a',0,?1)", [MARKER])?;
    plain.execute("INSERT INTO folders VALUES('a',?1)", [MARKER])?;
    plain.execute("INSERT INTO mailboxes VALUES('inbox',?1)", [MARKER])?;
    plain.execute("INSERT INTO messages VALUES('inbox','1',1,?1)", [MARKER])?;
    plain.execute("INSERT INTO drafts VALUES('d','a','2026-12-09',?1)", [MARKER])?;
    plain.execute("INSERT INTO credential_labels VALUES('a')", [])?;
    plain.execute("INSERT INTO deliveries VALUES('sent','a','endpoint','accepted',1,?1,2,60)", [MARKER.as_bytes()])?;
    assert!(fs::read(&source)?.windows(MARKER.len()).any(|w| w == MARKER.as_bytes()));

    // A committed source WAL row must be included in the migration snapshot.
    let mode: String = plain.query_row("PRAGMA journal_mode=WAL", [], |r| r.get(0))?;
    assert_eq!(mode, "wal");
    plain.execute_batch("PRAGMA wal_autocheckpoint=0; PRAGMA user_version=7;")?;
    plain.execute("INSERT INTO messages VALUES('inbox','2',2,?1)", [SOURCE_WAL_MARKER])?;
    assert!(fs::read(scratch.0.join("source.sqlite-wal"))?.windows(SOURCE_WAL_MARKER.len()).any(|w| w == SOURCE_WAL_MARKER.as_bytes()));

    // SQLCipher's supported plaintext-to-encrypted export, not in-place rekey.
    plain.execute("ATTACH DATABASE ?1 AS encrypted KEY ?2", params![target.to_str().ok_or("non-UTF8 scratch path")?, KEY])?;
    plain.query_row("SELECT sqlcipher_export('encrypted')", [], |_| Ok(()))?;
    // sqlcipher_export does not copy user_version automatically.
    plain.execute_batch("PRAGMA encrypted.user_version=7;")?;
    for table in TABLES {
        for (a, b) in [("main", "encrypted"), ("encrypted", "main")] {
            let query = format!("SELECT count(*) FROM (SELECT * FROM {a}.{table} EXCEPT SELECT * FROM {b}.{table})");
            assert_eq!(plain.query_row(&query, [], |r| r.get::<_, i64>(0))?, 0, "{table}");
        }
        let query = format!("SELECT (SELECT count(*) FROM main.{table}) = (SELECT count(*) FROM encrypted.{table})");
        assert!(plain.query_row(&query, [], |r| r.get::<_, bool>(0))?, "{table}");
    }
    let schema_diff: i64 = plain.query_row("SELECT count(*) FROM (SELECT type,name,tbl_name,sql FROM main.sqlite_master EXCEPT SELECT type,name,tbl_name,sql FROM encrypted.sqlite_master)", [], |r| r.get(0))?;
    assert_eq!(schema_diff, 0, "Schema/index export differs");
    plain.execute_batch("DETACH DATABASE encrypted")?;
    // The original remains available; this probe never swaps or removes it during export.
    assert_eq!(plain.query_row("SELECT data FROM drafts WHERE id='d'", [], |r| r.get::<_, String>(0))?, MARKER);
    drop(plain);

    assert_no_marker(&fs::read(&target)?, MARKER);
    assert_no_marker(&fs::read(&target)?, SOURCE_WAL_MARKER);
    assert!(!fs::read(&target)?.starts_with(b"SQLite format 3\0"));
    for bad in [None, Some("wrong-key")] {
        let c = Connection::open_with_flags(&target, OpenFlags::SQLITE_OPEN_READ_ONLY)?;
        if let Some(key) = bad {
            c.pragma_update(None, "key", key)?;
        }
        assert!(c.query_row("SELECT count(*) FROM sqlite_master", [], |r| r.get::<_, i64>(0)).is_err(), "Missing/wrong key opened encrypted database");
    }
    let encrypted = Connection::open_with_flags(&target, OpenFlags::SQLITE_OPEN_READ_WRITE)?;
    encrypted.pragma_update(None, "key", KEY)?;
    require_cipher_enabled(&encrypted)?;
    assert_eq!(encrypted.query_row("PRAGMA user_version", [], |r| r.get::<_, i64>(0))?, 7);
    assert_eq!(encrypted.query_row("SELECT data FROM messages WHERE identity='2'", [], |r| r.get::<_, String>(0))?, SOURCE_WAL_MARKER);
    assert_eq!(encrypted.query_row("PRAGMA integrity_check", [], |r| r.get::<_, String>(0))?, "ok");
    {
        let mut stmt = encrypted.prepare("PRAGMA cipher_integrity_check")?;
        assert!(stmt.query([])?.next()?.is_none(), "Encrypted page integrity error");
    }
    let payload: Vec<u8> = encrypted.query_row("SELECT raw FROM deliveries WHERE id='sent' AND state='accepted'", [], |r| r.get(0))?;
    assert_eq!(payload, MARKER.as_bytes());
    let mode: String = encrypted.query_row("PRAGMA journal_mode=WAL", [], |r| r.get(0))?;
    assert_eq!(mode, "wal");
    encrypted.execute_batch("PRAGMA wal_autocheckpoint=0;")?;
    encrypted.execute("UPDATE drafts SET data=?1 WHERE id='d'", [WAL_MARKER])?;
    let wal = fs::read(scratch.0.join("encrypted.sqlite-wal"))?;
    assert!(!wal.is_empty());
    assert_no_marker(&wal, WAL_MARKER);
    // A second handle, like Mailane's DraftStore, must independently supply the key.
    let second = Connection::open_with_flags(&target, OpenFlags::SQLITE_OPEN_READ_ONLY)?;
    second.pragma_update(None, "key", KEY)?;
    assert_eq!(second.query_row("SELECT data FROM drafts WHERE id='d'", [], |r| r.get::<_, String>(0))?, WAL_MARKER);
    drop(second);
    drop(encrypted);
    println!("Synthetic export, schema, recovery payload, wrong key, integrity, WAL and second connection checks passed");
    check_fresh_database(&scratch)?;
    Ok(())
}

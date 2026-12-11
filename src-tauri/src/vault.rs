//! Password-protected authenticated storage of mail credentials and the SQLCipher key.
use crate::{database, err, Res};
use argon2::{Algorithm, Argon2, Params, Version};
use base64::{engine::general_purpose::STANDARD, Engine as _};
use chacha20poly1305::{
    aead::{Aead, Payload},
    KeyInit, XChaCha20Poly1305, XNonce,
};
use rand_core::{OsRng, RngCore};
use serde::{Deserialize, Serialize};
use std::{
    collections::BTreeMap,
    fs,
    io::{Read, Write},
    os::unix::fs::OpenOptionsExt,
    path::{Path, PathBuf},
};
use zeroize::{Zeroize, Zeroizing};
const LIMIT: u64 = 8 * 1024 * 1024;
const FORMAT: u32 = 2;
const DB_KEY: &str = "__mailane:database-key";
const DB_READY: &str = "__mailane:database-ready";
fn reserved(id: &str) -> bool {
    id.starts_with("__mailane:")
}
#[derive(Clone, PartialEq, Eq, Serialize, Deserialize)]
struct Sealed {
    nonce: [u8; 24],
    cipher: Vec<u8>,
}
#[derive(Clone, PartialEq, Eq, Serialize, Deserialize)]
struct FileData {
    version: u32,
    id: String,
    salt: [u8; 16],
    wrapped: Sealed,
    contents: Sealed,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    biometric: Option<Vec<u8>>,
}
#[derive(Default, Serialize, Deserialize)]
struct Secrets(BTreeMap<String, String>);
impl Drop for Secrets {
    fn drop(&mut self) {
        for v in self.0.values_mut() {
            v.zeroize();
        }
    }
}
struct Open {
    id: String,
    key: Zeroizing<[u8; 32]>,
    secrets: Secrets,
}
pub struct Vault {
    path: PathBuf,
    open: Option<Open>,
}
fn random<const N: usize>() -> Res<[u8; N]> {
    let mut bytes = [0; N];
    OsRng
        .try_fill_bytes(&mut bytes)
        .map_err(|_| "Secure random generator unavailable".to_string())?;
    Ok(bytes)
}
fn derive(password: &str, salt: &[u8; 16]) -> Res<Zeroizing<[u8; 32]>> {
    if password.len() > 1024 {
        return Err("Master password too long".into());
    }
    let mut key = Zeroizing::new([0; 32]);
    let params = Params::new(65536, 3, 1, Some(32)).map_err(err)?;
    Argon2::new(Algorithm::Argon2id, Version::V0x13, params)
        .hash_password_into(password.as_bytes(), salt, &mut *key)
        .map_err(|_| "Vault key derivation failed".to_string())?;
    Ok(key)
}
fn aad(id: &str, kind: &str) -> Vec<u8> {
    format!("Mailane/vault/v2/{id}/{kind}").into_bytes()
}
fn seal(key: &[u8; 32], data: &[u8], id: &str, kind: &str) -> Res<Sealed> {
    let nonce = random()?;
    let c = XChaCha20Poly1305::new_from_slice(key)
        .map_err(|_| "Invalid vault encryption key".to_string())?;
    let cipher = c
        .encrypt(
            XNonce::from_slice(&nonce),
            Payload {
                msg: data,
                aad: &aad(id, kind),
            },
        )
        .map_err(|_| "Vault encryption failed".to_string())?;
    Ok(Sealed { nonce, cipher })
}
fn unseal(key: &[u8; 32], s: &Sealed, id: &str, kind: &str) -> Res<Zeroizing<Vec<u8>>> {
    let c = XChaCha20Poly1305::new_from_slice(key)
        .map_err(|_| "Invalid vault encryption key".to_string())?;
    Ok(Zeroizing::new(
        c.decrypt(
            XNonce::from_slice(&s.nonce),
            Payload {
                msg: &s.cipher,
                aad: &aad(id, kind),
            },
        )
        .map_err(|_| "Incorrect master password or damaged vault".to_string())?,
    ))
}
fn read(path: &Path) -> Res<FileData> {
    if !fs::symlink_metadata(path).map_err(err)?.is_file() {
        return Err("Vault must be a regular file".into());
    }
    let mut bytes = Vec::new();
    fs::File::open(path)
        .map_err(err)?
        .take(LIMIT + 1)
        .read_to_end(&mut bytes)
        .map_err(err)?;
    if bytes.len() as u64 > LIMIT {
        return Err("Vault exceeds size limit".into());
    }
    let f: FileData =
        serde_json::from_slice(&bytes).map_err(|_| "Invalid vault file".to_string())?;
    if f.version != FORMAT || uuid::Uuid::parse_str(&f.id).is_err() || f.wrapped.cipher.len() != 48
    {
        return Err("Unsupported or damaged vault".into());
    }
    Ok(f)
}
fn write(path: &Path, f: &FileData) -> Res<()> {
    let bytes = serde_json::to_vec(f).map_err(err)?;
    if bytes.len() as u64 > LIMIT {
        return Err("Vault exceeds size limit".into());
    }
    let dir = path.parent().ok_or("Invalid vault path")?;
    let tmp = dir.join(format!(".mailane-vault-{}.tmp", uuid::Uuid::new_v4()));
    let result = (|| {
        let mut file = fs::OpenOptions::new()
            .write(true)
            .create_new(true)
            .mode(0o600)
            .open(&tmp)
            .map_err(err)?;
        file.write_all(&bytes).map_err(err)?;
        file.sync_all().map_err(err)?;
        fs::rename(&tmp, path).map_err(err)?;
        let _ = fs::File::open(dir).and_then(|f| f.sync_all());
        Ok(())
    })();
    if result.is_err() {
        let _ = fs::remove_file(tmp);
    }
    result
}
fn decode(f: &FileData, key: Zeroizing<[u8; 32]>) -> Res<Open> {
    let plain = unseal(&key, &f.contents, &f.id, "credentials")?;
    let secrets =
        serde_json::from_slice(&plain).map_err(|_| "Invalid vault credentials".to_string())?;
    Ok(Open {
        id: f.id.clone(),
        key,
        secrets,
    })
}
fn unlock_file(f: &FileData, password: &str) -> Res<Open> {
    let pw = derive(password, &f.salt)?;
    let raw = unseal(&pw, &f.wrapped, &f.id, "key")?;
    let mut key = Zeroizing::new([0; 32]);
    if raw.len() != 32 {
        return Err("Invalid vault key".into());
    }
    key.copy_from_slice(&raw);
    decode(f, key)
}
fn fresh_file(password: &str, secrets: &Secrets) -> Res<FileData> {
    let id = uuid::Uuid::new_v4().to_string();
    let salt = random()?;
    let pw = derive(password, &salt)?;
    let key = Zeroizing::new(random::<32>()?);
    let plain = Zeroizing::new(serde_json::to_vec(secrets).map_err(err)?);
    let f = FileData {
        version: FORMAT,
        id: id.clone(),
        salt,
        wrapped: seal(&pw, &*key, &id, "key")?,
        contents: seal(&key, &plain, &id, "credentials")?,
        biometric: None,
    };
    let verified = decode(&f, key)?;
    if verified.secrets.0 != secrets.0 {
        return Err("Vault verification failed".into());
    }
    Ok(f)
}
fn new_password(p: &str) -> Res<()> {
    if p.chars().count() < 12 || p.len() > 1024 {
        return Err(
            "Choose a master password of at least 12 characters (maximum 1024 bytes)".into(),
        );
    }
    Ok(())
}
impl Vault {
    pub fn new(path: PathBuf) -> Self {
        Self { path, open: None }
    }
    pub fn exists(&self) -> bool {
        self.path.exists()
    }
    pub fn unlocked(&self) -> bool {
        self.open.is_some()
    }
    pub fn create(&mut self, password: &str) -> Res<()> {
        if fs::symlink_metadata(&self.path).is_ok() {
            return Err("Vault already exists".into());
        }
        new_password(password)?;
        let key = database::random_key()?;
        let mut secrets = Secrets::default();
        secrets.0.insert(DB_KEY.into(), STANDARD.encode(&key[..]));
        let f = fresh_file(password, &secrets)?;
        let opened = unlock_file(&f, password)?;
        write(&self.path, &f)?;
        self.open = Some(opened);
        Ok(())
    }
    pub fn unlock(&mut self, password: &str) -> Res<()> {
        let f = read(&self.path)?;
        self.open = Some(unlock_file(&f, password)?);
        Ok(())
    }
    pub fn lock(&mut self) {
        self.open = None;
    }
    pub(crate) fn database_key(&self) -> Res<database::DatabaseKey> {
        let o = self.open.as_ref().ok_or("Mailbox locked")?;
        let encoded = o
            .secrets
            .0
            .get(DB_KEY)
            .ok_or("Mailbox key missing; restore the original vault")?;
        let bytes = Zeroizing::new(
            STANDARD
                .decode(encoded)
                .map_err(|_| "Invalid mailbox key")?,
        );
        database::decode_key(bytes)
    }
    pub(crate) fn database_ready(&self) -> bool {
        self.open
            .as_ref()
            .is_some_and(|o| o.secrets.0.contains_key(DB_READY))
    }
    pub(crate) fn mark_database_ready(&mut self) -> Res<()> {
        if !self.database_ready() {
            self.put_internal(DB_READY, Some("1"))?;
        }
        Ok(())
    }
    pub fn get(&self, id: &str) -> Res<Zeroizing<String>> {
        if reserved(id) {
            return Err("Invalid credential identity".into());
        }
        let o = self
            .open
            .as_ref()
            .ok_or("Credential Vault Locked. Unlock it in Settings.")?;
        o.secrets
            .0
            .get(id)
            .map(|s| Zeroizing::new(s.clone()))
            .ok_or_else(|| {
                "Credential missing from vault. Edit the account and re-enter its password.".into()
            })
    }
    pub fn contains(&self, id: &str) -> bool {
        self.open
            .as_ref()
            .is_some_and(|o| o.secrets.0.contains_key(id))
    }
    pub fn put(&mut self, id: &str, password: Option<&str>) -> Res<()> {
        if reserved(id) {
            return Err("Invalid credential identity".into());
        }
        self.put_internal(id, password)
    }
    fn put_internal(&mut self, id: &str, password: Option<&str>) -> Res<()> {
        let o = self
            .open
            .as_mut()
            .ok_or("Credential Vault Locked. Unlock it in Settings.")?;
        let mut next = Secrets(o.secrets.0.clone());
        if let Some(mut old) = next.0.remove(id) {
            old.zeroize();
        }
        if let Some(p) = password {
            next.0.insert(id.into(), p.into());
        }
        let mut f = read(&self.path)?;
        if f.id != o.id {
            return Err("Vault changed on disk. Lock and reopen it.".into());
        }
        let plain = Zeroizing::new(serde_json::to_vec(&next).map_err(err)?);
        f.contents = seal(&o.key, &plain, &f.id, "credentials")?;
        write(&self.path, &f)?;
        let verified = decode(&read(&self.path)?, o.key.clone())?;
        if verified.secrets.0 != next.0 {
            return Err("Vault write verification failed".into());
        }
        o.secrets = next;
        Ok(())
    }
    pub fn change_password(&mut self, old: &str, new: &str) -> Res<()> {
        new_password(new)?;
        let active = self.open.as_ref().ok_or("Unlock the vault first")?;
        let previous = read(&self.path)?;
        if previous.id != active.id {
            return Err("Vault changed on disk; lock and reopen it".into());
        }
        let verified = unlock_file(&previous, old)?;
        if verified.secrets.0 != active.secrets.0 || *verified.key != *active.key {
            return Err("Vault changed on disk; lock and reopen it".into());
        }
        let f = fresh_file(new, &verified.secrets)?;
        let opened = unlock_file(&f, new)?;
        write(&self.path, &f)?;
        self.open = Some(opened);
        Ok(())
    }
    pub fn touch_enabled(&self) -> bool {
        read(&self.path).is_ok_and(|f| f.biometric.is_some())
    }
    pub fn begin_touch_enrollment(&self, password: &str) -> Res<PendingTouchEnrollment> {
        let active = self.open.as_ref().ok_or("Unlock the vault first")?;
        let file = read(&self.path)?;
        let verified = unlock_file(&file, password)?;
        if file.id != active.id
            || *verified.key != *active.key
            || verified.secrets.0 != active.secrets.0
        {
            return Err("Vault changed on disk; lock and reopen it".into());
        }
        Ok(PendingTouchEnrollment {
            file,
            key: verified.key,
        })
    }
    pub fn commit_touch_enrollment(&mut self, verified: VerifiedTouchEnrollment) -> Res<()> {
        let active = self.open.as_ref().ok_or("Unlock the vault first")?;
        if active.id != verified.file.id || read(&self.path)? != verified.file {
            return Err("Vault changed during enrollment; try again".into());
        }
        let mut file = verified.file;
        file.biometric = Some(verified.record);
        write(&self.path, &file)
    }
    pub fn begin_touch_unlock(&self) -> Res<PendingTouchUnlock> {
        let file = read(&self.path)?;
        if file.biometric.is_none() {
            return Err("Touch ID is not enabled. Use your master password.".into());
        }
        Ok(PendingTouchUnlock { file })
    }
    pub fn commit_touch_unlock(&mut self, verified: VerifiedTouchUnlock) -> Res<()> {
        if self.unlocked() || read(&self.path)? != verified.file {
            return Err("Vault changed during authentication; try again".into());
        }
        self.open = Some(verified.open);
        Ok(())
    }
    // Rotate the wrapping key; a copied biometric record cannot unlock the current vault.
    pub fn disable_touch(&mut self, password: &str) -> Res<()> {
        self.change_password(password, password)
    }
    // Identity metadata is inside the authenticated ciphertext of the portable export, never in plaintext.
    pub fn export_portable(&self, path: &Path, identities: &[(String, String)]) -> Res<()> {
        let o = self
            .open
            .as_ref()
            .ok_or("Unlock the vault before exporting a portable backup")?;
        let mut f = read(&self.path)?;
        if f.id != o.id {
            return Err("Vault changed; unlock again".into());
        }
        if path.file_name().and_then(|n| n.to_str()).is_some_and(|n| {
            n.starts_with("mailane.sqlite3")
                || matches!(n, "mailane.lock" | "credentials.vault" | "window-size.json")
        }) || path == self.path
            || fs::canonicalize(path)
                .ok()
                .is_some_and(|p| fs::canonicalize(&self.path).ok() == Some(p))
        {
            return Err("Choose a separate backup location".into());
        }
        let profile =
            fs::canonicalize(self.path.parent().ok_or("Invalid vault path")?).map_err(err)?;
        let parent = fs::canonicalize(path.parent().ok_or("Invalid backup path")?).map_err(err)?;
        if parent.starts_with(&profile)
            || fs::canonicalize(path).is_ok_and(|p| p.starts_with(&profile))
        {
            return Err("Choose a backup location outside Mailane's data directory".into());
        }
        let mut secrets = Secrets(
            o.secrets
                .0
                .iter()
                .filter(|(k, _)| !reserved(k))
                .map(|(k, v)| (k.clone(), v.clone()))
                .collect(),
        );
        for (id, identity) in identities {
            if secrets.0.contains_key(id) {
                secrets
                    .0
                    .insert(format!("backup-identity:{id}"), identity.clone());
            }
        }
        let plain = Zeroizing::new(serde_json::to_vec(&secrets).map_err(err)?);
        f.contents = seal(&o.key, &plain, &f.id, "credentials")?;
        f.biometric = None;
        write(path, &f)
    }
    pub fn restore_portable(
        &mut self,
        path: &Path,
        password: &str,
        identities: &[(String, String)],
    ) -> Res<()> {
        let backup = read(path)?;
        let opened = unlock_file(&backup, password)?;
        let mut mapped = Secrets::default();
        let mut used = std::collections::HashSet::new();
        if identities.is_empty() && !opened.secrets.0.is_empty() {
            return Err("Recreate matching vault accounts before restoring this backup".into());
        }
        for (id, identity) in identities {
            let exact = opened.secrets.0.get(id);
            let identity_key = format!("backup-identity:{id}");
            let direct = exact.is_some()
                && opened
                    .secrets
                    .0
                    .get(&identity_key)
                    .is_none_or(|v| v == identity);
            let source = if direct {
                id.clone()
            } else {
                let matches: Vec<_> = opened
                    .secrets
                    .0
                    .iter()
                    .filter_map(|(k, v)| {
                        if v == identity {
                            k.strip_prefix("backup-identity:")
                                .filter(|old| opened.secrets.0.contains_key(*old))
                        } else {
                            None
                        }
                    })
                    .collect();
                if matches.len() != 1 {
                    return Err(
                        "Backup account matching failed or is ambiguous; vault unchanged".into(),
                    );
                }
                matches[0].to_owned()
            };
            if !used.insert(source.clone()) {
                return Err("Backup account matching is ambiguous; vault unchanged".into());
            }
            mapped.0.insert(
                id.clone(),
                opened
                    .secrets
                    .0
                    .get(&source)
                    .ok_or("Backup credential missing")?
                    .clone(),
            );
        }
        // Credential-only imports must never replace the live database key or password.
        let o = self
            .open
            .as_mut()
            .ok_or("Unlock the mailbox before restoring credentials")?;
        for (k, v) in &o.secrets.0 {
            if reserved(k) {
                mapped.0.insert(k.clone(), v.clone());
            }
        }
        let mut f = read(&self.path)?;
        if f.id != o.id {
            return Err("Vault changed; unlock again".into());
        }
        let raw = Zeroizing::new(serde_json::to_vec(&mapped).map_err(err)?);
        f.contents = seal(&o.key, &raw, &f.id, "credentials")?;
        write(&self.path, &f)?;
        let checked = decode(&read(&self.path)?, o.key.clone())?;
        if checked.secrets.0 != mapped.0 {
            return Err("Vault verification failed".into());
        }
        o.secrets = mapped;
        Ok(())
    }
    pub fn orphan_count(&self, ids: &[String]) -> usize {
        self.open
            .as_ref()
            .map(|o| {
                o.secrets
                    .0
                    .keys()
                    .filter(|k| !reserved(k) && !ids.contains(k))
                    .count()
            })
            .unwrap_or(0)
    }
    pub fn purge_orphans(&mut self, ids: &[String]) -> Res<()> {
        let o = self.open.as_mut().ok_or("Unlock the vault first")?;
        let mut next = Secrets(o.secrets.0.clone());
        let remove: Vec<_> = next
            .0
            .keys()
            .filter(|k| !reserved(k) && !ids.contains(k))
            .cloned()
            .collect();
        for k in remove {
            if let Some(mut v) = next.0.remove(&k) {
                v.zeroize();
            }
        }
        let mut f = read(&self.path)?;
        if f.id != o.id {
            return Err("Vault changed; unlock again".into());
        }
        let raw = Zeroizing::new(serde_json::to_vec(&next).map_err(err)?);
        f.contents = seal(&o.key, &raw, &f.id, "credentials")?;
        write(&self.path, &f)?;
        let checked = decode(&read(&self.path)?, o.key.clone())?;
        if checked.secrets.0 != next.0 {
            return Err("Vault verification failed".into());
        }
        o.secrets = next;
        Ok(())
    }
}

// Hardware authentication happens outside the Store mutex. The caller must
// verify the Store generation before committing either result.
pub struct PendingTouchEnrollment {
    file: FileData,
    key: Zeroizing<[u8; 32]>,
}
pub struct VerifiedTouchEnrollment {
    file: FileData,
    record: Vec<u8>,
}
impl PendingTouchEnrollment {
    pub fn authenticate(self) -> Res<VerifiedTouchEnrollment> {
        let record = native::enroll(&self.file.id, &self.key)?;
        let checked = native::retrieve(&self.file.id, &record)?;
        if *checked != *self.key {
            return Err("Touch ID verification failed".into());
        }
        Ok(VerifiedTouchEnrollment {
            file: self.file,
            record,
        })
    }
}
pub struct PendingTouchUnlock {
    file: FileData,
}
pub struct VerifiedTouchUnlock {
    file: FileData,
    open: Open,
}
impl PendingTouchUnlock {
    pub fn authenticate(self) -> Res<VerifiedTouchUnlock> {
        let record = self.file.biometric.as_ref().ok_or("Touch ID not enabled")?;
        let open = decode(&self.file, native::retrieve(&self.file.id, record)?)?;
        Ok(VerifiedTouchUnlock {
            file: self.file,
            open,
        })
    }
}
pub mod native {
    use super::*;
    use std::ffi::CString;
    extern "C" {
        fn mailane_enclave_status() -> i32;
        fn mailane_enclave_wrap(
            id: *const std::ffi::c_char,
            key: *const u8,
            output: *mut u8,
            capacity: usize,
            written: *mut usize,
        ) -> i32;
        fn mailane_enclave_unwrap(
            id: *const std::ffi::c_char,
            record: *const u8,
            len: usize,
            key: *mut u8,
        ) -> i32;
        fn mailane_lock_observe();
        fn mailane_input_observe();
        fn mailane_idle_configure(minutes: u64);
        fn mailane_idle_monitor_active(active: i32);
        fn mailane_lock_pending() -> i32;
        fn mailane_idle_seconds(source: *mut i32) -> f64;
        fn mailane_continuous_seconds() -> f64;
        fn mailane_shutdown_pending() -> i32;
    }
    pub fn reason(code: i32) -> String {
        let reason = match code {
            -34018 => "Touch ID needs a supported app signature. Use your master password.",
            -25291 => "Touch ID is unavailable or not configured. Use your master password.",
            -128 => "Touch ID cancelled. Use your master password or try again.",
            -25293 => "Touch ID failed. Use your master password or try again.",
            _ => {
                return format!("Touch ID failed (macOS status {code}). Use your master password.")
            }
        };
        reason.into()
    }
    fn status(code: i32) -> Res<()> {
        if code == 0 {
            Ok(())
        } else {
            Err(reason(code))
        }
    }
    pub fn availability() -> i32 {
        unsafe { mailane_enclave_status() }
    }
    pub fn enroll(id: &str, key: &[u8; 32]) -> Res<Vec<u8>> {
        let id = CString::new(id).map_err(err)?;
        let mut record = vec![0; 16384];
        let mut n = 0usize;
        status(unsafe {
            mailane_enclave_wrap(
                id.as_ptr(),
                key.as_ptr(),
                record.as_mut_ptr(),
                record.len(),
                &mut n,
            )
        })?;
        if n == 0 || n > record.len() {
            return Err("Invalid biometric record".into());
        }
        record.truncate(n);
        Ok(record)
    }
    pub fn retrieve(id: &str, record: &[u8]) -> Res<Zeroizing<[u8; 32]>> {
        if record.is_empty() || record.len() > 16384 {
            return Err("Invalid biometric record".into());
        }
        let id = CString::new(id).map_err(err)?;
        let mut key = Zeroizing::new([0; 32]);
        status(unsafe {
            mailane_enclave_unwrap(id.as_ptr(), record.as_ptr(), record.len(), key.as_mut_ptr())
        })?;
        Ok(key)
    }
    pub fn observe() {
        unsafe { mailane_lock_observe() }
    }
    pub fn observe_input() {
        unsafe { mailane_input_observe() }
    }
    pub fn configure_idle(minutes: u64) {
        unsafe { mailane_idle_configure(minutes) }
    }
    pub fn idle_monitor_active(active: bool) {
        unsafe { mailane_idle_monitor_active(i32::from(active)) }
    }
    pub fn pending() -> bool {
        unsafe { mailane_lock_pending() != 0 }
    }
    pub fn idle() -> (f64, i32) {
        let mut source = 0;
        let seconds = unsafe { mailane_idle_seconds(&mut source) };
        (seconds, source)
    }
    pub fn continuous_seconds() -> f64 {
        unsafe { mailane_continuous_seconds() }
    }
    pub fn shutting_down() -> bool {
        unsafe { mailane_shutdown_pending() != 0 }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn biometric_record_is_optional_and_password_disable_rotates_wrapping_key() {
        let dir = std::env::temp_dir().join(uuid::Uuid::new_v4().to_string());
        fs::create_dir(&dir).unwrap();
        let path = dir.join("credentials.vault");
        let mut vault = Vault::new(path.clone());
        let pw = "long test master password";
        vault.create(pw).unwrap();
        let key = vault.database_key().unwrap();
        assert!(!vault.touch_enabled());
        assert!(vault.begin_touch_enrollment("wrong password").is_err());
        let mut f = read(&path).unwrap();
        let before = unlock_file(&f, pw).unwrap();
        f.biometric = Some(vec![1, 2, 3]);
        write(&path, &f).unwrap();
        assert!(vault.touch_enabled());
        vault.lock();
        vault.unlock(pw).unwrap();
        assert!(vault.disable_touch("wrong password").is_err());
        assert!(vault.touch_enabled());
        vault.disable_touch(pw).unwrap();
        assert!(!vault.touch_enabled());
        let after = read(&path).unwrap();
        assert!(after.id != f.id);
        assert!(unseal(&before.key, &after.contents, &after.id, "credentials").is_err());
        assert_eq!(&vault.database_key().unwrap()[..], &key[..]);
        vault.lock();
        let mut current = read(&path).unwrap();
        current.biometric = Some(vec![1, 2, 3]);
        write(&path, &current).unwrap();
        let stale = VerifiedTouchUnlock {
            file: f,
            open: before,
        };
        assert!(vault.commit_touch_unlock(stale).is_err());
        assert!(!vault.unlocked());
        vault.unlock(pw).unwrap();
        fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn database_key_survives_lock_password_change_purge_and_credential_import() {
        let dir = std::env::temp_dir().join(uuid::Uuid::new_v4().to_string());
        fs::create_dir(&dir).unwrap();
        let profile = dir.join("profile");
        fs::create_dir(&profile).unwrap();
        let path = profile.join("vault");
        let mut v = Vault::new(path.clone());
        let pw = "long test master password";
        v.create(pw).unwrap();
        let key = v.database_key().unwrap();
        assert!(!v.database_ready());
        v.mark_database_ready().unwrap();
        v.put("old", Some("secret-example")).unwrap();
        assert!(v.get(DB_KEY).is_err());
        assert!(v.put(DB_KEY, None).is_err());
        let backup = dir.join("backup");
        assert!(v.export_portable(&profile.join("backup"), &[]).is_err());
        assert!(!profile.join("backup").exists());
        let mut enrolled = read(&path).unwrap();
        enrolled.biometric = Some(vec![1, 2, 3]);
        write(&path, &enrolled).unwrap();
        v.export_portable(&backup, &[("old".into(), "identity".into())])
            .unwrap();
        let portable = read(&backup).unwrap();
        assert!(portable.biometric.is_none());
        let exported = unlock_file(&portable, pw).unwrap();
        assert!(!exported.secrets.0.contains_key(DB_KEY));
        v.lock();
        assert!(v.database_key().is_err());
        assert!(v.unlock("wrong password").is_err());
        v.unlock(pw).unwrap();
        let original = read(&path).unwrap();
        // A valid but different vault must not replace the active database key.
        write(&path, &read(&backup).unwrap()).unwrap();
        assert!(v.change_password(pw, "new long master password").is_err());
        assert_eq!(&v.database_key().unwrap()[..], &key[..]);
        write(&path, &original).unwrap();
        v.change_password(pw, "new long master password").unwrap();
        assert!(!v.touch_enabled());
        v.restore_portable(&backup, pw, &[("new".into(), "identity".into())])
            .unwrap();
        assert_eq!(v.get("new").unwrap().as_str(), "secret-example");
        v.purge_orphans(&[]).unwrap();
        assert_eq!(v.orphan_count(&[]), 0);
        v.lock();
        assert!(v.unlock(pw).is_err());
        v.unlock("new long master password").unwrap();
        assert!(v.database_ready());
        assert!(v.database_key().unwrap()[..] == key[..]);
        let bytes = fs::read(&path).unwrap();
        assert!(!String::from_utf8_lossy(&bytes).contains("secret-example"));
        assert!(!String::from_utf8_lossy(&bytes).contains(STANDARD.encode(&key[..]).as_str()));
        let mut f = read(&path).unwrap();
        f.contents.cipher[0] ^= 1;
        write(&path, &f).unwrap();
        v.lock();
        assert!(v.unlock("new long master password").is_err());
        fs::remove_dir_all(dir).unwrap();
    }
}

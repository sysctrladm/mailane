mod database;
mod delivery;
mod diagnostics;
mod drafts;
mod headers;
mod mail;
mod network;
mod remote_image;
mod storage;
mod sync;
mod vault;
mod window_size;
use security_framework::passwords::{
    delete_generic_password, generic_password, set_generic_password, set_generic_password_options,
    PasswordOptions,
};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::{
    collections::{HashMap, HashSet},
    path::PathBuf,
    sync::{Arc, Mutex},
    time::Duration,
};
use tauri::Emitter;
use tauri::Manager;
use tauri_plugin_notification::NotificationExt;
use zeroize::Zeroizing;
type Res<T> = Result<T, String>;
fn err(e: impl std::fmt::Display) -> String {
    e.to_string().chars().take(500).collect()
}
// Keep the UUID stable, but use the actual friendly service as well as the label.
const SERVICE: &str = "com.mailane.desktop.mail.v2";
const SERVICE_PREFIX: &str = "Mailane - Mail Credentials: ";
fn credential_service(a: &Account) -> String {
    format!("{}{}", SERVICE_PREFIX, a.label)
}
fn credential_services(a: &Account) -> Vec<String> {
    let mut names = Vec::new();
    let target = credential_service(a);
    let legacy = SERVICE.to_owned();
    for name in a
        .credential_active
        .iter()
        .chain((a.credential_active.is_none()).then_some(&legacy))
        .chain(std::iter::once(&target))
        .chain(a.credential_aliases.iter())
        .chain(std::iter::once(&legacy))
    {
        if (name == SERVICE || name.starts_with(SERVICE_PREFIX)) && !names.contains(name) {
            names.push(name.clone());
        }
    }
    names
}
fn read_credential(a: &Account) -> security_framework::base::Result<(String, Zeroizing<Vec<u8>>)> {
    let mut missing = None;
    for service in credential_services(a).into_iter().filter(|s| {
        a.credential_active
            .as_ref()
            .map_or(s == SERVICE || s == &credential_service(a), |active| {
                s == active || s == &credential_service(a)
            })
    }) {
        match generic_password(PasswordOptions::new_generic_password(&service, &a.id)) {
            Ok(p) => return Ok((service, Zeroizing::new(p))),
            Err(e) if e.code() == -25300 => missing = Some(e),
            Err(e) => return Err(e),
        }
    }
    Err(missing.expect("at least one service"))
}
fn write_credential(
    service: &str,
    id: &str,
    password: &[u8],
    existing: bool,
) -> security_framework::base::Result<()> {
    if existing {
        set_generic_password(service, id, password)
    } else {
        let mut options = PasswordOptions::new_generic_password(service, id);
        options.set_label(service);
        options.set_description(service);
        set_generic_password_options(password, options)
    }
}
// Create a new item with a fresh, human-readable service and label; the old
// credential remains usable until the new one has been read back and committed.
fn prepare_credential_migration(a: &Account, password: &[u8]) -> Res<String> {
    let target = credential_service(a);
    let existing = match generic_password(PasswordOptions::new_generic_password(&target, &a.id)) {
        Ok(p) => {
            let _p = Zeroizing::new(p);
            true
        }
        Err(e) if e.code() == -25300 => false,
        Err(e) => return Err(err(e)),
    };
    write_credential(&target, &a.id, password, existing).map_err(err)?;
    let verified = Zeroizing::new(
        generic_password(PasswordOptions::new_generic_password(&target, &a.id)).map_err(err)?,
    );
    if verified.as_slice() != password {
        return Err("Keychain verification failed".into());
    }
    Ok(target)
}
fn clear_credential(a: &Account) -> Res<()> {
    for service in credential_services(a).into_iter().rev() {
        match delete_generic_password(&service,&a.id){Ok(())=>(),Err(e) if e.code()==-25300=>(),Err(_)=>return Err("Could not clear all of this account's Keychain credentials. Allow access and retry.".into())}
    }
    Ok(())
}
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct Account {
    #[serde(default = "legacy_storage")]
    credential_storage: String,
    id: String,
    email: String,
    label: String,
    display_name: String,
    username: String,
    imap_host: String,
    imap_port: u16,
    smtp_host: String,
    smtp_port: u16,
    smtp_secure: bool,
    #[serde(default)]
    signature: String,
    #[serde(default)]
    signature_replies: bool,
    #[serde(default = "sidebar_default")]
    signature_enabled: bool,
    #[serde(default)]
    credential_aliases: Vec<String>,
    #[serde(default)]
    credential_active: Option<String>,
}
#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct MessageRef {
    account_id: String,
    folder: String,
    uid: u32,
    uid_validity: String,
}
#[derive(Clone, Serialize, Deserialize)]
struct Prefs {
    #[serde(default = "default_body_mib")]
    cache_body_mib: u64,
    #[serde(default = "sidebar_default")]
    auto_mark_read: bool,
    #[serde(default)]
    group_conversations: bool,
    #[serde(default = "vault_timeout")]
    vault_timeout: u64,
    #[serde(default = "sidebar_default")]
    vault_screen_lock: bool,
    #[serde(default)]
    debug_logging: bool,
    #[serde(default = "default_log_level")]
    log_level: String,
    #[serde(default = "default_log_days")]
    log_days: u64,
    pane: bool,
    #[serde(default = "default_reader_position")]
    reader_position: String,
    #[serde(default)]
    list_height: Option<u32>,
    #[serde(default = "sidebar_default")]
    sidebar: bool,
    theme: String,
    #[serde(default)]
    compact: bool,
    #[serde(default)]
    list_width: Option<u32>,
    #[serde(default)]
    sidebar_width: Option<u32>,
    #[serde(default)]
    shortcuts: HashMap<String, String>,
    #[serde(default = "sidebar_default")]
    custom_shortcuts: bool,
    #[serde(default = "sidebar_default")]
    auto_sync: bool,
    #[serde(default = "sidebar_default")]
    background_sync: bool,
    #[serde(default = "default_sync_minutes")]
    sync_minutes: u64,
    #[serde(default = "sidebar_default")]
    notifications: bool,
    #[serde(default = "sidebar_default")]
    notification_sound: bool,
    #[serde(default = "sidebar_default")]
    dock_badge: bool,
    #[serde(default)]
    notification_preview: bool,
    #[serde(default = "sidebar_default")]
    group_notifications: bool,
    #[serde(default)]
    muted_accounts: Vec<String>,
    #[serde(default)]
    hidden_folders: HashMap<String, Vec<String>>,
}
fn legacy_storage() -> String {
    "keychain".into()
}
fn default_body_mib() -> u64 {
    64
}
fn vault_timeout() -> u64 {
    15
}
fn default_log_level() -> String {
    "debug".into()
}
fn default_log_days() -> u64 {
    7
}
fn sidebar_default() -> bool {
    true
}
fn default_sync_minutes() -> u64 {
    1
}
fn default_reader_position() -> String {
    "right".into()
}
impl Default for Prefs {
    fn default() -> Self {
        Self {
            cache_body_mib: 64,
            auto_mark_read: true,
            group_conversations: false,
            vault_timeout: 15,
            vault_screen_lock: true,
            debug_logging: false,
            log_level: default_log_level(),
            log_days: default_log_days(),
            pane: true,
            reader_position: default_reader_position(),
            list_height: None,
            sidebar: true,
            theme: "system".into(),
            compact: false,
            list_width: None,
            sidebar_width: None,
            shortcuts: HashMap::new(),
            custom_shortcuts: true,
            auto_sync: true,
            background_sync: true,
            sync_minutes: 1,
            notifications: true,
            notification_sound: true,
            dock_badge: true,
            notification_preview: false,
            group_notifications: true,
            muted_accounts: Vec::new(),
            hidden_folders: HashMap::new(),
        }
    }
}
#[derive(Clone, Default, Serialize, Deserialize)]
struct Data {
    accounts: Vec<Account>,
    prefs: Prefs,
    cache: HashMap<String, Value>,
    #[serde(default)]
    folder_lists: HashMap<String, Value>,
}
struct Store {
    _instance_lock: std::fs::File,
    vault: vault::Vault,
    diagnostics: Option<Arc<diagnostics::Diagnostics>>,
    db: rusqlite::Connection,
    data: Data,
    session_passwords: HashMap<String, Zeroizing<String>>,
    network: network::Registry,
}
struct Backend {
    diagnostics: Arc<diagnostics::Diagnostics>,
    store: Mutex<Store>,
    drafts: Mutex<drafts::DraftStore>,
    smoke: bool,
    sync_active: Mutex<HashSet<String>>,
}
fn text<'a>(v: &'a Value, k: &str) -> &'a str {
    v[k].as_str().unwrap_or("")
}
fn clean(s: &str, n: usize) -> String {
    s.trim().chars().take(n).collect()
}
fn control(s: &str) -> bool {
    s.chars().any(char::is_control)
}
fn validate_account(v: &Value, id: String) -> Res<Account> {
    let email = clean(text(v, "email"), 200).to_lowercase();
    let (_, domain) = email.split_once('@').ok_or("Enter a valid email address")?;
    if domain.starts_with("outlook.")
        || domain.starts_with("hotmail.")
        || domain.starts_with("live.")
        || domain.starts_with("msn.")
    {
        return Err("Microsoft accounts require OAuth, which is not supported yet".into());
    }
    if email.parse::<lettre::Address>().is_err() || !domain.contains('.') || control(&email) {
        return Err("Enter a valid email address".into());
    }
    let host = |k| -> Res<String> {
        let h = clean(text(v, k), 253);
        if h.is_empty()
            || !h
                .bytes()
                .all(|c| c.is_ascii_alphanumeric() || c == b'.' || c == b'-')
        {
            return Err("Invalid mail server hostname".into());
        }
        Ok(h)
    };
    let port = |k: &str| -> Res<u16> {
        v[k].as_u64()
            .or_else(|| v[k].as_str().and_then(|x| x.parse().ok()))
            .and_then(|x| u16::try_from(x).ok())
            .filter(|x| *x > 0)
            .ok_or_else(|| "Invalid mail server port".into())
    };
    let default = |k| {
        let s = clean(text(v, k), 200);
        if s.is_empty() {
            email.clone()
        } else {
            s
        }
    };
    let label = default("label");
    let username = default("username");
    let display_name = clean(text(v, "displayName"), 200);
    if control(&username) || control(&label) || control(&display_name) {
        return Err("Invalid account name or login".into());
    }
    Ok(Account {
        credential_storage: legacy_storage(),
        id,
        email,
        label,
        display_name,
        username,
        imap_host: host("imapHost")?,
        imap_port: port("imapPort")?,
        smtp_host: host("smtpHost")?,
        smtp_port: port("smtpPort")?,
        smtp_secure: v["smtpSecure"].as_bool().unwrap_or(false),
        signature: String::new(),
        signature_replies: false,
        signature_enabled: true,
        credential_aliases: Vec::new(),
        credential_active: None,
    })
}
fn bucket(id: &str, folder: &str) -> String {
    json!([id, folder]).to_string()
}
fn key(m: &Value) -> String {
    json!([m["accountId"], m["folder"], m["uidValidity"], m["uid"]]).to_string()
}
fn checked_folder(f: &str) -> Res<&str> {
    if f.is_empty() || f.len() > 4096 || control(f) {
        Err("Invalid mailbox name".into())
    } else {
        Ok(f)
    }
}
fn reference(v: Value) -> Res<MessageRef> {
    let m: MessageRef =
        serde_json::from_value(v).map_err(|_| "Invalid message reference".to_string())?;
    checked_folder(&m.folder)?;
    if m.uid == 0
        || m.uid_validity
            .parse::<u32>()
            .ok()
            .filter(|x| *x > 0)
            .is_none()
    {
        return Err("Invalid message UID".into());
    }
    Ok(m)
}

fn same_mailbox(a: &Account, b: &Account) -> bool {
    a.email == b.email
        && a.username == b.username
        && a.imap_host == b.imap_host
        && a.imap_port == b.imap_port
}
fn same_endpoint(a: &Account, b: &Account) -> bool {
    same_mailbox(a, b)
        && a.smtp_host == b.smtp_host
        && a.smtp_port == b.smtp_port
        && a.smtp_secure == b.smtp_secure
}
impl Store {
    fn open(
        dir: PathBuf,
        ephemeral_key: Option<&database::DatabaseKey>,
    ) -> Res<(Self, drafts::DraftStore)> {
        use std::os::unix::fs::{DirBuilderExt, OpenOptionsExt, PermissionsExt};
        std::fs::DirBuilder::new()
            .recursive(true)
            .mode(0o700)
            .create(&dir)
            .map_err(err)?;
        std::fs::set_permissions(&dir, std::fs::Permissions::from_mode(0o700)).map_err(err)?;
        let instance_lock = std::fs::OpenOptions::new()
            .read(true)
            .write(true)
            .create(true)
            .truncate(false)
            .mode(0o600)
            .open(dir.join("mailane.lock"))
            .map_err(err)?;
        instance_lock.try_lock().map_err(|_| {
            "Another Mailane instance is already using this data directory".to_string()
        })?;
        let path = dir.join("mailane.sqlite3");
        let owned_key;
        let key = if let Some(key) = ephemeral_key {
            key
        } else {
            owned_key = database::keychain_key(&path)?;
            &owned_key
        };
        let mut db = database::open(&path, key, true)?;
        drafts::schema(&db)?;
        db.execute_batch(
            "CREATE TABLE IF NOT EXISTS credential_labels (account TEXT PRIMARY KEY);",
        )
        .map_err(err)?;
        let data = storage::open(&mut db)?;
        delivery::schema(&db)?;
        delivery::recover(&db)?;
        let drafts = drafts::DraftStore::open(&path, key, false)?;
        Ok((
            Self {
                _instance_lock: instance_lock,
                vault: vault::Vault::new(dir.join("credentials.vault")),
                diagnostics: None,
                db,
                data,
                session_passwords: HashMap::new(),
                network: network::Registry::default(),
            },
            drafts,
        ))
    }
    #[cfg(test)]
    fn mark_label(&self, id: &str) {
        let _ = self.db.execute(
            "INSERT OR IGNORE INTO credential_labels(account) VALUES(?1)",
            [id],
        );
    }
    fn migrate_credential(&mut self, a: &Account, source: &str, password: &[u8]) -> Res<()> {
        let target = prepare_credential_migration(a, password)?;
        let mut next = self.data.clone();
        let stored = next
            .accounts
            .iter_mut()
            .find(|x| x.id == a.id)
            .ok_or("Account not found")?;
        stored.credential_aliases = credential_services(a);
        if !stored.credential_aliases.contains(&source.to_owned()) {
            stored.credential_aliases.push(source.to_owned());
        }
        stored.credential_active = Some(target.clone());
        self.save(next)?;
        if source != target {
            match delete_generic_password(source, &a.id) {
                Ok(()) => (),
                Err(e) if e.code() == -25300 => (),
                Err(e) => eprintln!("Legacy credential cleanup deferred: {}", err(e)),
            }
        }
        Ok(())
    }
    fn enforce_vault_lock(&mut self) {
        // Consume OS lock/sleep events while holding the store lock, so a new
        // authenticated operation cannot acquire a credential before the monitor.
        let pending = vault::native::pending();
        let limit = self.data.prefs.vault_timeout as f64 * 60.0;
        if (pending && self.data.prefs.vault_screen_lock)
            || (self.vault.unlocked()
                && limit > 0.0
                && self.vault.elapsed() >= limit
                && vault::native::idle() >= limit)
        {
            self.network.cancel_vault();
            self.vault.lock();
        }
        self.network.expire();
    }
    fn password(&mut self, a: &Account) -> Res<Zeroizing<String>> {
        if a.credential_storage == "vault" {
            self.enforce_vault_lock();
            return self.vault.get(&a.id);
        }
        if a.credential_storage == "session" {
            return self.session_passwords.get(&a.id).cloned().ok_or_else(|| {
                "Session credential unavailable. Edit the account and re-enter its password.".into()
            });
        }
        if let Some(p) = self.session_passwords.get(&a.id) {
            return Ok(p.clone());
        }
        let start = std::time::Instant::now();
        let result = read_credential(a).map_err(|_| {
            "Password not available in macOS Keychain. Edit this account and re-enter it."
                .to_string()
        });
        if let Some(d) = &self.diagnostics {
            d.record(
                "keychain",
                result.as_ref().map(|_| ()).map_err(|e| e.as_str()),
                start.elapsed().as_millis(),
            );
        }
        let (service, raw) = result?;
        let p = Zeroizing::new(String::from_utf8(raw.to_vec()).map_err(err)?);
        if service != credential_service(a) {
            let result = self.migrate_credential(a, &service, p.as_bytes());
            if let Some(d) = &self.diagnostics {
                d.record(
                    "keychain_migration",
                    result.as_ref().map(|_| ()).map_err(|e| e.as_str()),
                    0,
                );
            }
            if let Err(e) = result {
                eprintln!("Keychain naming migration not completed: {}", e);
            }
        }
        self.session_passwords.insert(a.id.clone(), p.clone());
        Ok(p)
    }
    // Check an already-authorized network request after the blocking call, without
    // prompting Keychain again. Discard read results after a lock or credential change.
    fn check_mail_snapshot(&mut self, a: &Account, password: &str) -> Res<()> {
        self.enforce_vault_lock();
        network::check()?;
        let current = self.account(&a.id)?;
        let valid = same_endpoint(a, &current)
            && a.credential_storage == current.credential_storage
            && if a.credential_storage == "vault" {
                self.vault.get(&a.id).is_ok_and(|p| p.as_str() == password)
            } else {
                self.session_passwords
                    .get(&a.id)
                    .is_some_and(|p| p.as_str() == password)
            };
        if !valid {
            return Err("Account Locked or Changed; Refresh Mail".into());
        }
        Ok(())
    }
    fn save(&mut self, mut next: Data) -> Res<()> {
        let start = std::time::Instant::now();
        storage::trim_bodies(&mut next);
        let result = (|| -> Res<()> {
            let tx = self.db.transaction().map_err(err)?;
            storage::persist(&tx, &self.data, &next)?;
            tx.commit().map_err(err)?;
            Ok(())
        })();
        if let Some(d) = &self.diagnostics {
            d.record(
                "sqlite",
                result.as_ref().map(|_| ()).map_err(|e| e.as_str()),
                start.elapsed().as_millis(),
            );
        }
        result?;
        self.data = next;
        Ok(())
    }
    fn account(&self, id: &str) -> Res<Account> {
        self.data
            .accounts
            .iter()
            .find(|a| a.id == id)
            .cloned()
            .ok_or_else(|| "Account not found".into())
    }
    fn clear_cache(next: &mut Data, id: &str) {
        next.folder_lists.remove(id);
        next.cache.retain(|k, _| {
            serde_json::from_str::<Vec<String>>(k)
                .ok()
                .and_then(|x| x.first().cloned())
                .as_deref()
                != Some(id)
        });
    }
    fn patch_row(next: &mut Data, m: &Value, patch: Value, remove: bool) {
        if let Some(c) = next
            .cache
            .get_mut(&bucket(text(m, "accountId"), text(m, "folder")))
        {
            let mut delta = 0i64;
            let mut clear_new = false;
            let mut removed = false;
            if let Some(rows) = c["rows"].as_array_mut() {
                if let Some(i) = rows.iter().position(|r| key(r) == key(m)) {
                    let was = rows[i]["unread"].as_bool().unwrap_or(false);
                    if remove {
                        rows.remove(i);
                        removed = true;
                        if was {
                            delta = -1;
                        }
                        clear_new = true;
                    } else if let (Some(dst), Some(src)) =
                        (rows[i].as_object_mut(), patch.as_object())
                    {
                        if let Some(unread) = patch["unread"].as_bool() {
                            delta = unread as i64 - was as i64;
                            clear_new = !unread;
                        }
                        dst.extend(src.clone());
                    }
                }
            }
            if !removed && remove {
                c["syncedAt"] = Value::Null;
            }
            if removed {
                c["total"] = json!(c["total"].as_u64().unwrap_or(0).saturating_sub(1));
            }
            if let Some(n) = c["unread"].as_u64() {
                c["unread"] = json!((n as i64 + delta).max(0));
            }
            if clear_new {
                if let Some(uids) = c["newUids"].as_array_mut() {
                    uids.retain(|u| u != &m["uid"]);
                    let n = uids.len();
                    c["newCount"] = json!(n);
                }
            }
        }
    }
    fn prepare_account(
        &mut self,
        mut v: Value,
    ) -> Res<(Account, Option<Account>, Zeroizing<String>)> {
        self.enforce_vault_lock();
        let old = if let Some(id) = v["id"].as_str() {
            Some(self.account(id)?)
        } else {
            None
        };
        let id = old
            .as_ref()
            .map(|a| a.id.clone())
            .unwrap_or_else(|| uuid::Uuid::new_v4().to_string());
        let mut a = validate_account(&v, id.clone())?;
        a.credential_storage = v["credentialStorage"]
            .as_str()
            .map(str::to_owned)
            .unwrap_or_else(|| {
                old.as_ref()
                    .map(|o| o.credential_storage.clone())
                    .unwrap_or_else(|| "vault".into())
            });
        if !matches!(
            a.credential_storage.as_str(),
            "vault" | "keychain" | "session"
        ) {
            return Err("Invalid credential storage".into());
        }
        if old.as_ref().is_some_and(|o| {
            o.credential_storage != a.credential_storage && a.credential_storage != "vault"
        }) {
            return Err("Existing accounts can migrate to the Vault; other storage changes require removing and re-adding the account".into());
        }
        if a.credential_storage == "vault" && !self.vault.unlocked() {
            return Err("Credential Vault Locked. Create or unlock it in Settings.".into());
        }
        if let Some(o) = &old {
            a.signature = o.signature.clone();
            a.signature_replies = o.signature_replies;
            a.signature_enabled = o.signature_enabled;
            a.credential_aliases = if o.credential_storage == "keychain" {
                credential_services(o)
            } else {
                o.credential_aliases.clone()
            };
        }
        let supplied = Zeroizing::new(match v.get_mut("password").map(std::mem::take) {
            Some(Value::String(s)) => s,
            _ => String::new(),
        });
        let p = if supplied.is_empty() {
            let old = old.as_ref().ok_or("Enter your password")?;
            if !same_endpoint(&a, old) {
                return Err(
                    "Re-enter the password when changing email server or login details".into(),
                );
            }
            if a.credential_storage == "vault" && old.credential_storage == "keychain" {
                let (_, raw) = read_credential(old).map_err(|_| {
                    "Enter the mail password to migrate without Keychain access".to_string()
                })?;
                Zeroizing::new(
                    String::from_utf8(raw.to_vec())
                        .map_err(|_| "Invalid credential".to_string())?,
                )
            } else {
                self.password(old)?
            }
        } else {
            supplied
        };
        if p.len() > 4096 || control(&p) {
            return Err("Invalid password".into());
        }
        Ok((a, old, p))
    }
    fn commit_account(
        &mut self,
        mut a: Account,
        old: Option<Account>,
        p: Zeroizing<String>,
    ) -> Res<Value> {
        self.enforce_vault_lock();
        network::check()?;
        let id = a.id.clone();
        if self.data.accounts.iter().find(|x| x.id == id) != old.as_ref() {
            return Err("Account Changed During Verification; Try Again".into());
        }
        if a.credential_storage == "vault" && !self.vault.unlocked() {
            return Err("Credential Vault Locked; Unlock and Try Again".into());
        }
        self.network.cancel_account(&id);
        let mut next = self.data.clone();

        if a.credential_storage != "keychain" {
            // Save and authenticate the vault entry before committing the account reference.
            if old
                .as_ref()
                .is_some_and(|o| o.credential_storage == "vault")
                && a.credential_storage == "session"
            {
                return Err(
                    "Remove the saved vault credential before switching to Session Only".into(),
                );
            }
            a.credential_active = old.as_ref().and_then(|o| o.credential_active.clone());
            if let Some(o) = &old {
                if !same_mailbox(&a, o) {
                    Self::clear_cache(&mut next, &id);
                }
                if let Some(x) = next.accounts.iter_mut().find(|x| x.id == id) {
                    *x = a.clone();
                }
            } else {
                next.accounts.push(a.clone());
            }
            let previous = self.vault.get(&id).ok();
            if a.credential_storage == "vault" {
                self.vault.put(&id, Some(&p))?;
            }
            if let Err(e) = self.save(next) {
                if a.credential_storage == "vault" {
                    let _ = self.vault.put(&id, previous.as_deref().map(String::as_str));
                }
                return Err(e);
            }
            self.session_passwords.remove(&id);
            if a.credential_storage == "session" {
                self.session_passwords.insert(id, p);
            }
            return Ok(json!(self.data.accounts));
        }
        if old
            .as_ref()
            .is_some_and(|o| o.credential_storage == "vault")
        {
            return Err("Switching from Vault to Keychain is not supported; keep the vault or remove and re-add the account.".into());
        }
        let previous = if old
            .as_ref()
            .is_some_and(|o| o.credential_storage == "keychain")
        {
            let latest = self.account(&id)?;
            a.credential_aliases = credential_services(&latest);
            match read_credential(&latest) {
                Ok(value) => Some(value),
                Err(e) if e.code() == -25300 => None,
                Err(_) => {
                    return Err(
                        "Allow access to the existing Keychain credential before updating it."
                            .into(),
                    )
                }
            }
        } else {
            None
        };
        let service = previous
            .as_ref()
            .map(|(s, _)| s.clone())
            .unwrap_or_else(|| credential_service(&a));
        a.credential_active = Some(service.clone());
        if let Some(o) = &old {
            if !same_mailbox(&a, o) {
                Self::clear_cache(&mut next, &id);
            }
            if let Some(x) = next.accounts.iter_mut().find(|x| x.id == id) {
                *x = a.clone();
            }
        } else {
            next.accounts.push(a.clone());
        }
        write_credential(&service, &id, p.as_bytes(), previous.is_some())
            .map_err(|_| "Could not save password to macOS Keychain".to_string())?;
        if let Err(e) = self.save(next) {
            if let Some((_, prev)) = previous {
                let _ = set_generic_password(&service, &id, &prev);
            } else {
                let _ = delete_generic_password(&service, &id);
            }
            return Err(e);
        }
        if service != credential_service(&a) {
            if let Err(e) = self.migrate_credential(&a, &service, p.as_bytes()) {
                eprintln!("Keychain naming migration not completed: {}", e);
            }
        }
        self.session_passwords.insert(id, p);
        Ok(json!(self.data.accounts))
    }
    fn request(&mut self, op: &str, v: Value, smoke: bool) -> Res<Value> {
        if smoke && !matches!(op, "state" | "prefs") {
            return Err("Network disabled during smoke test".into());
        }
        if matches!(op, "saveAccount" | "removeAccount") {
            self.enforce_vault_lock();
        }
        match op {
            "state" => {
                return Ok(
                    json!({"accounts":self.data.accounts,"prefs":self.data.prefs,"summaries":sync::summaries(self)}),
                )
            }
            "syncSummary" => return Ok(sync::summaries(self)),
            "cachedFolders" => {
                let a = self.account(text(&v, "id"))?;
                return Ok(self
                    .data
                    .folder_lists
                    .get(&a.id)
                    .cloned()
                    .unwrap_or(Value::Null));
            }
            "conversationHeaders" => {
                let a = self.account(text(&v, "id"))?;
                let values = v["ids"].as_array().ok_or("Missing message identifiers")?;
                if values.len() > 512 {
                    return Err("Too many message identifiers".into());
                }
                let seeds = values
                    .iter()
                    .map(|value| {
                        value
                            .as_str()
                            .filter(|s| s.len() <= 1000)
                            .map(str::to_owned)
                            .ok_or_else(|| "Invalid message identifier".to_string())
                    })
                    .collect::<Res<Vec<_>>>()?;
                let candidates: Vec<&Value> = self
                    .data
                    .cache
                    .values()
                    .flat_map(|mailbox| mailbox["rows"].as_array().into_iter().flatten())
                    .filter(|r| r["accountId"].as_str() == Some(a.id.as_str()))
                    .collect();
                let mut rows = Vec::new();
                for i in headers::related_indices(&candidates, &seeds) {
                    let r = candidates[i];
                    let mut header = serde_json::Map::new();
                    for k in [
                        "accountId",
                        "folder",
                        "uid",
                        "uidValidity",
                        "from",
                        "address",
                        "subject",
                        "date",
                        "preview",
                        "unread",
                        "star",
                        "messageId",
                        "references",
                        "inReplyTo",
                        "headerVersion",
                    ] {
                        if let Some(value) = r.get(k) {
                            header.insert(k.to_owned(), value.clone());
                        }
                    }
                    rows.push(Value::Object(header));
                }
                return Ok(json!(rows));
            }
            "cache" => {
                let a = self.account(text(&v, "id"))?;
                let f = checked_folder(text(&v, "folder"))?;
                return Ok(self
                    .data
                    .cache
                    .get(&bucket(&a.id, f))
                    .cloned()
                    .unwrap_or(Value::Null));
            }
            _ => {}
        }
        let mut next = self.data.clone();
        match op {
            "prefs" => {
                if let Some(n) = v["cache_body_mib"].as_u64() {
                    if [16, 32, 64, 128, 256].contains(&n) {
                        next.prefs.cache_body_mib = n;
                    }
                }
                if let Some(b) = v["group_conversations"].as_bool() {
                    next.prefs.group_conversations = b;
                }
                if let Some(b) = v["auto_mark_read"].as_bool() {
                    next.prefs.auto_mark_read = b;
                }
                if let Some(n) = v["vault_timeout"].as_u64() {
                    if [0, 5, 15, 30, 60, 240].contains(&n) {
                        next.prefs.vault_timeout = n;
                    }
                }
                if let Some(b) = v["vault_screen_lock"].as_bool() {
                    next.prefs.vault_screen_lock = b;
                }
                for (key, target) in [
                    ("auto_sync", &mut next.prefs.auto_sync),
                    ("background_sync", &mut next.prefs.background_sync),
                    ("notifications", &mut next.prefs.notifications),
                    ("notification_sound", &mut next.prefs.notification_sound),
                    ("dock_badge", &mut next.prefs.dock_badge),
                    ("notification_preview", &mut next.prefs.notification_preview),
                    ("group_notifications", &mut next.prefs.group_notifications),
                ] {
                    if let Some(b) = v[key].as_bool() {
                        *target = b;
                    }
                }
                if let Some(n) = v["sync_minutes"].as_u64() {
                    if [1, 5, 10, 15, 30].contains(&n) {
                        next.prefs.sync_minutes = n;
                    }
                }
                if let Some(ids) = v["muted_accounts"].as_array() {
                    next.prefs.muted_accounts = ids
                        .iter()
                        .filter_map(Value::as_str)
                        .filter(|id| next.accounts.iter().any(|a| a.id == *id))
                        .map(str::to_owned)
                        .collect();
                }
                if let Some(b) = v["custom_shortcuts"].as_bool() {
                    next.prefs.custom_shortcuts = b;
                }
                if let Some(map) = v["shortcuts"].as_object() {
                    if map.len() > 64
                        || map
                            .iter()
                            .any(|(k, v)| k.len() > 64 || v.as_str().is_none_or(|s| s.len() > 64))
                    {
                        return Err("Invalid keyboard shortcuts".into());
                    }
                    next.prefs.shortcuts = map
                        .iter()
                        .map(|(k, v)| (k.clone(), v.as_str().unwrap().to_owned()))
                        .collect();
                }
                if let Some(b) = v["debug_logging"].as_bool() {
                    next.prefs.debug_logging = b;
                }
                if let Some(l) = v["log_level"].as_str() {
                    if matches!(l, "error" | "info" | "debug" | "trace") {
                        next.prefs.log_level = l.into();
                    }
                }
                if let Some(d) = v["log_days"].as_u64() {
                    if [1, 3, 7, 14, 30].contains(&d) {
                        next.prefs.log_days = d;
                    }
                }
                if let Some(b) = v["pane"].as_bool() {
                    next.prefs.pane = b;
                }
                if let Some(b) = v["sidebar"].as_bool() {
                    next.prefs.sidebar = b;
                }
                if let Some(b) = v["compact"].as_bool() {
                    next.prefs.compact = b;
                }
                if let Some(val) = v.get("list_width") {
                    next.prefs.list_width = val.as_u64().map(|x| x.clamp(120, 1200) as u32);
                }
                if let Some(position) = v["reader_position"].as_str() {
                    if matches!(position, "right" | "bottom") {
                        next.prefs.reader_position = position.into();
                    }
                }
                if let Some(val) = v.get("list_height") {
                    next.prefs.list_height = val.as_u64().map(|x| x.clamp(120, 1600) as u32);
                }
                // Ignore legacy sidebar width updates; the folder sidebar is fixed.
                next.prefs.sidebar_width = None;
                let theme = text(&v, "theme");
                if matches!(theme, "system" | "light" | "dark") {
                    next.prefs.theme = theme.into();
                }
                self.save(next)?;
                Ok(json!(self.data.prefs))
            }
            "signature" => {
                let a = next
                    .accounts
                    .iter_mut()
                    .find(|a| a.id == text(&v, "id"))
                    .ok_or("Account not found")?;
                let sig = text(&v, "signature");
                if sig.len() > 1_500_000 {
                    return Err("Signature exceeds size limit".into());
                }
                a.signature = sig.to_owned();
                a.signature_replies = v["replies"].as_bool().unwrap_or(false);
                a.signature_enabled = v["enabled"].as_bool().unwrap_or(true);
                self.save(next)?;
                Ok(json!(self.data.accounts))
            }
            "removeAccount" => {
                let a = self.account(text(&v, "id"))?;
                let clear = v["clearCredentials"].as_bool().unwrap_or(true);
                next.accounts.retain(|x| x.id != a.id);
                Self::clear_cache(&mut next, &a.id);
                // Stage local removal atomically, then delete the selected credential if requested.
                let vault_delete = clear && a.credential_storage == "vault" && self.vault.exists();
                if vault_delete && !self.vault.unlocked() {
                    return Err(
                        "Unlock the credential vault before removing stored credentials".into(),
                    );
                }
                let previous = if vault_delete {
                    self.vault.get(&a.id).ok()
                } else {
                    None
                };
                // A submission or mutation may already have reached the server.
                // Do not delete its recovery record while that operation is active.
                if self.network.mutation_active(&a.id) {
                    return Err(
                        "A mail change is still in progress; wait before removing this account"
                            .into(),
                    );
                }
                self.network.cancel_account(&a.id);
                let tx = self.db.transaction().map_err(err)?;
                storage::persist(&tx, &self.data, &next)?;
                tx.execute("DELETE FROM drafts WHERE account=?1", [&a.id])
                    .map_err(err)?;
                tx.execute("DELETE FROM deliveries WHERE account=?1", [&a.id])
                    .map_err(err)?;
                tx.execute("DELETE FROM credential_labels WHERE account=?1", [&a.id])
                    .map_err(err)?;
                if clear
                    && (a.credential_storage == "keychain"
                        || a.credential_active.is_some()
                        || !a.credential_aliases.is_empty())
                {
                    clear_credential(&a)?;
                }
                if vault_delete {
                    self.vault.put(&a.id, None)?;
                }
                if let Err(e) = tx.commit() {
                    if let Some(p) = previous {
                        let _ = self.vault.put(&a.id, Some(&p));
                    }
                    return Err(format!("Could not finish local account removal: {}. If the password was cleared, re-enter it or retry removal.",err(e)));
                }
                self.session_passwords.remove(&a.id);
                self.data = next;
                Ok(json!(self.data.accounts))
            }
            "folderVisibility" => {
                let a = self.account(text(&v, "id"))?;
                let path = checked_folder(text(&v, "path"))?;
                let allowed = next
                    .folder_lists
                    .get(&a.id)
                    .and_then(Value::as_array)
                    .is_some_and(|fs| {
                        fs.iter().any(|f| {
                            f["path"].as_str() == Some(path)
                                && !path.eq_ignore_ascii_case("INBOX")
                                && f["specialUse"].as_str() == Some("")
                        })
                    });
                if !allowed {
                    return Err("Only custom folders can be hidden.".into());
                }
                let hidden = next.prefs.hidden_folders.entry(a.id).or_default();
                hidden.retain(|x| x != path);
                if v["hidden"].as_bool() == Some(true) {
                    hidden.push(path.into());
                }
                self.save(next)?;
                Ok(json!(self.data.prefs.hidden_folders))
            }
            "ackNew" => {
                let a = self.account(text(&v, "id"))?;
                let f = checked_folder(text(&v, "folder"))?;
                if let Some(c) = next.cache.get_mut(&bucket(&a.id, f)) {
                    c["newUids"] = json!([]);
                    c["newCount"] = json!(0);
                }
                self.save(next)?;
                Ok(json!(true))
            }
            _ => Err("Unknown request".into()),
        }
    }
}
// SMTP acceptance must be durable before the first Sent-copy attempt. A later
// IMAP or cache error is not an SMTP failure and must never ask the user to resend.
fn submit_with_sent_copy(
    app: &tauri::AppHandle,
    a: &Account,
    p: &str,
    message: &Value,
) -> Res<Value> {
    let backend = app.state::<Backend>();
    let (email, accepted, id, raw) = mail::prepare_send(a, message)?;
    let endpoint = delivery::endpoint(a);
    {
        let mut store = backend.store.lock().map_err(err)?;
        store
            .check_mail_snapshot(a, p)
            .map_err(|e| format!("Not Sent: {e}"))?;
        if !same_endpoint(a, &store.account(&a.id)?) {
            return Err("Not Sent: Account Changed".into());
        }
        delivery::start(&store.db, &id, &a.id, &endpoint, &raw)
            .map_err(|e| format!("Not Sent: {e}"))?;
    }
    if let Err(e) = mail::submit(a, p, &email, &raw) {
        if let Ok(store) = backend.store.lock() {
            let state = if e.starts_with("Not Sent: ") {
                "failed"
            } else {
                "uncertain"
            };
            let _ = delivery::finish(&store.db, &id, state);
        }
        return Err(e);
    }
    let recorded = backend
        .store
        .lock()
        .is_ok_and(|store| delivery::finish(&store.db, &id, "accepted").is_ok());
    if recorded {
        queue_sent_copy(app, a, p, &id);
    }
    // Return SMTP acceptance without waiting for IMAP. The durable record is
    // the source of truth even if the worker is cancelled or the app quits.
    Ok(
        json!({"accepted":accepted,"rejected":[],"sentCopyPending":recorded,"deliveryRecorded":recorded}),
    )
}

fn queue_sent_copy(app: &tauri::AppHandle, a: &Account, p: &str, id: &str) {
    // Keep the existing registered operation alive across the thread handoff.
    // Starting a fresh session here could bypass an intervening vault lock.
    let Some(operation) = network::current() else {
        return;
    };
    let handle = app.clone();
    let a = a.clone();
    let password = Zeroizing::new(p.to_owned());
    let id = id.to_owned();
    let _ = app.emit("mail-delivery-changed", json!({"accountId":a.id}));
    // Dropping the join handle detaches the blocking task, not the operation.
    // The existing per-account/global operation limits remain in effect.
    drop(tauri::async_runtime::spawn_blocking(move || {
        let _scope = network::enter(Some(operation));
        // A failed preflight or copy leaves recovery intact; no SMTP replay.
        let _ = (|| -> Res<bool> {
            let backend = handle.state::<Backend>();
            let raw = {
                let mut store = backend.store.lock().map_err(err)?;
                store.check_mail_snapshot(&a, &password)?;
                let raw = delivery::accepted_copy(&store.db, &a.id, &delivery::endpoint(&a), &id)?;
                delivery::schedule_retry(&store.db, &a.id, &id)?;
                raw
            };
            sync::complete_sent_copy(&handle, &a, &password, &id, &raw)
        })();
        let _ = handle.emit("mail-delivery-changed", json!({"accountId":a.id}));
    }));
}

#[tauri::command]
async fn mail_request(app: tauri::AppHandle, op: String, data: Value) -> Res<Value> {
    let handle = app.clone();
    let event = op.clone();
    let start = std::time::Instant::now();
    let result=tauri::async_runtime::spawn_blocking(move||{
        let backend=app.state::<Backend>();
        if matches!(op.as_str(),"draftSave"|"draftList"|"draftGet"|"draftDelete"){
            // Serialize account removal with draft writes, and reject unknown accounts.
            // The isolated native smoke fixture uses synthetic account IDs.
            let store = backend.store.lock().map_err(err)?;
            if !backend.smoke { store.account(text(&data,"accountId"))?; }
            let mut drafts=backend.drafts.lock().map_err(|_|"Draft store unavailable".to_string())?;
            let result=drafts.request(&op,data);
            drop(drafts);
            drop(store);
            return result;
        }
        if op=="saveAccount"{if backend.smoke{return Err("Network disabled during smoke test".into());}let (a,old,p,_network)={let mut s=backend.store.lock().map_err(err)?;let (a,old,p)=s.prepare_account(data)?;let scope=s.network.begin(&a.id,a.credential_storage=="vault",true)?;(a,old,p,scope)};mail::verify(&a,&p)?;let mut s=backend.store.lock().map_err(err)?;let result=s.commit_account(a,old,p);drop(s);if result.is_ok(){sync::badge(&app);}return result;}
        if op=="sync"{let f=checked_folder(text(&data,"folder"))?;return sync::run(&app,text(&data,"id"),f);}
        if op == "deliverySummary" {
            let s = backend.store.lock().map_err(err)?;
            let a = s.account(text(&data,"id"))?;
            return delivery::summary(&s.db, &a.id);
        }
        if matches!(op.as_str(), "deliveryRecovery"|"retrySentCopy"|"dismissDelivery") {
            if backend.smoke { return Err("Unavailable during smoke test".into()); }
            let mid=text(&data,"deliveryId");
            if op!="deliveryRecovery" && (mid.is_empty()||mid.len()>256||control(mid)){return Err("Invalid delivery record".into());}
            let (a,p,raw,_network)={
                let mut store=backend.store.lock().map_err(err)?;
                let a=store.account(text(&data,"id"))?;
                if op=="deliveryRecovery"{return delivery::recovery_list(&store.db,&a.id,&delivery::endpoint(&a));}
                if op=="dismissDelivery"{
                    if text(&data,"confirm")!="DISCARD"{return Err("Confirm removal of the local recovery record".into());}
                    if store.network.mutation_active(&a.id){return Err("A mail change is still in progress; try again shortly".into());}
                    delivery::dismiss(&store.db,&a.id,mid)?;return Ok(json!(true));
                }
                let p=store.password(&a)?;
                let scope=store.network.begin(&a.id,a.credential_storage=="vault",true)?;
                let raw=delivery::accepted_copy(&store.db,&a.id,&delivery::endpoint(&a),mid)?;
                delivery::schedule_retry(&store.db,&a.id,mid)?;
                (a,p,raw,scope)
            };
            // APPEND only; this path cannot submit another SMTP message.
            sync::complete_sent_copy(&app,&a,&p,mid,&raw)?;
            return Ok(json!(true));
        }
        if op == "conversationSearch" {
            if backend.smoke { return Err("Network disabled during smoke test".into()); }
            let ids = data["ids"].as_array().ok_or("Missing message identifiers")?;
            if ids.len() > 8 { return Err("Too many message identifiers".into()); }
            let ids = ids.iter().map(|v| v.as_str().map(str::to_owned).ok_or_else(|| "Invalid message identifier".to_string())).collect::<Res<Vec<_>>>()?;
            let (a, p, _network) = {
                let mut store = backend.store.lock().map_err(err)?;
                let a = store.account(text(&data,"id"))?;
                let p = store.password(&a)?;
                let scope = store.network.begin(&a.id, a.credential_storage == "vault", false)?;
                (a,p,scope)
            };
            let result = mail::conversation_search(&a,&p,&ids)?;
            let mut store = backend.store.lock().map_err(err)?;
            store.check_mail_snapshot(&a, &p)?;
            return Ok(result);
        }
        if op == "starredPage" || op == "starredCache" {
            let account = text(&data, "id");
            if op == "starredCache" {
                let store = backend.store.lock().map_err(err)?;
                let a = store.account(account)?;
                let rows: Vec<_> = store.data.cache.values().flat_map(|v| v["rows"].as_array().into_iter().flatten()).filter(|r| r["accountId"].as_str() == Some(a.id.as_str()) && r["star"].as_bool() == Some(true)).cloned().collect();
                return Ok(json!(rows));
            }
            if backend.smoke { return Err("Network disabled during smoke test".into()); }
            let (a, p, _network) = { let mut s = backend.store.lock().map_err(err)?; let a = s.account(account)?; let p = s.password(&a)?; let scope=s.network.begin(&a.id,a.credential_storage=="vault",false)?; (a,p,scope) };
            let result = mail::starred_page(&a, &p, &data["cursors"], text(&data,"query"), data["unread"].as_bool().unwrap_or(false))?;
            let mut s = backend.store.lock().map_err(err)?;
            s.check_mail_snapshot(&a, &p)?;
            return Ok(result);
        }
        if op=="page"{if backend.smoke{return Err("Network disabled during smoke test".into());}let f=checked_folder(text(&data,"folder"))?;let (a,p,_network)={let mut s=backend.store.lock().map_err(err)?;let a=s.account(text(&data,"id"))?;let p=s.password(&a)?;let scope=s.network.begin(&a.id,a.credential_storage=="vault",false)?;(a,p,scope)};let before=data["before"].as_u64().and_then(|n|u32::try_from(n).ok()).unwrap_or(0);let result=mail::page(&a,&p,f,before,text(&data,"validity"),text(&data,"query"),text(&data,"filter"))?;let mut s=backend.store.lock().map_err(err)?;s.check_mail_snapshot(&a,&p)?;return Ok(result);}
        if op=="bulkAction"{if backend.smoke{return Err("Network disabled during smoke test".into());}let refs=data["messages"].as_array().ok_or("Missing Messages")?;if refs.is_empty()||refs.len()>2000{return Err("Select Between 1 and 2000 Messages".into());}let items=refs.iter().cloned().map(reference).collect::<Res<Vec<_>>>()?;let (a,p,_network)={let mut s=backend.store.lock().map_err(err)?;let a=s.account(&items[0].account_id)?;if items.iter().any(|m|m.account_id!=a.id){return Err("Select Messages From One Account".into());}let p=s.password(&a)?;let scope=s.network.begin(&a.id,a.credential_storage=="vault",true)?;(a,p,scope)};let action=text(&data,"action");let results=mail::bulk(&a,&p,&items,action,text(&data,"destination"))?;let mut failed=Vec::new();let mut next;let mut s=backend.store.lock().map_err(err)?;if s.check_mail_snapshot(&a,&p).is_err(){return Ok(json!({"failed":results.iter().enumerate().filter_map(|(i,r)|r.is_err().then_some(i)).collect::<Vec<_>>(),"cacheSaved":false}));}next=s.data.clone();for (i,r) in results.into_iter().enumerate(){match r{Ok(dest)=>{let patch=if matches!(action,"star"|"unstar"){json!({"star":action=="star"})}else{json!({"unread":action=="unread"})};Store::patch_row(&mut next,&refs[i],patch,matches!(action,"trash"|"archive"|"junk"|"move"));if let Some(dest)=dest{if let Some(c)=next.cache.get_mut(&bucket(&a.id,&dest)){c["syncedAt"]=Value::Null;}}},Err(_)=>failed.push(i)}}let cache_saved=s.save(next).is_ok();drop(s);sync::badge(&app);return Ok(json!({"failed":failed,"cacheSaved":cache_saved}));}
        if matches!(op.as_str(),"createFolder"|"renameFolder"|"deleteFolder"){
            if backend.smoke{return Err("Network disabled during smoke test".into());}
            let path=text(&data,"path");if op!="createFolder"{checked_folder(path)?;}
            let (a,p,_network)={let mut store=backend.store.lock().map_err(err)?;let a=store.account(text(&data,"id"))?;let p=store.password(&a)?;let scope=store.network.begin(&a.id,a.credential_storage=="vault",true)?;(a,p,scope)};
            let (list,new_path)=mail::manage_folder(&a,&p,&op,path,text(&data,"name"))?;
            let mut store=backend.store.lock().map_err(err)?;store.check_mail_snapshot(&a,&p).map_err(|_|"Folder change may have completed; refresh before retrying".to_string())?;
            let mut next=store.data.clone();next.folder_lists.insert(a.id.clone(),json!(list));
            if op!="createFolder"{next.cache.remove(&bucket(&a.id,path));let hidden=next.prefs.hidden_folders.entry(a.id.clone()).or_default();let was_hidden=hidden.iter().any(|x|x==path);hidden.retain(|x|x!=path);if was_hidden{if let Some(ref n)=new_path{hidden.push(n.clone());}}}
            store.save(next)?;return Ok(json!({"folders":list,"path":new_path,"hiddenFolders":store.data.prefs.hidden_folders}));
        }
        if op=="folders"{if backend.smoke{return Err("Network disabled during smoke test".into());}let (a,p,_network)={let mut store=backend.store.lock().map_err(err)?;let a=store.account(text(&data,"id"))?;let p=store.password(&a)?;let scope=store.network.begin(&a.id,a.credential_storage=="vault",false)?;(a,p,scope)};let list=json!(mail::folders(&a,&p)?);let mut store=backend.store.lock().map_err(err)?;store.check_mail_snapshot(&a,&p)?;let mut next=store.data.clone();next.folder_lists.insert(a.id,list.clone());store.save(next)?;return Ok(list);}
        // Take a credential snapshot under the lock, then release it before blocking on IMAP/SMTP.
        if matches!(op.as_str(),"read"|"action"|"attachment"|"forwardAttachments"|"send") {
            if backend.smoke{return Err("Network disabled during smoke test".into());}
            let (a,p,m,_network)={let mut store=backend.store.lock().map_err(err)?;let m=if op=="send"{None}else{Some(reference(if op=="read"{data.clone()}else{data["message"].clone()})?)};let a=store.account(if let Some(ref m)=m{&m.account_id}else{text(&data,"id")})?;let p=store.password(&a).map_err(|e|if op=="send"{format!("Not Sent: {e}")}else{e})?;let scope=store.network.begin(&a.id,a.credential_storage=="vault",matches!(op.as_str(),"send"|"action")).map_err(|e|if op=="send"{format!("Not Sent: {e}")}else{e})?;(a,p,m,scope)};
            if op=="send"{return submit_with_sent_copy(&app,&a,&p,&data["message"]);}
            let m=m.unwrap();
            if op == "forwardAttachments" {
                let result = mail::forward_attachments(&a, &p, &m)?;
                let mut store = backend.store.lock().map_err(err)?;
                store.check_mail_snapshot(&a, &p)?;
                return Ok(result);
            }
            if op=="attachment"{let index=data["index"].as_u64().ok_or("Invalid attachment")? as usize;let (name,mime,bytes)=mail::attachment(&a,&p,&m,index)?;let mut store=backend.store.lock().map_err(err)?;store.check_mail_snapshot(&a,&p)?;use base64::Engine;return Ok(json!({"name":name,"mime":mime,"data":base64::engine::general_purpose::STANDARD.encode(bytes)}));}
            let (patch,moved,remove)=if op=="read"{({let mut v=mail::read(&a,&p,&m)?;v["bodyCachedAt"]=json!(sync::now());v},None,false)}else{let action=text(&data,"action");let moved=mail::action(&a,&p,&m,action,text(&data,"destination"))?;let patch=if matches!(action,"star"|"unstar"){json!({"star":action=="star"})}else{json!({"unread":action=="unread"})};(patch,moved,matches!(action,"archive"|"trash"|"junk"|"move"|"permanentDelete"))};
            let mut store=backend.store.lock().map_err(err)?;
            if let Err(e)=store.check_mail_snapshot(&a,&p){if op=="action"{return Ok(json!({"cacheSaved":false}));}return Err(e);}
            let mut next=store.data.clone();Store::patch_row(&mut next,if op=="read"{&data}else{&data["message"]},patch.clone(),remove);if let Some(dest)=moved{if let Some(c)=next.cache.get_mut(&bucket(&a.id,&dest)){c["syncedAt"]=Value::Null;}}let cache_saved=store.save(next).is_ok();drop(store);if op=="action"{sync::badge(&app);return Ok(json!({"cacheSaved":cache_saved}));}return Ok(patch);
        }
        let mut store=if matches!(op.as_str(),"saveAccount"|"removeAccount") {backend.store.try_lock().map_err(|_|"Mailane is busy with another mail operation. Try again when it finishes.".to_string())?}else{backend.store.lock().map_err(|_|"Local store unavailable".to_string())?};
        let result=store.request(&op,data,backend.smoke);if op=="prefs"&&result.is_ok(){backend.diagnostics.configure(&store.data.prefs);}drop(store);
        if result.is_ok()&&!backend.smoke&&matches!(op.as_str(),"prefs"|"action"|"removeAccount"|"saveAccount"){sync::badge(&app);}
        result
    }).await.map_err(err).and_then(|r|r);
    let diagnostics = handle.state::<Backend>().diagnostics.clone();
    let outcome = result.as_ref().map(|_| ()).map_err(|e| e.clone());
    let elapsed = start.elapsed().as_millis();
    // Disk I/O stays on the blocking pool; recording failure must not change mail delivery results.
    let _ = tauri::async_runtime::spawn_blocking(move || {
        diagnostics.record(
            &event,
            outcome.as_ref().map(|_| ()).map_err(String::as_str),
            elapsed,
        );
    })
    .await;
    result
}
fn vault_status(s: &Store) -> Value {
    let code = vault::native::availability();
    json!({"exists":s.vault.exists(),"unlocked":s.vault.unlocked(),"touchEnabled":s.vault.touch_enabled(),"touchAvailable":code==0,"touchReason":if code==0{None}else{Some(vault::native::reason(code))},"warning":s.vault.warning,"orphanCount":s.vault.orphan_count(&s.data.accounts.iter().filter(|a|a.credential_storage=="vault").map(|a|a.id.clone()).collect::<Vec<_>>()),"accounts":s.data.accounts})
}
fn start_vault_monitor(app: tauri::AppHandle) {
    std::thread::spawn(move || {
        let mut last = false;
        loop {
            let backend = app.state::<Backend>();
            if let Ok(mut s) = backend.store.try_lock() {
                s.enforce_vault_lock();
                let unlocked = s.vault.unlocked();
                if last && !unlocked {
                    let _ = app.emit(
                        "mail-vault-changed",
                        json!({"unlocked":false,"automatic":true}),
                    );
                }
                last = unlocked;
            }
            std::thread::sleep(Duration::from_secs(1));
        }
    });
}
#[tauri::command]
async fn vault_request(app: tauri::AppHandle, op: String, mut data: Value) -> Res<Value> {
    use tauri_plugin_dialog::DialogExt;
    let handle = app.clone();
    let event = op.clone();
    let started = std::time::Instant::now();
    let result=tauri::async_runtime::spawn_blocking(move||{
 let backend=app.state::<Backend>();if backend.smoke&&matches!(op.as_str(),"enableTouch"|"unlockTouch"|"disableTouch"|"import"|"export"|"migrate"|"cleanup"){return Err("Unavailable during smoke test".into());}
 // Remove password fields from the generic request as soon as possible.
 let take=|data:&mut Value,k:&str|->Zeroizing<String>{Zeroizing::new(match data.get_mut(k).map(std::mem::take){Some(Value::String(s))=>s,_=>String::new()})};
 let password=take(&mut data,"password");let new_password=take(&mut data,"newPassword");
 let chosen=if op=="export"{app.dialog().file().set_file_name("Mailane-Credentials.vault").blocking_save_file()}else if op=="import"{app.dialog().file().add_filter("Mailane Vault",&["vault"]).blocking_pick_file()}else{None};
 if matches!(op.as_str(),"export"|"import")&&chosen.is_none(){return Ok(json!({"cancelled":true}));}
 if op=="sessionStatus"{let s=backend.store.lock().map_err(err)?;let a=s.account(text(&data,"id"))?;return Ok(json!({"ready":a.credential_storage=="session"&&s.session_passwords.contains_key(&a.id)}));}
 if op=="sessionUnlock"{
  if backend.smoke{return Err("Network disabled during smoke test".into());}
  let (a,_network)={let mut s=backend.store.lock().map_err(err)?;let a=s.account(text(&data,"id"))?;let scope=s.network.begin(&a.id,false,true)?;(a,scope)};
  if a.credential_storage!="session"||password.is_empty()||password.len()>4096||control(&password){return Err("Invalid session credential".into());}
  mail::verify(&a,&password)?;
  let mut s=backend.store.lock().map_err(err)?;network::check()?;let latest=s.account(&a.id)?;if latest.credential_storage!="session"||!same_endpoint(&a,&latest){return Err("Account Changed; Try Again".into());}s.network.cancel_account(&a.id);s.session_passwords.insert(a.id,password);return Ok(json!({"ready":true}));
 }
 if op=="cleanup"{
  let (a,credential,_network)={let mut s=backend.store.lock().map_err(err)?;s.enforce_vault_lock();let a=s.account(text(&data,"id"))?;if a.credential_storage!="vault"{return Err("Account does not use the vault".into());}let p=s.vault.get(&a.id)?;let scope=s.network.begin(&a.id,true,true)?;(a,p,scope)};
  mail::verify(&a,&credential)?;
  let mut s=backend.store.lock().map_err(err)?;s.enforce_vault_lock();network::check()?;let latest=s.account(&a.id)?;if latest.credential_storage!="vault"||!same_endpoint(&a,&latest)||latest.credential_active!=a.credential_active||latest.credential_aliases!=a.credential_aliases||s.vault.get(&a.id)?.as_str()!=credential.as_str(){return Err("Account Changed or Vault Locked; Try Again".into());}
  clear_credential(&latest)?;let mut next=s.data.clone();let account=next.accounts.iter_mut().find(|x|x.id==a.id).ok_or("Account not found")?;account.credential_aliases.clear();account.credential_active=None;s.save(next)?;return Ok(vault_status(&s));
 }
 if op=="migrate"{let (a,_network)={let mut s=backend.store.lock().map_err(err)?;s.enforce_vault_lock();let a=s.account(text(&data,"id"))?;if a.credential_storage!="keychain"||!s.vault.unlocked(){return Err("Unlock the vault and select a Keychain account".into());}let scope=s.network.begin(&a.id,true,true)?;(a,scope)};let p=if password.is_empty(){let (_,p)=read_credential(&a).map_err(|_|"Keychain access declined; enter the mail password instead".to_string())?;Zeroizing::new(String::from_utf8(p.to_vec()).map_err(|_|"Invalid credential".to_string())?)}else{password.clone()};mail::verify(&a,&p)?;let mut s=backend.store.lock().map_err(err)?;s.enforce_vault_lock();network::check()?;if s.account(&a.id)?!=a||!s.vault.unlocked(){return Err("Account Changed or Vault Locked; Try Again".into());}let previous=s.vault.get(&a.id).ok();s.vault.put(&a.id,Some(&p))?;let mut next=s.data.clone();let account=next.accounts.iter_mut().find(|x|x.id==a.id).ok_or("Account not found")?;account.credential_storage="vault".into();account.credential_aliases=credential_services(&a);if let Err(e)=s.save(next){let _=s.vault.put(&a.id,previous.as_deref().map(String::as_str));return Err(e);}s.network.cancel_account(&a.id);s.session_passwords.remove(&a.id);let value=vault_status(&s);drop(s);let _=app.emit("mail-vault-changed",json!({"unlocked":value["unlocked"]}));return Ok(value);}
 if op=="unlockTouch" {
  static TOUCH_UNLOCK: std::sync::Mutex<()> = std::sync::Mutex::new(());
  let _guard=TOUCH_UNLOCK.try_lock().map_err(|_|"Touch ID authentication already in progress")?;
  let pending={let mut s=backend.store.lock().map_err(err)?;s.enforce_vault_lock();s.vault.begin_touch_unlock()?};
  let verified=pending.authenticate()?;
  let mut s=backend.store.lock().map_err(err)?;
  s.enforce_vault_lock();s.vault.commit_touch_unlock(verified)?;s.network.cancel_vault();
  let value=vault_status(&s);drop(s);let _=app.emit("mail-vault-changed",json!({"unlocked":value["unlocked"]}));return Ok(value);
 }
 let mut s=backend.store.lock().map_err(err)?;
 s.enforce_vault_lock();
 if matches!(op.as_str(),"create"|"unlock"|"lock"|"changePassword"|"enableTouch"|"disableTouch"|"import"|"reset"){s.network.cancel_vault();}
 match op.as_str(){
 "status"=>{},"create"=>s.vault.create(&password)?,"unlock"=>s.vault.unlock(&password)?,"lock"=>s.vault.lock(),"enableTouch"=>s.vault.enable_touch(&password)?,"disableTouch"=>s.vault.disable_touch(&password)?,"changePassword"=>s.vault.change_password(&password,&new_password)?,
 "export"=>{let identities=s.data.accounts.iter().filter(|a|a.credential_storage=="vault").map(|a|(a.id.clone(),delivery::endpoint(a))).collect::<Vec<_>>();s.vault.export_portable(&chosen.unwrap().into_path().map_err(err)?,&identities)?;},
 "import"=>{let identities=s.data.accounts.iter().filter(|a|a.credential_storage=="vault").map(|a|(a.id.clone(),delivery::endpoint(a))).collect::<Vec<_>>();s.vault.restore_portable(&chosen.unwrap().into_path().map_err(err)?,&password,&identities)?;},
 "purgeOrphans"=>{if text(&data,"confirm")!="PURGE"{return Err("Type PURGE to confirm".into());}let ids=s.data.accounts.iter().filter(|a|a.credential_storage=="vault").map(|a|a.id.clone()).collect::<Vec<_>>();s.vault.purge_orphans(&ids)?;},
 "reset"=>{if text(&data,"confirm")!="RESET"{return Err("Type RESET to confirm".into());}s.vault.reset()?;},


 _=>return Err("Unknown vault operation".into())}
 s.enforce_vault_lock();let value=vault_status(&s);drop(s);if op!="status"{let _=app.emit("mail-vault-changed",json!({"unlocked":value["unlocked"]}));}Ok(value)
 }).await.map_err(err).and_then(|r|r);
    if !matches!(event.as_str(), "status" | "sessionStatus") {
        let diagnostics = handle.state::<Backend>().diagnostics.clone();
        let outcome = result.as_ref().map(|_| ()).map_err(|e| {
            if matches!(
                event.as_str(),
                "enableTouch" | "unlockTouch" | "disableTouch"
            ) && e.contains("-34018")
            {
                "touch_id_missing_entitlement"
            } else {
                "credential vault operation failed"
            }
        });
        let elapsed = started.elapsed().as_millis();
        let _ = tauri::async_runtime::spawn_blocking(move || {
            diagnostics.record("vault", outcome, elapsed);
        })
        .await;
    }
    result
}
#[tauri::command]
async fn diagnostics_request(app: tauri::AppHandle, op: String, event: String) -> Res<Value> {
    use tauri_plugin_dialog::DialogExt;
    tauri::async_runtime::spawn_blocking(move || {
        let backend = app.state::<Backend>();
        let d = &backend.diagnostics;
        match op.as_str() {
            "record" => {
                if matches!(event.as_str(), "editor_error" | "frontend_error") {
                    d.record(&event, Err("frontend failure"), 0);
                }
                Ok(json!(true))
            }
            "read" => Ok(json!(d.read()?)),
            "stats" => d.stats(),
            "page" => {
                let cursor: Value = if event.is_empty() {
                    Value::Null
                } else {
                    serde_json::from_str(&event).map_err(|_| "Invalid diagnostic cursor")?
                };
                d.read_page(&cursor)
            }
            "clear" => {
                d.clear()?;
                Ok(json!(true))
            }
            "open" => {
                if backend.smoke {
                    return Err("Disabled in smoke test".into());
                }
                d.open_folder()?;
                Ok(json!(true))
            }
            "export" => {
                if backend.smoke {
                    return Err("Disabled in smoke test".into());
                }
                let Some(path) = app
                    .dialog()
                    .file()
                    .set_file_name("Mailane-Debug-Report.zip")
                    .blocking_save_file()
                else {
                    return Ok(json!(false));
                };
                d.export(&path.into_path().map_err(err)?)?;
                Ok(json!(true))
            }
            _ => Err("Unknown Diagnostic Operation".into()),
        }
    })
    .await
    .map_err(err)?
}
fn misleading_text(c: char) -> bool {
    c.is_control() || matches!(c, '\u{202a}'..='\u{202e}' | '\u{2066}'..='\u{2069}')
}
fn checked_mail_link(raw: &str) -> Res<String> {
    if raw.len() > 4096 || raw.chars().any(|c| misleading_text(c) || c == ' ') {
        return Err("Invalid link".into());
    }
    let lower = raw.to_ascii_lowercase();
    if !lower.starts_with("https://")
        && !lower.starts_with("http://")
        && !lower.starts_with("mailto:")
    {
        return Err("Unsupported link".into());
    }
    let url = tauri::Url::parse(raw).map_err(|_| "Invalid link".to_string())?;
    match url.scheme() {
        "http" | "https"
            if url.host_str().is_some()
                && url.username().is_empty()
                && url.password().is_none() => {}
        "mailto" if !url.path().is_empty() => {}
        _ => return Err("Unsupported link".into()),
    }
    Ok(url.to_string())
}
fn safe_attachment_name(name: &str) -> String {
    let mut safe = String::new();
    for c in name.rsplit(['/', '\\']).next().unwrap_or("").chars() {
        if misleading_text(c) || c == ':' {
            continue;
        }
        if safe.len() + c.len_utf8() > 180 {
            break;
        }
        safe.push(c);
    }
    let safe = safe.trim();
    if safe.is_empty() || safe == "." || safe == ".." {
        "Attachment".into()
    } else {
        safe.into()
    }
}
#[tauri::command]
async fn open_mail_link(app: tauri::AppHandle, url: String) -> Res<()> {
    if app.state::<Backend>().smoke {
        return Err("Links disabled during smoke tests".into());
    }
    let url = checked_mail_link(&url)?;
    tauri::async_runtime::spawn_blocking(move || {
        let status = std::process::Command::new("/usr/bin/open")
            .arg(&url)
            .status()
            .map_err(err)?;
        if status.success() {
            Ok(())
        } else {
            Err("Could not open link".into())
        }
    })
    .await
    .map_err(err)?
}
#[tauri::command]
async fn save_attachment(app: tauri::AppHandle, name: String, data: String) -> Res<bool> {
    use base64::Engine;
    use tauri_plugin_dialog::DialogExt;
    tauri::async_runtime::spawn_blocking(move || {
        if app.state::<Backend>().smoke {
            return Err("File writes disabled during smoke test".into());
        }
        if data.len() > 24_000_000 {
            return Err("Attachment exceeds size limit".into());
        }
        let bytes = base64::engine::general_purpose::STANDARD
            .decode(data)
            .map_err(err)?;
        if bytes.len() > 16 * 1024 * 1024 {
            return Err("Attachment exceeds 16 MiB limit".into());
        }
        let safe = safe_attachment_name(&name);
        let Some(path) = app
            .dialog()
            .file()
            .set_file_name(&safe)
            .blocking_save_file()
        else {
            return Ok(false);
        };
        let path = path.into_path().map_err(err)?;
        std::fs::write(path, bytes).map_err(err)?;
        Ok(true)
    })
    .await
    .map_err(err)?
}
// Only the file explicitly chosen in the native open panel can be read.
fn raster_kind(bytes: &[u8]) -> Option<&'static str> {
    if bytes.starts_with(b"\x89PNG\r\n\x1a\n") {
        Some("image/png")
    } else if bytes.starts_with(b"\xff\xd8\xff") {
        Some("image/jpeg")
    } else if bytes.starts_with(b"GIF87a") || bytes.starts_with(b"GIF89a") {
        Some("image/gif")
    } else if bytes.starts_with(b"RIFF") && bytes.get(8..12) == Some(b"WEBP".as_slice()) {
        Some("image/webp")
    } else {
        None
    }
}
#[tauri::command]
async fn fetch_remote_image(app: tauri::AppHandle, url: String) -> Res<Value> {
    tauri::async_runtime::spawn_blocking(move || {
        if app.state::<Backend>().smoke {
            return Err("External images disabled during smoke test".into());
        }
        remote_image::fetch(&url)
    })
    .await
    .map_err(err)?
}
#[tauri::command]
async fn pick_inline_image(app: tauri::AppHandle) -> Res<Option<Value>> {
    use base64::Engine;
    use std::io::Read;
    use tauri_plugin_dialog::DialogExt;
    tauri::async_runtime::spawn_blocking(move||{
        if app.state::<Backend>().smoke{return Ok(None);}
        let Some(path)=app.dialog().file().add_filter("Pictures", &["png","jpg","jpeg","gif","webp"]).blocking_pick_file() else{return Ok(None);};
        let path=path.into_path().map_err(err)?;
        if !std::fs::metadata(&path).map_err(err)?.is_file(){return Err("Choose a regular image file".into());}
        let file=std::fs::File::open(&path).map_err(err)?;
        let mut bytes=Vec::new();file.take(750_001).read_to_end(&mut bytes).map_err(err)?;
        if bytes.len()>750_000{return Err("Choose an inline picture under 750 KB".into());}
        let mime=raster_kind(&bytes).ok_or_else(||"Choose a PNG, JPEG, GIF or WebP picture".to_string())?;
        Ok(Some(json!({"name":path.file_name().and_then(|n|n.to_str()).unwrap_or("Inline image"),"mime":mime,"data":base64::engine::general_purpose::STANDARD.encode(&bytes)})))
    }).await.map_err(err)?
}
#[tauri::command]
fn smoke_mode(state: tauri::State<'_, Backend>) -> bool {
    state.smoke
}
#[tauri::command]
fn smoke_finish(app: tauri::AppHandle, state: tauri::State<'_, Backend>, error: Option<String>) {
    if state.smoke {
        if let Some(e) = error {
            eprintln!("Smoke test failed: {e}");
            app.exit(1);
        } else {
            println!("Mailane native smoke test passed");
            app.exit(0);
        }
    }
}
fn main() {
    let smoke = std::env::args().any(|a| a == "--smoke-test");
    if smoke {
        std::thread::spawn(|| {
            std::thread::sleep(Duration::from_secs(45));
            eprintln!("Smoke test timed out");
            std::process::exit(1);
        });
    }
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_notification::init())
        .setup(move |app| {
            let dir = if smoke {
                std::env::temp_dir().join(format!("mailane-smoke-{}", uuid::Uuid::new_v4()))
            } else {
                app.path().app_data_dir()?.join("v2")
            };
            let ephemeral_key = if smoke {
                Some(database::random_key().map_err(std::io::Error::other)?)
            } else {
                None
            };
            let (mut store, drafts) =
                Store::open(dir.clone(), ephemeral_key.as_ref()).map_err(std::io::Error::other)?;
            let diagnostics = Arc::new(diagnostics::Diagnostics::new(
                dir.join("logs"),
                &store.data.prefs,
            ));
            store.diagnostics = Some(diagnostics.clone());
            diagnostics.record("startup", Ok(()), 0);
            if !smoke {
                vault::native::observe();
            }
            app.manage(Backend {
                diagnostics,
                store: Mutex::new(store),
                drafts: Mutex::new(drafts),
                smoke,
                sync_active: Mutex::new(HashSet::new()),
            });
            if !smoke {
                if let Some(window) = app.get_webview_window("main") {
                    let geometry = window_size::WindowSize::load(dir.join("window-size.json"));
                    geometry.restore(&window);
                    app.manage(Mutex::new(geometry));
                }
                let handle = app.handle().clone();
                let click_handle = handle.clone();
                app.notification()
                    .on_action(move |action| {
                        if action.action_id() != "tap" {
                            return;
                        }
                        if let Some(w) = click_handle.get_webview_window("main") {
                            let _ = w.show();
                            let _ = w.unminimize();
                            let _ = w.set_focus();
                        }
                        if let Some(n) = action.notification() {
                            let _ = click_handle.emit("mail-notification-open", n.extra());
                        }
                    })
                    .map_err(std::io::Error::other)?;
                sync::badge(&handle);
                sync::start(handle.clone());
                start_vault_monitor(handle);
            }
            Ok(())
        })
        .on_window_event(|window, event| {
            if window.label() != "main" {
                return;
            }
            let force = matches!(event, tauri::WindowEvent::CloseRequested { .. });
            if force || matches!(event, tauri::WindowEvent::Resized(_)) {
                window_size::remember(window.app_handle(), force);
            }
        })
        .invoke_handler(tauri::generate_handler![
            vault_request,
            diagnostics_request,
            mail_request,
            save_attachment,
            open_mail_link,
            pick_inline_image,
            fetch_remote_image,
            smoke_mode,
            smoke_finish
        ])
        .build(tauri::generate_context!())
        .expect("Could not start Mailane")
        .run(|app, event| {
            if matches!(event, tauri::RunEvent::ExitRequested { .. }) {
                window_size::remember(app, true);
                let backend = app.state::<Backend>();
                if let Ok(store) = backend.store.try_lock() {
                    store.network.cancel_all();
                };
            }
        });
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn inline_raster_type_is_validated() {
        assert_eq!(raster_kind(b"\x89PNG\r\n\x1a\n"), Some("image/png"));
        assert_eq!(raster_kind(b"RIFF0000WEBP"), Some("image/webp"));
        assert_eq!(raster_kind(b"<svg onload=alert(1)>"), None);
    }
    #[test]
    fn link_and_attachment_names_are_validated() {
        assert_eq!(
            checked_mail_link("https://example.com/a").unwrap(),
            "https://example.com/a"
        );
        assert!(checked_mail_link("mailto:person@example.com").is_ok());
        for bad in [
            "file:///tmp/x",
            "https://person:pass@example.com/",
            "https://example.com/\n",
            "https://example.com/\u{202e}exe",
            "mailto:",
        ] {
            assert!(checked_mail_link(bad).is_err(), "{bad:?}");
        }
        assert_eq!(safe_attachment_name("../../report.pdf"), "report.pdf");
        assert_eq!(safe_attachment_name(".."), "Attachment");
        assert_eq!(safe_attachment_name("file\u{202e}txt.exe"), "filetxt.exe");
        assert!(safe_attachment_name(&"ش".repeat(200)).len() <= 180);
    }
    fn input() -> Value {
        json!({"email":"me@example.com","label":"Work","imapHost":"imap.example.com","imapPort":"993","smtpHost":"smtp.example.com","smtpPort":"587","smtpSecure":false})
    }
    #[test]
    fn account_defaults() {
        let a = validate_account(&input(), "id".into()).unwrap();
        assert_eq!(a.label, "Work");
        assert_eq!(a.username, "me@example.com");
        assert_eq!(a.imap_port, 993);
    }
    #[test]
    fn bad_port() {
        let mut v = input();
        v["imapPort"] = json!(65536);
        assert!(validate_account(&v, "id".into()).is_err());
    }
    #[test]
    fn microsoft_oauth() {
        let mut v = input();
        v["email"] = json!("me@outlook.com");
        assert!(validate_account(&v, "id".into()).is_err());
    }
    #[test]
    fn uid_validation() {
        assert!(
            reference(json!({"accountId":"id","folder":"INBOX","uid":0,"uidValidity":"1"}))
                .is_err()
        );
    }
    #[test]
    fn credential_names_preserve_uuid_and_legacy_cleanup() {
        let mut a = validate_account(&input(), "same-uuid".into()).unwrap();
        a.label = "Work".into();
        assert_eq!(credential_service(&a), "Mailane - Mail Credentials: Work");
        assert_eq!(credential_services(&a)[0], SERVICE);
        a.credential_active = Some(credential_service(&a));
        a.credential_aliases = credential_services(&a);
        a.label = "Personal".into();
        let names = credential_services(&a);
        assert_eq!(names[0], "Mailane - Mail Credentials: Work");
        assert!(names.contains(&"Mailane - Mail Credentials: Personal".into()));
        assert!(names.contains(&SERVICE.into()));
        assert_eq!(a.id, "same-uuid");
    }
    #[test]
    fn credentials_not_in_state() {
        let a = validate_account(&input(), "id".into()).unwrap();
        assert!(!serde_json::to_string(&a).unwrap().contains("password"));
    }
    #[test]
    fn existing_preferences_default_sidebar() {
        let p: Prefs =
            serde_json::from_value(json!({"ai":false,"pane":true,"theme":"system"})).unwrap();
        assert!(p.sidebar);
        assert!(!p.group_conversations);
    }
    #[test]
    fn account_removal_preserves_other_accounts_without_touching_keychain() {
        let dir = std::env::temp_dir().join(uuid::Uuid::new_v4().to_string());
        let key = database::random_key().unwrap();
        {
            let (mut s, _drafts) = Store::open(dir.clone(), Some(&key)).unwrap();
            let mut data = Data::default();
            for id in ["a", "b"] {
                data.accounts
                    .push(validate_account(&input(), id.into()).unwrap());
                data.cache.insert(bucket(id, "INBOX"), json!({"rows":[]}));
                s.session_passwords
                    .insert(id.into(), Zeroizing::new("test-only".into()));
                s.mark_label(id);
            }
            s.save(data).unwrap();
            let result = s
                .request(
                    "removeAccount",
                    json!({"id":"a","clearCredentials":false}),
                    false,
                )
                .unwrap();
            assert_eq!(result.as_array().unwrap().len(), 1);
            assert_eq!(result[0]["id"], "b");
            assert!(!s.session_passwords.contains_key("a"));
            assert!(s.session_passwords.contains_key("b"));
            assert!(!s.data.cache.contains_key(&bucket("a", "INBOX")));
            assert!(s.data.cache.contains_key(&bucket("b", "INBOX")));
            assert_eq!(
                s.db.query_row(
                    "SELECT COUNT(*) FROM credential_labels WHERE account='a'",
                    [],
                    |r| r.get::<_, i64>(0)
                )
                .unwrap(),
                0
            );
        }
        std::fs::remove_dir_all(dir).unwrap();
    }
    #[test]
    fn vault_account_never_falls_back_to_keychain_or_session_cache() {
        let dir = std::env::temp_dir().join(uuid::Uuid::new_v4().to_string());
        let key = database::random_key().unwrap();
        {
            let (mut s, _drafts) = Store::open(dir.clone(), Some(&key)).unwrap();
            let mut a = validate_account(&input(), "vault-account".into()).unwrap();
            a.credential_storage = "vault".into();
            s.session_passwords
                .insert(a.id.clone(), Zeroizing::new("legacy-cache".into()));
            assert!(s.password(&a).is_err());
            s.vault.create("test vault master password").unwrap();
            s.vault.put(&a.id, Some("vault-secret")).unwrap();
            assert_eq!(&*s.password(&a).unwrap(), "vault-secret");
            s.vault.lock();
            assert!(s.password(&a).is_err());
        }
        std::fs::remove_dir_all(dir).unwrap();
    }
    #[test]
    fn legacy_reader_position_defaults_to_right() {
        let mut prefs = serde_json::to_value(Prefs::default()).unwrap();
        let obj = prefs.as_object_mut().unwrap();
        obj.remove("reader_position");
        obj.remove("list_height");
        let restored: Prefs = serde_json::from_value(prefs).unwrap();
        assert_eq!(restored.reader_position, "right");
        assert_eq!(restored.list_height, None);
    }
    #[test]
    fn encrypted_production_stores_preserve_messages_drafts_and_delivery() {
        let dir = std::env::temp_dir().join(uuid::Uuid::new_v4().to_string());
        let key = database::random_key().unwrap();
        let marker = "PRIVATE_SYNTHETIC_PRODUCTION_MAILANE";
        let draft_id = uuid::Uuid::new_v4().to_string();
        let cache_id = bucket("a", "INBOX");
        {
            let (mut store, mut drafts) = Store::open(dir.clone(), Some(&key)).unwrap();
            let mut next = store.data.clone();
            next.accounts
                .push(validate_account(&input(), "a".into()).unwrap());
            next.cache.insert(cache_id.clone(), json!({"rows":[{"accountId":"a","folder":"INBOX","uidValidity":"1","uid":1,"subject":marker}]}));
            store.save(next).unwrap();
            drafts.request("draftSave", json!({"draftId":draft_id,"accountId":"a","mode":"new","subject":marker,"html":marker,"files":[]})).unwrap();
            delivery::start(&store.db, "sent", "a", "endpoint", marker.as_bytes()).unwrap();
            delivery::finish(&store.db, "sent", "accepted").unwrap();
        }
        {
            let (store, mut drafts) = Store::open(dir.clone(), Some(&key)).unwrap();
            assert_eq!(store.data.cache[&cache_id]["rows"][0]["subject"], marker);
            let draft = drafts
                .request("draftGet", json!({"draftId":draft_id,"accountId":"a"}))
                .unwrap();
            assert_eq!(draft["subject"], marker);
            assert_eq!(
                delivery::accepted_copy(&store.db, "a", "endpoint", "sent").unwrap(),
                marker.as_bytes()
            );
        }
        let bytes = std::fs::read(dir.join("mailane.sqlite3")).unwrap();
        assert!(!bytes.windows(marker.len()).any(|w| w == marker.as_bytes()));
        assert!(Store::open(dir.clone(), Some(&database::random_key().unwrap())).is_err());
        std::fs::remove_dir_all(dir).unwrap();
    }
    #[test]
    fn sqlite_prefs_roundtrip() {
        let dir = std::env::temp_dir().join(uuid::Uuid::new_v4().to_string());
        let key = database::random_key().unwrap();
        {
            let (mut s, _drafts) = Store::open(dir.clone(), Some(&key)).unwrap();
            let mut data = s.data.clone();
            data.prefs.sidebar_width = Some(280);
            s.save(data).unwrap();
            s.request("prefs",json!({"pane":false,"sidebar":false,"sidebar_width":300,"list_width":320,"reader_position":"bottom","list_height":260,"shortcuts":{"compose":"Meta+Shift+KeyN"},"custom_shortcuts":false}),true).unwrap();
        }
        {
            let (s, _drafts) = Store::open(dir.clone(), Some(&key)).unwrap();
            assert!(!s.data.prefs.pane);
            assert!(!s.data.prefs.sidebar);
            assert_eq!(s.data.prefs.sidebar_width, None);
            assert_eq!(s.data.prefs.list_width, Some(320));
            assert_eq!(s.data.prefs.reader_position, "bottom");
            assert_eq!(s.data.prefs.list_height, Some(260));
            assert!(!s.data.prefs.custom_shortcuts);
            assert_eq!(
                s.data.prefs.shortcuts.get("compose").map(String::as_str),
                Some("Meta+Shift+KeyN")
            );
        }
        std::fs::remove_dir_all(dir).unwrap();
    }
}

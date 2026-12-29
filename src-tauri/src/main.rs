mod database;
mod delivery;
mod diagnostics;
mod drafts;
mod headers;
mod imap_session;
mod mail;
mod network;
mod recipients;
mod remote_image;
mod storage;
mod sync;
mod updates;
mod vault;
mod window_size;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::{
    collections::{HashMap, HashSet},
    path::PathBuf,
    sync::{
        atomic::{AtomicBool, Ordering},
        Arc, Mutex,
    },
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
    #[serde(default = "sidebar_default")]
    confirm_quit: bool,
    #[serde(default = "sidebar_default")]
    auto_update_check: bool,
    #[serde(default)]
    skipped_update_version: String,
    #[serde(default = "default_send_delay")]
    send_delay: u64,
    #[serde(default)]
    last_account: String,
    #[serde(default)]
    default_account: String,
    #[serde(default = "sidebar_default")]
    recipient_suggestions: bool,
    #[serde(default = "default_body_mib")]
    cache_body_mib: u64,
    #[serde(default = "sidebar_default")]
    auto_mark_read: bool,
    #[serde(default)]
    group_conversations: bool,
    #[serde(default = "vault_timeout")]
    vault_timeout: u64,
    #[serde(default = "default_vault_interval")]
    vault_last_timeout: u64,
    #[serde(default)]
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
    spacious: bool,
    #[serde(default = "default_interface_font")]
    interface_font_size: u32,
    #[serde(default = "default_reading_font")]
    reading_font_size: u32,
    #[serde(default)]
    show_sender_avatars: bool,
    #[serde(default)]
    show_message_preview: bool,
    #[serde(default)]
    sender_email_only: bool,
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
    #[serde(
        default = "default_notification_tone",
        deserialize_with = "deserialize_notification_tone"
    )]
    notification_tone: String,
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
const NOTIFICATION_TONES: [&str; 7] = [
    "default",
    "mailane",
    "soft-bell",
    "marimba",
    "new-mail",
    "message-pop",
    "kalimba",
];
fn default_notification_tone() -> String {
    "default".into()
}
fn deserialize_notification_tone<'de, D: serde::Deserializer<'de>>(
    deserializer: D,
) -> Result<String, D::Error> {
    let tone = String::deserialize(deserializer)?;
    if NOTIFICATION_TONES.contains(&tone.as_str()) {
        Ok(tone)
    } else {
        Ok(default_notification_tone())
    }
}
fn legacy_storage() -> String {
    "vault".into()
}
fn default_send_delay() -> u64 {
    10
}
fn default_body_mib() -> u64 {
    64
}
fn vault_timeout() -> u64 {
    0
}
fn default_vault_interval() -> u64 {
    5
}
const VAULT_INTERVALS: [u64; 6] = [1, 5, 15, 30, 60, 240];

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
fn default_interface_font() -> u32 {
    13
}
fn default_reading_font() -> u32 {
    14
}
fn default_reader_position() -> String {
    "right".into()
}
impl Default for Prefs {
    fn default() -> Self {
        Self {
            confirm_quit: true,
            auto_update_check: true,
            skipped_update_version: String::new(),
            send_delay: default_send_delay(),
            last_account: String::new(),
            default_account: String::new(),
            recipient_suggestions: true,
            cache_body_mib: 64,
            auto_mark_read: true,
            group_conversations: true,
            vault_timeout: vault_timeout(),
            vault_last_timeout: default_vault_interval(),
            vault_screen_lock: false,
            debug_logging: false,
            log_level: default_log_level(),
            log_days: default_log_days(),
            pane: true,
            reader_position: default_reader_position(),
            list_height: None,
            sidebar: true,
            theme: "system".into(),
            compact: true,
            spacious: false,
            interface_font_size: default_interface_font(),
            reading_font_size: default_reading_font(),
            show_sender_avatars: false,
            show_message_preview: false,
            sender_email_only: false,
            list_width: None,
            sidebar_width: None,
            shortcuts: HashMap::new(),
            custom_shortcuts: true,
            auto_sync: true,
            background_sync: true,
            sync_minutes: 1,
            notifications: true,
            notification_sound: true,
            notification_tone: default_notification_tone(),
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
    #[serde(default)]
    trash_origins: HashMap<String, Value>,
}
struct Store {
    _instance_lock: std::fs::File,
    vault: vault::Vault,
    diagnostics: Option<Arc<diagnostics::Diagnostics>>,
    dir: PathBuf,
    db: Option<rusqlite::Connection>,
    data: Data,
    lock_notice: bool,
    unlocked_at: f64,
    smoke_idle: Option<f64>,
    generation: u64,
    confirm_quit: bool,
    network: network::Registry,
}
struct Backend {
    diagnostics: Arc<diagnostics::Diagnostics>,
    store: Mutex<Store>,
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
    })
}
fn normalize_default_account(data: &mut Data) {
    if !data
        .accounts
        .iter()
        .any(|a| a.id == data.prefs.default_account)
    {
        data.prefs.default_account = data
            .accounts
            .first()
            .map(|a| a.id.clone())
            .unwrap_or_default();
    }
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
fn read_quit_confirmation(dir: &std::path::Path) -> bool {
    let path = dir.join("confirm-quit");
    let valid = std::fs::symlink_metadata(&path).is_ok_and(|m| m.is_file() && m.len() == 6);
    !(valid && std::fs::read(path).is_ok_and(|bytes| bytes.as_slice() == b"false\n"))
}
fn cache_quit_confirmation(dir: &std::path::Path, confirm: bool) -> Res<()> {
    use std::{io::Write, os::unix::fs::OpenOptionsExt};
    if read_quit_confirmation(dir) == confirm {
        return Ok(());
    }
    let path = dir.join("confirm-quit");
    let tmp = dir.join(format!(".quit-{}.tmp", uuid::Uuid::new_v4()));
    let result = (|| {
        let mut file = std::fs::OpenOptions::new()
            .write(true)
            .create_new(true)
            .mode(0o600)
            .open(&tmp)
            .map_err(err)?;
        let bytes: &[u8] = if confirm { b"true\n" } else { b"false\n" };
        file.write_all(bytes).map_err(err)?;
        file.sync_all().map_err(err)?;
        std::fs::rename(&tmp, path).map_err(err)?;
        let _ = std::fs::File::open(dir).and_then(|f| f.sync_all());
        Ok(())
    })();
    if result.is_err() {
        let _ = std::fs::remove_file(tmp);
    }
    result
}
// A screen/session lock also invalidates a pending biometric unlock while locked.
// The elapsed guard prevents an old idle reading from locking a fresh session.
fn should_lock_vault(
    pending: bool,
    screen_lock: bool,
    unlocked: bool,
    timeout_minutes: u64,
    elapsed: f64,
    idle: f64,
) -> bool {
    let limit = timeout_minutes as f64 * 60.0;
    (pending && screen_lock)
        || (unlocked
            && limit > 0.0
            && elapsed.is_finite()
            && idle.is_finite()
            && elapsed >= limit
            && idle >= limit)
}
impl Store {
    fn locked(dir: PathBuf) -> Res<Self> {
        use std::os::unix::fs::{DirBuilderExt, OpenOptionsExt, PermissionsExt};
        std::fs::DirBuilder::new()
            .recursive(true)
            .mode(0o700)
            .create(&dir)
            .map_err(err)?;
        if !std::fs::symlink_metadata(&dir).map_err(err)?.is_dir() {
            return Err("Mailane data directory must be a regular directory".into());
        }
        std::fs::set_permissions(&dir, std::fs::Permissions::from_mode(0o700)).map_err(err)?;
        let lock_path = dir.join("mailane.lock");
        match std::fs::symlink_metadata(&lock_path) {
            Ok(m) if !m.is_file() => return Err("Invalid Mailane lock file".into()),
            Ok(_) => (),
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => (),
            Err(e) => return Err(err(e)),
        }
        let instance_lock = std::fs::OpenOptions::new()
            .read(true)
            .write(true)
            .create(true)
            .truncate(false)
            .mode(0o600)
            .open(lock_path)
            .map_err(err)?;
        instance_lock.try_lock().map_err(|_| {
            "Another Mailane instance is already using this data directory".to_string()
        })?;
        let confirm_quit = read_quit_confirmation(&dir);
        Ok(Self {
            _instance_lock: instance_lock,
            vault: vault::Vault::new(dir.join("credentials.vault")),
            diagnostics: None,
            dir,
            db: None,
            data: Data::default(),
            lock_notice: false,
            unlocked_at: 0.0,
            smoke_idle: None,
            generation: 0,
            confirm_quit,
            network: network::Registry::default(),
        })
    }
    fn unlock_storage(&mut self, password: &str, create: bool) -> Res<()> {
        if self.db.is_some() {
            return Err("Mailbox is already unlocked".into());
        }
        let path = self.dir.join("mailane.sqlite3");
        let exists = database::existing_database(&path)?;
        if create {
            if exists {
                return Err(
                    "Existing mailbox requires its original vault; no reset was performed".into(),
                );
            }
            self.vault.create(password)?;
        } else {
            self.vault.unlock(password)?;
        }
        self.open_unlocked_storage()
    }
    fn open_unlocked_storage(&mut self) -> Res<()> {
        let path = self.dir.join("mailane.sqlite3");
        let opened = (|| -> Res<(rusqlite::Connection, Data)> {
            let key = self.vault.database_key()?;
            let mut db = database::open(&path, &key, !self.vault.database_ready())?;
            drafts::schema(&db)?;
            let mut data = storage::open(&mut db)?;
            normalize_default_account(&mut data);
            storage::persist_preferences(&db, &data.prefs)?;
            {
                let tx = db.transaction().map_err(err)?;
                recipients::initialize(&tx, &data)?;
                tx.commit().map_err(err)?;
            }
            if data
                .accounts
                .iter()
                .any(|a| a.credential_storage != "vault")
            {
                return Err("Unsupported credential storage; the mailbox was not reset".into());
            }
            delivery::schema(&db)?;
            delivery::recover(&db)?;
            self.vault.mark_database_ready()?;
            Ok((db, data))
        })();
        match opened {
            Ok((db, data)) => {
                self.db = Some(db);
                self.lock_notice = false;
                self.unlocked_at = vault::native::continuous_seconds();
                self.set_quit_confirmation(data.prefs.confirm_quit);
                self.data = data;
                vault::native::configure_idle(self.data.prefs.vault_timeout);
                vault::native::idle_monitor_active(self.data.prefs.vault_timeout > 0);
                self.generation = self.generation.wrapping_add(1);
                if let Some(d) = &self.diagnostics {
                    d.configure(&self.data.prefs);
                    d.record_vault_policy(&self.data.prefs);
                }
                Ok(())
            }
            Err(e) => {
                self.vault.lock();
                Err(e)
            }
        }
    }
    fn require_unlocked(&self) -> Res<()> {
        if self.db.is_some() && self.vault.unlocked() {
            Ok(())
        } else {
            Err("Mailbox locked. Enter your master password.".into())
        }
    }
    fn unlocked_generation(&mut self) -> Res<u64> {
        self.enforce_vault_lock();
        self.require_unlocked()?;
        Ok(self.generation)
    }
    fn require_generation(&mut self, generation: u64) -> Res<()> {
        if self.unlocked_generation()? != generation {
            return Err("Mailbox session changed; start the operation again".into());
        }
        Ok(())
    }
    fn lock_storage(&mut self) {
        self.network.cancel_all();
        if self.db.take().is_some() {
            self.lock_notice = true;
        }
        self.generation = self.generation.wrapping_add(1);
        self.vault.lock();
        self.unlocked_at = 0.0;
        self.data = Data::default();
        vault::native::configure_idle(0);
        vault::native::idle_monitor_active(false);
    }
    fn enforce_vault_lock(&mut self) {
        let _ = self.enforce_vault_lock_sample();
    }
    fn enforce_vault_lock_sample(&mut self) -> Option<(f64, i32, f64, u64, bool)> {
        let pending = vault::native::pending();
        // The local native clock includes sleep and is independent of WebView visibility.
        let (idle, source) = match self.smoke_idle {
            Some(seconds) => (seconds, 4),
            None => vault::native::idle(),
        };
        let elapsed = vault::native::continuous_seconds() - self.unlocked_at;
        let unlocked = self.vault.unlocked();
        let timeout = self.data.prefs.vault_timeout;
        let lock = should_lock_vault(
            pending,
            self.data.prefs.vault_screen_lock,
            unlocked,
            timeout,
            elapsed,
            idle,
        );
        let source = if pending && self.data.prefs.vault_screen_lock {
            6
        } else {
            source
        };
        if lock {
            self.lock_storage();
            if let Some(d) = &self.diagnostics {
                d.record_idle(idle, source, elapsed, timeout, lock);
            }
        }
        self.network.expire();
        (unlocked && timeout > 0 && !lock).then_some((idle, source, elapsed, timeout, lock))
    }
    fn password(&mut self, a: &Account) -> Res<Zeroizing<String>> {
        self.enforce_vault_lock();
        self.require_unlocked()?;
        self.vault.get(&a.id)
    }
    fn check_mail_snapshot(&mut self, a: &Account, password: &str) -> Res<()> {
        self.enforce_vault_lock();
        self.require_unlocked()?;
        network::check()?;
        let current = self.account(&a.id)?;
        if !same_endpoint(a, &current)
            || !self.vault.get(&a.id).is_ok_and(|p| p.as_str() == password)
        {
            return Err("Account Locked or Changed; Refresh Mail".into());
        }
        Ok(())
    }
    fn set_quit_confirmation(&mut self, confirm: bool) {
        self.confirm_quit = confirm;
        if cache_quit_confirmation(&self.dir, confirm).is_err() {
            eprintln!("Could not cache the quit preference for locked startup");
        }
    }
    fn apply_idle_preferences(&self, prefs: &Prefs) {
        if self.data.prefs.vault_timeout != prefs.vault_timeout {
            vault::native::configure_idle(prefs.vault_timeout);
            vault::native::idle_monitor_active(prefs.vault_timeout > 0);
        }
    }
    fn save(&mut self, mut next: Data) -> Res<()> {
        normalize_default_account(&mut next);
        let start = std::time::Instant::now();
        storage::trim_bodies(&mut next);
        let result = (|| -> Res<()> {
            let tx = self
                .db
                .as_mut()
                .ok_or("Mailbox locked")?
                .transaction()
                .map_err(err)?;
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
        self.set_quit_confirmation(next.prefs.confirm_quit);
        self.apply_idle_preferences(&next.prefs);
        self.data = next;
        Ok(())
    }
    fn account(&self, id: &str) -> Res<Account> {
        self.require_unlocked()?;
        self.data
            .accounts
            .iter()
            .find(|a| a.id == id)
            .cloned()
            .ok_or_else(|| "Account not found".into())
    }
    fn clear_cache(next: &mut Data, id: &str) {
        next.folder_lists.remove(id);
        next.trash_origins
            .retain(|_, receipt| receipt["message"]["accountId"].as_str() != Some(id));
        next.cache.retain(|k, _| {
            serde_json::from_str::<Vec<String>>(k)
                .ok()
                .and_then(|x| x.first().cloned())
                .as_deref()
                != Some(id)
        });
    }
    fn remember_trash(next: &mut Data, receipt: &Value) {
        next.trash_origins
            .insert(key(&receipt["message"]), receipt.clone());
    }
    fn patch_row(next: &mut Data, m: &Value, patch: Value, remove: bool) {
        if remove {
            next.trash_origins.remove(&key(m));
        }
        if let Some(c) = next
            .cache
            .get_mut(&bucket(text(m, "accountId"), text(m, "folder")))
        {
            if c["uidValidity"] == m["uidValidity"] {
                if let Some(uid) = m["uid"].as_u64() {
                    if let Some(uids) = c["todoUids"].as_array_mut() {
                        if remove || patch["star"].as_bool() == Some(false) {
                            uids.retain(|v| v.as_u64() != Some(uid));
                        } else if patch["star"].as_bool() == Some(true)
                            && !uids.iter().any(|v| v.as_u64() == Some(uid))
                        {
                            uids.push(json!(uid));
                        }
                    }
                }
            }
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
        self.require_unlocked()?;
        if v["credentialStorage"]
            .as_str()
            .is_some_and(|mode| mode != "vault")
        {
            return Err("Only Local Vault storage is supported".into());
        }
        if let Some(o) = &old {
            a.signature = o.signature.clone();
            a.signature_replies = o.signature_replies;
            a.signature_enabled = o.signature_enabled;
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
            self.password(old)?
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
        a: Account,
        old: Option<Account>,
        p: Zeroizing<String>,
    ) -> Res<Value> {
        self.enforce_vault_lock();
        network::check()?;
        let id = a.id.clone();
        if self.data.accounts.iter().find(|x| x.id == id) != old.as_ref() {
            return Err("Account Changed During Verification; Try Again".into());
        }
        self.require_unlocked()?;
        self.network.cancel_account(&id);
        let mut next = self.data.clone();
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
        self.vault.put(&id, Some(&p))?;
        if let Err(e) = self.save(next) {
            let _ = self.vault.put(&id, previous.as_deref().map(String::as_str));
            return Err(e);
        }
        Ok(json!(self.data.accounts))
    }
    fn request(&mut self, op: &str, v: Value, smoke: bool) -> Res<Value> {
        if smoke && !matches!(op, "state" | "prefs") {
            return Err("Network disabled during smoke test".into());
        }
        self.enforce_vault_lock();
        self.require_unlocked()?;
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
        if op == "recipientSearch" {
            return recipients::search(
                self.db.as_ref().ok_or("Mailbox locked")?,
                &self.data,
                text(&v, "query"),
            );
        }
        if op == "recipientClear" {
            recipients::clear(self.db.as_mut().ok_or("Mailbox locked")?)?;
            return Ok(json!(true));
        }
        if op == "prefs" {
            let mut prefs = self.data.prefs.clone();
            if let Some(id) = v["default_account"].as_str() {
                self.account(id)?;
                prefs.default_account = id.into();
            }
            if let Some(b) = v["recipient_suggestions"].as_bool() {
                prefs.recipient_suggestions = b;
            }
            if let Some(b) = v["auto_update_check"].as_bool() {
                prefs.auto_update_check = b;
            }
            if let Some(value) = v["skipped_update_version"].as_str() {
                if value.is_empty() || updates::version(value).is_some() {
                    prefs.skipped_update_version = value.into();
                }
            }
            if let Some(b) = v["confirm_quit"].as_bool() {
                prefs.confirm_quit = b;
            }
            if let Some(n) = v["send_delay"].as_u64() {
                if [0, 5, 10, 15, 30, 60].contains(&n) {
                    prefs.send_delay = n;
                }
            }
            if let Some(id) = v["last_account"].as_str() {
                if id == "@all" || id.is_empty() || self.data.accounts.iter().any(|a| a.id == id) {
                    prefs.last_account = id.into();
                }
            }
            if let Some(n) = v["cache_body_mib"].as_u64() {
                if [16, 32, 64, 128, 256].contains(&n) {
                    prefs.cache_body_mib = n;
                }
            }
            if let Some(b) = v["group_conversations"].as_bool() {
                prefs.group_conversations = b;
            }
            if let Some(b) = v["auto_mark_read"].as_bool() {
                prefs.auto_mark_read = b;
            }
            if let Some(n) = v["vault_timeout"].as_u64() {
                if n == 0 || VAULT_INTERVALS.contains(&n) {
                    // The active timeout is authoritative; zero disables only the idle timer.
                    if VAULT_INTERVALS.contains(&n) {
                        prefs.vault_last_timeout = n;
                    } else if VAULT_INTERVALS.contains(&prefs.vault_timeout) {
                        prefs.vault_last_timeout = prefs.vault_timeout;
                    }
                    prefs.vault_timeout = n;
                }
            }
            if let Some(b) = v["vault_screen_lock"].as_bool() {
                prefs.vault_screen_lock = b;
            }
            for (key, target) in [
                ("auto_sync", &mut prefs.auto_sync),
                ("background_sync", &mut prefs.background_sync),
                ("notifications", &mut prefs.notifications),
                ("notification_sound", &mut prefs.notification_sound),
                ("dock_badge", &mut prefs.dock_badge),
                ("notification_preview", &mut prefs.notification_preview),
                ("group_notifications", &mut prefs.group_notifications),
            ] {
                if let Some(b) = v[key].as_bool() {
                    *target = b;
                }
            }
            if let Some(tone) = v["notification_tone"].as_str() {
                if NOTIFICATION_TONES.contains(&tone) {
                    prefs.notification_tone = tone.into();
                }
            }
            if let Some(n) = v["sync_minutes"].as_u64() {
                if [1, 5, 10, 15, 30].contains(&n) {
                    prefs.sync_minutes = n;
                }
            }
            if let Some(ids) = v["muted_accounts"].as_array() {
                prefs.muted_accounts = ids
                    .iter()
                    .filter_map(Value::as_str)
                    .filter(|id| self.data.accounts.iter().any(|a| a.id == *id))
                    .map(str::to_owned)
                    .collect();
            }
            if let Some(b) = v["custom_shortcuts"].as_bool() {
                prefs.custom_shortcuts = b;
            }
            if let Some(map) = v["shortcuts"].as_object() {
                if map.len() > 64
                    || map
                        .iter()
                        .any(|(k, v)| k.len() > 64 || v.as_str().is_none_or(|s| s.len() > 64))
                {
                    return Err("Invalid keyboard shortcuts".into());
                }
                prefs.shortcuts = map
                    .iter()
                    .map(|(k, v)| (k.clone(), v.as_str().unwrap().to_owned()))
                    .collect();
            }
            if let Some(b) = v["debug_logging"].as_bool() {
                prefs.debug_logging = b;
            }
            if let Some(l) = v["log_level"].as_str() {
                if matches!(l, "error" | "info" | "debug" | "trace") {
                    prefs.log_level = l.into();
                }
            }
            if let Some(d) = v["log_days"].as_u64() {
                if [1, 3, 7, 14, 30].contains(&d) {
                    prefs.log_days = d;
                }
            }
            if let Some(b) = v["pane"].as_bool() {
                prefs.pane = b;
            }
            if let Some(b) = v["sidebar"].as_bool() {
                prefs.sidebar = b;
            }
            if let Some(b) = v["compact"].as_bool() {
                prefs.compact = b;
            }
            if let Some(b) = v["spacious"].as_bool() {
                prefs.spacious = b;
            }
            if prefs.compact {
                prefs.spacious = false;
            }
            if let Some(n) = v["interface_font_size"].as_u64() {
                if (12..=16).contains(&n) {
                    prefs.interface_font_size = n as u32;
                }
            }
            if let Some(n) = v["reading_font_size"].as_u64() {
                if [12, 13, 14, 15, 16, 18, 20].contains(&n) {
                    prefs.reading_font_size = n as u32;
                }
            }
            if let Some(b) = v["show_sender_avatars"].as_bool() {
                prefs.show_sender_avatars = b;
            }
            if let Some(b) = v["show_message_preview"].as_bool() {
                prefs.show_message_preview = b;
            }
            if let Some(b) = v["sender_email_only"].as_bool() {
                prefs.sender_email_only = b;
            }
            if let Some(val) = v.get("list_width") {
                prefs.list_width = val.as_u64().map(|x| x.clamp(120, 1200) as u32);
            }
            if let Some(position) = v["reader_position"].as_str() {
                if matches!(position, "right" | "bottom") {
                    prefs.reader_position = position.into();
                }
            }
            if let Some(val) = v.get("list_height") {
                prefs.list_height = val.as_u64().map(|x| x.clamp(120, 1600) as u32);
            }
            // Ignore legacy sidebar width updates; the folder sidebar is fixed.
            prefs.sidebar_width = None;
            let theme = text(&v, "theme");
            if matches!(theme, "system" | "light" | "dark") {
                prefs.theme = theme.into();
            }
            if prefs.cache_body_mib < self.data.prefs.cache_body_mib {
                let mut next = self.data.clone();
                next.prefs = prefs;
                self.save(next)?;
            } else {
                storage::persist_preferences(self.db.as_ref().ok_or("Mailbox locked")?, &prefs)?;
                self.set_quit_confirmation(prefs.confirm_quit);
                self.apply_idle_preferences(&prefs);
                self.data.prefs = prefs;
            }
            return Ok(json!(self.data.prefs));
        }
        let mut next = self.data.clone();
        match op {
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
                normalize_default_account(&mut next);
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
                let tx = self
                    .db
                    .as_mut()
                    .ok_or("Mailbox locked")?
                    .transaction()
                    .map_err(err)?;
                storage::persist(&tx, &self.data, &next)?;
                tx.execute("DELETE FROM drafts WHERE account=?1", [&a.id])
                    .map_err(err)?;
                tx.execute("DELETE FROM deliveries WHERE account=?1", [&a.id])
                    .map_err(err)?;
                if vault_delete {
                    self.vault.put(&a.id, None)?;
                }
                if let Err(e) = tx.commit() {
                    if let Some(p) = previous {
                        let _ = self.vault.put(&a.id, Some(&p));
                    }
                    return Err(format!("Could not finish local account removal: {}. If the password was cleared, re-enter it or retry removal.",err(e)));
                }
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
        delivery::start(
            store.db.as_ref().ok_or("Mailbox locked")?,
            &id,
            &a.id,
            &endpoint,
            &raw,
        )
        .map_err(|e| format!("Not Sent: {e}"))?;
    }
    if let Err(e) = mail::submit(a, p, &email, &raw) {
        if let Ok(store) = backend.store.lock() {
            let state = if e.starts_with("Not Sent: ") {
                "failed"
            } else {
                "uncertain"
            };
            if let Some(db) = store.db.as_ref().filter(|_| network::check().is_ok()) {
                let _ = delivery::finish(db, &id, state);
            }
        }
        return Err(e);
    }
    let recorded = backend.store.lock().is_ok_and(|store| {
        network::check().is_ok()
            && store
                .db
                .as_ref()
                .is_some_and(|db| delivery::finish(db, &id, "accepted").is_ok())
    });
    if recorded {
        if let Ok(mut store) = backend.store.lock() {
            store.enforce_vault_lock();
            if store.require_unlocked().is_ok()
                && store
                    .account(&a.id)
                    .is_ok_and(|current| same_mailbox(a, &current))
            {
                if let Some(db) = store.db.as_ref() {
                    // History is optional; never reinterpret an accepted SMTP delivery as failed.
                    let _ = recipients::sent(db, &store.data, &a.id, &id, &accepted, message);
                }
            }
        }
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
                let raw = delivery::accepted_copy(
                    store.db.as_ref().ok_or("Mailbox locked")?,
                    &a.id,
                    &delivery::endpoint(&a),
                    &id,
                )?;
                delivery::schedule_retry(store.db.as_ref().ok_or("Mailbox locked")?, &a.id, &id)?;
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
        {
            let mut store = backend.store.lock().map_err(err)?;
            store.enforce_vault_lock();
            store.require_unlocked()?;
        }
        if op == "previewSound" {
            let tone = text(&data, "tone");
            if !NOTIFICATION_TONES.contains(&tone) {
                return Err("Unknown notification sound".into());
            }
            sync::preview_sound(tone, backend.smoke)?;
            return Ok(json!(true));
        }
        if matches!(op.as_str(),"draftSave"|"draftList"|"draftGet"|"draftDelete"){
            // Serialize account removal with draft writes, and reject unknown accounts.
            // The isolated native smoke fixture uses synthetic account IDs.
            let mut store = backend.store.lock().map_err(err)?;
            store.enforce_vault_lock();
            store.require_unlocked()?;
            if !backend.smoke { store.account(text(&data,"accountId"))?; }
            return drafts::request(store.db.as_ref().ok_or("Mailbox locked")?, &op, data);
        }
        if op=="saveAccount"{if backend.smoke{return Err("Network disabled during smoke test".into());}let (a,old,p,_network)={let mut s=backend.store.lock().map_err(err)?;let (a,old,p)=s.prepare_account(data)?;let scope=s.network.begin(&a.id, true)?;(a,old,p,scope)};mail::verify(&a,&p)?;let mut s=backend.store.lock().map_err(err)?;let result=s.commit_account(a,old,p);drop(s);if result.is_ok(){sync::badge(&app);}return result;}
        if op=="sync"{let f=checked_folder(text(&data,"folder"))?;return sync::run(&app,text(&data,"id"),f);}
        if op == "deliverySummary" {
            let s = backend.store.lock().map_err(err)?;
            let a = s.account(text(&data,"id"))?;
            return delivery::summary(s.db.as_ref().ok_or("Mailbox locked")?, &a.id);
        }
        if matches!(op.as_str(), "deliveryRecovery"|"retrySentCopy"|"dismissDelivery") {
            if backend.smoke { return Err("Unavailable during smoke test".into()); }
            let mid=text(&data,"deliveryId");
            if op!="deliveryRecovery" && (mid.is_empty()||mid.len()>256||control(mid)){return Err("Invalid delivery record".into());}
            let (a,p,raw,_network)={
                let mut store=backend.store.lock().map_err(err)?;
                let a=store.account(text(&data,"id"))?;
                if op=="deliveryRecovery"{return delivery::recovery_list(store.db.as_ref().ok_or("Mailbox locked")?,&a.id,&delivery::endpoint(&a));}
                if op=="dismissDelivery"{
                    if text(&data,"confirm")!="DISCARD"{return Err("Confirm removal of the local recovery record".into());}
                    if store.network.mutation_active(&a.id){return Err("A mail change is still in progress; try again shortly".into());}
                    delivery::dismiss(store.db.as_ref().ok_or("Mailbox locked")?,&a.id,mid)?;return Ok(json!(true));
                }
                let p=store.password(&a)?;
                let scope=store.network.begin(&a.id, true)?;
                let raw=delivery::accepted_copy(store.db.as_ref().ok_or("Mailbox locked")?,&a.id,&delivery::endpoint(&a),mid)?;
                delivery::schedule_retry(store.db.as_ref().ok_or("Mailbox locked")?,&a.id,mid)?;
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
                let scope = store.network.begin(&a.id, false)?;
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
            let (a, p, _network) = { let mut s = backend.store.lock().map_err(err)?; let a = s.account(account)?; let p = s.password(&a)?; let scope=s.network.begin(&a.id, false)?; (a,p,scope) };
            let result = mail::starred_page(&a, &p, &data["cursors"], text(&data,"query"), data["unread"].as_bool().unwrap_or(false))?;
            let mut s = backend.store.lock().map_err(err)?;
            s.check_mail_snapshot(&a, &p)?;
            return Ok(result);
        }
        if op=="page"{if backend.smoke{return Err("Network disabled during smoke test".into());}let f=checked_folder(text(&data,"folder"))?;let (a,p,_network)={let mut s=backend.store.lock().map_err(err)?;let a=s.account(text(&data,"id"))?;let p=s.password(&a)?;let scope=s.network.begin(&a.id, false)?;(a,p,scope)};let before=data["before"].as_u64().and_then(|n|u32::try_from(n).ok()).unwrap_or(0);let result=mail::page(&a,&p,f,before,text(&data,"validity"),text(&data,"query"),text(&data,"filter"))?;let mut s=backend.store.lock().map_err(err)?;s.check_mail_snapshot(&a,&p)?;return Ok(result);}
        if op=="bulkAction"{if backend.smoke{return Err("Network disabled during smoke test".into());}let refs=data["messages"].as_array().ok_or("Missing Messages")?;if refs.is_empty()||refs.len()>2000{return Err("Select Between 1 and 2000 Messages".into());}let items=refs.iter().cloned().map(reference).collect::<Res<Vec<_>>>()?;let (a,p,origins,_network)={let mut s=backend.store.lock().map_err(err)?;let a=s.account(&items[0].account_id)?;if items.iter().any(|m|m.account_id!=a.id){return Err("Select Messages From One Account".into());}let p=s.password(&a)?;let scope=s.network.begin(&a.id, true)?;let origins=refs.iter().map(|m|s.data.trash_origins.get(&key(m)).cloned()).collect::<Vec<_>>();(a,p,origins,scope)};let action=text(&data,"action");let results=if matches!(action,"restoreDeleted"|"permanentDelete"){mail::bulk_trash_actions(&a,&p,&items,&origins,action)?}else{mail::bulk(&a,&p,&items,action,text(&data,"destination"))?};let mut failed=Vec::new();let mut undo=Vec::new();let mut next;let mut s=backend.store.lock().map_err(err)?;if s.check_mail_snapshot(&a,&p).is_err(){return Ok(json!({"failed":results.iter().enumerate().filter_map(|(i,r)|r.is_err().then_some(i)).collect::<Vec<_>>(),"cacheSaved":false}));}next=s.data.clone();for (i,r) in results.into_iter().enumerate(){match r{Ok((dest,receipt))=>{if let Some(receipt)=receipt{Store::remember_trash(&mut next,&receipt);undo.push(receipt);}let patch=if matches!(action,"star"|"unstar"){json!({"star":action=="star"})}else{json!({"unread":action=="unread"})};Store::patch_row(&mut next,&refs[i],patch,matches!(action,"trash"|"archive"|"junk"|"move"|"restoreDeleted"|"permanentDelete"));if let Some(dest)=dest{if let Some(c)=next.cache.get_mut(&bucket(&a.id,&dest)){c["syncedAt"]=Value::Null;}}},Err(_)=>failed.push(i)}}let cache_saved=s.save(next).is_ok();drop(s);sync::badge(&app);return Ok(json!({"failed":failed,"cacheSaved":cache_saved,"undo":undo}));}
        if matches!(op.as_str(),"createFolder"|"renameFolder"|"deleteFolder"){
            if backend.smoke{return Err("Network disabled during smoke test".into());}
            let path=text(&data,"path");if op!="createFolder"{checked_folder(path)?;}
            let (a,p,_network)={let mut store=backend.store.lock().map_err(err)?;let a=store.account(text(&data,"id"))?;let p=store.password(&a)?;let scope=store.network.begin(&a.id, true)?;(a,p,scope)};
            let (list,new_path)=mail::manage_folder(&a,&p,&op,path,text(&data,"name"))?;
            let mut store=backend.store.lock().map_err(err)?;store.check_mail_snapshot(&a,&p).map_err(|_|"Folder change may have completed; refresh before retrying".to_string())?;
            let mut next=store.data.clone();next.folder_lists.insert(a.id.clone(),json!(list));
            if op!="createFolder" && new_path.as_deref()!=Some(path){next.cache.remove(&bucket(&a.id,path));let hidden=next.prefs.hidden_folders.entry(a.id.clone()).or_default();let was_hidden=hidden.iter().any(|x|x==path);hidden.retain(|x|x!=path);if was_hidden{if let Some(ref n)=new_path{hidden.push(n.clone());}}}
            store.save(next).map_err(|_|"Server folder change may have completed but local storage could not be updated; refresh folders before retrying".to_string())?;return Ok(json!({"folders":list,"path":new_path,"hiddenFolders":store.data.prefs.hidden_folders}));
        }
        if op=="folders"{if backend.smoke{return Err("Network disabled during smoke test".into());}let (a,p,_network)={let mut store=backend.store.lock().map_err(err)?;let a=store.account(text(&data,"id"))?;let p=store.password(&a)?;let scope=store.network.begin(&a.id, true)?;(a,p,scope)};let list=json!(mail::folders(&a,&p)?);let mut store=backend.store.lock().map_err(err)?;store.check_mail_snapshot(&a,&p)?;let mut next=store.data.clone();next.folder_lists.insert(a.id,list.clone());store.save(next)?;return Ok(list);}
        // Take a credential snapshot under the lock, then release it before blocking on IMAP/SMTP.
        if matches!(op.as_str(),"read"|"action"|"attachment"|"forwardAttachments"|"send") {
            if backend.smoke{return Err("Network disabled during smoke test".into());}
            let (a,p,m,origin,_network)={let mut store=backend.store.lock().map_err(err)?;let m=if op=="send"{None}else{Some(reference(if op=="read"{data.clone()}else{data["message"].clone()})?)};let a=store.account(if let Some(ref m)=m{&m.account_id}else{text(&data,"id")})?;let p=store.password(&a).map_err(|e|if op=="send"{format!("Not Sent: {e}")}else{e})?;let scope=store.network.begin(&a.id, matches!(op.as_str(),"send"|"action")).map_err(|e|if op=="send"{format!("Not Sent: {e}")}else{e})?;let origin=if op=="action"&&text(&data,"action")=="restoreDeleted"{store.data.trash_origins.get(&key(&data["message"])).cloned()}else{None};(a,p,m,origin,scope)};
            if op=="send"{return submit_with_sent_copy(&app,&a,&p,&data["message"]);}
            let m=m.unwrap();
            if op == "forwardAttachments" {
                let result = mail::forward_attachments(&a, &p, &m)?;
                let mut store = backend.store.lock().map_err(err)?;
                store.check_mail_snapshot(&a, &p)?;
                return Ok(result);
            }
            if op=="attachment"{let index=data["index"].as_u64().ok_or("Invalid attachment")? as usize;let (name,mime,bytes)=mail::attachment(&a,&p,&m,index)?;let mut store=backend.store.lock().map_err(err)?;store.check_mail_snapshot(&a,&p)?;use base64::Engine;return Ok(json!({"name":name,"mime":mime,"data":base64::engine::general_purpose::STANDARD.encode(bytes)}));}
            let (patch,moved,remove,undo)=if op=="read"{({let mut v=mail::read(&a,&p,&m)?;v["bodyCachedAt"]=json!(sync::now());v},None,false,None)}else{let action=text(&data,"action");let (moved,undo)=match action{
                "trash"=>{let (dest,undo)=mail::trash(&a,&p,&m)?;(Some(dest),undo)},
                "restoreDeleted"=>(Some(mail::restore_deleted(&a,&p,&m,origin.as_ref())?),None),
                "restoreTrash"=>(Some(mail::restore_trash(&a,&p,&m,text(&data,"destination"),text(&data,"originalValidity"))?),None),
                _=>(mail::action(&a,&p,&m,action,text(&data,"destination"))?,None)
            };let patch=if matches!(action,"star"|"unstar"){json!({"star":action=="star"})}else{json!({"unread":action=="unread"})};(patch,moved,matches!(action,"archive"|"trash"|"junk"|"move"|"permanentDelete"|"restoreTrash"|"restoreDeleted"),undo)};
            let mut store=backend.store.lock().map_err(err)?;
            if let Err(e)=store.check_mail_snapshot(&a,&p){if op=="action"{return Ok(json!({"cacheSaved":false}));}return Err(e);}
            let mut next=store.data.clone();Store::patch_row(&mut next,if op=="read"{&data}else{&data["message"]},patch.clone(),remove);if let Some(ref receipt)=undo{Store::remember_trash(&mut next,receipt);}
            if let Some(dest)=moved{if let Some(c)=next.cache.get_mut(&bucket(&a.id,&dest)){c["syncedAt"]=Value::Null;}}let cache_saved=store.save(next).is_ok();drop(store);if op=="action"{sync::badge(&app);return Ok(json!({"cacheSaved":cache_saved,"undo":undo}));}return Ok(patch);
        }
        let mut store=if matches!(op.as_str(),"saveAccount"|"removeAccount") {backend.store.try_lock().map_err(|_|"Mailane is busy with another mail operation. Try again when it finishes.".to_string())?}else{backend.store.lock().map_err(|_|"Local store unavailable".to_string())?};
        let policy_changed = op == "prefs" && (data.get("vault_timeout").is_some() || data.get("vault_screen_lock").is_some() || data.get("debug_logging").is_some() || data.get("log_level").is_some());
        let result=store.request(&op,data,backend.smoke);if op=="prefs"&&result.is_ok(){backend.diagnostics.configure(&store.data.prefs);if policy_changed{backend.diagnostics.record_vault_policy(&store.data.prefs);}}drop(store);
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
    json!({"exists":s.vault.exists(),"unlocked":s.db.is_some() && s.vault.unlocked(),"confirmQuit":s.confirm_quit,"touchEnabled":s.vault.touch_enabled(),"touchAvailable":vault::native::availability()==0,"orphanCount":s.vault.orphan_count(&s.data.accounts.iter().map(|a|a.id.clone()).collect::<Vec<_>>()),"accounts":s.data.accounts})
}
fn start_vault_monitor(app: tauri::AppHandle) {
    std::thread::spawn(move || {
        let mut last_sample = std::time::Instant::now() - Duration::from_secs(15);
        let mut busy_since = None;
        let mut last_tick = vault::native::continuous_seconds();
        loop {
            let backend = app.state::<Backend>();
            let tick = vault::native::continuous_seconds();
            let gap = tick - last_tick;
            last_tick = tick;
            if gap > 5.0 {
                backend
                    .diagnostics
                    .record("vaultMonitorGap", Ok(()), (gap * 1000.0) as u128);
            }
            let mut sample = None;
            let locked = if let Ok(mut s) = backend.store.try_lock() {
                busy_since = None;
                sample = s.enforce_vault_lock_sample();
                let locked = std::mem::take(&mut s.lock_notice);
                if locked {
                    // Publish before releasing the session mutex, not after badge work.
                    let delivered = app.emit(
                        "mail-vault-changed",
                        json!({"unlocked":false,"automatic":true}),
                    );
                    backend.diagnostics.record(
                        "vaultLockEvent",
                        delivered
                            .as_ref()
                            .map(|_| ())
                            .map_err(|_| "lock notification failed"),
                        0,
                    );
                }
                locked
            } else {
                let since = busy_since.get_or_insert_with(std::time::Instant::now);
                if since.elapsed() >= Duration::from_secs(15) {
                    backend.diagnostics.record(
                        "vaultMonitorBusy",
                        Err("store mutex unavailable"),
                        since.elapsed().as_millis(),
                    );
                    *since = std::time::Instant::now();
                }
                false
            };
            if let Some((idle, source, elapsed, timeout, lock)) = sample {
                if lock || last_sample.elapsed() >= Duration::from_secs(15) {
                    backend
                        .diagnostics
                        .record_idle(idle, source, elapsed, timeout, lock);
                    last_sample = std::time::Instant::now();
                }
            }
            if locked {
                backend.diagnostics.record("vaultAutoLock", Ok(()), 0);
                if !backend.smoke {
                    sync::badge(&app);
                }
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
    let result = tauri::async_runtime::spawn_blocking(move || {
        let backend = app.state::<Backend>();
        let take = |data: &mut Value, k: &str| -> Zeroizing<String> {
            Zeroizing::new(match data.get_mut(k).map(std::mem::take) {
                Some(Value::String(s)) => s,
                _ => String::new(),
            })
        };
        let password = take(&mut data, "password");
        let new_password = take(&mut data, "newPassword");
        // Authenticate outside the store mutex. A screen lock, explicit lock,
        // password change or another unlock must invalidate the result.
        let touch_unlock = if op == "unlockTouch" {
            if backend.smoke {
                return Err("Touch ID unavailable during smoke test".into());
            }
            let (generation, pending) = {
                let mut s = backend.store.lock().map_err(err)?;
                s.enforce_vault_lock();
                if s.db.is_some() {
                    return Err("Mailbox is already unlocked".into());
                }
                (s.generation, s.vault.begin_touch_unlock()?)
            };
            Some((generation, pending.authenticate()?))
        } else {
            None
        };
        let touch_enrollment = if op == "enableTouch" {
            if backend.smoke {
                return Err("Touch ID unavailable during smoke test".into());
            }
            let (generation, pending) = {
                let mut s = backend.store.lock().map_err(err)?;
                let generation = s.unlocked_generation()?;
                (generation, s.vault.begin_touch_enrollment(&password)?)
            };
            Some((generation, pending.authenticate()?))
        } else {
            None
        };
        let dialog_generation = if matches!(op.as_str(), "export" | "import") {
            if backend.smoke {
                return Err("Unavailable during smoke test".into());
            }
            Some(backend.store.lock().map_err(err)?.unlocked_generation()?)
        } else {
            None
        };
        let chosen = if dialog_generation.is_some() {
            if op == "export" {
                app.dialog()
                    .file()
                    .set_file_name("Mailane-Credentials.vault")
                    .blocking_save_file()
            } else {
                app.dialog()
                    .file()
                    .add_filter("Mailane Vault", &["vault"])
                    .blocking_pick_file()
            }
        } else {
            None
        };
        if matches!(op.as_str(), "export" | "import") && chosen.is_none() {
            return Ok(json!({"cancelled":true}));
        }
        let mut s = backend.store.lock().map_err(err)?;
        s.enforce_vault_lock();
        if op == "lockState" {
            return Ok(json!({"unlocked":s.db.is_some() && s.vault.unlocked()}));
        }
        if let Some(generation) = dialog_generation {
            s.require_generation(generation)?;
        }
        if !matches!(
            op.as_str(),
            "status" | "create" | "unlock" | "unlockTouch" | "lock"
        ) {
            s.require_unlocked()?;
        }
        match op.as_str() {
            "status" => (),
            "create" | "unlock" => s.unlock_storage(&password, op == "create")?,
            "unlockTouch" => {
                let (generation, verified) = touch_unlock.ok_or("Touch ID result missing")?;
                if s.generation != generation || s.db.is_some() {
                    return Err("Mailbox session changed; try again".into());
                }
                s.vault.commit_touch_unlock(verified)?;
                s.open_unlocked_storage()?;
            }
            "enableTouch" => {
                let (generation, verified) = touch_enrollment.ok_or("Touch ID result missing")?;
                s.require_generation(generation)?;
                s.vault.commit_touch_enrollment(verified)?;
            }
            "disableTouch" => {
                s.network.cancel_all();
                s.vault.disable_touch(&password)?;
                s.generation = s.generation.wrapping_add(1);
            }
            "lock" => s.lock_storage(),
            "changePassword" => {
                s.network.cancel_all();
                s.vault.change_password(&password, &new_password)?;
                s.generation = s.generation.wrapping_add(1);
            }
            "export" | "import" => {
                let identities = s
                    .data
                    .accounts
                    .iter()
                    .map(|a| (a.id.clone(), delivery::endpoint(a)))
                    .collect::<Vec<_>>();
                let path = chosen
                    .ok_or("No backup selected")?
                    .into_path()
                    .map_err(err)?;
                if op == "export" {
                    s.vault.export_portable(&path, &identities)?;
                } else {
                    s.network.cancel_all();
                    s.vault.restore_portable(&path, &password, &identities)?;
                    s.generation = s.generation.wrapping_add(1);
                }
            }
            "purgeOrphans" => {
                if text(&data, "confirm") != "PURGE" {
                    return Err("Type PURGE to confirm".into());
                }
                let ids = s
                    .data
                    .accounts
                    .iter()
                    .map(|a| a.id.clone())
                    .collect::<Vec<_>>();
                s.vault.purge_orphans(&ids)?;
            }
            _ => return Err("Unknown vault operation".into()),
        }
        let value = vault_status(&s);
        if op == "lock" {
            s.lock_notice = false;
        }
        if op != "status" {
            let _ = app.emit("mail-vault-changed", json!({"unlocked":value["unlocked"]}));
        }
        drop(s);
        if op != "status" && !backend.smoke {
            sync::badge(&app);
        }
        Ok(value)
    })
    .await
    .map_err(err)
    .and_then(|r| r);
    if !matches!(event.as_str(), "status" | "lockState") {
        let diagnostics = handle.state::<Backend>().diagnostics.clone();
        let error = result.as_ref().err().cloned();
        let elapsed = started.elapsed().as_millis();
        let _ = tauri::async_runtime::spawn_blocking(move || {
            let outcome = match error.as_deref() {
                Some(e) => Err(e),
                None => Ok(()),
            };
            diagnostics.record_vault_operation(&event, outcome, elapsed)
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
                } else if event == "updateNotificationShown" {
                    d.record("updateNotificationShown", Ok(()), 0);
                } else if event == "updatePresentationFailed" {
                    d.record("updatePresentationFailed", Err("frontend failure"), 0);
                } else if event == "vaultUiGate" {
                    d.record("vaultUiGate", Ok(()), 0);
                } else if event == "vaultReconcileFailed" {
                    d.record("vaultReconcileFailed", Err("lock status check failed"), 0);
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
async fn check_updates(app: tauri::AppHandle, automatic: bool) -> Res<Option<updates::Update>> {
    tauri::async_runtime::spawn_blocking(move || {
        let backend = app.state::<Backend>();
        let (generation, automatic_claim) = {
            let mut store = backend.store.lock().map_err(err)?;
            let generation = store.unlocked_generation()?;
            if backend.smoke || (automatic && !store.data.prefs.auto_update_check) {
                return Ok(None);
            }
            let claim = if automatic {
                match updates::claim_automatic_check()? {
                    Some(claim) => Some(claim),
                    None => return Ok(None),
                }
            } else {
                None
            };
            (generation, claim)
        };
        let started = std::time::Instant::now();
        let result = (|| -> Res<Option<updates::Update>> {
            let result = updates::check()?;
            let mut store = backend.store.lock().map_err(err)?;
            store.require_generation(generation)?;
            if automatic && !store.data.prefs.auto_update_check {
                return Ok(None);
            }
            if let Some(claim) = &automatic_claim {
                claim.complete();
            }
            Ok(result)
        })();
        backend.diagnostics.record(
            if automatic {
                "updateCheckAutomatic"
            } else {
                "updateCheckManual"
            },
            result.as_ref().map(|_| ()).map_err(String::as_str),
            started.elapsed().as_millis(),
        );
        if matches!(&result, Ok(Some(_))) {
            backend.diagnostics.record("updateAvailable", Ok(()), 0);
        }
        result
    })
    .await
    .map_err(err)?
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
        let backend = app.state::<Backend>();
        if backend.smoke {
            return Err("File writes disabled during smoke test".into());
        }
        let generation = backend.store.lock().map_err(err)?.unlocked_generation()?;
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
        let mut store = backend.store.lock().map_err(err)?;
        store.require_generation(generation)?;
        // Do not write to a live profile, even through a selected alias or symlink.
        let parent = path.parent().ok_or("Invalid attachment destination")?;
        let profile = std::fs::canonicalize(&store.dir).map_err(err)?;
        let resolved_parent = std::fs::canonicalize(parent).map_err(err)?;
        if resolved_parent.starts_with(&profile)
            || std::fs::canonicalize(&path).is_ok_and(|p| p.starts_with(&profile))
        {
            return Err("Choose a location outside Mailane's data directory".into());
        }
        use std::{io::Write, os::unix::fs::OpenOptionsExt};
        let tmp = resolved_parent.join(format!(".mailane-export-{}.tmp", uuid::Uuid::new_v4()));
        let result = (|| -> Res<()> {
            let mut file = std::fs::OpenOptions::new()
                .write(true)
                .create_new(true)
                .mode(0o600)
                .open(&tmp)
                .map_err(err)?;
            file.write_all(&bytes).map_err(err)?;
            file.sync_all().map_err(err)?;
            let name = path.file_name().ok_or("Invalid attachment destination")?;
            std::fs::rename(&tmp, resolved_parent.join(name)).map_err(err)?;
            Ok(())
        })();
        if result.is_err() {
            let _ = std::fs::remove_file(tmp);
        }
        result?;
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
        let backend = app.state::<Backend>();
        let generation = {
            let mut s = backend.store.lock().map_err(err)?;
            s.enforce_vault_lock();
            s.require_unlocked()?;
            s.generation
        };
        let image = remote_image::fetch(&url)?;
        let mut s = backend.store.lock().map_err(err)?;
        s.enforce_vault_lock();
        s.require_unlocked()?;
        if generation != s.generation {
            return Err("Mailbox locked or changed".into());
        }
        Ok(image)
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
        let backend = app.state::<Backend>();
        if backend.smoke{return Ok(None);}
        let generation = backend.store.lock().map_err(err)?.unlocked_generation()?;
        let Some(path)=app.dialog().file().add_filter("Pictures", &["png","jpg","jpeg","gif","webp"]).blocking_pick_file() else{return Ok(None);};
        let path=path.into_path().map_err(err)?;
        if !std::fs::metadata(&path).map_err(err)?.is_file(){return Err("Choose a regular image file".into());}
        let file=std::fs::File::open(&path).map_err(err)?;
        let mut bytes=Vec::new();file.take(750_001).read_to_end(&mut bytes).map_err(err)?;
        if bytes.len()>750_000{return Err("Choose an inline picture under 750 KB".into());}
        let mime=raster_kind(&bytes).ok_or_else(||"Choose a PNG, JPEG, GIF or WebP picture".to_string())?;
        backend.store.lock().map_err(err)?.require_generation(generation)?;
        Ok(Some(json!({"name":path.file_name().and_then(|n|n.to_str()).unwrap_or("Inline image"),"mime":mime,"data":base64::engine::general_purpose::STANDARD.encode(&bytes)})))
    }).await.map_err(err)?
}
// Reveal the initial window once. Locking reloads the WebView, not the
// process, and must never bring a minimized or hidden window to the front.
#[derive(Default)]
struct StartupWindow(AtomicBool);

fn reveal_startup_window(app: &tauri::AppHandle) -> Res<()> {
    let state = app.state::<StartupWindow>();
    if state.0.swap(true, Ordering::AcqRel) {
        return Ok(());
    }
    let result = app
        .get_webview_window("main")
        .ok_or_else(|| "Main window is unavailable".to_string())
        .and_then(|window| {
            window.show().map_err(err)?;
            // A window created hidden may not become key when shown.
            // Focus only on the first reveal, never on vault reload.
            if let Err(error) = window.set_focus() {
                eprintln!("Could not focus startup window: {error}");
            }
            Ok(())
        });
    if result.is_err() {
        state.0.store(false, Ordering::Release);
    }
    result
}

#[tauri::command]
fn startup_ready(app: tauri::AppHandle) -> Res<()> {
    reveal_startup_window(&app)
}

#[tauri::command]
fn quit_confirmed(app: tauri::AppHandle) {
    app.exit(0);
}
#[tauri::command]
fn smoke_mode(state: tauri::State<'_, Backend>) -> bool {
    state.smoke
}
// Only isolated --smoke-test profiles can inject idle samples. The actual
// monitor, continuous clock, persisted preference and lock event are unchanged.
#[tauri::command]
fn smoke_idle(state: tauri::State<'_, Backend>, seconds: u64) -> Res<()> {
    if !state.smoke || seconds > 600 {
        return Err("Idle injection is only available in smoke tests".into());
    }
    let mut store = state.store.lock().map_err(err)?;
    store.require_unlocked()?;
    store.smoke_idle = Some(seconds as f64);
    let (native_idle, source) = vault::native::idle();
    println!("Native idle probe: source={source}, seconds={native_idle:.1}");
    Ok(())
}
// Verify actual backend state while the WebView is minimized. Do not invoke
// vault status or any command that could enforce locking on behalf of the monitor.
#[tauri::command]
async fn smoke_minimized_lock(app: tauri::AppHandle) -> Res<()> {
    if !app.state::<Backend>().smoke {
        return Err("Minimized test is only available in smoke tests".into());
    }
    tauri::async_runtime::spawn_blocking(move || {
        let backend = app.state::<Backend>();
        let window = app
            .get_webview_window("main")
            .ok_or("Missing main window")?;
        {
            let mut store = backend.store.lock().map_err(err)?;
            store.require_unlocked()?;
            if store.data.prefs.vault_timeout != 1 || store.data.prefs.vault_screen_lock {
                return Err("Minimized test requires the isolated one-minute timeout".into());
            }
            store.smoke_idle = None;
            vault::native::configure_idle(1);
        }
        window.minimize().map_err(err)?;
        let result = (|| -> Res<()> {
            let start = std::time::Instant::now();
            while !window.is_minimized().map_err(err)? {
                if start.elapsed() >= Duration::from_secs(5) {
                    return Err("Native window did not minimize".into());
                }
                std::thread::sleep(Duration::from_millis(100));
            }
            // No injected idle value: exercise the native application clock.
            loop {
                let locked = {
                    let store = backend.store.lock().map_err(err)?;
                    store.db.is_none() && !store.vault.unlocked()
                };
                if locked {
                    if !window.is_minimized().map_err(err)? {
                        return Err("Window restored before automatic lock".into());
                    }
                    return Ok(());
                }
                if start.elapsed() >= Duration::from_secs(75) {
                    return Err("Backend did not lock while minimized".into());
                }
                std::thread::sleep(Duration::from_millis(200));
            }
        })();
        let restored = window.unminimize().map_err(err);
        result?;
        restored?;
        println!("Native monitor locked backend before restoring minimized window");
        Ok(())
    })
    .await
    .map_err(err)?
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
            std::thread::sleep(Duration::from_secs(300));
            eprintln!("Smoke test timed out");
            std::process::exit(1);
        });
    }
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_notification::init())
        .menu(|app| {
            use tauri::menu::{Menu, MenuItem, MenuItemKind};
            let menu = Menu::default(app)?;
            for (index, kind) in menu.items()?.into_iter().enumerate() {
                if let MenuItemKind::Submenu(edit) = kind {
                    // The default macOS application menu begins with About.
                    if cfg!(target_os = "macos") && index == 0 {
                        edit.insert(
                            &MenuItem::with_id(
                                app,
                                "mail-check-updates",
                                "Check for Updates",
                                true,
                                None::<&str>,
                            )?,
                            1,
                        )?;
                    }
                    if edit.text()? == "Edit" {
                        // Route Cmd+Z by the WebView's focused context. Keep
                        // the other standard macOS editing menu items.
                        edit.remove_at(0)?;
                        edit.insert(
                            &MenuItem::with_id(
                                app,
                                "mail-undo",
                                "Undo",
                                true,
                                Some("CmdOrCtrl+Z"),
                            )?,
                            0,
                        )?;
                        edit.insert(
                            &MenuItem::with_id(
                                app,
                                "mail-undo-delete",
                                "Undo Delete",
                                true,
                                None::<&str>,
                            )?,
                            1,
                        )?;
                        break;
                    }
                }
            }
            Ok(menu)
        })
        .on_menu_event(|app, event| {
            let name = match event.id().as_ref() {
                "mail-undo" => "mail-undo",
                "mail-undo-delete" => "mail-undo-delete",
                "mail-check-updates" => "mail-check-updates",
                _ => return,
            };
            if let Some(window) = app.get_webview_window("main") {
                if name == "mail-check-updates" {
                    let _ = window.show();
                    let _ = window.unminimize();
                    let _ = window.set_focus();
                }
                let _ = window.emit(name, ());
            }
        })
        .setup(move |app| {
            app.manage(StartupWindow::default());
            let dir = if smoke {
                std::env::temp_dir().join(format!("mailane-smoke-{}", uuid::Uuid::new_v4()))
            } else {
                // Keep the encrypted profile and instance lock across bundle-ID changes.
                let support = app.path().data_dir()?;
                support.join("com.mailane.desktop").join("v3")
            };
            let mut store = Store::locked(dir.clone()).map_err(std::io::Error::other)?;
            if smoke {
                store.smoke_idle = Some(0.0);
            }
            let diagnostics = Arc::new(diagnostics::Diagnostics::new(
                dir.join("logs"),
                &store.data.prefs,
            ));
            store.diagnostics = Some(diagnostics.clone());
            diagnostics.record("startup", Ok(()), 0);
            vault::native::observe_input();
            if !smoke {
                vault::native::observe();
            }
            app.manage(Backend {
                diagnostics,
                store: Mutex::new(store),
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
            }
            start_vault_monitor(app.handle().clone());
            // A broken or stalled frontend must not leave the app permanently
            // invisible. This fallback cannot unlock or read mailbox data.
            let handle = app.handle().clone();
            std::thread::spawn(move || {
                std::thread::sleep(Duration::from_secs(10));
                let startup_handle = handle.clone();
                let _ = handle.run_on_main_thread(move || {
                    if let Err(error) = reveal_startup_window(&startup_handle) {
                        eprintln!("Could not reveal startup window: {error}");
                    }
                });
            });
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
            check_updates,
            pick_inline_image,
            fetch_remote_image,
            startup_ready,
            quit_confirmed,
            smoke_mode,
            smoke_idle,
            smoke_minimized_lock,
            smoke_finish
        ])
        .build(tauri::generate_context!())
        .expect("Could not start Mailane")
        .run(|app, event| {
            if let tauri::RunEvent::ExitRequested { api, code, .. } = event {
                let backend = app.state::<Backend>();
                if code.is_none() && !backend.smoke && !vault::native::shutting_down() {
                    if let Some(window) = app.get_webview_window("main") {
                        api.prevent_exit();
                        let _ = window.show();
                        let _ = window.set_focus();
                        let confirm = backend.store.try_lock().map_or(true, |s| s.confirm_quit);
                        let _ = app.emit("mail-quit-requested", confirm);
                        return;
                    }
                }
                window_size::remember(app, true);
                if let Ok(mut store) = backend.store.try_lock() {
                    store.lock_storage();
                };
            }
        });
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn vault_idle_timeout_defaults_to_disabled_and_preserves_saved_choice() {
        let prefs = Prefs::default();
        assert_eq!(prefs.vault_timeout, 0);
        assert_eq!(prefs.vault_last_timeout, 5);
        assert!(!prefs.vault_screen_lock);
        let mut saved = serde_json::to_value(&prefs).unwrap();
        saved.as_object_mut().unwrap().remove("vault_timeout");
        saved.as_object_mut().unwrap().remove("vault_last_timeout");
        saved.as_object_mut().unwrap().remove("vault_screen_lock");
        let missing: Prefs = serde_json::from_value(saved.clone()).unwrap();
        assert_eq!(missing.vault_timeout, 0);
        assert_eq!(missing.vault_last_timeout, 5);
        assert!(!missing.vault_screen_lock);
        saved["vault_timeout"] = json!(15);
        saved["vault_screen_lock"] = json!(true);
        let explicit: Prefs = serde_json::from_value(saved).unwrap();
        assert_eq!(explicit.vault_timeout, 15);
        assert!(explicit.vault_screen_lock);
    }
    #[test]
    fn vault_lock_policy_handles_idle_wake_disabled_and_pending_auth() {
        assert!(!should_lock_vault(false, true, true, 1, 59.0, 60.0));
        assert!(!should_lock_vault(false, true, true, 1, 60.0, 59.0));
        assert!(should_lock_vault(false, true, true, 1, 60.0, 60.0));
        assert!(should_lock_vault(false, false, true, 1, 60.0, 60.0));
        assert!(!should_lock_vault(false, false, true, 0, 86400.0, 86400.0));
        assert!(!should_lock_vault(true, false, true, 0, 86400.0, 86400.0));
        assert!(should_lock_vault(true, true, true, 0, 0.0, 0.0));
        assert!(!should_lock_vault(false, true, true, 1, 60.0, -1.0));
        assert!(!should_lock_vault(false, true, true, 1, 60.0, f64::NAN));
        assert!(!should_lock_vault(
            false,
            true,
            true,
            1,
            60.0,
            f64::INFINITY
        ));
        assert!(!should_lock_vault(false, true, true, 5, 299.0, 900.0));
        assert!(!should_lock_vault(false, true, true, 5, 900.0, 299.0));
        assert!(should_lock_vault(false, true, true, 5, 300.0, 300.0));
        assert!(!should_lock_vault(false, true, true, 0, 900.0, 900.0));
        assert!(should_lock_vault(true, true, false, 0, 0.0, 0.0));
        assert!(!should_lock_vault(true, false, true, 0, 900.0, 900.0));
        assert!(should_lock_vault(true, false, true, 5, 900.0, 900.0));
        assert!(!should_lock_vault(false, true, false, 5, 900.0, 900.0));
    }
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
    fn credentials_not_in_state() {
        let a = validate_account(&input(), "id".into()).unwrap();
        assert!(!serde_json::to_string(&a).unwrap().contains("password"));
    }
    #[test]
    fn existing_preferences_default_update_checks() {
        let mut value = serde_json::to_value(Prefs::default()).unwrap();
        let object = value.as_object_mut().unwrap();
        object.remove("auto_update_check");
        object.remove("skipped_update_version");
        let prefs: Prefs = serde_json::from_value(value).unwrap();
        assert!(prefs.auto_update_check);
        assert!(prefs.skipped_update_version.is_empty());
    }

    #[test]
    fn existing_preferences_default_sidebar() {
        let p: Prefs =
            serde_json::from_value(json!({"ai":false,"pane":true,"theme":"system"})).unwrap();
        assert!(p.sidebar);
        assert!(!p.group_conversations);
        assert!(!p.compact);
        assert_eq!(p.interface_font_size, 13);
        assert_eq!(p.reading_font_size, 14);
        assert!(!p.show_sender_avatars);
        assert!(!p.show_message_preview);
        assert!(!p.sender_email_only);
        assert!(!Prefs::default().show_sender_avatars);
        assert!(!Prefs::default().show_message_preview);
        assert_eq!(p.notification_tone, "default");
    }

    #[test]
    fn notification_tones_migrate_and_preserve_valid_choices() {
        for tone in ["Glass", "Ping", "Pop", "Purr", "Tink", "invalid"] {
            let mut value = serde_json::to_value(Prefs::default()).unwrap();
            value["notification_tone"] = json!(tone);
            let prefs: Prefs = serde_json::from_value(value).unwrap();
            assert_eq!(prefs.notification_tone, "default");
        }
        for tone in NOTIFICATION_TONES {
            let mut value = serde_json::to_value(Prefs::default()).unwrap();
            value["notification_tone"] = json!(tone);
            let prefs: Prefs = serde_json::from_value(value).unwrap();
            assert_eq!(prefs.notification_tone, tone);
        }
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
    fn locked_startup_quit_preference_defaults_safely() {
        let dir = std::env::temp_dir().join(uuid::Uuid::new_v4().to_string());
        std::fs::create_dir(&dir).unwrap();
        assert!(read_quit_confirmation(&dir));
        cache_quit_confirmation(&dir, false).unwrap();
        assert!(!read_quit_confirmation(&dir));
        cache_quit_confirmation(&dir, true).unwrap();
        assert!(read_quit_confirmation(&dir));
        std::fs::write(dir.join("confirm-quit"), "bad").unwrap();
        assert!(read_quit_confirmation(&dir));
        std::fs::remove_dir_all(dir).unwrap();
    }
    #[test]
    fn password_only_mailbox_lifecycle_and_durable_data() {
        let dir = std::env::temp_dir().join(uuid::Uuid::new_v4().to_string());
        let pw = "local test master password";
        let marker = "PRIVATE_SYNTHETIC_PRODUCTION_MAILANE";
        let draft_id = uuid::Uuid::new_v4().to_string();
        let cache_id = bucket("a", "INBOX");
        {
            let mut store = Store::locked(dir.clone()).unwrap();
            assert!(store.db.is_none());
            assert!(!dir.join("mailane.sqlite3").exists());
            assert!(store.request("state", json!({}), false).is_err());
            store.unlock_storage(pw, true).unwrap();
            let mut next = store.data.clone();
            next.accounts
                .push(validate_account(&input(), "a".into()).unwrap());
            next.accounts
                .push(validate_account(&input(), "b".into()).unwrap());
            next.cache.insert(cache_id.clone(), json!({"rows":[{"accountId":"a","folder":"INBOX","uidValidity":"1","uid":1,"subject":marker}]}));
            store.vault.put("a", Some("mail-secret")).unwrap();
            store.vault.put("b", Some("other-secret")).unwrap();
            store.save(next).unwrap();
            let db = store.db.as_ref().unwrap();
            drafts::request(db, "draftSave", json!({"draftId":draft_id,"accountId":"a","mode":"new","subject":marker,"html":marker,"files":[]})).unwrap();
            delivery::start(db, "sent", "a", "endpoint", marker.as_bytes()).unwrap();
            delivery::finish(db, "sent", "accepted").unwrap();
            store
                .request(
                    "prefs",
                    json!({"confirm_quit":false,"reader_position":"bottom","list_height":260}),
                    false,
                )
                .unwrap();
            store
                .request("prefs", json!({"vault_timeout":15}), false)
                .unwrap();
            store
                .request("prefs", json!({"vault_timeout":0}), false)
                .unwrap();
            assert_eq!(store.data.prefs.vault_timeout, 0);
            assert_eq!(store.data.prefs.vault_last_timeout, 15);
            let prefs = json!({"vault_timeout":5});
            assert!(store.request("prefs", prefs, false).is_ok());
            store
                .request(
                    "prefs",
                    json!({"vault_timeout":1,"vault_screen_lock":false}),
                    false,
                )
                .unwrap();
            assert_eq!(store.data.prefs.vault_timeout, 1);
            assert_eq!(store.data.prefs.vault_last_timeout, 1);
            assert!(!store.data.prefs.vault_screen_lock);
            store
                .request(
                    "prefs",
                    json!({"vault_timeout":0,"vault_screen_lock":true}),
                    false,
                )
                .unwrap();
            assert_eq!(store.data.prefs.vault_timeout, 0);
            assert!(store.data.prefs.vault_screen_lock);
            store
                .request(
                    "prefs",
                    json!({"vault_timeout":0,"vault_screen_lock":false}),
                    false,
                )
                .unwrap();
            assert_eq!(store.data.prefs.vault_timeout, 0);
            assert!(!store.data.prefs.vault_screen_lock);
            store
                .request(
                    "prefs",
                    json!({"interface_font_size":16,"reading_font_size":18,"compact":false,"spacious":true,"group_conversations":false}),
                    false,
                )
                .unwrap();
            store
                .request(
                    "prefs",
                    json!({"interface_font_size":999,"reading_font_size":17}),
                    false,
                )
                .unwrap();
            assert_eq!(store.data.prefs.interface_font_size, 16);
            assert_eq!(store.data.prefs.reading_font_size, 18);
            store
                .request(
                    "prefs",
                    json!({"show_sender_avatars":true,"show_message_preview":true}),
                    false,
                )
                .unwrap();
            store
                .request(
                    "prefs",
                    json!({"show_sender_avatars":"false","show_message_preview":1}),
                    false,
                )
                .unwrap();
            assert!(store.data.prefs.show_sender_avatars);
            assert!(store.data.prefs.show_message_preview);
            store
                .request("prefs", json!({"sender_email_only":true}), false)
                .unwrap();
            store
                .request("prefs", json!({"sender_email_only":"false"}), false)
                .unwrap();
            assert!(store.data.prefs.sender_email_only);
            store
                .request("prefs", json!({"notification_tone":"marimba"}), false)
                .unwrap();
            let invalid_tone = json!({"notification_tone":"../../invalid"});
            store.request("prefs", invalid_tone, false).unwrap();
            assert_eq!(store.data.prefs.notification_tone, "marimba");
            let generation = store.unlocked_generation().unwrap();
            store.lock_storage();
            assert!(store.require_generation(generation).is_err());
            assert!(store.db.is_none());
            assert!(store.data.cache.is_empty());
            assert!(store.data.accounts.is_empty());
            assert!(store.vault.get("a").is_err());
            assert!(store.unlock_storage("wrong password", false).is_err());
            assert!(store.db.is_none());
            store.unlock_storage(pw, false).unwrap();
            assert!(store.require_generation(generation).is_err());
            let new_generation = store.unlocked_generation().unwrap();
            assert!(store.require_generation(new_generation).is_ok());
            store.lock_storage();
        }
        {
            let mut store = Store::locked(dir.clone()).unwrap();
            assert!(!store.confirm_quit);
            assert!(store.db.is_none());
            assert!(!store.vault.unlocked());
            store.unlock_storage(pw, false).unwrap();
            assert_eq!(store.data.cache[&cache_id]["rows"][0]["subject"], marker);
            let db = store.db.as_ref().unwrap();
            assert_eq!(
                drafts::request(db, "draftGet", json!({"draftId":draft_id,"accountId":"a"}))
                    .unwrap()["subject"],
                marker
            );
            assert_eq!(
                delivery::accepted_copy(db, "a", "endpoint", "sent").unwrap(),
                marker.as_bytes()
            );
            assert!(!store.data.prefs.confirm_quit);
            assert_eq!(store.data.prefs.reader_position, "bottom");
            assert_eq!(store.data.prefs.list_height, Some(260));
            assert_eq!(store.data.prefs.interface_font_size, 16);
            assert_eq!(store.data.prefs.reading_font_size, 18);
            assert!(store.data.prefs.spacious);
            assert!(store.data.prefs.show_sender_avatars);
            assert!(store.data.prefs.show_message_preview);
            assert!(store.data.prefs.sender_email_only);
            assert_eq!(store.data.prefs.notification_tone, "marimba");
            assert!(!store.data.prefs.compact);
            assert!(!store.data.prefs.group_conversations);
            assert_eq!(store.data.prefs.vault_timeout, 0);
            assert_eq!(store.data.prefs.vault_last_timeout, 1);
            assert!(!store.data.prefs.vault_screen_lock);
            assert_eq!(store.vault.get("a").unwrap().as_str(), "mail-secret");
            store
                .request(
                    "removeAccount",
                    json!({"id":"a","clearCredentials":true}),
                    false,
                )
                .unwrap();
            assert!(store.vault.get("a").is_err());
            assert_eq!(store.vault.get("b").unwrap().as_str(), "other-secret");
            assert_eq!(store.data.accounts.len(), 1);
        }
        let bytes = std::fs::read(dir.join("mailane.sqlite3")).unwrap();
        assert!(!bytes.windows(marker.len()).any(|w| w == marker.as_bytes()));
        std::fs::remove_file(dir.join("mailane.sqlite3")).unwrap();
        let mut store = Store::locked(dir.clone()).unwrap();
        assert!(store.unlock_storage(pw, false).is_err());
        assert!(!dir.join("mailane.sqlite3").exists());
        drop(store);
        std::fs::remove_dir_all(dir).unwrap();
    }
}

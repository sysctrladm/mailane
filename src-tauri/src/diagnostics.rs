//! Structured diagnostics: no request payloads, raw errors, account data or message content.
use super::{err, Prefs, Res};
use std::{
    fs::{self, OpenOptions},
    io::Write,
    os::unix::fs::{DirBuilderExt, MetadataExt, OpenOptionsExt},
    path::{Path, PathBuf},
    sync::Mutex,
    time::{SystemTime, UNIX_EPOCH},
};
const LIMIT: u64 = 50 * 1024 * 1024;
const SEGMENT_LIMIT: u64 = 1024 * 1024;
const EVENTS: &[&str] = &[
    "vault",
    "vaultLock",
    "vaultAutoLock",
    "vaultIdleSample",
    "vaultTimerPolicy",
    "vaultMonitorBusy",
    "vaultMonitorGap",
    "vaultLockEvent",
    "vaultUiGate",
    "vaultReconcileFailed",
    "startup",
    "updateCheckAutomatic",
    "updateCheckManual",
    "updateAvailable",
    "updateNotificationShown",
    "updatePresentationFailed",
    "state",
    "prefs",
    "saveAccount",
    "removeAccount",
    "folders",
    "cachedFolders",
    "sync",
    "syncSummary",
    "ackNew",
    "cache",
    "read",
    "action",
    "signature",
    "attachment",
    "send",
    "draftSave",
    "draftList",
    "draftGet",
    "draftDelete",
    "folderVisibility",
    "createFolder",
    "renameFolder",
    "deleteFolder",
    "editor_error",
    "frontend_error",
    "notification",
    "previewSound",
    "background_sync",
    "keychain",
    "keychain_migration",
    "sqlite",
    "file_picker",
    "save_file",
    "bulk_action",
    "bulkAction",
    "page",
    "sent_copy",
    "starredPage",
    "starredCache",
    "conversationHeaders",
    "conversationSearch",
    "forwardAttachments",
    "deliverySummary",
    "deliveryRecovery",
    "retrySentCopy",
    "dismissDelivery",
    "vault_unlock",
    "vault_enrollment",
    "vault_backup",
    "vault_restore",
];
fn now() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_secs()
}
fn category(error: &str) -> &'static str {
    let e = error.to_ascii_lowercase();
    if e == "touch_id_missing_entitlement" {
        "touch_id_missing_entitlement"
    } else if e.contains("sync already running") || e.contains("update check is already running") {
        "already_running"
    } else if e.contains("timeout") || e.contains("timed out") {
        "timeout"
    } else if e.contains("keychain") || e.contains("credential") || e.contains("password") {
        "credentials"
    } else if e.contains("auth") || e.contains("login") {
        "authentication"
    } else if e.contains("tls") || e.contains("certificate") {
        "tls"
    } else if e.contains("connect") || e.contains("network") {
        "connection"
    } else if e.contains("uid") || e.contains("mailbox changed") {
        "mailbox_state"
    } else if e.contains("database") || e.contains("sqlite") || e.contains("store") {
        "local_storage"
    } else {
        "operation_failed"
    }
}
#[derive(Clone)]
struct Config {
    enabled: bool,
    level: String,
    days: u64,
}
impl From<&Prefs> for Config {
    fn from(p: &Prefs) -> Self {
        Self {
            enabled: p.debug_logging,
            level: p.log_level.clone(),
            days: p.log_days.clamp(1, 30),
        }
    }
}
pub struct Diagnostics {
    dir: PathBuf,
    config: Mutex<Config>,
}
// Legacy day-only files are segment zero. New files are numbered per day.
fn log_key(path: &Path) -> Option<(u64, u64)> {
    let name = path
        .file_name()?
        .to_str()?
        .strip_prefix("mailane-")?
        .strip_suffix(".log")?;
    match name.split_once('-') {
        Some((day, segment)) => Some((day.parse().ok()?, segment.parse().ok()?)),
        None => Some((name.parse().ok()?, 0)),
    }
}
fn files(dir: &Path) -> Vec<(PathBuf, u64, u64)> {
    let mut files = Vec::new();
    if let Ok(entries) = fs::read_dir(dir) {
        for entry in entries.flatten() {
            let path = entry.path();
            let Some((day, _)) = log_key(&path) else {
                continue;
            };
            if entry.file_type().is_ok_and(|t| t.is_file()) {
                if let Ok(meta) = entry.metadata() {
                    files.push((path, day, meta.len()));
                }
            }
        }
    }
    files.sort_by_key(|x| log_key(&x.0));
    files
}
impl Diagnostics {
    pub fn new(dir: PathBuf, p: &Prefs) -> Self {
        let d = Self {
            dir,
            config: Mutex::new(p.into()),
        };
        d.prune();
        d
    }
    fn ensure(&self) -> Res<()> {
        fs::DirBuilder::new()
            .recursive(true)
            .mode(0o700)
            .create(&self.dir)
            .map_err(err)
    }
    pub fn configure(&self, p: &Prefs) {
        if let Ok(mut c) = self.config.lock() {
            *c = p.into();
        }
        self.prune();
    }
    fn prune_locked(&self, c: &Config, extra: u64) {
        let mut f = files(&self.dir);
        let today = now() / 86400;
        f.retain(|(p, day, _)| {
            if today.saturating_sub(*day) >= c.days {
                fs::remove_file(p).is_err()
            } else {
                true
            }
        });
        let mut bytes = f.iter().map(|x| x.2).sum::<u64>();
        for (p, _, len) in f {
            if bytes.saturating_add(extra) <= LIMIT {
                break;
            }
            if fs::remove_file(p).is_ok() {
                bytes = bytes.saturating_sub(len);
            }
        }
    }
    fn prune(&self) {
        if let Ok(c) = self.config.lock() {
            self.prune_locked(&c, 0);
        }
    }
    pub fn record_idle(&self, idle: f64, source: i32, elapsed: f64, timeout: u64, lock: bool) {
        let source = match source {
            1 => "iohid",
            2 => "coregraphics",
            3 => "wake",
            4 => "smoke",
            5 => "app_active",
            6 => "screen_sleep_session",
            7 => "app_background",
            8 => "app_minimized",
            _ => "unavailable",
        };
        let remaining = (timeout as f64 * 60.0 - idle).max(0.0);
        let details = format!(
            " source={source} idle_seconds={idle:.1} session_seconds={elapsed:.1} timeout_minutes={timeout} lock={lock} remaining_seconds={remaining:.1}"
        );
        self.record_with_details("vaultIdleSample", Ok(()), 0, &details);
    }
    pub fn record_vault_policy(&self, prefs: &Prefs) {
        let details = format!(
            " mode=application timeout_minutes={} screen_lock={}",
            prefs.vault_timeout, prefs.vault_screen_lock
        );
        self.record_with_details("vaultTimerPolicy", Ok(()), 0, &details);
    }
    pub fn record_vault_operation(&self, op: &str, outcome: Result<(), &str>, ms: u128) {
        let allowed = [
            "create",
            "unlock",
            "unlockTouch",
            "enableTouch",
            "disableTouch",
            "lock",
            "changePassword",
            "export",
            "import",
            "purgeOrphans",
        ];
        let operation = allowed.iter().find(|&&name| name == op).copied();
        let operation = operation.unwrap_or("unknown");
        let event = if operation == "lock" {
            "vaultLock"
        } else {
            "vault"
        };
        let details = format!(" operation={operation}");
        self.record_with_details(event, outcome, ms, &details);
    }
    pub fn record(&self, event: &str, outcome: Result<(), &str>, ms: u128) {
        self.record_with_details(event, outcome, ms, "");
    }
    fn record_with_details(&self, event: &str, outcome: Result<(), &str>, ms: u128, details: &str) {
        if !EVENTS.contains(&event) {
            return;
        }
        let Ok(c) = self.config.lock() else { return };
        let (level, kind) = match outcome {
            Err(e) => {
                let cat = category(e);
                (
                    if cat == "already_running" {
                        "WARN"
                    } else {
                        "ERROR"
                    },
                    cat,
                )
            }
            Ok(()) => {
                if matches!(event, "state" | "syncSummary") {
                    ("TRACE", "ok")
                } else if matches!(event, "cache" | "cachedFolders" | "draftList" | "draftGet") {
                    ("DEBUG", "ok")
                } else {
                    ("INFO", "ok")
                }
            }
        };
        let essential = matches!(level, "ERROR" | "WARN");
        if !essential
            && (!c.enabled
                || c.level == "error"
                || (c.level == "info" && matches!(level, "DEBUG" | "TRACE"))
                || (c.level != "trace" && level == "TRACE"))
        {
            return;
        }
        let line = format!(
            "{} {} {} {} duration_ms={} operation_id={}{}\n",
            now(),
            level,
            event,
            kind,
            ms,
            uuid::Uuid::new_v4(),
            details
        );
        if self.ensure().is_err() {
            eprintln!("Mailane diagnostic directory unavailable");
            return;
        }
        self.prune_locked(&c, line.len() as u64);
        let day = now() / 86400;
        let retained = files(&self.dir);
        let bytes = retained.iter().map(|x| x.2).sum::<u64>();
        if bytes.saturating_add(line.len() as u64) > LIMIT {
            eprintln!("Mailane diagnostic storage limit could not be enforced");
            return;
        }
        let last = retained.iter().rev().find(|x| x.1 == day);
        let path = match last {
            Some((path, _, size)) if size.saturating_add(line.len() as u64) <= SEGMENT_LIMIT => {
                path.clone()
            }
            Some((path, _, _)) => {
                let Some(segment) = log_key(path).and_then(|(_, n)| n.checked_add(1)) else {
                    return;
                };
                self.dir.join(format!("mailane-{day}-{segment}.log"))
            }
            None => self.dir.join(format!("mailane-{day}-1.log")),
        };
        if let Ok(mut f) = OpenOptions::new()
            .create(true)
            .append(true)
            .mode(0o600)
            .open(path)
        {
            if f.write_all(line.as_bytes()).is_err() {
                eprintln!("Mailane diagnostic write failed");
            }
        } else {
            eprintln!("Mailane diagnostic log could not be opened");
        }
    }
    pub fn read_page(&self, cursor: &serde_json::Value) -> Res<serde_json::Value> {
        let c = self.config.lock().map_err(err)?;
        self.prune_locked(&c, 0);
        let mut lines = Vec::new();
        let mut next = serde_json::Value::Null;
        let mut started = cursor.is_null();
        let retained = files(&self.dir);
        let total_files = retained.len();
        for (index, (p, day, _)) in retained.into_iter().rev().enumerate() {
            if !started
                && (cursor["day"].as_u64() != Some(day)
                    || cursor["file"].as_str() != p.file_name().and_then(|v| v.to_str()))
            {
                continue;
            }
            let meta = fs::metadata(&p).map_err(err)?;
            let s = fs::read_to_string(&p).map_err(err)?;
            let end = if !started {
                started = true;
                let offset = cursor["offset"]
                    .as_u64()
                    .and_then(|v| usize::try_from(v).ok())
                    .ok_or("Invalid log cursor")?;
                if cursor["inode"].as_str() != Some(meta.ino().to_string().as_str())
                    || offset > s.len()
                    || !s.is_char_boundary(offset)
                {
                    return Err("Log history changed; return to latest logs".into());
                }
                offset
            } else {
                s.len()
            };
            let mut offset = end;
            for line in s[..end].split_inclusive('\n').rev() {
                offset -= line.len();
                let line = line.trim_end_matches(['\r', '\n']);
                if line.is_empty() {
                    continue;
                }
                lines.push(line.to_owned());
                if lines.len() >= 2000 {
                    if offset > 0 || index + 1 < total_files {
                        next = serde_json::json!({"day":day,"file":p.file_name().and_then(|v| v.to_str()),"inode":meta.ino().to_string(),"offset":offset});
                    }
                    break;
                }
            }
            if lines.len() >= 2000 {
                break;
            }
        }
        if !started {
            return Err("Log history expired; return to latest logs".into());
        }
        lines.reverse();
        Ok(serde_json::json!({"text":lines.join("\n"),"next":next}))
    }
    pub fn stats(&self) -> Res<serde_json::Value> {
        let c = self.config.lock().map_err(err)?;
        self.prune_locked(&c, 0);
        let bytes = files(&self.dir).iter().map(|x| x.2).sum::<u64>();
        Ok(serde_json::json!({"bytes": bytes, "limit": LIMIT}))
    }
    pub fn read(&self) -> Res<String> {
        Ok(self.read_page(&serde_json::Value::Null)?["text"]
            .as_str()
            .unwrap_or("")
            .to_owned())
    }
    pub fn clear(&self) -> Res<()> {
        let _c = self.config.lock().map_err(err)?;
        for (p, _, _) in files(&self.dir) {
            fs::remove_file(p).map_err(err)?;
        }
        Ok(())
    }
    pub fn open_folder(&self) -> Res<()> {
        self.ensure()?;
        let status = std::process::Command::new("/usr/bin/open")
            .arg(&self.dir)
            .status()
            .map_err(err)?;
        if status.success() {
            Ok(())
        } else {
            Err("Could Not Open Logs Folder".into())
        }
    }
    pub fn export(&self, destination: &Path) -> Res<()> {
        let c = self.config.lock().map_err(err)?;
        self.prune_locked(&c, 0);
        let mut all = String::new();
        for (p, _, _) in files(&self.dir) {
            all.push_str(&fs::read_to_string(p).map_err(err)?);
        }
        drop(c);
        let temp = self.dir.join(format!("export-{}", uuid::Uuid::new_v4()));
        self.ensure()?;
        fs::DirBuilder::new()
            .mode(0o700)
            .create(&temp)
            .map_err(err)?;
        let result = (|| -> Res<()> {
            let system = std::process::Command::new("/usr/bin/sw_vers")
                .arg("-productVersion")
                .output()
                .ok()
                .map(|o| String::from_utf8_lossy(&o.stdout).trim().to_owned())
                .unwrap_or_default();
            fs::write(temp.join("application.log"), &all).map_err(err)?;
            fs::write(
                temp.join("frontend.log"),
                all.lines()
                    .filter(|l| l.contains(" frontend_error ") || l.contains(" editor_error "))
                    .collect::<Vec<_>>()
                    .join("\n"),
            )
            .map_err(err)?;
            fs::write(
                temp.join("errors.log"),
                all.lines()
                    .filter(|l| l.contains(" ERROR "))
                    .collect::<Vec<_>>()
                    .join("\n"),
            )
            .map_err(err)?;
            for (name, events) in [
                (
                    "mail-engine.log",
                    &[
                        "sync",
                        "background_sync",
                        "send",
                        "sent_copy",
                        "page",
                        "starredPage",
                        "action",
                        "bulkAction",
                        "forwardAttachments",
                    ][..],
                ),
                (
                    "vault.log",
                    &[
                        "vault",
                        "vaultLock",
                        "vaultAutoLock",
                        "vaultIdleSample",
                        "vaultTimerPolicy",
                        "vaultMonitorBusy",
                        "vaultMonitorGap",
                        "vaultLockEvent",
                        "vaultUiGate",
                        "vaultReconcileFailed",
                        "vault_unlock",
                        "vault_enrollment",
                        "vault_backup",
                        "vault_restore",
                        "keychain",
                        "keychain_migration",
                    ][..],
                ),
            ] {
                let selected = all
                    .lines()
                    .filter(|line| {
                        line.split_whitespace()
                            .nth(2)
                            .is_some_and(|event| events.contains(&event))
                    })
                    .collect::<Vec<_>>()
                    .join("\n");
                fs::write(temp.join(name), selected).map_err(err)?;
            }
            let mut timings = std::collections::BTreeMap::<String, (u64, u128, u128, u64)>::new();
            for line in all.lines() {
                let fields = line.split_whitespace().collect::<Vec<_>>();
                if fields.len() < 5 || !EVENTS.contains(&fields[2]) {
                    continue;
                }
                if let Some(ms) = fields[4]
                    .strip_prefix("duration_ms=")
                    .and_then(|v| v.parse::<u128>().ok())
                {
                    let entry = timings.entry(fields[2].to_owned()).or_default();
                    entry.0 += 1;
                    entry.1 = entry.1.saturating_add(ms);
                    entry.2 = entry.2.max(ms);
                    if fields[1] == "ERROR" {
                        entry.3 += 1;
                    }
                }
            }
            let performance: serde_json::Map<String,serde_json::Value> = timings.into_iter().map(|(event,(count,total,max,errors))| (event,serde_json::json!({"count":count,"meanMs":(total/count.max(1) as u128).min(u64::MAX as u128) as u64,"maxMs":max.min(u64::MAX as u128) as u64,"errors":errors}))).collect();
            fs::write(
                temp.join("performance.json"),
                serde_json::to_vec_pretty(&performance).map_err(err)?,
            )
            .map_err(err)?;
            fs::write(temp.join("system-info.json"),serde_json::json!({"version":env!("CARGO_PKG_VERSION"),"macOS":system,"architecture":std::env::consts::ARCH}).to_string()).map_err(err)?;
            fs::write(temp.join("diagnostics-summary.txt"),"Mailane structured diagnostics. Times are UTC Unix seconds. No request payloads or raw error strings are collected. vaultTimerPolicy records timer configuration. vaultIdleSample shows the app inactivity clock, remaining time and lock decision; vaultAutoLock confirms backend closure, vaultLockEvent reports event dispatch, and vaultUiGate reports unlock screen rendering. vaultMonitorBusy and vaultMonitorGap identify delayed checks.\n").map_err(err)?;
            let archive = temp.join("report.zip");
            let status = std::process::Command::new("/usr/bin/zip")
                .current_dir(&temp)
                .args([
                    "-q",
                    "report.zip",
                    "application.log",
                    "frontend.log",
                    "errors.log",
                    "mail-engine.log",
                    "vault.log",
                    "performance.json",
                    "system-info.json",
                    "diagnostics-summary.txt",
                ])
                .status()
                .map_err(err)?;
            if !status.success() {
                return Err("Could Not Create Debug Report".into());
            }
            fs::copy(archive, destination).map_err(err)?;
            Ok(())
        })();
        let _ = fs::remove_dir_all(temp);
        result
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn logs_never_contain_error_or_event_payload() {
        let dir = std::env::temp_dir().join(uuid::Uuid::new_v4().to_string());
        let p = Prefs {
            debug_logging: true,
            ..Prefs::default()
        };
        let d = Diagnostics::new(dir.clone(), &p);
        d.record(
            "send",
            Err("authentication failed secret@example.com hunter2"),
            15,
        );
        d.record("secret@example.com", Ok(()), 0);
        d.record_idle(60.0, 8, 61.0, 1, true);
        d.record_vault_policy(&p);
        d.record_vault_policy(&Prefs {
            vault_screen_lock: true,
            ..p.clone()
        });
        d.record_vault_policy(&Prefs {
            vault_timeout: 15,
            ..p
        });
        d.record_vault_operation("unlock", Err("password failed secret@example.com"), 12);
        d.record_vault_operation("secret@example.com", Ok(()), 0);
        d.record("vaultLockEvent", Ok(()), 0);
        d.record("vaultUiGate", Ok(()), 0);
        let log = d.read().unwrap();
        assert!(log.contains("source=app_minimized idle_seconds=60.0"));
        assert!(log.contains("session_seconds=61.0 timeout_minutes=1 lock=true"));
        assert!(log.contains("remaining_seconds=0.0"));
        assert!(log.contains("mode=application timeout_minutes=0 screen_lock=false"));
        assert!(log.contains("mode=application timeout_minutes=0 screen_lock=true"));
        assert!(log.contains("mode=application timeout_minutes=15 screen_lock=false"));
        assert!(log.contains("operation=unlock"));
        assert!(log.contains("operation=unknown"));
        assert!(log.contains("vaultLockEvent ok"));
        assert!(log.contains("vaultUiGate ok"));
        assert!(log.contains("send authentication"));
        assert!(!log.contains("secret") && !log.contains("hunter2"));
        d.clear().unwrap();
        assert!(d.read().unwrap().is_empty());
        let _ = fs::remove_dir_all(dir);
    }
}

#[cfg(test)]
#[test]
fn touch_id_category_is_allowlisted() {
    assert_eq!(
        category("touch_id_missing_entitlement"),
        "touch_id_missing_entitlement"
    );
    assert_ne!(
        category("touch_id_missing_entitlement private payload"),
        "touch_id_missing_entitlement"
    );
}

#[cfg(test)]
#[test]
fn older_log_page_stays_stable_when_new_entries_arrive() {
    let dir = std::env::temp_dir().join(uuid::Uuid::new_v4().to_string());
    let d = Diagnostics::new(dir.clone(), &Prefs::default());
    d.ensure().unwrap();
    let path = dir.join(format!("mailane-{}.log", now() / 86400));
    let content = (0..2005)
        .map(|i| format!("event-{i}\n"))
        .collect::<String>();
    fs::write(&path, content).unwrap();
    let latest = d.read_page(&serde_json::Value::Null).unwrap();
    assert_eq!(latest["text"].as_str().unwrap().lines().count(), 2000);
    let mut f = OpenOptions::new().append(true).open(&path).unwrap();
    f.write_all(b"new-event\n").unwrap();
    let older = d.read_page(&latest["next"]).unwrap();
    assert_eq!(
        older["text"].as_str().unwrap(),
        "event-0\nevent-1\nevent-2\nevent-3\nevent-4"
    );
    assert!(older["next"].is_null());
    fs::remove_dir_all(dir).unwrap();
}

#[cfg(test)]
#[test]
fn essential_events_survive_disabled_debug_and_trace_is_opt_in() {
    let dir = std::env::temp_dir().join(uuid::Uuid::new_v4().to_string());
    let mut prefs = Prefs::default();
    let d = Diagnostics::new(dir.clone(), &prefs);
    d.record("send", Err("private authentication details"), 1);
    d.record("sync", Err("sync already running"), 1);
    d.record("send", Ok(()), 1);
    let text = d.read().unwrap();
    assert!(text.contains("ERROR send authentication"));
    assert!(text.contains("WARN sync already_running"));
    assert!(!text.contains("private") && !text.contains("INFO send"));
    prefs.debug_logging = true;
    d.configure(&prefs);
    d.record("state", Ok(()), 1);
    assert!(!d.read().unwrap().contains("TRACE state"));
    prefs.log_level = "trace".into();
    d.configure(&prefs);
    d.record("state", Ok(()), 1);
    assert!(d.read().unwrap().contains("TRACE state"));
    assert!(d.stats().unwrap()["bytes"].as_u64().unwrap() > 0);
    d.clear().unwrap();
    assert_eq!(d.stats().unwrap()["bytes"].as_u64(), Some(0));
    fs::remove_dir_all(dir).unwrap();
}

#[cfg(test)]
#[test]
fn rotation_preserves_older_segments_and_legacy_logs() {
    let dir = std::env::temp_dir().join(uuid::Uuid::new_v4().to_string());
    let d = Diagnostics::new(dir.clone(), &Prefs::default());
    d.ensure().unwrap();
    let day = now() / 86400;
    let legacy = dir.join(format!("mailane-{day}.log"));
    fs::write(&legacy, "legacy\n".repeat(150_000)).unwrap();
    d.record("send", Err("timeout"), 1);
    assert!(dir.join(format!("mailane-{day}-1.log")).exists());
    let page = d.read_page(&serde_json::Value::Null).unwrap();
    assert!(page["text"]
        .as_str()
        .unwrap()
        .contains("ERROR send timeout"));
    assert!(page["text"].as_str().unwrap().contains("legacy"));
    assert!(!page["next"].is_null());
    fs::remove_dir_all(dir).unwrap();
}

#[cfg(test)]
#[test]
fn retention_and_cap_remove_oldest_segments() {
    let dir = std::env::temp_dir().join(uuid::Uuid::new_v4().to_string());
    let d = Diagnostics::new(dir.clone(), &Prefs::default());
    d.ensure().unwrap();
    let day = now() / 86400;
    let expired = dir.join(format!("mailane-{}.log", day - 7));
    let old = dir.join(format!("mailane-{}-1.log", day - 1));
    let recent = dir.join(format!("mailane-{day}-1.log"));
    fs::write(&expired, "expired\n").unwrap();
    fs::File::create(&old).unwrap().set_len(LIMIT).unwrap();
    fs::write(&recent, "recent\n").unwrap();
    assert_eq!(d.stats().unwrap()["bytes"].as_u64(), Some(7));
    assert!(!expired.exists() && !old.exists() && recent.exists());
    fs::remove_dir_all(dir).unwrap();
}

use crate::{bucket, err, mail, text, Account, Backend, Prefs, Res, Store};
use serde_json::{json, Value};
use std::{
    collections::{HashMap, HashSet},
    ffi::{c_char, CStr, CString, OsStr},
    os::unix::ffi::OsStrExt,
    path::PathBuf,
    sync::Mutex,
    time::{Duration, SystemTime, UNIX_EPOCH},
};
use tauri::{Emitter, Manager};
use tauri_plugin_notification::NotificationExt;

pub fn now() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_secs()
}
fn ids(v: &Value) -> HashSet<u64> {
    v.as_array()
        .into_iter()
        .flatten()
        .filter_map(Value::as_u64)
        .collect()
}
// UIDVALIDITY changes invalidate the previous baseline. First sync is silent.
pub fn track_new(old: &Value, fresh: &mut Value, unseen: &HashSet<u64>) -> Vec<u64> {
    let same = old["uidValidity"].is_string() && old["uidValidity"] == fresh["uidValidity"];
    let previous = old["highWater"].as_u64();
    let mut pending = if same && previous.is_some() {
        ids(&old["newUids"])
    } else {
        HashSet::new()
    };
    let mut arrived = Vec::new();
    if let Some(high) = previous.filter(|_| same) {
        for &uid in unseen {
            if uid > high {
                pending.insert(uid);
                arrived.push(uid);
            }
        }
    }
    pending.retain(|uid| unseen.contains(uid));
    let mut pending: Vec<_> = pending.into_iter().collect();
    pending.sort_unstable();
    arrived.sort_unstable();
    fresh["newUids"] = json!(pending);
    fresh["newCount"] = json!(pending.len());
    arrived
}
// Counts use the full FLAGGED search from synchronized folders, not the
// limited message list. Legacy caches give a lower bound until refreshed.
fn todo_summary(data: &crate::Data, account: &str) -> (usize, bool) {
    let mut count = 0;
    let mut known = HashSet::new();
    let mut complete = true;
    for (k, cache) in &data.cache {
        let Ok(parts) = serde_json::from_str::<Vec<String>>(k) else {
            continue;
        };
        if parts.len() != 2 || parts[0] != account {
            continue;
        }
        if let Some(uids) = cache["todoUids"].as_array() {
            count += uids.len();
            if cache["syncedAt"].as_u64().is_some() {
                known.insert(parts[1].clone());
            } else {
                complete = false;
            }
        } else {
            complete = false;
            count += cache["rows"]
                .as_array()
                .into_iter()
                .flatten()
                .filter(|row| row["star"].as_bool() == Some(true))
                .count();
        }
    }
    complete &= known.contains("INBOX")
        && data
            .folder_lists
            .get(account)
            .and_then(Value::as_array)
            .is_some_and(|folders| folders.iter().all(|f| known.contains(text(f, "path"))));
    (count, complete)
}
pub fn summaries(store: &Store) -> Value {
    let mut out = serde_json::Map::new();
    for a in &store.data.accounts {
        let empty = Value::Null;
        let c = store
            .data
            .cache
            .get(&bucket(&a.id, "INBOX"))
            .unwrap_or(&empty);
        let (todo, complete) = todo_summary(&store.data, &a.id);
        out.insert(
            a.id.clone(),
            json!({"unread":c["unread"],"newCount":c["newCount"],"syncedAt":c["syncedAt"],"todo":todo,"todoComplete":complete}),
        );
    }
    Value::Object(out)
}
// The same fixed resource names are used for previews and native delivery.
// No caller-supplied path, shell, or external audio resource is accepted.
fn notification_file(tone: &str) -> Option<&'static str> {
    match tone {
        "mailane" => Some("mailane-mailane.wav"),
        "soft-bell" => Some("mailane-soft-bell.wav"),
        "marimba" => Some("mailane-marimba.wav"),
        "new-mail" => Some("mailane-new-mail.wav"),
        "message-pop" => Some("mailane-message-pop.wav"),
        "kalimba" => Some("mailane-kalimba.wav"),
        _ => None,
    }
}
extern "C" {
    fn mailane_preview_system_alert();
    fn mailane_notification_resource_path(
        filename: *const c_char,
        buffer: *mut c_char,
        capacity: usize,
    ) -> i32;
}
static PREVIEW_SOUND: Mutex<()> = Mutex::new(());

fn notification_resource_path(file: &str) -> Res<PathBuf> {
    // Resolve only the fixed, allowlisted sound name in our own macOS bundle.
    // Tauri's executable-path resolver can reject a mounted DMG's symlinked
    // ancestors. Do not relax its executable/relaunch security restrictions.
    let name = CString::new(file).map_err(err)?;
    let mut buffer = [0u8; 4096];
    let found = unsafe {
        mailane_notification_resource_path(name.as_ptr(), buffer.as_mut_ptr().cast(), buffer.len())
    };
    if found != 1 {
        return Err("Notification sound resource not found in application bundle".into());
    }
    let path = CStr::from_bytes_until_nul(&buffer).map_err(err)?;
    Ok(PathBuf::from(OsStr::from_bytes(path.to_bytes())))
}

pub fn preview_sound(tone: &str, smoke: bool) -> Res<()> {
    if !crate::NOTIFICATION_TONES.contains(&tone) {
        return Err("Unknown notification sound".into());
    }
    let _playing = PREVIEW_SOUND
        .try_lock()
        .map_err(|_| "A sound preview is already playing".to_string())?;
    if tone == "default" {
        if !smoke {
            // macOS exposes its user-selected alert for direct playback, not
            // an exact direct preview of the Notification Center default.
            unsafe { mailane_preview_system_alert() };
            std::thread::sleep(Duration::from_secs(1));
        }
        return Ok(());
    }
    let file = notification_file(tone).ok_or("Unknown notification sound")?;
    let path = notification_resource_path(file)?;
    if !path.is_file() {
        return Err("Notification sound resource is missing".into());
    }
    // Native smoke tests validate the packaged resource without audible output.
    if smoke {
        return Ok(());
    }
    let mut child = std::process::Command::new("/usr/bin/afplay")
        .arg(path)
        .spawn()
        .map_err(err)?;
    let deadline = std::time::Instant::now() + Duration::from_secs(5);
    loop {
        match child.try_wait() {
            Ok(Some(status)) if status.success() => return Ok(()),
            Ok(Some(_)) => return Err("Unable to play notification sound".into()),
            Ok(None) if std::time::Instant::now() < deadline => {
                std::thread::sleep(Duration::from_millis(30));
            }
            _ => {
                let _ = child.kill();
                let _ = child.wait();
                return Err("Notification sound playback failed or timed out".into());
            }
        }
    }
}
pub fn badge(app: &tauri::AppHandle) {
    let backend = app.state::<Backend>();
    let Ok(s) = backend.store.lock() else { return };
    let count = s
        .data
        .accounts
        .iter()
        .filter_map(|a| s.data.cache.get(&bucket(&a.id, "INBOX")))
        .filter_map(|c| c["unread"].as_u64())
        .sum::<u64>();
    let enabled = s.data.prefs.dock_badge;
    drop(s);
    if let Some(w) = app.get_webview_window("main") {
        let _ = w.set_badge_count(if enabled && count > 0 {
            Some(count.min(i64::MAX as u64) as i64)
        } else {
            None
        });
    }
}
struct Flight<'a> {
    set: &'a Mutex<HashSet<String>>,
    key: String,
}
impl Drop for Flight<'_> {
    fn drop(&mut self) {
        if let Ok(mut s) = self.set.lock() {
            s.remove(&self.key);
        }
    }
}
fn notify(app: &tauri::AppHandle, a: &Account, p: &Prefs, arrived: &[u64], fresh: &Value) {
    if arrived.is_empty() || !p.notifications || p.muted_accounts.contains(&a.id) {
        return;
    }
    // Limit bursts, even if grouping is disabled.
    let groups: Vec<Vec<u64>> = if p.group_notifications || arrived.len() > 5 {
        vec![arrived.to_vec()]
    } else {
        arrived.iter().map(|&u| vec![u]).collect()
    };
    for (index, group) in groups.into_iter().enumerate() {
        let one = group.len() == 1;
        let m = if one {
            fresh["rows"]
                .as_array()
                .and_then(|r| r.iter().find(|r| r["uid"].as_u64() == Some(group[0])))
        } else {
            None
        };
        let title = if p.notification_preview {
            m.map(|r| format!("{} · {}", text(r, "from"), a.label))
                .unwrap_or_else(|| format!("{} New Messages", group.len()))
        } else if one {
            "New Mail".into()
        } else {
            format!("{} New Messages", group.len())
        };
        let body = if p.notification_preview {
            m.map(|r| text(r, "subject").to_owned())
                .unwrap_or_else(|| format!("New mail in {}", a.label))
        } else {
            "You have new email.".into()
        };
        let mut n = app
            .notification()
            .builder()
            .title(title)
            .body(body)
            .extra("accountId", &a.id);
        if one {
            n = n
                .extra("uid", group[0])
                .extra("uidValidity", fresh["uidValidity"].clone());
        }
        // Only Notification Center delivers incoming-mail audio, so its
        // permissions and Focus policy remain authoritative. One sound per burst.
        if p.notification_sound && index == 0 {
            n = n.sound(notification_file(&p.notification_tone).unwrap_or("default"));
        }
        let result = n.show();
        app.state::<Backend>().diagnostics.record(
            "notification",
            result
                .as_ref()
                .map(|_| ())
                .map_err(|_| "notification failed"),
            0,
        );
        if let Err(e) = result {
            eprintln!("Notification unavailable: {}", err(e));
        }
    }
}
// A body fetch can safely finish while synchronization is in flight. Preserve
// those newer cache fields, but never merge conflicting membership or flags.
fn merge_cached_reads(old: &Value, current: &Value, fresh: &mut Value) -> bool {
    if old == current {
        return true;
    }
    let (Some(before), Some(after)) = (old.as_object(), current.as_object()) else {
        return false;
    };
    if before.len() != after.len()
        || before
            .iter()
            .any(|(k, v)| k != "rows" && after.get(k) != Some(v))
    {
        return false;
    }
    let (Some(before), Some(after)) = (old["rows"].as_array(), current["rows"].as_array()) else {
        return false;
    };
    if before.len() != after.len() {
        return false;
    }
    const READ_FIELDS: &[&str] = &[
        "body",
        "html",
        "preview",
        "attachments",
        "bodyCachedAt",
        "messageId",
        "references",
        "replyTo",
        "to",
        "cc",
        "mimeVersion",
        "subject",
        "inReplyTo",
        "headerVersion",
    ];
    let mut changes = HashMap::new();
    for (a, b) in before.iter().zip(after) {
        let (Some(a_obj), Some(b_obj)) = (a.as_object(), b.as_object()) else {
            return false;
        };
        if crate::key(a) != crate::key(b)
            || a_obj
                .keys()
                .chain(b_obj.keys())
                .any(|k| !READ_FIELDS.contains(&k.as_str()) && a_obj.get(k) != b_obj.get(k))
        {
            return false;
        }
        if a != b {
            changes.insert(crate::key(a), (a_obj, b_obj));
        }
    }
    if let Some(rows) = fresh["rows"].as_array_mut() {
        for row in rows {
            if let Some((a, b)) = changes.get(&crate::key(row)) {
                if let Some(out) = row.as_object_mut() {
                    for &field in READ_FIELDS {
                        if a.get(field) != b.get(field) {
                            if let Some(v) = b.get(field) {
                                out.insert(field.into(), v.clone());
                            } else {
                                out.remove(field);
                            }
                        }
                    }
                }
            }
        }
    }
    true
}

// Copying Sent mail and refreshing its cache are separate outcomes. Only a
// confirmed server copy may clear a delivery record; cache failures never resend it.
pub fn complete_sent_copy(
    app: &tauri::AppHandle,
    a: &Account,
    password: &str,
    mid: &str,
    raw: &[u8],
) -> Res<bool> {
    let backend = app.state::<Backend>();
    let result = mail::save_sent(a, password, mid, raw);
    backend.diagnostics.record(
        "sent_copy",
        result.as_ref().map(|_| ()).map_err(|e| e.as_str()),
        0,
    );
    let dest = result?;
    {
        let mut store = backend.store.lock().map_err(err)?;
        store.check_mail_snapshot(a, password)?;
        crate::delivery::finish(store.db.as_ref().ok_or("Mailbox locked")?, mid, "copied")?;
        // Do not publish cached mail after a vault lock or credential change.
        if store.check_mail_snapshot(a, password).is_err() {
            return Ok(false);
        }
        let mut next = store.data.clone();
        if let Some(cache) = next.cache.get_mut(&bucket(&a.id, &dest)) {
            cache["syncedAt"] = Value::Null;
            if store.save(next).is_err() {
                return Ok(false);
            }
        }
    }
    // Fetch real server UIDs. Retry only a concurrent cache refresh, never APPEND
    // or SMTP here. The stale timestamp allows subsequent navigation to retry.
    for attempt in 0..3 {
        if crate::network::check().is_err() {
            return Ok(false);
        }
        match run(app, &a.id, &dest) {
            Ok(_) => return Ok(true),
            Err(e) if e == "Sync Already Running" || e == "Mailbox Changed During Sync; Retry" => {
                if attempt < 2 {
                    std::thread::sleep(Duration::from_millis(150));
                } else if e != "Sync Already Running" {
                    let _ = app.emit(
                        "mail-sync-error",
                        json!({"accountId":a.id,"folder":dest,"error":e}),
                    );
                }
            }
            Err(e) => {
                let _ = app.emit(
                    "mail-sync-error",
                    json!({"accountId":a.id,"folder":dest,"error":e}),
                );
                return Ok(false);
            }
        }
    }
    Ok(false)
}

pub fn run(app: &tauri::AppHandle, id: &str, folder: &str) -> Res<Value> {
    let backend = app.state::<Backend>();
    if backend.smoke {
        return Err("Network disabled during smoke test".into());
    }
    let k = bucket(id, folder);
    {
        let mut active = backend.sync_active.lock().map_err(err)?;
        if !active.insert(k.clone()) {
            return Err("Sync Already Running".into());
        }
    }
    let _guard = Flight {
        set: &backend.sync_active,
        key: k.clone(),
    };
    let (a, password, mut old, _network) = {
        let mut store = backend.store.lock().map_err(err)?;
        // A nested refresh must not acquire a new session from a cancelled parent.
        crate::network::check()?;
        let a = store.account(id)?;
        let password = store.password(&a)?;
        let old = store.data.cache.get(&k).cloned().unwrap_or(Value::Null);
        let scope = store.network.begin(id, false)?;
        (a, password, old, scope)
    };
    let _ = app.emit("mail-sync-start", json!({"accountId":id,"folder":folder}));
    if folder == "INBOX" {
        let pending = {
            let store = backend.store.lock().map_err(err)?;
            crate::delivery::pending(
                store.db.as_ref().ok_or("Mailbox locked")?,
                id,
                &crate::delivery::endpoint(&a),
            )?
        };
        for mid in pending {
            let (raw, _copy_scope) = {
                let mut store = backend.store.lock().map_err(err)?;
                if store.check_mail_snapshot(&a, &password).is_err() {
                    break;
                }
                let Ok(scope) = store.network.begin(id, true) else {
                    // A foreground mutation is already running; retry next sync.
                    break;
                };
                let Ok(raw) = crate::delivery::accepted_copy(
                    store.db.as_ref().ok_or("Mailbox locked")?,
                    id,
                    &crate::delivery::endpoint(&a),
                    &mid,
                ) else {
                    continue;
                };
                crate::delivery::schedule_retry(
                    store.db.as_ref().ok_or("Mailbox locked")?,
                    id,
                    &mid,
                )?;
                (raw, scope)
            };
            // Failure keeps the durable accepted record eligible for backoff recovery.
            let _ = complete_sent_copy(app, &a, &password, &mid, &raw);
        }
    }
    {
        let mut store = backend.store.lock().map_err(err)?;
        store.check_mail_snapshot(&a, &password)?;
    }
    // A concurrent flag or folder mutation may invalidate the snapshot. Fetch
    // once more with the same registered operation, not a fresh credential
    // session. Never merge stale membership/flags or repeat delivery recovery.
    let mut retried = false;
    let (fresh, arrived, prefs) = loop {
        crate::network::check()?;
        let (mut fresh, unseen) = mail::incremental(&a, &password, folder, &old)?;
        let arrived = track_new(&old, &mut fresh, &unseen);
        fresh["syncedAt"] = json!(now());
        let mut store = backend.store.lock().map_err(err)?;
        store.check_mail_snapshot(&a, &password)?;
        let current = store.data.cache.get(&k).unwrap_or(&Value::Null);
        if !merge_cached_reads(&old, current, &mut fresh) {
            if retried {
                return Err("Mailbox Changed During Sync; Retry".into());
            }
            old = current.clone();
            retried = true;
            continue;
        }
        let mut next = store.data.clone();
        next.cache.insert(k.clone(), fresh.clone());
        store.save(next)?;
        break (fresh, arrived, store.data.prefs.clone());
    };
    if folder == "INBOX" {
        badge(app);
        let mut store = backend.store.lock().map_err(err)?;
        store.check_mail_snapshot(&a, &password)?;
        notify(app, &a, &prefs, &arrived, &fresh);
    }
    let _ = app.emit("mail-sync-updated", json!({"accountId":id,"folder":folder}));
    Ok(fresh)
}
pub fn start(app: tauri::AppHandle) {
    std::thread::spawn(move || {
        let mut attempted: HashMap<String, (u64, u64)> = HashMap::new();
        let mut running = HashSet::new();
        let (tx, rx) = std::sync::mpsc::channel::<(String, String, bool)>();
        loop {
            while let Ok((id, k, success)) = rx.try_recv() {
                running.remove(&id);
                let (_, delay) = attempted.get(&k).copied().unwrap_or((0, 0));
                let d = if success {
                    0
                } else {
                    if delay == 0 {
                        30
                    } else {
                        (delay * 2).min(900)
                    }
                };
                attempted.insert(k, (now() + d, d));
            }
            let backend = app.state::<Backend>();
            let snapshot = backend.store.try_lock().ok().map(|s| {
                let mut jobs = Vec::new();
                for a in &s.data.accounts {
                    if !s.vault.contains(&a.id) {
                        continue;
                    }
                    let mut folders = vec!["INBOX".to_owned()];
                    if let Some(fs) = s.data.folder_lists.get(&a.id).and_then(Value::as_array) {
                        for f in fs {
                            let path = text(f, "path");
                            if !path.is_empty()
                                && !path.eq_ignore_ascii_case("INBOX")
                                && matches!(
                                    text(f, "specialUse"),
                                    "\\Sent" | "\\Archive" | "\\Junk" | "\\Trash"
                                )
                            {
                                folders.push(path.to_owned());
                            }
                        }
                    }
                    for f in folders {
                        let k = bucket(&a.id, &f);
                        let last = s
                            .data
                            .cache
                            .get(&k)
                            .and_then(|c| c["syncedAt"].as_u64())
                            .unwrap_or(0);
                        jobs.push((a.id.clone(), f, k, last));
                    }
                }
                (jobs, s.data.prefs.clone())
            });
            if let Some((jobs, prefs)) = snapshot {
                attempted.retain(|k, _| jobs.iter().any(|j| &j.2 == k));
                let focused = app
                    .get_webview_window("main")
                    .and_then(|w| w.is_focused().ok())
                    .unwrap_or(false);
                if prefs.auto_sync && (prefs.background_sync || focused) {
                    for (id, folder, k, last) in jobs {
                        if running.len() >= 3 {
                            break;
                        }
                        let interval = if folder == "INBOX" {
                            prefs.sync_minutes * 60
                        } else {
                            (prefs.sync_minutes * 60).max(600)
                        };
                        let (next, _) = attempted.get(&k).copied().unwrap_or((0, 0));
                        if running.contains(&id)
                            || now() < next
                            || now().saturating_sub(last) < interval
                        {
                            continue;
                        }
                        running.insert(id.clone());
                        let handle = app.clone();
                        let done = tx.clone();
                        std::thread::spawn(move || {
                            let start = std::time::Instant::now();
                            let result = run(&handle, &id, &folder);
                            handle.state::<Backend>().diagnostics.record(
                                "background_sync",
                                result.as_ref().map(|_| ()).map_err(|e| e.as_str()),
                                start.elapsed().as_millis(),
                            );
                            if let Err(e) = &result {
                                if e != "Sync Already Running" {
                                    let _ = handle.emit(
                                        "mail-sync-error",
                                        json!({"accountId":id,"folder":folder,"error":e}),
                                    );
                                }
                            }
                            let _ = done.send((id, k, result.is_ok()));
                        });
                    }
                }
            }
            std::thread::sleep(Duration::from_secs(5));
        }
    });
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn todo_counts_all_known_flags_and_handles_uncached_mutations() {
        let mut data = crate::Data::default();
        let inbox = bucket("a", "INBOX");
        let archive = bucket("a", "Archive");
        data.folder_lists
            .insert("a".into(), json!([{"path":"INBOX"},{"path":"Archive"}]));
        data.cache.insert(
            inbox.clone(),
            json!({"uidValidity":"1","syncedAt":1,"todoUids":[1,2,3],"rows":[]}),
        );
        data.cache.insert(
            archive.clone(),
            json!({"uidValidity":"2","syncedAt":1,"todoUids":[9],"rows":[]}),
        );
        data.cache
            .insert(bucket("b", "INBOX"), json!({"todoUids":[5,6,7]}));
        assert_eq!(todo_summary(&data, "a"), (4, true));
        let m = json!({"accountId":"a","folder":"INBOX","uidValidity":"1","uid":8});
        Store::patch_row(&mut data, &m, json!({"star":true}), false);
        Store::patch_row(&mut data, &m, json!({"star":true}), false);
        assert_eq!(todo_summary(&data, "a"), (5, true));
        Store::patch_row(&mut data, &m, json!({"star":false}), false);
        assert_eq!(todo_summary(&data, "a"), (4, true));
        data.cache.insert(
            archive,
            json!({"syncedAt":1,"rows":[{"star":true},{"star":false}]}),
        );
        assert_eq!(todo_summary(&data, "a"), (4, false));
    }
    #[test]
    fn baseline_reset_and_duplicate_detection() {
        let mut f = json!({"uidValidity":"1","highWater":9});
        assert!(track_new(&Value::Null, &mut f, &HashSet::from([8, 9])).is_empty());
        let old = f;
        let mut f = json!({"uidValidity":"1","highWater":11});
        assert_eq!(
            track_new(&old, &mut f, &HashSet::from([9, 10, 11])),
            vec![10, 11]
        );
        let old = f;
        let mut f = json!({"uidValidity":"1","highWater":11});
        assert!(track_new(&old, &mut f, &HashSet::from([11])).is_empty());
        assert_eq!(f["newCount"], 1);
        let old = f;
        let mut f = json!({"uidValidity":"2","highWater":99});
        assert!(track_new(&old, &mut f, &HashSet::from([99])).is_empty());
        assert_eq!(f["newCount"], 0);
    }
}

#[cfg(test)]
#[test]
fn sync_merges_only_compatible_newer_body_fields() {
    let old = json!({"uidValidity":"1","rows":[{"accountId":"a","folder":"INBOX","uidValidity":"1","uid":7,"unread":true,"body":"old"}]});
    let mut current = old.clone();
    current["rows"][0]["body"] = json!("new");
    let mut fresh = old.clone();
    fresh["rows"][0]["unread"] = json!(false);
    assert!(merge_cached_reads(&old, &current, &mut fresh));
    assert_eq!(fresh["rows"][0]["body"], "new");
    assert_eq!(fresh["rows"][0]["unread"], false);
    current["rows"][0]["unread"] = json!(false);
    assert!(!merge_cached_reads(&old, &current, &mut fresh));
    current["rows"][0]["uidValidity"] = json!("2");
    assert!(!merge_cached_reads(&old, &current, &mut fresh));
}

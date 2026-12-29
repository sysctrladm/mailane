//! Versioned row storage for a fresh encrypted database.
use crate::{err, key, Data, Res};
use rusqlite::{params, Connection, OptionalExtension};
use serde_json::{json, Value};
use std::collections::HashMap;
const SCHEMA:&str="CREATE TABLE IF NOT EXISTS app_meta (key TEXT PRIMARY KEY, data TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS accounts (id TEXT PRIMARY KEY, position INTEGER NOT NULL, data TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS folders (account TEXT PRIMARY KEY, data TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS mailboxes (bucket TEXT PRIMARY KEY, data TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS messages (bucket TEXT NOT NULL, identity TEXT NOT NULL, uid INTEGER NOT NULL, data TEXT NOT NULL, PRIMARY KEY(bucket,identity));
CREATE INDEX IF NOT EXISTS messages_uid ON messages(bucket,uid DESC);";
fn encode<T: serde::Serialize>(v: &T) -> Res<String> {
    serde_json::to_string(v).map_err(err)
}
fn parse<T: serde::de::DeserializeOwned>(v: &str) -> Res<T> {
    serde_json::from_str(v).map_err(err)
}
fn meta(c: &Connection, k: &str) -> Res<Option<String>> {
    c.query_row("SELECT data FROM app_meta WHERE key=?1", [k], |r| r.get(0))
        .optional()
        .map_err(err)
}
fn put(c: &Connection, k: &str, v: &str) -> Res<()> {
    c.execute("INSERT INTO app_meta(key,data) VALUES(?1,?2) ON CONFLICT(key) DO UPDATE SET data=excluded.data",params![k,v]).map_err(err)?;
    Ok(())
}
fn pairs(c: &Connection, sql: &str) -> Res<Vec<(String, String)>> {
    let mut s = c.prepare(sql).map_err(err)?;
    let rows = s
        .query_map([], |r| Ok((r.get(0)?, r.get(1)?)))
        .map_err(err)?;
    rows.collect::<Result<Vec<_>, _>>().map_err(err)
}
fn split(v: &Value) -> (Value, HashMap<String, &Value>) {
    let rows = v["rows"]
        .as_array()
        .into_iter()
        .flatten()
        .map(|r| (key(r), r))
        .collect();
    // Avoid cloning every cached message body just to discard the rows.
    let m = v.as_object().map_or_else(
        || v.clone(),
        |o| {
            Value::Object(
                o.iter()
                    .filter(|(k, _)| k.as_str() != "rows")
                    .map(|(k, v)| (k.clone(), v.clone()))
                    .collect(),
            )
        },
    );
    (m, rows)
}
pub fn open(c: &mut Connection) -> Res<Data> {
    c.execute_batch("PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL; PRAGMA secure_delete=ON;")
        .map_err(err)?;
    let tx = c.transaction().map_err(err)?;
    tx.execute_batch(SCHEMA).map_err(err)?;
    crate::recipients::schema(&tx)?;
    match meta(&tx, "schema")?.as_deref() {
        None => {
            let data = Data::default();
            put(&tx, "prefs", &encode(&data.prefs)?)?;
            put(&tx, "schema", "1")?;
            tx.commit().map_err(err)?;
            Ok(data)
        }
        Some("1") => {
            let mut data = Data::default();
            if let Some(p) = meta(&tx, "prefs")? {
                data.prefs = parse(&p)?;
                // Existing profiles without this field used screen locking by default.
                // Fresh profiles instead default to restart-only locking.
                let legacy_screen_default = parse::<Value>(&p)?.get("vault_screen_lock").is_none();
                if legacy_screen_default {
                    data.prefs.vault_screen_lock = true;
                }
                let old_last = data.prefs.vault_last_timeout;
                if crate::VAULT_INTERVALS.contains(&data.prefs.vault_timeout) {
                    data.prefs.vault_last_timeout = data.prefs.vault_timeout;
                } else if !crate::VAULT_INTERVALS.contains(&data.prefs.vault_last_timeout) {
                    data.prefs.vault_last_timeout = crate::default_vault_interval();
                }
                if legacy_screen_default || old_last != data.prefs.vault_last_timeout {
                    put(&tx, "prefs", &encode(&data.prefs)?)?;
                }
            }
            if let Some(raw) = meta(&tx, "trash_origins")? {
                data.trash_origins = parse(&raw)?;
            }
            for (_, raw) in pairs(&tx, "SELECT id,data FROM accounts ORDER BY position")? {
                data.accounts.push(parse(&raw)?);
            }
            for (id, raw) in pairs(&tx, "SELECT account,data FROM folders")? {
                data.folder_lists.insert(id, parse(&raw)?);
            }
            for (id, raw) in pairs(&tx, "SELECT bucket,data FROM mailboxes")? {
                let mut v: Value = parse(&raw)?;
                v["rows"] = json!([]);
                data.cache.insert(id, v);
            }
            // Stream the largest table instead of retaining a second copy of
            // every serialized message alongside the decoded mailbox cache.
            {
                let mut stmt = tx
                    .prepare("SELECT bucket,data FROM messages ORDER BY bucket,uid DESC")
                    .map_err(err)?;
                let mut rows = stmt.query([]).map_err(err)?;
                while let Some(row) = rows.next().map_err(err)? {
                    let id: String = row.get(0).map_err(err)?;
                    if let Some(v) = data.cache.get_mut(&id) {
                        let raw: String = row.get(1).map_err(err)?;
                        v["rows"]
                            .as_array_mut()
                            .ok_or("Invalid mailbox rows")?
                            .push(parse(&raw)?);
                    }
                }
            }
            tx.commit().map_err(err)?;
            Ok(data)
        }
        _ => Err("Unsupported Mailane database schema; use a compatible version".into()),
    }
}
// A single preference update is atomic; do not clone or traverse mailbox rows.
pub fn persist_preferences(c: &Connection, prefs: &crate::Prefs) -> Res<()> {
    put(c, "prefs", &encode(prefs)?)
}
// Caller owns the transaction, including account removal and draft deletion.
pub fn persist(c: &Connection, old: &Data, next: &Data) -> Res<()> {
    if encode(&old.prefs)? != encode(&next.prefs)? {
        put(c, "prefs", &encode(&next.prefs)?)?;
    }
    if old.trash_origins != next.trash_origins {
        put(c, "trash_origins", &encode(&next.trash_origins)?)?;
    }
    for a in &old.accounts {
        if !next
            .accounts
            .iter()
            .any(|b| b.id == a.id && crate::same_mailbox(a, b))
        {
            c.execute("DELETE FROM recipient_history WHERE account=?1", [&a.id])
                .map_err(err)?;
        }
        if !next.accounts.iter().any(|b| b.id == a.id) {
            c.execute("DELETE FROM accounts WHERE id=?1", [&a.id])
                .map_err(err)?;
        }
    }
    for (i, a) in next.accounts.iter().enumerate() {
        let raw = encode(a)?;
        if old.accounts.get(i).map(encode).transpose()?.as_deref() != Some(raw.as_str()) {
            c.execute("INSERT INTO accounts(id,position,data) VALUES(?1,?2,?3) ON CONFLICT(id) DO UPDATE SET position=excluded.position,data=excluded.data",params![a.id,i as i64,raw]).map_err(err)?;
        }
    }
    for k in old.folder_lists.keys() {
        if !next.folder_lists.contains_key(k) {
            c.execute("DELETE FROM folders WHERE account=?1", [k])
                .map_err(err)?;
        }
    }
    for (k, v) in &next.folder_lists {
        if old.folder_lists.get(k) != Some(v) {
            c.execute("INSERT INTO folders(account,data) VALUES(?1,?2) ON CONFLICT(account) DO UPDATE SET data=excluded.data",params![k,encode(v)?]).map_err(err)?;
        }
    }
    for k in old.cache.keys() {
        if !next.cache.contains_key(k) {
            c.execute("DELETE FROM messages WHERE bucket=?1", [k])
                .map_err(err)?;
            c.execute("DELETE FROM mailboxes WHERE bucket=?1", [k])
                .map_err(err)?;
        }
    }
    let mut history_rows = Vec::new();
    for (k, v) in &next.cache {
        if old.cache.get(k) == Some(v) {
            continue;
        }
        let (m, rows) = split(v);
        let null = Value::Null;
        let (before, prev) = split(old.cache.get(k).unwrap_or(&null));
        if before != m {
            c.execute("INSERT INTO mailboxes(bucket,data) VALUES(?1,?2) ON CONFLICT(bucket) DO UPDATE SET data=excluded.data",params![k,encode(&m)?]).map_err(err)?;
        }
        for id in prev.keys() {
            if !rows.contains_key(id) {
                c.execute(
                    "DELETE FROM messages WHERE bucket=?1 AND identity=?2",
                    params![k, id],
                )
                .map_err(err)?;
            }
        }
        for (id, r) in rows {
            if prev.get(&id).copied() != Some(r) {
                if next.prefs.recipient_suggestions
                    && prev.get(&id).is_none_or(|old| {
                        ["address", "from", "to", "cc", "bcc", "messageId"]
                            .iter()
                            .any(|field| old[*field] != r[*field])
                    })
                {
                    history_rows.push(r);
                }
                c.execute("INSERT INTO messages(bucket,identity,uid,data) VALUES(?1,?2,?3,?4) ON CONFLICT(bucket,identity) DO UPDATE SET uid=excluded.uid,data=excluded.data",params![k,id,r["uid"].as_i64().unwrap_or(0),encode(r)?]).map_err(err)?;
            }
        }
    }
    crate::recipients::learn_changes(c, next, history_rows.into_iter())?;
    Ok(())
}
fn body_bytes(row: &Value) -> usize {
    ["body", "html"]
        .iter()
        .filter_map(|f| row[*f].as_str())
        .map(str::len)
        .sum()
}
// Bound cached bodies independently of header history. Drafts are never evicted.
pub fn trim_bodies(data: &mut Data) {
    let limit = data.prefs.cache_body_mib.clamp(16, 256) as usize * 1024 * 1024;
    let mut bytes = data
        .cache
        .values()
        .flat_map(|v| v["rows"].as_array().into_iter().flatten())
        .map(body_bytes)
        .fold(0usize, usize::saturating_add);
    // Most writes do not evict bodies. Avoid allocations and sorting in that case.
    if bytes <= limit {
        return;
    }
    let mut entries = Vec::new();
    for (k, v) in &data.cache {
        for (i, r) in v["rows"].as_array().into_iter().flatten().enumerate() {
            let n = body_bytes(r);
            if n > 0 {
                entries.push((r["bodyCachedAt"].as_u64().unwrap_or(0), k.clone(), i, n));
            }
        }
    }
    entries.sort_by_key(|x| x.0);
    for (_, k, i, n) in entries {
        if bytes <= limit {
            break;
        }
        if let Some(r) = data
            .cache
            .get_mut(&k)
            .and_then(|v| v["rows"].as_array_mut())
            .and_then(|v| v.get_mut(i))
            .and_then(Value::as_object_mut)
        {
            for f in [
                "body",
                "html",
                "attachments",
                "mimeVersion",
                "bodyCachedAt",
                "replyTo",
                "to",
                "cc",
                "bcc",
            ] {
                r.remove(f);
            }
            bytes = bytes.saturating_sub(n);
        }
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn body_budget_preserves_headers_and_evicts_oldest_only_when_needed() {
        let mut d = Data::default();
        d.prefs.cache_body_mib = 16;
        d.cache.insert(
            "inbox".into(),
            json!({"rows": [
                {"uid": 1, "subject": "Old", "body": "x".repeat(8 * 1024 * 1024), "bodyCachedAt": 1},
                {"uid": 2, "subject": "New", "html": "y".repeat(8 * 1024 * 1024), "bodyCachedAt": 2}
            ]}),
        );
        trim_bodies(&mut d);
        assert_eq!(body_bytes(&d.cache["inbox"]["rows"][0]), 8 * 1024 * 1024);
        d.cache.get_mut("inbox").unwrap()["rows"][1]["body"] = json!("z".repeat(1024 * 1024));
        trim_bodies(&mut d);
        let rows = &d.cache["inbox"]["rows"];
        assert_eq!(rows[0]["subject"], "Old");
        assert_eq!(rows[1]["subject"], "New");
        assert_eq!(body_bytes(&rows[0]), 0);
        assert_eq!(body_bytes(&rows[1]), 9 * 1024 * 1024);
    }
    #[test]
    fn bundled_sqlite_contains_security_fix() {
        let c = Connection::open_in_memory().unwrap();
        let version: String = c
            .query_row("SELECT sqlite_version()", [], |row| row.get(0))
            .unwrap();
        assert!(rusqlite::version_number() >= 3_054_001, "SQLite {version}");
    }
    #[test]
    fn fresh_database_defaults_to_conversation_view() {
        let mut c = Connection::open_in_memory().unwrap();
        let data = open(&mut c).unwrap();
        assert!(data.prefs.group_conversations);
        assert!(data.prefs.compact);
        assert_eq!(data.prefs.interface_font_size, 13);
        assert_eq!(data.prefs.reading_font_size, 14);
        assert!(data.accounts.is_empty());
        assert_eq!(meta(&c, "schema").unwrap().as_deref(), Some("1"));
        assert!(open(&mut c).unwrap().prefs.group_conversations);
    }
    #[test]
    fn saved_idle_intervals_and_screen_policy_survive_reopening() {
        let mut c = Connection::open_in_memory().unwrap();
        let mut data = open(&mut c).unwrap();
        let choices = [
            (0, 0),
            (1, 1),
            (5, 5),
            (15, 15),
            (30, 30),
            (60, 60),
            (240, 240),
        ];
        for (old, expected) in choices {
            data.prefs.vault_timeout = old;
            data.prefs.vault_screen_lock = false;
            persist_preferences(&c, &data.prefs).unwrap();
            let reopened = open(&mut c).unwrap();
            assert_eq!(reopened.prefs.vault_timeout, expected);
            assert_eq!(
                reopened.prefs.vault_last_timeout,
                if expected == 0 { 5 } else { expected }
            );
            assert!(!reopened.prefs.vault_screen_lock);
            let persisted: crate::Prefs = parse(&meta(&c, "prefs").unwrap().unwrap()).unwrap();
            assert_eq!(persisted.vault_timeout, expected);
        }
        data.prefs.vault_timeout = 0;
        data.prefs.vault_last_timeout = 30;
        persist_preferences(&c, &data.prefs).unwrap();
        let disabled = open(&mut c).unwrap();
        assert_eq!(disabled.prefs.vault_timeout, 0);
        assert_eq!(disabled.prefs.vault_last_timeout, 30);
        assert!(!disabled.prefs.vault_screen_lock);
        // Older saved profiles with an omitted screen preference retain their protection.
        let mut legacy = serde_json::to_value(&data.prefs).unwrap();
        legacy.as_object_mut().unwrap().remove("vault_screen_lock");
        put(&c, "prefs", &encode(&legacy).unwrap()).unwrap();
        let reopened = open(&mut c).unwrap();
        assert!(reopened.prefs.vault_screen_lock);
        assert!(open(&mut c).unwrap().prefs.vault_screen_lock);
    }
    #[test]
    fn trash_origins_survive_reopening_and_use_full_message_identity() {
        let mut c = Connection::open_in_memory().unwrap();
        let old = open(&mut c).unwrap();
        let mut next = old.clone();
        let message = json!({"accountId":"a","folder":"Trash","uidValidity":"5","uid":7});
        let receipt = json!({"message":message,"destination":"Projects","originalValidity":"12"});
        crate::Store::remember_trash(&mut next, &receipt);
        let tx = c.transaction().unwrap();
        persist(&tx, &old, &next).unwrap();
        tx.commit().unwrap();
        let reopened = open(&mut c).unwrap();
        assert_eq!(reopened.trash_origins[&key(&message)], receipt);
        let mut other = message.clone();
        other["accountId"] = json!("b");
        assert!(!reopened.trash_origins.contains_key(&key(&other)));
        other = message.clone();
        other["uidValidity"] = json!("6");
        assert!(!reopened.trash_origins.contains_key(&key(&other)));
        crate::Store::patch_row(&mut next, &message, json!({}), true);
        assert!(next.trash_origins.is_empty());
        crate::Store::remember_trash(&mut next, &receipt);
        crate::Store::clear_cache(&mut next, "a");
        assert!(next.trash_origins.is_empty());
    }
    #[test]
    fn settings_and_messages_persist_across_reopening() {
        let mut c = Connection::open_in_memory().unwrap();
        let old = open(&mut c).unwrap();
        let mut next = old.clone();
        next.prefs.group_conversations = true;
        next.cache.insert("bucket".into(), json!({"total":1,"rows":[{"accountId":"a","folder":"INBOX","uidValidity":"1","uid":1,"subject":"Keep me"}]}));
        let tx = c.transaction().unwrap();
        persist(&tx, &old, &next).unwrap();
        tx.commit().unwrap();
        let reopened = open(&mut c).unwrap();
        assert!(reopened.prefs.group_conversations);
        assert_eq!(reopened.cache, next.cache);
    }
}

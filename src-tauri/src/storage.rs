//! Versioned row storage. Legacy state is migrated in one transaction; drafts and vault are untouched.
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
pub fn backup_legacy(c: &Connection, dir: &std::path::Path) -> Res<()> {
    let migrated: bool = c
        .query_row(
            "SELECT EXISTS(SELECT 1 FROM sqlite_master WHERE type='table' AND name='app_meta')",
            [],
            |r| r.get(0),
        )
        .map_err(err)?;
    if migrated && meta(c, "schema")?.is_some() {
        return Ok(());
    }
    let legacy: bool = c
        .query_row("SELECT EXISTS(SELECT 1 FROM state WHERE id=1)", [], |r| {
            r.get(0)
        })
        .map_err(err)?;
    if legacy {
        let path = dir.join(format!("pre-v050-{}.sqlite3", uuid::Uuid::new_v4()));
        use std::os::unix::fs::{OpenOptionsExt, PermissionsExt};
        std::fs::OpenOptions::new()
            .write(true)
            .create_new(true)
            .mode(0o600)
            .open(&path)
            .map_err(err)?;
        let result = c.execute("VACUUM INTO ?1", [path.to_string_lossy().as_ref()]);
        if let Err(e) = result {
            let _ = std::fs::remove_file(&path);
            return Err(err(e));
        }
        std::fs::set_permissions(&path, std::fs::Permissions::from_mode(0o600)).map_err(err)?;
    }
    Ok(())
}
// v0.5.2 made conversations the default. Older preferences cannot distinguish
// that implicit default from an explicit choice; reset once on upgrade.
fn normalize_message_view(c: &Connection, data: &mut Data) -> Res<()> {
    if meta(c, "message_view_v054")?.is_none() {
        data.prefs.group_conversations = false;
        put(c, "prefs", &encode(&data.prefs)?)?;
        put(c, "message_view_v054", "1")?;
    }
    Ok(())
}
pub fn open(c: &mut Connection) -> Res<Data> {
    c.execute_batch("PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL; PRAGMA secure_delete=ON;")
        .map_err(err)?;
    let tx = c.transaction().map_err(err)?;
    // Keep the migration entry point safe for an entirely fresh database as
    // well as the production startup path, which already creates this table.
    tx.execute_batch("CREATE TABLE IF NOT EXISTS state (id INTEGER PRIMARY KEY CHECK(id=1), data TEXT NOT NULL);")
        .map_err(err)?;
    tx.execute_batch(SCHEMA).map_err(err)?;
    match meta(&tx, "schema")?.as_deref() {
        None => {
            let raw: Option<String> = tx
                .query_row("SELECT data FROM state WHERE id=1", [], |r| r.get(0))
                .optional()
                .map_err(err)?;
            let mut data = raw
                .as_deref()
                .map(parse::<Data>)
                .transpose()?
                .unwrap_or_default();
            persist(&tx, &Data::default(), &data)?;
            put(&tx, "prefs", &encode(&data.prefs)?)?;
            put(&tx, "schema", "1")?;
            normalize_message_view(&tx, &mut data)?;
            tx.execute("DELETE FROM state WHERE id=1", [])
                .map_err(err)?;
            tx.commit().map_err(err)?;
            Ok(data)
        }
        Some("1") => {
            let mut data = Data::default();
            if let Some(p) = meta(&tx, "prefs")? {
                data.prefs = parse(&p)?;
            }
            normalize_message_view(&tx, &mut data)?;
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
// Caller owns the transaction, including account removal and draft deletion.
pub fn persist(c: &Connection, old: &Data, next: &Data) -> Res<()> {
    if encode(&old.prefs)? != encode(&next.prefs)? {
        put(c, "prefs", &encode(&next.prefs)?)?;
    }
    for a in &old.accounts {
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
                c.execute("INSERT INTO messages(bucket,identity,uid,data) VALUES(?1,?2,?3,?4) ON CONFLICT(bucket,identity) DO UPDATE SET uid=excluded.uid,data=excluded.data",params![k,id,r["uid"].as_i64().unwrap_or(0),encode(r)?]).map_err(err)?;
            }
        }
    }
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
        assert!(rusqlite::version_number() >= 3_054_000, "SQLite {version}");
    }
    #[test]
    fn fresh_database_defaults_to_normal_view() {
        let mut c = Connection::open_in_memory().unwrap();
        let data = open(&mut c).unwrap();
        assert!(!data.prefs.group_conversations);
        assert!(data.accounts.is_empty());
        assert_eq!(meta(&c, "schema").unwrap().as_deref(), Some("1"));
        assert_eq!(meta(&c, "message_view_v054").unwrap().as_deref(), Some("1"));
        assert!(!open(&mut c).unwrap().prefs.group_conversations);
    }
    #[test]
    fn message_view_upgrade_resets_once_and_preserves_later_choice() {
        let mut c = Connection::open_in_memory().unwrap();
        let old = open(&mut c).unwrap();
        let mut next = old.clone();
        next.prefs.group_conversations = true;
        next.cache.insert("bucket".into(), json!({"total":1,"rows":[{"accountId":"a","folder":"INBOX","uidValidity":"1","uid":1,"subject":"Keep me"}]}));
        let tx = c.transaction().unwrap();
        persist(&tx, &old, &next).unwrap();
        tx.execute("DELETE FROM app_meta WHERE key='message_view_v054'", [])
            .unwrap();
        tx.commit().unwrap();
        let migrated = open(&mut c).unwrap();
        assert!(!migrated.prefs.group_conversations);
        assert_eq!(migrated.cache, next.cache);
        assert_eq!(meta(&c, "message_view_v054").unwrap().as_deref(), Some("1"));
        let mut chosen = migrated.clone();
        chosen.prefs.group_conversations = true;
        let tx = c.transaction().unwrap();
        persist(&tx, &migrated, &chosen).unwrap();
        tx.commit().unwrap();
        let reopened = open(&mut c).unwrap();
        assert!(reopened.prefs.group_conversations);
        assert_eq!(reopened.cache, chosen.cache);
    }
    #[test]
    fn migrate_and_update() {
        let mut c = Connection::open_in_memory().unwrap();
        c.execute_batch("CREATE TABLE state(id INTEGER PRIMARY KEY,data TEXT NOT NULL);")
            .unwrap();
        let mut d = Data::default();
        d.prefs.group_conversations = true;
        d.cache.insert("bucket".into(),json!({"total":2,"rows":[{"accountId":"a","folder":"INBOX","uidValidity":"1","uid":2},{"accountId":"a","folder":"INBOX","uidValidity":"1","uid":1}]}));
        c.execute("INSERT INTO state VALUES(1,?1)", [encode(&d).unwrap()])
            .unwrap();
        let old = open(&mut c).unwrap();
        assert_eq!(old.cache, d.cache);
        assert!(!old.prefs.group_conversations);
        d.prefs.group_conversations = false;
        d.cache.get_mut("bucket").unwrap()["rows"][0]["unread"] = json!(true);
        let tx = c.transaction().unwrap();
        persist(&tx, &old, &d).unwrap();
        tx.commit().unwrap();
        assert_eq!(open(&mut c).unwrap().cache, d.cache);
        assert_eq!(
            c.query_row("SELECT count(*) FROM state", [], |r| r.get::<_, i64>(0))
                .unwrap(),
            0
        );
    }
}

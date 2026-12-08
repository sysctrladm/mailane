//! Durable SMTP submission state; never retry SMTP automatically.
use crate::{err, Res};
use rusqlite::{params, Connection};
pub fn schema(db: &Connection) -> Res<()> {
    db.execute_batch("CREATE TABLE IF NOT EXISTS deliveries(id TEXT PRIMARY KEY,account TEXT NOT NULL,endpoint TEXT NOT NULL,state TEXT NOT NULL,created INTEGER NOT NULL,raw BLOB); CREATE INDEX IF NOT EXISTS delivery_pending ON deliveries(account,state,created);").map_err(err)
}
const MAX_PENDING_BYTES: i64 = 256 * 1024 * 1024;
const MAX_PENDING_RECORDS: i64 = 500;
pub fn start(db: &Connection, id: &str, account: &str, endpoint: &str, raw: &[u8]) -> Res<()> {
    let cutoff = crate::sync::now().saturating_sub(30 * 86400) as i64;
    db.execute(
        "DELETE FROM deliveries WHERE state IN ('copied','failed') AND created<?1",
        [cutoff],
    )
    .map_err(err)?;
    let (count, bytes): (i64, i64) = db.query_row("SELECT count(*),coalesce(sum(length(raw)),0) FROM deliveries WHERE state IN ('sending','accepted')", [], |r| Ok((r.get(0)?,r.get(1)?))).map_err(err)?;
    if count >= MAX_PENDING_RECORDS || bytes.saturating_add(raw.len() as i64) > MAX_PENDING_BYTES {
        return Err("Sent-copy recovery storage is full. Synchronise mail or resolve pending copies before sending.".into());
    }
    db.execute("INSERT INTO deliveries(id,account,endpoint,state,created,raw) VALUES(?1,?2,?3,'sending',?4,?5)",params![id,account,endpoint,crate::sync::now() as i64,raw]).map_err(err)?;
    Ok(())
}
pub fn finish(db: &Connection, id: &str, state: &str) -> Res<()> {
    let changed=db.execute("UPDATE deliveries SET state=?2,raw=CASE WHEN ?2='accepted' THEN raw ELSE NULL END WHERE id=?1",params![id,state]).map_err(err)?;
    if changed != 1 {
        return Err("Delivery record no longer exists".into());
    }
    Ok(())
}
pub fn recover(db: &Connection) -> Res<()> {
    db.execute(
        "UPDATE deliveries SET state='uncertain',raw=NULL WHERE state='sending'",
        [],
    )
    .map_err(err)?;
    Ok(())
}
pub fn pending(db: &Connection, account: &str, endpoint: &str) -> Res<Vec<(String, Vec<u8>)>> {
    let mut s=db.prepare("SELECT id,raw FROM deliveries WHERE account=?1 AND endpoint=?2 AND state='accepted' AND created<=?3 ORDER BY created LIMIT 3").map_err(err)?;
    let rows = s
        .query_map(
            params![
                account,
                endpoint,
                crate::sync::now().saturating_sub(60) as i64
            ],
            |r| Ok((r.get(0)?, r.get(1)?)),
        )
        .map_err(err)?;
    rows.collect::<Result<Vec<_>, _>>().map_err(err)
}
pub fn summary(db: &Connection, account: &str) -> Res<serde_json::Value> {
    let mut stmt = db
        .prepare("SELECT state,count(*) FROM deliveries WHERE account=?1 GROUP BY state")
        .map_err(err)?;
    let rows = stmt
        .query_map([account], |r| {
            Ok((r.get::<_, String>(0)?, r.get::<_, i64>(1)?))
        })
        .map_err(err)?;
    let mut out = serde_json::Map::new();
    for row in rows {
        let (state, count) = row.map_err(err)?;
        out.insert(state, serde_json::json!(count));
    }
    Ok(serde_json::Value::Object(out))
}
pub fn endpoint(a: &crate::Account) -> String {
    serde_json::json!([
        a.email,
        a.username,
        a.imap_host,
        a.imap_port,
        a.smtp_host,
        a.smtp_port,
        a.smtp_secure
    ])
    .to_string()
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn uncertain_never_becomes_retryable() {
        let c = Connection::open_in_memory().unwrap();
        schema(&c).unwrap();
        start(&c, "a", "account", "endpoint", b"mail").unwrap();
        recover(&c).unwrap();
        assert!(pending(&c, "account", "endpoint").unwrap().is_empty());
        assert_eq!(
            c.query_row("SELECT state FROM deliveries", [], |r| r
                .get::<_, String>(0))
                .unwrap(),
            "uncertain"
        );
    }
}

#[cfg(test)]
#[test]
fn bounded_delivery_queue_refuses_new_sends_before_submission() {
    let c = Connection::open_in_memory().unwrap();
    schema(&c).unwrap();
    for i in 0..MAX_PENDING_RECORDS {
        start(&c, &i.to_string(), "account", "endpoint", b"mail").unwrap();
    }
    assert!(start(&c, "overflow", "account", "endpoint", b"mail").is_err());
    assert_eq!(
        summary(&c, "account").unwrap()["sending"].as_i64(),
        Some(MAX_PENDING_RECORDS)
    );
    finish(&c, "0", "copied").unwrap();
    start(&c, "overflow", "account", "endpoint", b"mail").unwrap();
}

//! Recipient history is stored only inside the existing keyed mailbox database.
use crate::{err, key, sync, Data, Res};
use rusqlite::{params, Connection};
use serde_json::{json, Value};

pub fn schema(db: &Connection) -> Res<()> {
    db.execute_batch("CREATE TABLE IF NOT EXISTS recipient_history (
        account TEXT NOT NULL, source TEXT NOT NULL, email TEXT NOT NULL,
        name TEXT NOT NULL, seen INTEGER NOT NULL,
        PRIMARY KEY(account,source,email));
        CREATE INDEX IF NOT EXISTS recipient_history_seen ON recipient_history(account,seen);
        CREATE TABLE IF NOT EXISTS recipient_history_state (id INTEGER PRIMARY KEY CHECK(id=1), cutoff INTEGER NOT NULL);")
        .map_err(err)
}
fn cutoff(db: &Connection) -> Res<i64> {
    db.query_row(
        "SELECT coalesce(max(cutoff),0) FROM recipient_history_state",
        [],
        |r| r.get(0),
    )
    .map_err(err)
}
pub fn clear(db: &mut Connection) -> Res<()> {
    let tx = db.transaction().map_err(err)?;
    tx.execute("DELETE FROM recipient_history", [])
        .map_err(err)?;
    tx.execute("INSERT INTO recipient_history_state VALUES(1,?1) ON CONFLICT(id) DO UPDATE SET cutoff=excluded.cutoff", [sync::now() as i64]).map_err(err)?;
    tx.commit().map_err(err)
}
fn normalize(email: &str) -> Option<String> {
    let email = email.trim();
    if email.len() > 254 || email.chars().any(|c| c.is_whitespace() || c.is_control()) {
        return None;
    }
    let (local, domain) = email.split_once('@')?;
    if local.is_empty()
        || domain.is_empty()
        || domain.contains('@')
        || email.parse::<lettre::Address>().is_err()
        || email.contains(['<', '>', ',', ';', '"'])
    {
        return None;
    }
    Some(email.to_lowercase())
}
fn automated(email: &str) -> bool {
    let local = email.split('@').next().unwrap_or_default();
    [
        "noreply",
        "no-reply",
        "do-not-reply",
        "donotreply",
        "mailer-daemon",
        "postmaster",
    ]
    .iter()
    .any(|prefix| local.starts_with(*prefix))
}
fn record(
    db: &Connection,
    data: &Data,
    account: &str,
    source: &str,
    email: &str,
    name: &str,
    seen: i64,
) -> Res<()> {
    let Some(email) = normalize(email) else {
        return Ok(());
    };
    if automated(&email)
        || data
            .accounts
            .iter()
            .any(|a| a.email.eq_ignore_ascii_case(&email))
    {
        return Ok(());
    }
    let name: String = name.chars().filter(|c| !c.is_control()).take(160).collect();
    db.execute("INSERT INTO recipient_history(account,source,email,name,seen) VALUES(?1,?2,?3,?4,?5)
        ON CONFLICT(account,source,email) DO UPDATE SET name=CASE WHEN excluded.name<>'' THEN excluded.name ELSE recipient_history.name END,seen=max(recipient_history.seen,excluded.seen)",
        params![account, source, email, name, seen]).map_err(err)?;
    Ok(())
}
fn trim(db: &Connection, account: &str) -> Res<()> {
    db.execute("DELETE FROM recipient_history WHERE rowid IN (SELECT rowid FROM recipient_history WHERE account=?1 ORDER BY seen DESC,rowid DESC LIMIT -1 OFFSET 50000)", [account]).map_err(err)?;
    Ok(())
}
pub fn learn_row(db: &Connection, data: &Data, row: &Value, cutoff: i64) -> Res<()> {
    let account = row["accountId"].as_str().unwrap_or_default();
    let folder = row["folder"].as_str().unwrap_or_default();
    if !data.accounts.iter().any(|a| a.id == account) || folder.is_empty() {
        return Ok(());
    }
    let role = data
        .folder_lists
        .get(account)
        .and_then(Value::as_array)
        .and_then(|fs| fs.iter().find(|f| f["path"].as_str() == Some(folder)))
        .and_then(|f| f["specialUse"].as_str())
        .unwrap_or("");
    let leaf = folder
        .rsplit(['/', '.'])
        .next()
        .unwrap_or(folder)
        .to_ascii_lowercase();
    if matches!(role, "\\Junk" | "\\Trash" | "\\Drafts")
        || matches!(
            leaf.as_str(),
            "junk"
                | "junk email"
                | "spam"
                | "trash"
                | "bin"
                | "deleted items"
                | "deleted messages"
                | "drafts"
        )
    {
        return Ok(());
    }
    let seen = row["date"]
        .as_str()
        .and_then(|s| chrono::DateTime::parse_from_rfc3339(s).ok())
        .map(|d| d.timestamp())
        .unwrap_or(0)
        .min(sync::now() as i64);
    if cutoff > 0 && seen <= cutoff {
        return Ok(());
    }
    let source = row["messageId"]
        .as_str()
        .filter(|s| !s.is_empty() && s.len() <= 1024)
        .map(str::to_owned)
        .unwrap_or_else(|| key(row));
    let sent = role == "\\Sent"
        || data.accounts.iter().any(|a| {
            a.id == account
                && row["address"]
                    .as_str()
                    .is_some_and(|email| a.email.eq_ignore_ascii_case(email))
        })
        || matches!(
            leaf.as_str(),
            "sent" | "sent items" | "sent mail" | "sent messages"
        );
    if sent {
        for field in ["to", "cc", "bcc"] {
            for email in row[field]
                .as_array()
                .into_iter()
                .flatten()
                .filter_map(Value::as_str)
                .take(100)
            {
                record(db, data, account, &source, email, "", seen)?;
            }
        }
    } else {
        record(
            db,
            data,
            account,
            &source,
            row["address"].as_str().unwrap_or(""),
            row["from"].as_str().unwrap_or(""),
            seen,
        )?;
    }
    Ok(())
}
// One initial backfill, after reading existing cache. Clear never triggers it again.
pub fn initialize(db: &Connection, data: &Data) -> Res<()> {
    schema(db)?;
    let done: i64 = db
        .query_row("SELECT count(*) FROM recipient_history_state", [], |r| {
            r.get(0)
        })
        .map_err(err)?;
    if done != 0 {
        return Ok(());
    }
    if data.prefs.recipient_suggestions {
        for cache in data.cache.values() {
            for row in cache["rows"].as_array().into_iter().flatten() {
                learn_row(db, data, row, 0)?;
            }
        }
        for a in &data.accounts {
            trim(db, &a.id)?;
        }
    }
    db.execute("INSERT INTO recipient_history_state VALUES(1,0)", [])
        .map_err(err)?;
    Ok(())
}
pub fn learn_changes<'a>(
    db: &Connection,
    next: &Data,
    rows: impl Iterator<Item = &'a Value>,
) -> Res<()> {
    if !next.prefs.recipient_suggestions {
        return Ok(());
    }
    let since = cutoff(db)?;
    let mut accounts = std::collections::HashSet::new();
    for row in rows {
        if let Some(a) = row["accountId"].as_str() {
            accounts.insert(a.to_owned());
        }
        learn_row(db, next, row, since)?;
    }
    for account in accounts {
        trim(db, &account)?;
    }
    Ok(())
}
pub fn sent(
    db: &Connection,
    data: &Data,
    account: &str,
    source: &str,
    accepted: &[String],
    input: &Value,
) -> Res<()> {
    if !data.prefs.recipient_suggestions {
        return Ok(());
    }
    let mut names = std::collections::HashMap::new();
    for field in ["to", "cc", "bcc"] {
        if let Ok(addrs) = mailparse::addrparse(input[field].as_str().unwrap_or("")) {
            for addr in addrs.iter() {
                if let mailparse::MailAddr::Single(a) = addr {
                    names.insert(
                        a.addr.to_lowercase(),
                        a.display_name.clone().unwrap_or_default(),
                    );
                }
            }
        }
    }
    for email in accepted {
        record(
            db,
            data,
            account,
            source,
            email,
            names
                .get(&email.to_lowercase())
                .map(String::as_str)
                .unwrap_or(""),
            sync::now() as i64,
        )?;
    }
    trim(db, account)
}
pub fn search(db: &Connection, data: &Data, query: &str) -> Res<Value> {
    let q = query.trim().to_lowercase();
    if !data.prefs.recipient_suggestions || q.chars().count() < 2 || q.len() > 254 {
        return Ok(json!([]));
    }
    // Literal substring matching (no SQL wildcard interpretation), ranked by
    // prefix, frequency and recency; return only a small bounded result.
    let mut stmt = db
        .prepare(
            "SELECT email,max(name),count(*),max(seen) FROM recipient_history
        WHERE instr(email,?1)>0 OR instr(lower(name),?1)>0 GROUP BY email
        ORDER BY max(CASE WHEN instr(email,?1)=1 OR instr(lower(name),?1)=1 THEN 1 ELSE 0 END) DESC,
        count(*) DESC,max(seen) DESC,email LIMIT 12",
        )
        .map_err(err)?;
    let rows = stmt
        .query_map([q], |r| {
            Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?))
        })
        .map_err(err)?;
    let mut result = Vec::new();
    for item in rows {
        let (email, name) = item.map_err(err)?;
        if !data
            .accounts
            .iter()
            .any(|a| a.email.eq_ignore_ascii_case(&email))
        {
            result.push(json!({"email":email,"name":name}));
        }
    }
    Ok(json!(result))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn data() -> Data {
        let mut data = Data::default();
        let account = crate::validate_account(
            &json!({"email":"me@example.com","imapHost":"imap.example.com","imapPort":993,"smtpHost":"smtp.example.com","smtpPort":587}),
            "one".into(),
        )
        .unwrap();
        data.accounts.push(account);
        data
    }

    #[test]
    fn backfill_deduplicates_and_clear_does_not_relearn_old_cache() {
        let mut db = Connection::open_in_memory().unwrap();
        let mut data = data();
        let row = json!({"accountId":"one","folder":"INBOX","uidValidity":"1","uid":1,"messageId":"m1","address":"Alice@Example.com","from":"Alice","date":"2020-01-01T00:00:00Z"});
        data.cache
            .insert("inbox".into(), json!({"rows":[row.clone()]}));
        initialize(&db, &data).unwrap();
        learn_row(&db, &data, &row, 0).unwrap();
        assert_eq!(
            search(&db, &data, "ali").unwrap(),
            json!([{"email":"alice@example.com","name":"Alice"}])
        );
        let count: i64 = db
            .query_row("SELECT count(*) FROM recipient_history", [], |r| r.get(0))
            .unwrap();
        assert_eq!(count, 1);
        clear(&mut db).unwrap();
        initialize(&db, &data).unwrap();
        learn_row(&db, &data, &row, cutoff(&db).unwrap()).unwrap();
        assert_eq!(search(&db, &data, "ali").unwrap(), json!([]));
    }

    #[test]
    fn accepted_sends_learn_bcc_and_respect_toggle() {
        let db = Connection::open_in_memory().unwrap();
        let mut data = data();
        initialize(&db, &data).unwrap();
        let input = json!({"bcc":"Bob <bob@example.net>"});
        sent(
            &db,
            &data,
            "one",
            "sent1",
            &["bob@example.net".into()],
            &input,
        )
        .unwrap();
        assert_eq!(
            search(&db, &data, "bob").unwrap(),
            json!([{"email":"bob@example.net","name":"Bob"}])
        );
        data.prefs.recipient_suggestions = false;
        assert_eq!(search(&db, &data, "bob").unwrap(), json!([]));
        sent(
            &db,
            &data,
            "one",
            "sent2",
            &["another@example.net".into()],
            &json!({}),
        )
        .unwrap();
        data.prefs.recipient_suggestions = true;
        assert_eq!(search(&db, &data, "another").unwrap(), json!([]));
    }

    #[test]
    fn default_account_falls_back_and_preserves_selection() {
        let mut data = data();
        crate::normalize_default_account(&mut data);
        assert_eq!(data.prefs.default_account, "one");
        let mut second = data.accounts[0].clone();
        second.id = "two".into();
        data.accounts.push(second);
        data.prefs.default_account = "two".into();
        crate::normalize_default_account(&mut data);
        assert_eq!(data.prefs.default_account, "two");
        data.accounts.pop();
        crate::normalize_default_account(&mut data);
        assert_eq!(data.prefs.default_account, "one");
    }
}

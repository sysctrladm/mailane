use crate::imap_session::{BlockingIo, Session};
use crate::{err, Account, MessageRef, Res};
use async_imap::types::{Flag, NameAttribute};
use lettre::{
    message::{header::ContentType, Mailbox},
    transport::smtp::authentication::Credentials,
    AsyncSmtpTransport, AsyncTransport, Message, Tokio1Executor,
};
use mailparse::{MailAddr, MailHeaderMap, ParsedMail};
use native_tls::TlsConnector;
use serde_json::{json, Value};
use std::{
    net::{TcpStream, ToSocketAddrs},
    time::Duration,
};

fn connect(a: &Account, password: &str) -> Res<Session> {
    crate::network::check()?;
    let tls = TlsConnector::builder()
        .min_protocol_version(Some(native_tls::Protocol::Tlsv12))
        .build()
        .map_err(err)?;
    let addrs = (a.imap_host.as_str(), a.imap_port)
        .to_socket_addrs()
        .map_err(err)?;
    let mut stream = None;
    let deadline = std::time::Instant::now() + Duration::from_secs(10);
    for addr in addrs {
        crate::network::check()?;
        let remaining = deadline.saturating_duration_since(std::time::Instant::now());
        if remaining.is_zero() {
            break;
        }
        if let Ok(s) = TcpStream::connect_timeout(&addr, remaining) {
            stream = Some(s);
            break;
        }
    }
    let stream = stream.ok_or("IMAP connection failed")?;
    crate::network::attach(&stream)?;
    crate::network::check()?;
    stream
        .set_read_timeout(Some(Duration::from_secs(30)))
        .map_err(err)?;
    stream
        .set_write_timeout(Some(Duration::from_secs(30)))
        .map_err(err)?;
    let stream = tls
        .connect(&a.imap_host, stream)
        .map_err(|_| "IMAP TLS handshake failed (check server name and certificate)".to_string())?;
    Session::login(
        BlockingIo(crate::network::Bounded::new(stream)),
        &a.username,
        password,
    )
}
fn with_session<T>(a: &Account, password: &str, f: impl FnOnce(&mut Session) -> Res<T>) -> Res<T> {
    let mut s = match connect(a, password) {
        Ok(session) => session,
        Err(error) => {
            crate::network::detach();
            return Err(error);
        }
    };
    let result = f(&mut s);
    if result.is_ok() && crate::network::check().is_ok() {
        let _ = s.logout();
    }
    crate::network::detach();
    result
}
fn smtp(a: &Account, p: &str) -> Res<AsyncSmtpTransport<Tokio1Executor>> {
    let b = if a.smtp_secure {
        AsyncSmtpTransport::<Tokio1Executor>::relay(&a.smtp_host)
    } else {
        AsyncSmtpTransport::<Tokio1Executor>::starttls_relay(&a.smtp_host)
    }
    .map_err(err)?;
    Ok(b.port(a.smtp_port)
        .timeout(Some(Duration::from_secs(30)))
        .credentials(Credentials::new(a.username.clone(), p.to_owned()))
        .build())
}
// Socket timeouts alone are not an overall deadline (DNS and multiple steps can accumulate).
// A verification worker never persists anything, even if the OS finishes DNS late.
const VERIFY_TIMEOUT: Duration = Duration::from_secs(30);
static VERIFY_ACTIVE: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);
struct VerifyGuard;
impl Drop for VerifyGuard {
    fn drop(&mut self) {
        VERIFY_ACTIVE.store(false, std::sync::atomic::Ordering::Release);
    }
}
fn wait_for_verification(
    rx: std::sync::mpsc::Receiver<Res<()>>,
    deadline: Duration,
    stage: &std::sync::atomic::AtomicBool,
) -> Res<()> {
    match rx.recv_timeout(deadline) {
        Ok(result) => result,
        Err(std::sync::mpsc::RecvTimeoutError::Timeout) => {
            let server = if stage.load(std::sync::atomic::Ordering::Acquire) {
                "SMTP"
            } else {
                "IMAP"
            };
            Err(format!("{server} test timed out. Check the hostname, port, TLS mode and network, then try again. No account was saved."))
        }
        Err(std::sync::mpsc::RecvTimeoutError::Disconnected) => {
            Err("Connection test ended unexpectedly. No account was saved.".into())
        }
    }
}
pub fn verify(a: &Account, p: &str) -> Res<()> {
    use std::sync::{
        atomic::{AtomicBool, Ordering},
        mpsc, Arc,
    };
    if VERIFY_ACTIVE
        .compare_exchange(false, true, Ordering::AcqRel, Ordering::Acquire)
        .is_err()
    {
        return Err("A previous connection test is still winding down. Wait briefly and try again; if it persists, restart Mailane.".into());
    }
    let guard = VerifyGuard;
    let a = a.clone();
    let p = zeroize::Zeroizing::new(p.to_owned());
    let stage = Arc::new(AtomicBool::new(false));
    let worker_stage = stage.clone();
    let (tx, rx) = mpsc::channel();
    let started = std::time::Instant::now();
    let operation = crate::network::current();
    std::thread::Builder::new().name("mailane-account-check".into()).spawn(move || {
        let _scope = crate::network::enter(operation);
        let result = (|| -> Res<()> {
            // No LOGOUT roundtrip is required for a connection probe; dropping closes the socket.
            let mut session=connect(&a,&p).map_err(|e|format!("IMAP: {e}"))?;
            session.list().map_err(|e|format!("IMAP folder check failed: {}",err(e)))?;
            drop(session);
            crate::network::detach();
            if started.elapsed() >= VERIFY_TIMEOUT { return Err("IMAP test timed out. No account was saved.".into()); }
            crate::network::check()?;
            worker_stage.store(true,Ordering::Release);
            let transport=smtp(&a,&p).map_err(|e|format!("SMTP settings: {e}"))?;
            let operation = crate::network::current();
            let connected = tauri::async_runtime::block_on(async {
                tokio::select! {
                    biased;
                    _ = crate::network::cancelled(operation) => Err("SMTP connection test cancelled".to_string()),
                    result = transport.test_connection() => result.map_err(|_| "SMTP connection or authentication failed; check server, port, TLS mode and password".to_string()),
                }
            })?;
            if !connected {
                return Err("SMTP connection test failed; check the server settings".into());
            }
            Ok(())
        })();
        drop(guard);
        let _=tx.send(result);
    }).map_err(|_|"Could not start connection test. Please retry.".to_string())?;
    let result =
        wait_for_verification(rx, VERIFY_TIMEOUT.saturating_sub(started.elapsed()), &stage);
    if result.is_err() {
        crate::network::cancel_current();
    }
    result
}

fn role(path: &str, attrs: &[NameAttribute<'_>]) -> String {
    for attr in attrs {
        let special = match attr {
            NameAttribute::Sent => "\\Sent",
            NameAttribute::Trash => "\\Trash",
            NameAttribute::Archive => "\\Archive",
            NameAttribute::Drafts => "\\Drafts",
            NameAttribute::All => "\\All",
            NameAttribute::Junk => "\\Junk",
            NameAttribute::Flagged => "\\Flagged",
            _ => continue,
        };
        return special.into();
    }
    let lower = path.to_ascii_lowercase();
    let leaf = lower.rsplit(['/', '.']).next().unwrap_or(&lower);
    match leaf {
        "sent" | "sent items" | "sent mail" => "\\Sent",
        "trash" | "deleted items" | "deleted messages" => "\\Trash",
        "archive" => "\\Archive",
        "drafts" => "\\Drafts",
        "all mail" => "\\All",
        "junk" | "junk mail" | "spam" | "bulk mail" => "\\Junk",
        _ => "",
    }
    .into()
}
fn folder_snapshot(s: &mut Session) -> Res<(Vec<Value>, Vec<String>)> {
    let names = s.list().map_err(err)?;
    let paths = names.iter().map(|n| n.name().to_owned()).collect();
    let visible = names.iter().filter(|n| !n.attributes().contains(&NameAttribute::NoSelect)).map(|n| {
        let path=n.name(); let name=n.delimiter().and_then(|d|path.rsplit(d).next()).unwrap_or(path);
        json!({"path":path,"name":decode_folder_name(name),"specialUse":role(path,n.attributes()),"delimiter":n.delimiter()})
    }).collect();
    Ok((visible, paths))
}
fn list(s: &mut Session) -> Res<Vec<Value>> {
    folder_snapshot(s).map(|(visible, _)| visible)
}
pub fn folders(a: &Account, p: &str) -> Res<Vec<Value>> {
    with_session(a, p, list)
}
// Only editable, non-special folders can be renamed or deleted. Use exact wire names
// from LIST; never interpolate a user-supplied IMAP command.
fn custom_folder(f: &Value) -> bool {
    let path = f["path"].as_str().unwrap_or("");
    !path.is_empty() && !path.eq_ignore_ascii_case("INBOX") && f["specialUse"].as_str() == Some("")
}
fn folder_leaf(name: &str, delimiter: &str) -> Res<String> {
    use base64::Engine;
    let name = name.trim();
    if name.is_empty()
        || name.len() > 240
        || name.chars().any(char::is_control)
        || (!delimiter.is_empty() && name.contains(delimiter))
        || name.contains(['/', '\\'])
        || name.contains(['*', '%'])
        || name.eq_ignore_ascii_case("INBOX")
        || !role(name, &[]).is_empty()
    {
        return Err(
            "Enter a custom folder name without hierarchy separators or reserved names.".into(),
        );
    }
    // RFC 3501 modified UTF-7 for non-ASCII mailbox names.
    let mut out = String::new();
    let mut buf = Vec::new();
    fn flush(out: &mut String, buf: &mut Vec<u8>) {
        if !buf.is_empty() {
            out.push('&');
            out.push_str(
                &base64::engine::general_purpose::STANDARD_NO_PAD
                    .encode(&*buf)
                    .replace('/', ","),
            );
            out.push('-');
            buf.clear();
        }
    }
    for ch in name.chars() {
        if ch.is_ascii() {
            flush(&mut out, &mut buf);
            if ch == '&' {
                out.push_str("&-");
            } else {
                out.push(ch);
            }
        } else {
            let mut units = [0u16; 2];
            for u in ch.encode_utf16(&mut units) {
                buf.extend_from_slice(&u.to_be_bytes());
            }
        }
    }
    flush(&mut out, &mut buf);
    Ok(out)
}
fn decode_folder_name(name: &str) -> String {
    use base64::Engine;
    let mut out = String::new();
    let mut rest = name;
    while let Some((head, tail)) = rest.split_once('&') {
        out.push_str(head);
        let Some((encoded, next)) = tail.split_once('-') else {
            return name.into();
        };
        if encoded.is_empty() {
            out.push('&');
        } else {
            let Ok(bytes) =
                base64::engine::general_purpose::STANDARD_NO_PAD.decode(encoded.replace(',', "/"))
            else {
                return name.into();
            };
            if bytes.len() % 2 != 0 {
                return name.into();
            }
            let units: Vec<u16> = bytes
                .chunks_exact(2)
                .map(|b| u16::from_be_bytes([b[0], b[1]]))
                .collect();
            let Ok(decoded) = String::from_utf16(&units) else {
                return name.into();
            };
            out.push_str(&decoded);
        }
        rest = next;
    }
    out.push_str(rest);
    out
}
// Verify actual LIST state, including non-selectable names for absence checks.
fn folder_change_matches(
    op: &str,
    old: &str,
    target: Option<&str>,
    visible: &[Value],
    paths: &[String],
) -> bool {
    let old_absent = !paths.iter().any(|p| p == old);
    let target_visible =
        target.is_some_and(|target| visible.iter().any(|f| f["path"].as_str() == Some(target)));
    match op {
        "createFolder" => target_visible,
        "renameFolder" => old_absent && target_visible,
        "deleteFolder" => old_absent,
        _ => false,
    }
}

pub fn manage_folder(
    a: &Account,
    p: &str,
    op: &str,
    path: &str,
    name: &str,
) -> Res<(Vec<Value>, Option<String>)> {
    // Validate and submit on an unselected connection. STATUS does not select
    // the mailbox, unlike EXAMINE.
    let mut new_path = None;
    let mut attempted = false;
    let outcome = with_session(a, p, |s| {
        let (existing, paths) = folder_snapshot(s)?;
        let old = existing.iter().find(|f| f["path"].as_str() == Some(path));
        let target = match op {
            "createFolder" => {
                let delimiter = existing
                    .iter()
                    .find_map(|f| f["delimiter"].as_str())
                    .unwrap_or("/");
                Some(folder_leaf(name, delimiter)?)
            }
            "renameFolder" | "deleteFolder" => {
                let old = old
                    .filter(|f| custom_folder(f))
                    .ok_or("This folder cannot be modified.")?;
                let delim = old["delimiter"].as_str().unwrap_or("");
                if !delim.is_empty()
                    && paths
                        .iter()
                        .any(|p| p.starts_with(&format!("{path}{delim}")))
                {
                    return Err("Move or remove child folders first.".into());
                }
                if op == "renameFolder" {
                    let leaf = folder_leaf(name, delim)?;
                    Some(if delim.is_empty() {
                        leaf
                    } else if let Some((parent, _)) = path.rsplit_once(delim) {
                        format!("{parent}{delim}{leaf}")
                    } else {
                        leaf
                    })
                } else {
                    let b = s.status(path, "(MESSAGES)").map_err(err)?;
                    if b.exists != 0 {
                        return Err(
                            "Only empty folders can be deleted. Move the messages out first."
                                .into(),
                        );
                    }
                    None
                }
            }
            _ => return Err("Invalid folder operation".into()),
        };
        if let Some(ref target) = target {
            if !(op == "renameFolder" && target == path) && paths.contains(target) {
                return Err("That folder already exists.".into());
            }
        }
        new_path = target;
        if op == "renameFolder" && new_path.as_deref() == Some(path) {
            return Ok((existing, paths));
        }
        // Submit once. A failed response may mean the server accepted the
        // mutation but the connection broke afterwards.
        crate::network::check()?;
        attempted = true;
        match (op, new_path.as_deref()) {
            ("createFolder", Some(target)) => s.create(target).map_err(err)?,
            ("renameFolder", Some(target)) => s.rename(path, target).map_err(err)?,
            ("deleteFolder", None) => s.delete(path).map_err(err)?,
            _ => return Err("Invalid folder operation".into()),
        }
        folder_snapshot(s)
    });
    if !attempted {
        return outcome.map(|(visible, _)| (visible, new_path));
    }
    if let Ok((visible, paths)) = &outcome {
        if folder_change_matches(op, path, new_path.as_deref(), visible, paths) {
            return Ok((visible.clone(), new_path));
        }
    }
    // Do not retry CREATE, RENAME or DELETE. Only reconnect for read-only LIST,
    // and honor the original operation's vault cancellation and time budget.
    let (visible, paths) = with_session(a, p, folder_snapshot).map_err(|_| {
        "Folder change could not be verified; refresh folders before retrying".to_string()
    })?;
    if folder_change_matches(op, path, new_path.as_deref(), &visible, &paths) {
        Ok((visible, new_path))
    } else {
        Err("Folder change not confirmed by the server; refresh folders before retrying".into())
    }
}
#[cfg(test)]
mod folder_tests {
    use super::*;
    #[test]
    fn names_roundtrip() {
        for n in ["Projects", "R&D", "پروژه", "仕事"] {
            assert_eq!(decode_folder_name(&folder_leaf(n, "/").unwrap()), n);
        }
        for n in ["INBOX", "Junk", "Spam", "Sent", "a/b", "a%"] {
            assert!(folder_leaf(n, "/").is_err());
        }
    }
}

fn address(headers: &[mailparse::MailHeader<'_>], key: &str) -> (String, String) {
    if let Some(h) = headers.get_first_header(key) {
        if let Ok(addrs) = mailparse::addrparse_header(h) {
            for addr in addrs.iter() {
                if let MailAddr::Single(v) = addr {
                    return (
                        v.display_name.clone().unwrap_or_else(|| v.addr.clone()),
                        v.addr.clone(),
                    );
                }
            }
        }
    }
    (String::new(), String::new())
}
fn merge_refreshed_header(row: &mut Value, fresh: &Value) {
    if let (Some(row), Some(fields)) = (row.as_object_mut(), fresh.as_object()) {
        for (key, value) in fields {
            if key != "preview" || !row.contains_key("preview") {
                row.insert(key.clone(), value.clone());
            }
        }
    }
}
// Reconcile server UID sets/flags and refresh obsolete cached headers.
// Keep the newest 150 plus up to 1,000 unread and 150 flagged messages.
pub fn incremental(
    a: &Account,
    p: &str,
    folder: &str,
    old: &Value,
) -> Res<(Value, std::collections::HashSet<u64>)> {
    with_session(a, p, |s| {
        use std::collections::{HashMap, HashSet};
        let b = s.select(folder).map_err(err)?;
        let validity = b
            .uid_validity
            .ok_or("Server did not report UIDVALIDITY")?
            .to_string();
        let mut all: Vec<u32> = s
            .uid_search("UNDELETED")
            .map_err(err)?
            .into_iter()
            .collect();
        all.sort_unstable_by(|a, b| b.cmp(a));
        let unseen: HashSet<u32> = s.uid_search("UNSEEN UNDELETED").map_err(err)?;
        let flagged: HashSet<u32> = s.uid_search("FLAGGED UNDELETED").map_err(err)?;
        let previous = if old["uidValidity"].as_str() == Some(validity.as_str()) {
            old["highWater"].as_u64().unwrap_or(0)
        } else {
            0
        };
        let high = previous
            .max(b.uid_next.map(|n| n.saturating_sub(1) as u64).unwrap_or(0))
            .max(all.first().copied().unwrap_or(0) as u64);
        let wanted: HashSet<u32> = all
            .iter()
            .take(150)
            .chain(all.iter().filter(|&&u| unseen.contains(&u)).take(1000))
            .chain(all.iter().filter(|&&u| flagged.contains(&u)).take(150))
            .copied()
            .collect();
        let mut rows: HashMap<u32, Value> = HashMap::new();
        if old["uidValidity"].as_str() == Some(validity.as_str()) {
            for r in old["rows"].as_array().into_iter().flatten() {
                if let Some(uid) = r["uid"].as_u64().and_then(|n| u32::try_from(n).ok()) {
                    if wanted.contains(&uid) {
                        rows.insert(uid, r.clone());
                    }
                }
            }
        }
        let missing: Vec<_> = wanted
            .iter()
            .filter(|&&u| {
                rows.get(&u)
                    .is_none_or(|r| r["headerVersion"].as_u64() != Some(crate::headers::VERSION))
            })
            .copied()
            .collect();
        for chunk in missing.chunks(100) {
            let set = chunk
                .iter()
                .map(u32::to_string)
                .collect::<Vec<_>>()
                .join(",");
            let messages = s
                .uid_fetch(set, "(UID FLAGS INTERNALDATE BODY.PEEK[HEADER])")
                .map_err(err)?;
            for m in messages.iter() {
                let Some(uid) = m.uid else { continue };
                if !wanted.contains(&uid) || m.flags().contains(&Flag::Deleted) {
                    continue;
                }
                let Some(raw) = m.header() else { continue };
                let Ok((h, _)) = checked_headers(raw) else {
                    continue;
                };
                let (name, email) = address(&h, "From");
                let date = m
                    .internal_date()
                    .map(|d| d.to_rfc3339())
                    .unwrap_or_else(|| "1970-01-01T00:00:00Z".into());
                let fresh = json!({"accountId":a.id,"folder":folder,"uid":uid,"uidValidity":validity,"from":if name.is_empty(){"Unknown Sender".into()}else{name},"address":email,"subject":crate::headers::subject(&h),"date":date,"preview":"","messageId":h.get_first_value("Message-ID").unwrap_or_default(),"references":h.get_first_value("References").unwrap_or_default(),"inReplyTo":h.get_first_value("In-Reply-To").unwrap_or_default(),"to":addresses(&h,"To"),"cc":addresses(&h,"Cc"),"bcc":addresses(&h,"Bcc"),"headerVersion":crate::headers::VERSION});
                let row = rows.entry(uid).or_insert_with(|| json!({}));
                merge_refreshed_header(row, &fresh);
            }
        }
        let mut rows: Vec<_> = rows
            .into_iter()
            .map(|(uid, mut r)| {
                r["unread"] = json!(unseen.contains(&uid));
                r["star"] = json!(flagged.contains(&uid));
                r
            })
            .collect();
        rows.sort_by_key(|r| std::cmp::Reverse(r["uid"].as_u64().unwrap_or(0)));
        let mut todo_uids: Vec<_> = flagged.into_iter().collect();
        todo_uids.sort_unstable();
        Ok((
            json!({"total":all.len(),"unread":unseen.len(),"uidValidity":validity,"highWater":high,"rows":rows,"todoUids":todo_uids}),
            unseen.into_iter().map(u64::from).collect(),
        ))
    })
}
// Fetch a bounded server page, without altering the background cache or notification baseline.
pub fn page(
    a: &Account,
    p: &str,
    folder: &str,
    before: u32,
    expected: &str,
    query: &str,
    filter: &str,
) -> Res<Value> {
    with_session(a, p, |s| {
        page_session(
            s,
            a,
            PageQuery {
                folder,
                before,
                expected,
                query,
                filter,
                limit: 150,
            },
        )
    })
}
struct PageQuery<'a> {
    folder: &'a str,
    before: u32,
    expected: &'a str,
    query: &'a str,
    filter: &'a str,
    limit: usize,
}
fn page_session(s: &mut Session, a: &Account, request: PageQuery<'_>) -> Res<Value> {
    let PageQuery {
        folder,
        before,
        expected,
        query,
        filter,
        limit,
    } = request;
    let b = s.select(folder).map_err(err)?;
    let validity = b
        .uid_validity
        .ok_or("Server did not report UIDVALIDITY")?
        .to_string();
    if !expected.is_empty() && expected != validity {
        return Err("Mailbox Changed; Return to Latest Messages".into());
    }
    if before == 1 {
        return Ok(json!({"rows":[],"uidValidity":validity,"nextCursor":0}));
    }
    let mut criteria = String::from("UNDELETED");
    if before > 1 {
        criteria.push_str(&format!(" UID 1:{}", before - 1));
    }
    if matches!(filter, "unread" | "starredUnread") {
        criteria.push_str(" UNSEEN");
    }
    if matches!(filter, "starred" | "starredUnread") {
        criteria.push_str(" FLAGGED");
    }
    if !query.is_empty() {
        if query.len() > 512 || query.chars().any(char::is_control) {
            return Err("Invalid Search Text".into());
        }
        let escaped = query.replace('\\', "\\\\").replace('"', "\\\"");
        criteria.push_str(&format!(" TEXT \"{}\"", escaped));
        if !query.is_ascii() {
            criteria = format!("CHARSET UTF-8 {criteria}");
        }
    }
    let mut uids: Vec<u32> = s
        .uid_search(&criteria)
        .map_err(|_| "Server Search or Mailbox Listing Failed".to_string())?
        .into_iter()
        .filter(|u| before == 0 || *u < before)
        .collect();
    uids.sort_unstable_by(|a, b| b.cmp(a));
    let more = uids.len() > limit;
    uids.truncate(limit);
    let cursor = uids.last().copied().unwrap_or(0);
    let mut rows = Vec::new();
    for chunk in uids.chunks(100) {
        let set = chunk
            .iter()
            .map(u32::to_string)
            .collect::<Vec<_>>()
            .join(",");
        let messages = s
            .uid_fetch(set, "(UID FLAGS INTERNALDATE BODY.PEEK[HEADER])")
            .map_err(err)?;
        for m in messages.iter() {
            let Some(uid) = m.uid else { continue };
            if !chunk.contains(&uid) || m.flags().contains(&Flag::Deleted) {
                continue;
            }
            let (h, _) = checked_headers(m.header().unwrap_or(b"\r\n")).unwrap_or_default();
            let (name, email) = address(&h, "From");
            rows.push(json!({"accountId":a.id,"folder":folder,"uid":uid,"uidValidity":validity,"from":if name.is_empty(){"Unknown Sender".into()}else{name},"address":email,"subject":crate::headers::subject(&h),"date":m.internal_date().map(|d|d.to_rfc3339()).unwrap_or_default(),"preview":"","messageId":h.get_first_value("Message-ID").unwrap_or_default(),"references":h.get_first_value("References").unwrap_or_default(),"inReplyTo":h.get_first_value("In-Reply-To").unwrap_or_default(),"to":addresses(&h,"To"),"cc":addresses(&h,"Cc"),"bcc":addresses(&h,"Bcc"),"headerVersion":crate::headers::VERSION,"unread":!m.flags().contains(&Flag::Seen),"star":m.flags().contains(&Flag::Flagged)}));
        }
    }
    rows.sort_by_key(|r| std::cmp::Reverse(r["uid"].as_u64().unwrap_or(0)));
    Ok(json!({"rows":rows,"uidValidity":validity,"nextCursor":if more{cursor}else{0}}))
}
// User-initiated, read-only discovery. IMAP HEADER searches are substring based;
// the frontend also verifies exact Message-ID relationships before displaying results.
pub fn conversation_search(a: &Account, p: &str, ids: &[String]) -> Res<Value> {
    let terms = conversation_criteria(ids)?;
    with_session(a, p, |s| {
        let mut folders = list(s)?;
        folders.retain(|f| {
            !matches!(
                f["specialUse"].as_str(),
                Some("\\Trash" | "\\Junk" | "\\Drafts")
            )
        });
        folders.sort_by_key(|f| {
            let path = f["path"].as_str().unwrap_or_default();
            if path.eq_ignore_ascii_case("INBOX") {
                0
            } else {
                match f["specialUse"].as_str() {
                    Some("\\Sent") => 1,
                    Some("\\Archive") => 2,
                    Some("\\All") => 3,
                    _ => 4,
                }
            }
        });
        let mut rows = Vec::new();
        let mut searched = 0;
        let mut failed = 0;
        let mut limited = folders.len() > 12;
        let deadline = std::time::Instant::now() + Duration::from_secs(30);
        for f in folders.into_iter().take(12) {
            if rows.len() >= 240 || std::time::Instant::now() >= deadline {
                limited = true;
                break;
            }
            let Some(folder) = f["path"].as_str() else {
                failed += 1;
                continue;
            };
            if crate::checked_folder(folder).is_err() {
                failed += 1;
                continue;
            }
            let Ok(mailbox) = s.examine(folder) else {
                failed += 1;
                continue;
            };
            let Some(validity) = mailbox.uid_validity.map(|n| n.to_string()) else {
                failed += 1;
                continue;
            };
            let Ok(matches) = s.uid_search(&terms) else {
                failed += 1;
                continue;
            };
            searched += 1;
            let mut uids: Vec<u32> = matches.into_iter().collect();
            uids.sort_unstable_by(|a, b| b.cmp(a));
            if uids.len() > 80.min(240 - rows.len()) {
                limited = true;
            }
            uids.truncate(80.min(240 - rows.len()));
            if uids.is_empty() {
                continue;
            }
            let set = uids
                .iter()
                .map(u32::to_string)
                .collect::<Vec<_>>()
                .join(",");
            let Ok(messages) = s.uid_fetch(set, "(UID FLAGS INTERNALDATE BODY.PEEK[HEADER])")
            else {
                failed += 1;
                searched -= 1;
                continue;
            };
            for m in messages.iter() {
                let Some(uid) = m.uid else { continue };
                if !uids.contains(&uid) || m.flags().contains(&Flag::Deleted) {
                    continue;
                }
                let Ok((h, _)) = checked_headers(m.header().unwrap_or(b"\r\n")) else {
                    continue;
                };
                let (name, email) = address(&h, "From");
                rows.push(json!({"accountId":a.id,"folder":folder,"uid":uid,"uidValidity":validity,"from":if name.is_empty(){"Unknown Sender".into()}else{name},"address":email,"subject":crate::headers::subject(&h),"date":m.internal_date().map(|d|d.to_rfc3339()).unwrap_or_default(),"preview":"","messageId":h.get_first_value("Message-ID").unwrap_or_default(),"references":h.get_first_value("References").unwrap_or_default(),"inReplyTo":h.get_first_value("In-Reply-To").unwrap_or_default(),"to":addresses(&h,"To"),"cc":addresses(&h,"Cc"),"bcc":addresses(&h,"Bcc"),"headerVersion":crate::headers::VERSION,"unread":!m.flags().contains(&Flag::Seen),"star":m.flags().contains(&Flag::Flagged)}));
            }
        }
        Ok(json!({"rows":rows,"foldersSearched":searched,"failedFolders":failed,"limited":limited}))
    })
}
fn conversation_criteria(ids: &[String]) -> Res<String> {
    if ids.is_empty() || ids.len() > 8 {
        return Err("Select up to eight message identifiers".into());
    }
    let mut keys = Vec::new();
    for id in ids {
        let Some(inner) = id.strip_prefix('<').and_then(|s| s.strip_suffix('>')) else {
            return Err("Invalid message identifier".into());
        };
        if id.len() > 998
            || !inner.contains('@')
            || !inner
                .bytes()
                .all(|b| b.is_ascii_graphic() && !matches!(b, b'<' | b'>' | b'"' | b'\\'))
        {
            return Err("Invalid message identifier".into());
        }
        for field in ["Message-ID", "References", "In-Reply-To"] {
            keys.push(format!("HEADER {field} \"{id}\""));
        }
    }
    // OR has exactly two operands; N terms require N-1 leading ORs.
    Ok(format!(
        "UNDELETED {}{}",
        "OR ".repeat(keys.len() - 1),
        keys.join(" ")
    ))
}

// Each request visits at most four folders and returns at most 200 headers. A
// continuation carries independent UIDVALIDITY and UID cursors for each folder.
pub fn starred_page(
    a: &Account,
    p: &str,
    cursors: &Value,
    query: &str,
    unread: bool,
) -> Res<Value> {
    with_session(a, p, |s| {
        let listed = list(s)?;
        let mut paths = listed
            .iter()
            .filter_map(|f| f["path"].as_str())
            .collect::<Vec<_>>();
        paths.sort_unstable();
        paths.dedup();
        if paths.len() > 4096 {
            return Err("Too many folders for a Todo search".into());
        }
        let mut queue = if cursors.is_null() {
            paths
                .iter()
                .map(|path| json!({"folder":path,"before":0,"validity":""}))
                .collect::<Vec<_>>()
        } else {
            let cursors = cursors.as_array().ok_or("Invalid Todo cursor")?;
            if cursors.len() > 4096 {
                return Err("Invalid Todo cursor".into());
            }
            let mut seen = std::collections::HashSet::new();
            for cursor in cursors {
                let folder = cursor["folder"].as_str().ok_or("Invalid Todo folder")?;
                if !paths.contains(&folder) || !seen.insert(folder) {
                    return Err("Folders Changed; Refresh Todo".into());
                }
            }
            cursors.clone()
        };
        let visit = queue.len().min(4);
        let batch = queue.drain(..visit).collect::<Vec<_>>();
        let mut rows = Vec::new();
        let mut failed = 0;
        for cursor in batch {
            let folder = cursor["folder"].as_str().ok_or("Invalid Todo folder")?;
            let before = cursor["before"]
                .as_u64()
                .and_then(|n| u32::try_from(n).ok())
                .ok_or("Invalid Todo cursor")?;
            let expected = cursor["validity"].as_str().ok_or("Invalid Todo validity")?;
            match page_session(
                s,
                a,
                PageQuery {
                    folder,
                    before,
                    expected,
                    query,
                    filter: if unread { "starredUnread" } else { "starred" },
                    limit: 50,
                },
            ) {
                Ok(result) => {
                    if let Some(items) = result["rows"].as_array() {
                        rows.extend(items.iter().cloned());
                    }
                    let next = result["nextCursor"].as_u64().unwrap_or(0);
                    if next > 0 {
                        queue.push(
                            json!({"folder":folder,"before":next,"validity":result["uidValidity"]}),
                        );
                    }
                }
                Err(_) => {
                    failed += 1;
                }
            }
        }
        Ok(json!({"rows":rows,"cursors":queue,"failedFolders":failed}))
    })
}
fn select_ref(s: &mut Session, m: &MessageRef) -> Res<()> {
    let b = s.select(&m.folder).map_err(err)?;
    if b.uid_validity.map(|v| v.to_string()).as_deref() != Some(m.uid_validity.as_str()) {
        return Err("Mailbox changed. Refresh before trying again.".into());
    }
    Ok(())
}
// Enumerate MIME parts consistently for metadata and on-demand downloads.
const MAX_MESSAGE_BYTES: usize = 25 * 1024 * 1024;
const MAX_HEADER_BYTES: usize = 256 * 1024;
const MAX_BOUNDARY_LINES: usize = 256;

fn checked_headers(raw: &[u8]) -> Res<(Vec<mailparse::MailHeader<'_>>, usize)> {
    if raw.len() > MAX_HEADER_BYTES {
        return Err("Message headers exceed the reading limit".into());
    }
    mailparse::parse_headers(raw).map_err(err)
}

// Cheap conservative preflight before asking the MIME library to build a tree.
// This is an additional resource limit, not a proof of parser memory safety.
fn parse_bounded_mail(raw: &[u8]) -> Res<ParsedMail<'_>> {
    if raw.len() > MAX_MESSAGE_BYTES {
        return Err("Message exceeds the 25 MB reading limit".into());
    }
    let mut boundary_lines = 0;
    let mut header_bytes = 0usize;
    let mut in_headers = true;
    for line in raw.split(|b| *b == b'\n') {
        let line = line.strip_suffix(b"\r").unwrap_or(line);
        if line.starts_with(b"--") {
            boundary_lines += 1;
            if boundary_lines > MAX_BOUNDARY_LINES {
                return Err("Message contains too many MIME boundary-like lines".into());
            }
            // A multipart boundary may start a new header block. Treat body
            // lines that resemble headers conservatively until the next blank.
            header_bytes = 0;
            in_headers = true;
        } else if in_headers {
            if line.is_empty() {
                in_headers = false;
            } else {
                header_bytes = header_bytes.saturating_add(line.len() + 1);
                if header_bytes > MAX_HEADER_BYTES {
                    return Err("Message headers exceed the reading limit".into());
                }
            }
        }
    }
    let parsed = mailparse::parse_mail(raw).map_err(err)?;
    let mut stack = vec![(&parsed, 0usize)];
    let mut parts = 0;
    while let Some((part, depth)) = stack.pop() {
        parts += 1;
        if depth > 64 || parts > MAX_BOUNDARY_LINES {
            return Err("Message MIME structure exceeds the reading limit".into());
        }
        stack.extend(part.subparts.iter().map(|child| (child, depth + 1)));
    }
    Ok(parsed)
}

fn collect_parts<'a, 'b>(
    m: &'a ParsedMail<'b>,
    text: &mut Vec<String>,
    html: &mut Vec<String>,
    files: &mut Vec<&'a ParsedMail<'b>>,
    depth: usize,
    include_text: bool,
) {
    if depth > 64 {
        return;
    }
    let disposition = m.get_content_disposition();
    let filename = disposition
        .params
        .get("filename")
        .or_else(|| m.ctype.params.get("name"));
    if filename.is_some()
        || disposition.disposition == mailparse::DispositionType::Attachment
        || (m.subparts.is_empty()
            && !m.ctype.mimetype.starts_with("multipart/")
            && !m.ctype.mimetype.starts_with("text/"))
    {
        files.push(m);
        return;
    }
    if include_text && m.ctype.mimetype.eq_ignore_ascii_case("text/plain") {
        if let Ok(s) = m.get_body() {
            text.push(s);
        }
    }
    if include_text && m.ctype.mimetype.eq_ignore_ascii_case("text/html") {
        if let Ok(s) = m.get_body() {
            html.push(s);
        }
    }
    for part in &m.subparts {
        collect_parts(part, text, html, files, depth + 1, include_text);
    }
}
fn file_name(m: &ParsedMail<'_>, index: usize) -> String {
    let d = m.get_content_disposition();
    d.params
        .get("filename")
        .or_else(|| m.ctype.params.get("name"))
        .cloned()
        .unwrap_or_else(|| format!("Attachment {}", index + 1))
}
fn fetch_raw(s: &mut Session, m: &MessageRef) -> Res<Vec<u8>> {
    select_ref(s, m)?;
    let uid = m.uid.to_string();
    let size = s
        .uid_fetch(&uid, "(UID RFC822.SIZE)")
        .map_err(err)?
        .iter()
        .find(|v| v.uid == Some(m.uid))
        .and_then(|v| v.size)
        .ok_or("Message no longer exists")?;
    if size as usize > MAX_MESSAGE_BYTES {
        return Err("Message exceeds the 25 MB reading limit".into());
    }
    let messages = s.uid_fetch(&uid, "(UID BODY.PEEK[])").map_err(err)?;
    let raw = messages
        .iter()
        .find(|v| v.uid == Some(m.uid))
        .and_then(|v| v.body())
        .ok_or("Message body unavailable")?;
    if raw.len() > MAX_MESSAGE_BYTES {
        return Err("Message exceeds the reading limit".into());
    }
    Ok(raw.to_vec())
}
fn addresses(headers: &[mailparse::MailHeader<'_>], key: &str) -> Vec<String> {
    let mut out = vec![];
    for h in headers
        .iter()
        .filter(|h| h.get_key_ref().eq_ignore_ascii_case(key))
    {
        if let Ok(values) = mailparse::addrparse_header(h) {
            for v in values.iter() {
                match v {
                    MailAddr::Single(v) => out.push(v.addr.clone()),
                    MailAddr::Group(g) => out.extend(g.addrs.iter().map(|v| v.addr.clone())),
                }
            }
        }
    }
    out
}
fn parse_content(raw: &[u8]) -> Res<Value> {
    let parsed = parse_bounded_mail(raw)?;
    let (mut text, mut html, mut files) = (vec![], vec![], vec![]);
    collect_parts(&parsed, &mut text, &mut html, &mut files, 0, true);
    let attachments:Vec<Value>=files.iter().enumerate().map(|(i,m)|json!({"index":i,"name":file_name(m,i),"size":m.get_body_raw().map(|x|x.len()).unwrap_or(0),"mime":m.ctype.mimetype,"cid":m.headers.get_first_value("Content-ID").unwrap_or_default().trim_matches(['<','>'])})).collect();
    let body = text.join("\n\n").chars().take(500_000).collect::<String>();
    let html = html.join("\n").chars().take(750_000).collect::<String>();
    let preview = body
        .split_whitespace()
        .flat_map(|word| word.chars().chain(std::iter::once(' ')))
        .take(181)
        .collect::<String>()
        .trim_end()
        .chars()
        .take(180)
        .collect::<String>();
    let (_, mut reply) = address(&parsed.headers, "Reply-To");
    if reply.is_empty() {
        reply = address(&parsed.headers, "From").1;
    }
    Ok(
        json!({"body":body,"html":html,"preview":preview,"attachments":attachments,"messageId":parsed.headers.get_first_value("Message-ID").unwrap_or_default(),"references":parsed.headers.get_first_value("References").unwrap_or_default(),"replyTo":reply,"to":addresses(&parsed.headers,"To"),"cc":addresses(&parsed.headers,"Cc"),"bcc":addresses(&parsed.headers,"Bcc"),"mimeVersion":1,"subject":crate::headers::subject(&parsed.headers),"inReplyTo":parsed.headers.get_first_value("In-Reply-To").unwrap_or_default(),"headerVersion":crate::headers::VERSION}),
    )
}
pub fn read(a: &Account, p: &str, m: &MessageRef) -> Res<Value> {
    with_session(a, p, |s| parse_content(&fetch_raw(s, m)?))
}
pub fn attachment(
    a: &Account,
    p: &str,
    m: &MessageRef,
    index: usize,
) -> Res<(String, String, Vec<u8>)> {
    with_session(a, p, |s| {
        let raw = fetch_raw(s, m)?;
        let parsed = parse_bounded_mail(&raw)?;
        let mut files = vec![];
        collect_parts(&parsed, &mut vec![], &mut vec![], &mut files, 0, false);
        let part = files.get(index).ok_or("Attachment not found")?;
        let bytes = part.get_body_raw().map_err(err)?;
        if bytes.len() > 16 * 1024 * 1024 {
            return Err("Attachment exceeds 16 MB limit".into());
        }
        Ok((file_name(part, index), part.ctype.mimetype.clone(), bytes))
    })
}
pub fn forward_attachments(a: &Account, p: &str, m: &MessageRef) -> Res<Value> {
    use base64::Engine;
    with_session(a, p, |s| {
        let raw = fetch_raw(s, m)?;
        let parsed = parse_bounded_mail(&raw)?;
        let mut parts = vec![];
        collect_parts(&parsed, &mut vec![], &mut vec![], &mut parts, 0, false);
        if parts.len() > 30 {
            return Err("Original message exceeds the 30 attachment limit".into());
        }
        let mut total = 0usize;
        let mut files = Vec::new();
        for (index, part) in parts.iter().enumerate() {
            let bytes = part.get_body_raw().map_err(err)?;
            total = total.saturating_add(bytes.len());
            if total > 10 * 1024 * 1024 {
                return Err("Original attachments exceed the 10 MiB limit".into());
            }
            files.push(json!({"name":file_name(part,index),"mime":part.ctype.mimetype,"size":bytes.len(),"data":base64::engine::general_purpose::STANDARD.encode(&bytes)}));
        }
        Ok(Value::Array(files))
    })
}
pub fn action(
    a: &Account,
    p: &str,
    m: &MessageRef,
    action: &str,
    destination: &str,
) -> Res<Option<String>> {
    with_session(a, p, |s| action_session(s, m, action, destination))
}
fn action_session(
    s: &mut Session,
    m: &MessageRef,
    action: &str,
    destination: &str,
) -> Res<Option<String>> {
    if action == "permanentDelete" {
        let folders = list(s)?;
        if !folders
            .iter()
            .any(|f| f["path"] == m.folder && f["specialUse"] == "\\Trash")
        {
            return Err("Permanent deletion is only available inside Trash".into());
        }
        if !s.supports_uidplus().map_err(err)? {
            return Err("Server does not support safe UID-specific deletion".into());
        }
        select_ref(s, m)?;
        let uid = m.uid.to_string();
        if !s
            .uid_search(format!("UID {}", m.uid))
            .map_err(err)?
            .contains(&m.uid)
        {
            return Err("Message no longer exists; refresh your mailbox".into());
        }
        s.uid_store(&uid, "+FLAGS.SILENT (\\Deleted)")
            .map_err(err)?;
        s.uid_expunge(&uid)
            .map_err(|_| "Permanent deletion not confirmed; refresh before retrying".to_string())?;
        return Ok(None);
    }

    let dest = if matches!(action, "archive" | "trash" | "junk" | "move") {
        let fs = list(s)?;
        let role = match action {
            "archive" => "\\Archive",
            "trash" => "\\Trash",
            "junk" => "\\Junk",
            _ => "",
        };
        fs.iter()
            .find(|v| {
                if action == "move" {
                    v["path"] == destination
                        && v["specialUse"].as_str().unwrap_or("").is_empty()
                        && !destination.eq_ignore_ascii_case("INBOX")
                } else {
                    v["specialUse"] == role
                }
            })
            .or_else(|| {
                if action == "archive" {
                    fs.iter().find(|v| v["specialUse"] == "\\All")
                } else {
                    None
                }
            })
            .and_then(|v| v["path"].as_str())
            .map(str::to_owned)
    } else {
        None
    };
    select_ref(s, m)?;
    let uid = m.uid.to_string();
    let flag = match action {
        "read" => "+FLAGS.SILENT (\\Seen)",
        "unread" => "-FLAGS.SILENT (\\Seen)",
        "star" => "+FLAGS.SILENT (\\Flagged)",
        "unstar" => "-FLAGS.SILENT (\\Flagged)",
        "archive" | "trash" | "junk" | "move" => {
            let dest = dest
                .filter(|v| v != &m.folder)
                .ok_or("No distinct destination folder available")?;
            // Never fall back to global EXPUNGE: it may delete unrelated messages.
            s.uid_mv(&uid, &dest).map_err(|_| {
                "Server did not complete UID MOVE; refresh and check the mailbox".to_string()
            })?;
            return Ok(Some(dest));
        }
        _ => return Err("Unknown mail action".into()),
    };
    s.uid_store(&uid, flag).map_err(err)?;
    Ok(None)
}
fn trash_receipt(a: &Account, m: &MessageRef, dest: &str, validity: u32, uid: u32) -> Value {
    json!({
        "message": {"accountId": a.id, "folder": dest, "uidValidity": validity.to_string(), "uid": uid},
        "destination": m.folder,
        "originalValidity": m.uid_validity
    })
}

pub fn trash(a: &Account, p: &str, m: &MessageRef) -> Res<(String, Option<Value>)> {
    with_session(a, p, |s| {
        let fs = list(s)?;
        let dest = fs
            .iter()
            .find(|v| v["specialUse"] == "\\Trash")
            .and_then(|v| v["path"].as_str())
            .filter(|f| *f != m.folder)
            .ok_or("No distinct Trash folder available")?;
        select_ref(s, m)?;
        if !s
            .uid_search(format!("UID {}", m.uid))
            .map_err(err)?
            .contains(&m.uid)
        {
            return Err("Message no longer exists; refresh your mailbox".into());
        }
        let mapping = s
            .uid_move_mapping(&[m.uid], dest)
            .map_err(|_| "Server did not confirm UID MOVE; refresh your mailbox".to_string())?;
        let receipt =
            mapping.map(|(validity, pairs)| trash_receipt(a, m, dest, validity, pairs[0].1));
        Ok((dest.to_owned(), receipt))
    })
}

pub fn restore_trash(
    a: &Account,
    p: &str,
    m: &MessageRef,
    destination: &str,
    validity: &str,
) -> Res<String> {
    with_session(a, p, |s| {
        restore_trash_session(s, m, destination, Some(validity))
    })
}

fn restore_trash_session(
    s: &mut Session,
    m: &MessageRef,
    destination: &str,
    validity: Option<&str>,
) -> Res<String> {
    crate::checked_folder(destination)?;
    let fs = list(s)?;
    if !fs
        .iter()
        .any(|v| v["path"] == m.folder && v["specialUse"] == "\\Trash")
        || destination == m.folder
        || !fs.iter().any(|v| {
            v["path"] == destination
                || (destination.eq_ignore_ascii_case("INBOX")
                    && v["path"]
                        .as_str()
                        .is_some_and(|path| path.eq_ignore_ascii_case("INBOX")))
        })
    {
        return Err("Original mailbox or Trash is unavailable".into());
    }
    if let Some(validity) = validity {
        let target = s.select(destination).map_err(err)?;
        if target.uid_validity.map(|n| n.to_string()).as_deref() != Some(validity) {
            return Err("Original mailbox changed; choose a destination manually".into());
        }
    }
    select_ref(s, m)?;
    if !s
        .uid_search(format!("UID {}", m.uid))
        .map_err(err)?
        .contains(&m.uid)
    {
        return Err("Trashed message is no longer available".into());
    }
    s.uid_move_mapping(&[m.uid], destination)
        .map_err(|_| "Restore not confirmed; check the mailbox before retrying".to_string())?;
    Ok(destination.to_owned())
}

fn restore_target(origin: Option<&Value>) -> Res<(&str, Option<&str>)> {
    match origin {
        Some(receipt) => {
            let Some(destination) = receipt["destination"].as_str() else {
                return Err("Invalid restore record".into());
            };
            let Some(validity) = receipt["originalValidity"].as_str() else {
                return Err("Invalid restore record".into());
            };
            Ok((destination, Some(validity)))
        }
        None => Ok(("INBOX", None)),
    }
}

fn restore_deleted_session(s: &mut Session, m: &MessageRef, origin: Option<&Value>) -> Res<String> {
    let (destination, validity) = restore_target(origin)?;
    restore_trash_session(s, m, destination, validity)
}

pub fn restore_deleted(
    a: &Account,
    p: &str,
    m: &MessageRef,
    origin: Option<&Value>,
) -> Res<String> {
    with_session(a, p, |s| restore_deleted_session(s, m, origin))
}

// Reuse a single authenticated session for a batch, but validate each source
// UID and destination independently. Never expunge an entire mailbox.
pub fn bulk_trash_actions(
    a: &Account,
    p: &str,
    items: &[MessageRef],
    origins: &[Option<Value>],
    action: &str,
) -> Res<Vec<MutationResult>> {
    if items.len() != origins.len() {
        return Err("Invalid restore batch".into());
    }
    with_session(a, p, |s| {
        Ok(items
            .iter()
            .zip(origins)
            .map(|(m, origin)| match action {
                "restoreDeleted" => {
                    restore_deleted_session(s, m, origin.as_ref()).map(|dest| (Some(dest), None))
                }
                "permanentDelete" => action_session(s, m, action, "").map(|dest| (dest, None)),
                _ => Err("Unknown Trash action".into()),
            })
            .collect())
    })
}

pub(crate) type MutationResult = Res<(Option<String>, Option<Value>)>;

pub fn bulk(
    a: &Account,
    p: &str,
    items: &[MessageRef],
    action: &str,
    destination: &str,
) -> Res<Vec<MutationResult>> {
    with_session(a, p, |s| {
        use std::collections::BTreeMap;
        let mut groups: BTreeMap<(&str, &str), Vec<(usize, u32)>> = BTreeMap::new();
        for (i, m) in items.iter().enumerate() {
            groups
                .entry((&m.folder, &m.uid_validity))
                .or_default()
                .push((i, m.uid));
        }
        let moving = matches!(action, "archive" | "trash" | "junk" | "move");
        let dest = if moving {
            let role = match action {
                "archive" => "\\Archive",
                "trash" => "\\Trash",
                "junk" => "\\Junk",
                _ => "",
            };
            let fs = list(s)?;
            fs.iter()
                .find(|v| {
                    if action == "move" {
                        custom_folder(v) && v["path"] == destination
                    } else {
                        v["specialUse"] == role
                    }
                })
                .and_then(|v| v["path"].as_str())
                .map(str::to_owned)
        } else {
            None
        };
        let flag = match action {
            "read" => "+FLAGS.SILENT (\\Seen)",
            "unread" => "-FLAGS.SILENT (\\Seen)",
            "star" => "+FLAGS.SILENT (\\Flagged)",
            "unstar" => "-FLAGS.SILENT (\\Flagged)",
            _ if moving => "",
            _ => return Err("Unknown bulk action".into()),
        };
        let mut out =
            vec![Err("Operation not confirmed; refresh before retrying".into()); items.len()];
        for (_, group) in groups {
            if select_ref(s, &items[group[0].0]).is_err() {
                continue;
            }
            for chunk in group.chunks(100) {
                let set = chunk
                    .iter()
                    .map(|(_, u)| u.to_string())
                    .collect::<Vec<_>>()
                    .join(",");
                if action == "trash" {
                    let Some(d) = dest.as_ref().filter(|d| *d != &items[group[0].0].folder) else {
                        continue;
                    };
                    let requested = chunk.iter().map(|(_, uid)| *uid).collect::<Vec<_>>();
                    let Ok(mapping) = s.uid_move_mapping(&requested, d) else {
                        break;
                    };
                    for &(i, uid) in chunk {
                        let receipt = mapping.as_ref().and_then(|(validity, pairs)| {
                            pairs
                                .iter()
                                .find(|(from, _)| *from == uid)
                                .map(|(_, to)| trash_receipt(a, &items[i], d, *validity, *to))
                        });
                        out[i] = Ok((Some(d.clone()), receipt));
                    }
                    continue;
                }
                let result = if moving {
                    match dest.as_ref().filter(|d| *d != &items[group[0].0].folder) {
                        Some(d) => s
                            .uid_mv(&set, d)
                            .map(|_| (Some(d.clone()), None))
                            .map_err(err),
                        None => Err("No distinct destination folder available".into()),
                    }
                } else {
                    s.uid_store(&set, flag).map(|_| (None, None)).map_err(err)
                };
                let failed = result.is_err();
                for &(i, _) in chunk {
                    out[i] = result.clone();
                }
                if failed {
                    break;
                }
            }
        }
        Ok(out)
    })
}
fn build_message(a: &Account, input: &Value) -> Res<(Message, Vec<String>)> {
    use base64::Engine;
    use lettre::message::{Attachment, MultiPart, SinglePart};
    let subject = input["subject"].as_str().unwrap_or("");
    let body = input["body"].as_str().unwrap_or("");
    let html = input["html"].as_str().unwrap_or("");
    if subject.len() > 998
        || body.len() > 500_000
        || html.len() > 2_000_000
        || subject.contains(['\r', '\n'])
    {
        return Err("Check subject and message length".into());
    }
    let from = Mailbox::new(
        Some(if a.display_name.is_empty() {
            a.label.clone()
        } else {
            a.display_name.clone()
        }),
        a.email.parse().map_err(err)?,
    );
    let mut b = Message::builder()
        .from(from)
        .subject(subject)
        .message_id(Some(format!("<{}@mailane.local>", uuid::Uuid::new_v4())));
    let mut accepted = vec![];
    let mut seen = std::collections::HashSet::new();
    for kind in ["to", "cc", "bcc"] {
        let value = input[kind].as_str().unwrap_or("").trim();
        if value.is_empty() {
            continue;
        }
        if value.len() > 4000 || value.contains(['\r', '\n']) {
            return Err("Invalid recipients".into());
        }
        let recipients = mailparse::addrparse(value).map_err(err)?;
        for r in recipients.iter() {
            match r {
                MailAddr::Single(v) => {
                    if !seen.insert(v.addr.to_lowercase()) {
                        continue;
                    }
                    let mb = Mailbox::new(v.display_name.clone(), v.addr.parse().map_err(err)?);
                    b = match kind {
                        "to" => b.to(mb),
                        "cc" => b.cc(mb),
                        _ => b.bcc(mb),
                    };
                    accepted.push(v.addr.clone());
                }
                _ => return Err("Recipient groups are not supported".into()),
            }
        }
    }
    if accepted.is_empty() {
        return Err("Enter at least one recipient".into());
    }
    if let Some(id) = input["inReplyTo"]
        .as_str()
        .filter(|v| !v.is_empty() && v.len() < 998 && !v.contains(['\r', '\n']))
    {
        let refs = input["references"].as_str().unwrap_or("");
        let chain = if refs.len() < 3000 && !refs.contains(['\r', '\n']) && !refs.is_empty() {
            format!("{refs} {id}")
        } else {
            id.to_owned()
        };
        b = b.in_reply_to(id.to_owned()).references(chain);
    }
    let plain = SinglePart::builder()
        .header(ContentType::TEXT_PLAIN)
        .body(body.to_owned());
    let mut ordinary = vec![];
    let mut inline = vec![];
    let mut size = 0usize;
    if let Some(files) = input["attachments"].as_array() {
        if files.len() > 30 {
            return Err("At most 30 attachments".into());
        }
        for f in files {
            let name = f["name"].as_str().unwrap_or("Attachment");
            if name.is_empty() || name.len() > 512 || name.chars().any(char::is_control) {
                return Err("Invalid attachment name".into());
            }
            let encoded = f["data"].as_str().ok_or("Missing attachment data")?;
            if encoded.len() > 14_000_000 {
                return Err("Attachment exceeds size limit".into());
            }
            let bytes = base64::engine::general_purpose::STANDARD
                .decode(encoded)
                .map_err(err)?;
            size += bytes.len();
            if size > 10 * 1024 * 1024 {
                return Err("Total attachments exceed 10 MB".into());
            }
            let mime = ContentType::parse(f["mime"].as_str().unwrap_or("application/octet-stream"))
                .unwrap_or_else(|_| ContentType::parse("application/octet-stream").unwrap());
            if let Some(cid) = f["cid"].as_str().filter(|s| {
                !s.is_empty()
                    && s.len() < 150
                    && s.bytes()
                        .all(|b| b.is_ascii_alphanumeric() || b"-_.@".contains(&b))
            }) {
                inline.push(Attachment::new_inline(cid.to_owned()).body(bytes, mime));
            } else {
                ordinary.push(Attachment::new(name.to_owned()).body(bytes, mime));
            }
        }
    }
    let email = if html.is_empty() && ordinary.is_empty() && inline.is_empty() {
        b.singlepart(plain).map_err(err)?
    } else {
        let mut alternative = MultiPart::alternative().singlepart(plain);
        if !html.is_empty() {
            let rich = SinglePart::builder()
                .header(ContentType::TEXT_HTML)
                .body(html.to_owned());
            if inline.is_empty() {
                alternative = alternative.singlepart(rich);
            } else {
                let mut related = MultiPart::related().singlepart(rich);
                for p in inline {
                    related = related.singlepart(p);
                }
                alternative = alternative.multipart(related);
            }
        }
        if ordinary.is_empty() {
            b.multipart(alternative).map_err(err)?
        } else {
            let mut mixed = MultiPart::mixed().multipart(alternative);
            for p in ordinary {
                mixed = mixed.singlepart(p);
            }
            b.multipart(mixed).map_err(err)?
        }
    };
    Ok((email, accepted))
}
pub fn prepare_send(a: &Account, input: &Value) -> Res<(Message, Vec<String>, String, Vec<u8>)> {
    let (email, accepted) = build_message(a, input).map_err(|e| format!("Not Sent: {e}"))?;
    let raw = email.formatted();
    let (h, _) = mailparse::parse_headers(&raw).map_err(err)?;
    let id = h
        .get_first_value("Message-ID")
        .ok_or("Not Sent: Missing Message-ID")?;
    Ok((email, accepted, id, raw))
}
pub fn submit(a: &Account, p: &str, email: &Message, raw: &[u8]) -> Res<()> {
    let transport = smtp(a, p).map_err(|e| format!("Not Sent: {e}"))?;
    crate::network::check().map_err(|e| format!("Not Sent: {e}"))?;
    let operation = crate::network::current().ok_or("Not Sent: Missing network operation")?;
    // Once the SMTP future starts, even cancellation is an uncertain outcome:
    // the provider may already have accepted DATA. Never replay it automatically.
    tauri::async_runtime::block_on(async {
        tokio::select! {
            biased;
            _ = crate::network::cancelled(Some(operation)) => Err("SMTP submission cancelled; delivery may be uncertain. Check with your provider before retrying.".into()),
            result = transport.send_raw(email.envelope(), raw) => result.map(|_| ()).map_err(|_| "SMTP submission failed or delivery is uncertain. Check with your provider before retrying.".into()),
        }
    })
}
// Only called after SMTP acceptance. A failed APPEND never causes another SMTP submission.
pub fn save_sent(a: &Account, p: &str, id: &str, raw: &[u8]) -> Res<String> {
    if !id.starts_with('<')
        || !id.ends_with("@mailane.local>")
        || id.chars().any(|c| c.is_control() || c == '"' || c == '\\')
    {
        return Err("Invalid delivery identity".into());
    }
    with_session(a, p, |s| {
        let folders = list(s)?;
        let dest = folders
            .iter()
            .find(|v| v["specialUse"] == "\\Sent")
            .and_then(|v| v["path"].as_str())
            .ok_or("No Sent folder available")?;
        s.select(dest).map_err(err)?;
        let matches = s
            .uid_search(format!("UNDELETED HEADER Message-ID \"{id}\""))
            .map_err(err)?;
        if matches.len() > 100 {
            return Err("Sent-copy search returned too many matches".into());
        }
        if !matches.is_empty() {
            let set = matches
                .iter()
                .map(u32::to_string)
                .collect::<Vec<_>>()
                .join(",");
            let headers = s
                .uid_fetch(set, "(UID FLAGS BODY.PEEK[HEADER])")
                .map_err(err)?;
            let mut checked = std::collections::HashSet::new();
            for m in headers.iter() {
                let Some(uid) = m.uid else { continue };
                if !matches.contains(&uid) {
                    continue;
                }
                let Some(raw) = m.header() else { continue };
                let Ok((h, _)) = checked_headers(raw) else {
                    continue;
                };
                checked.insert(uid);
                if !m.flags().contains(&Flag::Deleted)
                    && h.get_first_value("Message-ID")
                        .is_some_and(|v| v.trim() == id)
                {
                    return Ok(dest.to_owned());
                }
            }
            if checked.len() != matches.len() {
                return Err("Sent-copy search incomplete; will retry later".into());
            }
        }
        s.append_seen(dest, raw)
            .map(|_| dest.to_owned())
            .map_err(err)
    })
}

#[cfg(test)]
mod verify_tests {
    use super::*;
    use std::sync::{atomic::AtomicBool, mpsc};
    #[test]
    fn imap_special_use_attributes_override_localized_names() {
        for (attr, expected) in [
            (NameAttribute::Sent, "\\Sent"),
            (NameAttribute::Trash, "\\Trash"),
            (NameAttribute::Archive, "\\Archive"),
            (NameAttribute::Drafts, "\\Drafts"),
            (NameAttribute::All, "\\All"),
            (NameAttribute::Junk, "\\Junk"),
            (NameAttribute::Flagged, "\\Flagged"),
        ] {
            assert_eq!(role("Localized folder", &[attr]), expected);
        }
        assert_eq!(role("Sent Items", &[]), "\\Sent");
        assert_eq!(role("Project", &[]), "");
    }

    #[test]
    fn verification_timeout_reports_current_server() {
        let (_tx, rx) = mpsc::channel();
        let e = wait_for_verification(rx, Duration::from_millis(5), &AtomicBool::new(true))
            .unwrap_err();
        assert!(
            e.contains("SMTP") && e.contains("timed out") && e.contains("No account was saved")
        );
    }
    #[test]
    fn verification_returns_server_error() {
        let (tx, rx) = mpsc::channel();
        tx.send(Err("IMAP login failed".into())).unwrap();
        assert_eq!(
            wait_for_verification(rx, Duration::from_millis(5), &AtomicBool::new(false))
                .unwrap_err(),
            "IMAP login failed"
        );
    }
    #[test]
    fn verification_returns_success() {
        let (tx, rx) = mpsc::channel();
        tx.send(Ok(())).unwrap();
        assert!(
            wait_for_verification(rx, Duration::from_millis(5), &AtomicBool::new(false)).is_ok()
        );
    }
}

#[cfg(test)]
mod mime_tests {
    use super::*;
    #[test]
    fn mime_roundtrip_and_bcc_privacy() {
        let a=crate::validate_account(&json!({"email":"sender@example.com","label":"Work","imapHost":"imap.example.com","imapPort":"993","smtpHost":"smtp.example.com","smtpPort":"587"}),"id".into()).unwrap();
        let (message, recipients)=build_message(&a,&json!({"to":"reader@example.com","cc":"copy@example.com, reader@example.com","bcc":"blind@example.com","subject":"Project update","body":"Hello\nسلام","html":"<p>Hello</p><p dir=\"auto\">سلام</p><img src=\"cid:inline123@mailane\">","inReplyTo":"<previous@example.com>","attachments":[{"name":"note.txt","data":"aGVsbG8=","mime":"text/plain"},{"name":"logo.png","data":"aGVsbG8=","mime":"image/png","cid":"inline123@mailane"}]})).unwrap();
        assert_eq!(recipients.len(), 3);
        let raw = message.formatted();
        let parsed = mailparse::parse_mail(&raw).unwrap();
        assert!(parsed.headers.get_first_value("Bcc").is_none());
        assert!(!String::from_utf8_lossy(&raw).contains("blind@example.com"));
        assert!(parsed
            .headers
            .get_first_value("In-Reply-To")
            .unwrap()
            .contains("previous@example.com"));
        let content = parse_content(&raw).unwrap();
        assert!(content["body"].as_str().unwrap().contains("سلام"));
        assert!(content["html"]
            .as_str()
            .unwrap()
            .contains("cid:inline123@mailane"));
        assert_eq!(content["attachments"].as_array().unwrap().len(), 2);
        assert_eq!(content["cc"], json!(["copy@example.com"]));
        let mut files = vec![];
        collect_parts(&parsed, &mut vec![], &mut vec![], &mut files, 0, false);
        assert!(files
            .iter()
            .any(|f| f.get_body_raw().unwrap().as_slice() == b"hello"));
    }
}

#[cfg(test)]
mod conversation_tests {
    use super::*;
    #[test]
    fn recipient_headers_only_include_addresses_present_in_message() {
        let raw = b"From: a@example.com\r\nTo: b@example.com, c@example.com\r\nCc: d@example.com\r\nBcc: e@example.com\r\nSubject: Test\r\n\r\nHello";
        let content = parse_content(raw).unwrap();
        assert_eq!(content["to"], json!(["b@example.com", "c@example.com"]));
        assert_eq!(content["cc"], json!(["d@example.com"]));
        assert_eq!(content["bcc"], json!(["e@example.com"]));
        let no_bcc = parse_content(b"To: b@example.com\r\n\r\nHello").unwrap();
        assert_eq!(no_bcc["bcc"], json!([]));
    }

    #[test]
    fn repaired_headers_preserve_existing_body_and_flags() {
        let mut old = json!({"subject":"=?utf-8?Q?bad?=","preview":"cached","body":"keep","html":"<p>keep</p>","mimeVersion":1,"unread":true,"star":true});
        merge_refreshed_header(
            &mut old,
            &json!({"subject":"سلام","preview":"","references":"<root@example.test>","headerVersion":crate::headers::VERSION}),
        );
        assert_eq!(old["subject"], "سلام");
        assert_eq!(old["body"], "keep");
        assert_eq!(old["preview"], "cached");
        assert_eq!(old["mimeVersion"], 1);
        assert_eq!(old["unread"], true);
        assert_eq!(old["star"], true);
    }
    #[test]
    fn conversation_search_uses_bounded_safe_header_terms() {
        assert_eq!(conversation_criteria(&["<a@example.test>".into()]).unwrap(), "UNDELETED OR OR HEADER Message-ID \"<a@example.test>\" HEADER References \"<a@example.test>\" HEADER In-Reply-To \"<a@example.test>\"");
        for invalid in [
            "no brackets",
            "<a@b\r\nUID FETCH>",
            "<a@b\"oops>",
            "<a@b\\oops>",
            "<>",
        ] {
            assert!(conversation_criteria(&[invalid.into()]).is_err());
        }
        assert!(conversation_criteria(&[]).is_err());
        assert!(conversation_criteria(&vec!["<a@b>".into(); 9]).is_err());
    }
}

#[cfg(test)]
#[test]
fn mime_preflight_rejects_excess_boundaries_and_headers() {
    let large = format!("Subject: {}\r\n\r\nHi", "x".repeat(MAX_HEADER_BYTES));
    assert!(parse_bounded_mail(large.as_bytes()).is_err());
    let excessive = format!(
        "Subject: Test\r\n\r\n{}",
        "--part\r\n\r\n".repeat(MAX_BOUNDARY_LINES + 1)
    );
    assert!(parse_bounded_mail(excessive.as_bytes()).is_err());
    assert!(parse_bounded_mail(b"Subject: Test\r\n\r\nHello").is_ok());
}

#[cfg(test)]
#[test]
fn folder_reconciliation_distinguishes_confirmed_and_ambiguous_changes() {
    let visible = vec![json!({"path":"New"})];
    let paths = vec!["New".to_owned(), "Hidden".to_owned()];
    assert!(folder_change_matches(
        "deleteFolder",
        "Old",
        None,
        &visible,
        &paths
    ));
    assert!(!folder_change_matches(
        "deleteFolder",
        "Hidden",
        None,
        &visible,
        &paths
    ));
    assert!(folder_change_matches(
        "createFolder",
        "",
        Some("New"),
        &visible,
        &paths
    ));
    assert!(folder_change_matches(
        "renameFolder",
        "Old",
        Some("New"),
        &visible,
        &paths
    ));
    assert!(!folder_change_matches(
        "renameFolder",
        "Hidden",
        Some("New"),
        &visible,
        &paths
    ));
    assert!(!folder_change_matches(
        "createFolder",
        "",
        Some("Hidden"),
        &visible,
        &paths
    ));
}

#[cfg(test)]
mod trash_restore_tests {
    use super::*;

    #[test]
    fn restore_target_uses_only_confirmed_origin_or_inbox() {
        assert_eq!(restore_target(None).unwrap(), ("INBOX", None));
        let receipt = json!({"destination":"Projects","originalValidity":"12"});
        assert_eq!(
            restore_target(Some(&receipt)).unwrap(),
            ("Projects", Some("12"))
        );
        assert!(restore_target(Some(&json!({"destination":"Projects"}))).is_err());
    }
}

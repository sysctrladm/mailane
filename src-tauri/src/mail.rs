use crate::{Account, Res, err, MessageRef};
use imap::types::{Flag, NameAttribute};
use lettre::{message::{Mailbox, header::ContentType}, transport::smtp::authentication::Credentials, Message, SmtpTransport, Transport};
use mailparse::{MailAddr, MailHeaderMap, ParsedMail};
use native_tls::{TlsConnector, TlsStream};
use serde_json::{json, Value};
use std::{net::{TcpStream, ToSocketAddrs}, time::Duration};
type Session = imap::Session<TlsStream<TcpStream>>;

fn connect(a: &Account, password: &str) -> Res<Session> {
    let tls = TlsConnector::builder().min_protocol_version(Some(native_tls::Protocol::Tlsv12)).build().map_err(err)?;
    let addrs = (a.imap_host.as_str(), a.imap_port).to_socket_addrs().map_err(err)?;
    let mut stream = None;
    for addr in addrs { if let Ok(s) = TcpStream::connect_timeout(&addr, Duration::from_secs(10)) { stream = Some(s); break; } }
    let stream = stream.ok_or("IMAP connection failed")?;
    stream.set_read_timeout(Some(Duration::from_secs(30))).map_err(err)?;
    stream.set_write_timeout(Some(Duration::from_secs(30))).map_err(err)?;
    let stream = tls.connect(&a.imap_host, stream).map_err(|_| "IMAP TLS handshake failed (check server name and certificate)".to_string())?;
    let mut client = imap::Client::new(stream);
    client.read_greeting().map_err(err)?;
    client.login(&a.username, password).map_err(|_| "IMAP login failed; check your app password and server settings".into())
}
fn with_session<T>(a: &Account, password: &str, f: impl FnOnce(&mut Session)->Res<T>) -> Res<T> {
    let mut s = connect(a,password)?; let result=f(&mut s); let _=s.logout(); result
}
fn smtp(a: &Account, p: &str) -> Res<SmtpTransport> {
    let b=if a.smtp_secure { SmtpTransport::relay(&a.smtp_host) } else { SmtpTransport::starttls_relay(&a.smtp_host) }.map_err(err)?;
    Ok(b.port(a.smtp_port).timeout(Some(Duration::from_secs(30))).credentials(Credentials::new(a.username.clone(),p.to_owned())).build())
}
// Socket timeouts alone are not an overall deadline (DNS and multiple steps can accumulate).
// A verification worker never persists anything, even if the OS finishes DNS late.
const VERIFY_TIMEOUT: Duration = Duration::from_secs(30);
static VERIFY_ACTIVE: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);
struct VerifyGuard;
impl Drop for VerifyGuard {
    fn drop(&mut self) { VERIFY_ACTIVE.store(false, std::sync::atomic::Ordering::Release); }
}
fn wait_for_verification(rx: std::sync::mpsc::Receiver<Res<()>>, deadline: Duration, stage: &std::sync::atomic::AtomicBool) -> Res<()> {
    match rx.recv_timeout(deadline) {
        Ok(result) => result,
        Err(std::sync::mpsc::RecvTimeoutError::Timeout) => {
            let server = if stage.load(std::sync::atomic::Ordering::Acquire) { "SMTP" } else { "IMAP" };
            Err(format!("{server} test timed out. Check the hostname, port, TLS mode and network, then try again. No account was saved."))
        },
        Err(std::sync::mpsc::RecvTimeoutError::Disconnected) => Err("Connection test ended unexpectedly. No account was saved.".into()),
    }
}
pub fn verify(a:&Account,p:&str)->Res<()> {
    use std::sync::{Arc, atomic::{AtomicBool, Ordering}, mpsc};
    if VERIFY_ACTIVE.compare_exchange(false, true, Ordering::AcqRel, Ordering::Acquire).is_err() {
        return Err("A previous connection test is still winding down. Wait briefly and try again; if it persists, restart Mailane.".into());
    }
    let guard = VerifyGuard;
    let a=a.clone();let p=p.to_owned();let stage=Arc::new(AtomicBool::new(false));let worker_stage=stage.clone();
    let (tx,rx)=mpsc::channel();
    let started=std::time::Instant::now();
    std::thread::Builder::new().name("mailane-account-check".into()).spawn(move || {
        let result = (|| -> Res<()> {
            // No LOGOUT roundtrip is required for a connection probe; dropping closes the socket.
            let mut session=connect(&a,&p).map_err(|e|format!("IMAP: {e}"))?;
            session.list(Some(""),Some("*")).map_err(|e|format!("IMAP folder check failed: {}",err(e)))?;
            drop(session);
            if started.elapsed() >= VERIFY_TIMEOUT { return Err("IMAP test timed out. No account was saved.".into()); }
            worker_stage.store(true,Ordering::Release);
            let transport=smtp(&a,&p).map_err(|e|format!("SMTP settings: {e}"))?;
            if !transport.test_connection().map_err(|e| if e.is_timeout() { "SMTP connection timed out; check server, port and TLS mode".to_string() } else { "SMTP connection or authentication failed; check server, port, TLS mode and password".to_string() })? {
                return Err("SMTP connection test failed; check the server settings".into());
            }
            Ok(())
        })();
        drop(guard);
        let _=tx.send(result);
    }).map_err(|_|"Could not start connection test. Please retry.".to_string())?;
    wait_for_verification(rx, VERIFY_TIMEOUT.saturating_sub(started.elapsed()), &stage)
}

fn role(path: &str, attrs: &[NameAttribute<'_>])->String {
    for attr in attrs { if let NameAttribute::Custom(v)=attr {for r in ["\\Sent","\\Trash","\\Archive","\\Drafts","\\All","\\Junk"] {if v.eq_ignore_ascii_case(r){return r.into();}}} }
    let lower=path.to_ascii_lowercase(); let leaf=lower.rsplit('/').next().unwrap_or(&lower);
    match leaf {"sent"|"sent items"|"sent mail"=>"\\Sent", "trash"|"deleted items"|"deleted messages"=>"\\Trash", "archive"=>"\\Archive", "drafts"=>"\\Drafts", "all mail"=>"\\All", _=>""}.into()
}
fn list(s:&mut Session)->Res<Vec<Value>> {
    let names=s.list(Some(""),Some("*")).map_err(err)?;
    Ok(names.iter().filter(|n| !n.attributes().contains(&NameAttribute::NoSelect)).map(|n| {
        let path=n.name(); let name=n.delimiter().and_then(|d|path.rsplit(d).next()).unwrap_or(path);
        json!({"path":path,"name":name,"specialUse":role(path,n.attributes())})
    }).collect())
}
pub fn folders(a:&Account,p:&str)->Res<Vec<Value>>{with_session(a,p,list)}
fn address(headers:&[mailparse::MailHeader<'_>], key:&str)->(String,String){
    if let Some(h)=headers.get_first_header(key){ if let Ok(addrs)=mailparse::addrparse_header(h){ for addr in addrs.iter(){ if let MailAddr::Single(v)=addr {return (v.display_name.clone().unwrap_or_else(||v.addr.clone()),v.addr.clone());}} }}
    (String::new(),String::new())
}
pub fn recent(a:&Account,p:&str,folder:&str)->Res<Value>{with_session(a,p,|s|{
    let b=s.select(folder).map_err(err)?; let validity=b.uid_validity.ok_or("Server did not report UIDVALIDITY")?.to_string();
    if b.exists==0{return Ok(json!({"total":0,"rows":[]}));}
    let messages=s.fetch(format!("{}:*",b.exists.saturating_sub(149).max(1)),"(UID FLAGS INTERNALDATE BODY.PEEK[HEADER])").map_err(err)?;
    let mut rows=Vec::new();
    for m in messages.iter(){
        if m.flags().contains(&Flag::Deleted){continue;} let Some(uid)=m.uid else{continue};
        let (h,_)=mailparse::parse_headers(m.header().unwrap_or(b"\r\n")).unwrap_or_default();
        let (name,email)=address(&h,"From");
        let date=m.internal_date().map(|d|d.to_rfc3339()).unwrap_or_else(||"1970-01-01T00:00:00Z".into());
        rows.push(json!({"accountId":a.id,"folder":folder,"uid":uid,"uidValidity":validity,"from":if name.is_empty(){"Unknown sender".into()}else{name},"address":email,"subject":h.get_first_value("Subject").unwrap_or_else(||"(No subject)".into()),"date":date,"unread":!m.flags().contains(&Flag::Seen),"star":m.flags().contains(&Flag::Flagged),"preview":"","messageId":h.get_first_value("Message-ID").unwrap_or_default()}));
    }
    rows.sort_by_key(|m|std::cmp::Reverse(m["uid"].as_u64().unwrap_or(0)));
    Ok(json!({"total":b.exists,"rows":rows}))
})}
fn select_ref(s:&mut Session,m:&MessageRef)->Res<()> {
    let b=s.select(&m.folder).map_err(err)?;
    if b.uid_validity.map(|v|v.to_string()).as_deref()!=Some(m.uid_validity.as_str()){return Err("Mailbox changed. Refresh before trying again.".into());} Ok(())
}
// Enumerate MIME parts consistently for metadata and on-demand downloads.
fn collect_parts<'a,'b>(m:&'a ParsedMail<'b>,text:&mut Vec<String>,html:&mut Vec<String>,files:&mut Vec<&'a ParsedMail<'b>>,depth:usize){
    if depth>64{return;}
    let disposition=m.get_content_disposition();
    let filename=disposition.params.get("filename").or_else(||m.ctype.params.get("name"));
    if filename.is_some() || disposition.disposition==mailparse::DispositionType::Attachment || (m.subparts.is_empty() && !m.ctype.mimetype.starts_with("multipart/") && !m.ctype.mimetype.starts_with("text/")) {
        files.push(m);return;
    }
    if m.ctype.mimetype.eq_ignore_ascii_case("text/plain"){if let Ok(s)=m.get_body(){text.push(s);}}
    if m.ctype.mimetype.eq_ignore_ascii_case("text/html"){if let Ok(s)=m.get_body(){html.push(s);}}
    for part in &m.subparts{collect_parts(part,text,html,files,depth+1);}
}
fn file_name(m:&ParsedMail<'_>,index:usize)->String{let d=m.get_content_disposition();d.params.get("filename").or_else(||m.ctype.params.get("name")).cloned().unwrap_or_else(||format!("Attachment {}",index+1))}
fn fetch_raw(s:&mut Session,m:&MessageRef)->Res<Vec<u8>>{
    select_ref(s,m)?;let uid=m.uid.to_string();
    let size=s.uid_fetch(&uid,"(UID RFC822.SIZE)").map_err(err)?.iter().find(|v|v.uid==Some(m.uid)).and_then(|v|v.size).ok_or("Message no longer exists")?;
    if size>25*1024*1024{return Err("Message exceeds the 25 MB reading limit".into());}
    let messages=s.uid_fetch(&uid,"(UID BODY.PEEK[])").map_err(err)?;
    let raw=messages.iter().find(|v|v.uid==Some(m.uid)).and_then(|v|v.body()).ok_or("Message body unavailable")?;
    if raw.len()>25*1024*1024{return Err("Message exceeds the reading limit".into());}Ok(raw.to_vec())
}
fn addresses(headers:&[mailparse::MailHeader<'_>],key:&str)->Vec<String>{
    let mut out=vec![];for h in headers.iter().filter(|h|h.get_key_ref().eq_ignore_ascii_case(key)){if let Ok(values)=mailparse::addrparse_header(h){for v in values.iter(){match v{MailAddr::Single(v)=>out.push(v.addr.clone()),MailAddr::Group(g)=>out.extend(g.addrs.iter().map(|v|v.addr.clone()))}}}}out
}
fn parse_content(raw:&[u8])->Res<Value>{
    let parsed=mailparse::parse_mail(raw).map_err(err)?;
    let(mut text,mut html,mut files)=(vec![],vec![],vec![]);collect_parts(&parsed,&mut text,&mut html,&mut files,0);
    let attachments:Vec<Value>=files.iter().enumerate().map(|(i,m)|json!({"index":i,"name":file_name(m,i),"size":m.get_body_raw().map(|x|x.len()).unwrap_or(0),"mime":m.ctype.mimetype,"cid":m.headers.get_first_value("Content-ID").unwrap_or_default().trim_matches(['<','>'])})).collect();
    let body=text.join("\n\n").chars().take(500_000).collect::<String>();
    let html=html.join("\n").chars().take(750_000).collect::<String>();
    let preview=body.split_whitespace().collect::<Vec<_>>().join(" ").chars().take(180).collect::<String>();
    let (_,mut reply)=address(&parsed.headers,"Reply-To");if reply.is_empty(){reply=address(&parsed.headers,"From").1;}
    Ok(json!({"body":body,"html":html,"preview":preview,"attachments":attachments,"messageId":parsed.headers.get_first_value("Message-ID").unwrap_or_default(),"references":parsed.headers.get_first_value("References").unwrap_or_default(),"replyTo":reply,"to":addresses(&parsed.headers,"To"),"cc":addresses(&parsed.headers,"Cc"),"mimeVersion":1}))
}
pub fn read(a:&Account,p:&str,m:&MessageRef)->Res<Value>{with_session(a,p,|s|parse_content(&fetch_raw(s,m)?))}
pub fn attachment(a:&Account,p:&str,m:&MessageRef,index:usize)->Res<(String,String,Vec<u8>)>{with_session(a,p,|s|{
    let raw=fetch_raw(s,m)?;let parsed=mailparse::parse_mail(&raw).map_err(err)?;let mut files=vec![];collect_parts(&parsed,&mut vec![],&mut vec![],&mut files,0);
    let part=files.get(index).ok_or("Attachment not found")?;let bytes=part.get_body_raw().map_err(err)?;if bytes.len()>16*1024*1024{return Err("Attachment exceeds 16 MB limit".into());}Ok((file_name(part,index),part.ctype.mimetype.clone(),bytes))
})}
pub fn action(a:&Account,p:&str,m:&MessageRef,action:&str)->Res<()>{with_session(a,p,|s|{
    let dest=if matches!(action,"archive"|"trash") {let fs=list(s)?;let role=if action=="archive"{"\\Archive"}else{"\\Trash"};fs.iter().find(|v|v["specialUse"]==role).or_else(||if action=="archive"{fs.iter().find(|v|v["specialUse"]=="\\All")}else{None}).and_then(|v|v["path"].as_str()).map(str::to_owned)}else{None};
    select_ref(s,m)?; let uid=m.uid.to_string();
    let flag=match action{"read"=>"+FLAGS.SILENT (\\Seen)","unread"=>"-FLAGS.SILENT (\\Seen)","star"=>"+FLAGS.SILENT (\\Flagged)","unstar"=>"-FLAGS.SILENT (\\Flagged)","archive"|"trash"=>{
        let dest=dest.filter(|v|v!=&m.folder).ok_or("No distinct destination folder available")?;
        // Never fall back to global EXPUNGE: it may delete unrelated messages.
        s.uid_mv(&uid,&dest).map_err(|_|"Server did not complete UID MOVE; refresh and check the mailbox".to_string())?;return Ok(());
    },_=>return Err("Unknown mail action".into())};
    s.uid_store(&uid,flag).map_err(err)?;Ok(())
})}
fn build_message(a:&Account,input:&Value)->Res<(Message,Vec<String>)>{
    use lettre::message::{Attachment,MultiPart,SinglePart};use base64::Engine;
    let subject=input["subject"].as_str().unwrap_or("");let body=input["body"].as_str().unwrap_or("");let html=input["html"].as_str().unwrap_or("");
    if subject.len()>998||body.len()>500_000||html.len()>2_000_000||subject.contains(['\r','\n']){return Err("Check subject and message length".into());}
    let from=Mailbox::new(Some(if a.display_name.is_empty(){a.label.clone()}else{a.display_name.clone()}),a.email.parse().map_err(err)?);
    let mut b=Message::builder().from(from).subject(subject);let mut accepted=vec![];let mut seen=std::collections::HashSet::new();
    for kind in ["to","cc","bcc"]{let value=input[kind].as_str().unwrap_or("").trim();if value.is_empty(){continue;}if value.len()>4000||value.contains(['\r','\n']){return Err("Invalid recipients".into());}
        let recipients=mailparse::addrparse(value).map_err(err)?;for r in recipients.iter(){match r{MailAddr::Single(v)=>{if !seen.insert(v.addr.to_lowercase()){continue;}let mb=Mailbox::new(v.display_name.clone(),v.addr.parse().map_err(err)?);b=match kind{"to"=>b.to(mb),"cc"=>b.cc(mb),_=>b.bcc(mb)};accepted.push(v.addr.clone());},_=>return Err("Recipient groups are not supported".into())}}}
    if accepted.is_empty(){return Err("Enter at least one recipient".into());}
    if let Some(id)=input["inReplyTo"].as_str().filter(|v|!v.is_empty()&&v.len()<998&&!v.contains(['\r','\n'])){let refs=input["references"].as_str().unwrap_or("");let chain=if refs.len()<3000&&!refs.contains(['\r','\n'])&&!refs.is_empty(){format!("{refs} {id}")}else{id.to_owned()};b=b.in_reply_to(id.to_owned()).references(chain);}
    let plain=SinglePart::builder().header(ContentType::TEXT_PLAIN).body(body.to_owned());
    let mut ordinary=vec![];let mut inline=vec![];let mut size=0usize;
    if let Some(files)=input["attachments"].as_array(){if files.len()>30{return Err("At most 30 attachments".into());}for f in files{
        let name=f["name"].as_str().unwrap_or("Attachment");if name.is_empty()||name.len()>512||name.chars().any(char::is_control){return Err("Invalid attachment name".into());}
        let encoded=f["data"].as_str().ok_or("Missing attachment data")?;if encoded.len()>14_000_000{return Err("Attachment exceeds size limit".into());}let bytes=base64::engine::general_purpose::STANDARD.decode(encoded).map_err(err)?;size+=bytes.len();if size>10*1024*1024{return Err("Total attachments exceed 10 MB".into());}
        let mime=ContentType::parse(f["mime"].as_str().unwrap_or("application/octet-stream")).unwrap_or_else(|_|ContentType::parse("application/octet-stream").unwrap());
        if let Some(cid)=f["cid"].as_str().filter(|s|!s.is_empty()&&s.len()<150&&s.bytes().all(|b|b.is_ascii_alphanumeric()||b"-_.@".contains(&b))){inline.push(Attachment::new_inline(cid.to_owned()).body(bytes,mime));}else{ordinary.push(Attachment::new(name.to_owned()).body(bytes,mime));}
    }}
    let email=if html.is_empty()&&ordinary.is_empty()&&inline.is_empty(){b.singlepart(plain).map_err(err)?}else{
        let mut alternative=MultiPart::alternative().singlepart(plain);if !html.is_empty(){let rich=SinglePart::builder().header(ContentType::TEXT_HTML).body(html.to_owned());if inline.is_empty(){alternative=alternative.singlepart(rich);}else{let mut related=MultiPart::related().singlepart(rich);for p in inline{related=related.singlepart(p);}alternative=alternative.multipart(related);}}
        if ordinary.is_empty(){b.multipart(alternative).map_err(err)?}else{let mut mixed=MultiPart::mixed().multipart(alternative);for p in ordinary{mixed=mixed.singlepart(p);}b.multipart(mixed).map_err(err)?}
    };Ok((email,accepted))
}
pub fn send(a:&Account,p:&str,input:&Value)->Res<Value>{let (email,accepted)=build_message(a,input)?;smtp(a,p)?.send(&email).map_err(|_|"SMTP submission failed or delivery is uncertain. Check with your provider before retrying.".to_string())?;Ok(json!({"accepted":accepted,"rejected":[]}))}

#[cfg(test)]
mod verify_tests {
    use super::*;
    use std::sync::{atomic::AtomicBool, mpsc};
    #[test] fn verification_timeout_reports_current_server() {
        let (_tx,rx)=mpsc::channel();
        let e=wait_for_verification(rx,Duration::from_millis(5),&AtomicBool::new(true)).unwrap_err();
        assert!(e.contains("SMTP") && e.contains("timed out") && e.contains("No account was saved"));
    }
    #[test] fn verification_returns_server_error() {
        let (tx,rx)=mpsc::channel();tx.send(Err("IMAP login failed".into())).unwrap();
        assert_eq!(wait_for_verification(rx,Duration::from_millis(5),&AtomicBool::new(false)).unwrap_err(),"IMAP login failed");
    }
    #[test] fn verification_returns_success() {
        let (tx,rx)=mpsc::channel();tx.send(Ok(())).unwrap();
        assert!(wait_for_verification(rx,Duration::from_millis(5),&AtomicBool::new(false)).is_ok());
    }
}

#[cfg(test)]
mod mime_tests {
    use super::*;
    #[test]
    fn mime_roundtrip_and_bcc_privacy() {
        let a=crate::validate_account(&json!({"email":"sender@example.com","label":"Work","imapHost":"imap.example.com","imapPort":"993","smtpHost":"smtp.example.com","smtpPort":"587"}),"id".into()).unwrap();
        let (message, recipients)=build_message(&a,&json!({"to":"reader@example.com","cc":"copy@example.com, reader@example.com","bcc":"blind@example.com","subject":"Project update","body":"Hello\nسلام","html":"<p>Hello</p><p dir=\"auto\">سلام</p><img src=\"cid:inline123@mailane\">","inReplyTo":"<previous@example.com>","attachments":[{"name":"note.txt","data":"aGVsbG8=","mime":"text/plain"},{"name":"logo.png","data":"aGVsbG8=","mime":"image/png","cid":"inline123@mailane"}]})).unwrap();
        assert_eq!(recipients.len(),3);
        let raw=message.formatted();let parsed=mailparse::parse_mail(&raw).unwrap();
        assert!(parsed.headers.get_first_value("Bcc").is_none());
        assert!(!String::from_utf8_lossy(&raw).contains("blind@example.com"));
        assert!(parsed.headers.get_first_value("In-Reply-To").unwrap().contains("previous@example.com"));
        let content=parse_content(&raw).unwrap();
        assert!(content["body"].as_str().unwrap().contains("سلام"));
        assert!(content["html"].as_str().unwrap().contains("cid:inline123@mailane"));
        assert_eq!(content["attachments"].as_array().unwrap().len(),2);
        assert_eq!(content["cc"],json!(["copy@example.com"]));
        let mut files=vec![];collect_parts(&parsed,&mut vec![],&mut vec![],&mut files,0);
        assert!(files.iter().any(|f|f.get_body_raw().unwrap().as_slice()==b"hello"));
    }
}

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
pub fn verify(a:&Account,p:&str)->Res<()> {
    with_session(a,p,|s| { s.list(Some(""),Some("*")).map_err(err)?; Ok(()) })?;
    if !smtp(a,p)?.test_connection().map_err(|_| "SMTP connection or authentication failed".to_string())? {return Err("SMTP connection test failed".into());} Ok(())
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
fn collect_parts(m:&ParsedMail<'_>,text:&mut Vec<String>,attachments:&mut Vec<Value>,depth:usize){
    if depth>64{return;}
    let disposition=m.get_content_disposition();
    let filename=disposition.params.get("filename").or_else(||m.ctype.params.get("name"));
    if filename.is_some() || disposition.disposition==mailparse::DispositionType::Attachment {
        let name=filename.cloned().unwrap_or_else(||format!("Attachment {}",attachments.len()+1));
        let size=m.get_body_raw().map(|x|x.len()).unwrap_or(0);
        attachments.push(json!({"index":attachments.len(),"name":name,"size":size}));return;
    }
    if m.ctype.mimetype.eq_ignore_ascii_case("text/plain"){if let Ok(s)=m.get_body(){text.push(s);}}
    for part in &m.subparts{collect_parts(part,text,attachments,depth+1);}
}
pub fn read(a:&Account,p:&str,m:&MessageRef)->Res<Value>{with_session(a,p,|s|{
    select_ref(s,m)?;let uid=m.uid.to_string();
    let size=s.uid_fetch(&uid,"(UID RFC822.SIZE)").map_err(err)?.iter().find(|v|v.uid==Some(m.uid)).and_then(|v|v.size).ok_or("Message no longer exists")?;
    if size>15*1024*1024{return Err("Message exceeds the 15 MB reading limit".into());}
    let messages=s.uid_fetch(&uid,"(UID BODY.PEEK[])").map_err(err)?;
    let raw=messages.iter().find(|v|v.uid==Some(m.uid)).and_then(|v|v.body()).ok_or("Message body unavailable")?;
    if raw.len()>15*1024*1024{return Err("Message exceeds the reading limit".into());}
    let parsed=mailparse::parse_mail(raw).map_err(err)?;
    let(mut text,mut attachments)=(vec![],vec![]);collect_parts(&parsed,&mut text,&mut attachments,0);
    let body=if text.is_empty(){"(No plain-text content)".into()}else{text.join("\n\n").chars().take(500_000).collect::<String>()};
    let preview=body.split_whitespace().collect::<Vec<_>>().join(" ").chars().take(180).collect::<String>();
    let (_,mut reply)=address(&parsed.headers,"Reply-To");if reply.is_empty(){reply=address(&parsed.headers,"From").1;}
    Ok(json!({"body":body,"preview":preview,"attachments":attachments,"messageId":parsed.headers.get_first_value("Message-ID").unwrap_or_default(),"replyTo":reply}))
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
pub fn send(a:&Account,p:&str,input:&Value)->Res<Value>{
    let to=input["to"].as_str().unwrap_or("").trim();let subject=input["subject"].as_str().unwrap_or("");let body=input["body"].as_str().unwrap_or("");
    if to.is_empty()||to.len()>4000||subject.len()>998||body.len()>500_000||to.contains(['\r','\n'])||subject.contains(['\r','\n']){return Err("Check recipients, subject and message length".into());}
    let from=Mailbox::new(Some(if a.display_name.is_empty(){a.label.clone()}else{a.display_name.clone()}),a.email.parse().map_err(err)?);
    let mut b=Message::builder().from(from).subject(subject).header(ContentType::TEXT_PLAIN);
    let mut accepted=vec![];
    let recipients=mailparse::addrparse(to).map_err(err)?;
    for r in recipients.iter(){match r{MailAddr::Single(v)=>{let mb=Mailbox::new(v.display_name.clone(),v.addr.parse().map_err(err)?);b=b.to(mb);accepted.push(v.addr.clone());},_=>return Err("Recipient groups are not supported".into())}}
    if accepted.is_empty(){return Err("Enter at least one recipient".into());}
    if let Some(id)=input["inReplyTo"].as_str().filter(|v|!v.is_empty()&&v.len()<998&&!v.contains(['\r','\n'])){b=b.in_reply_to(id.to_owned()).references(id.to_owned());}
    let email=b.body(body.to_owned()).map_err(err)?;
    smtp(a,p)?.send(&email).map_err(|_|"SMTP submission failed or delivery is uncertain. Check with your provider before retrying.".to_string())?;
    Ok(json!({"accepted":accepted,"rejected":[]}))
}

use crate::{Account, Backend, Prefs, Res, Store, bucket, err, mail, same_mailbox, text};
use serde_json::{Value,json};
use std::{collections::{HashMap,HashSet},time::{Duration,SystemTime,UNIX_EPOCH},sync::Mutex};
use tauri::{Emitter,Manager};
use tauri_plugin_notification::NotificationExt;

pub fn now()->u64{SystemTime::now().duration_since(UNIX_EPOCH).unwrap_or_default().as_secs()}
fn ids(v:&Value)->HashSet<u64>{v.as_array().into_iter().flatten().filter_map(Value::as_u64).collect()}
// UIDVALIDITY changes invalidate the previous baseline. First sync is silent.
pub fn track_new(old:&Value,fresh:&mut Value,unseen:&HashSet<u64>)->Vec<u64>{
    let same=old["uidValidity"].is_string()&&old["uidValidity"]==fresh["uidValidity"];
    let previous=old["highWater"].as_u64();
    let mut pending=if same&&previous.is_some(){ids(&old["newUids"])}else{HashSet::new()};
    let mut arrived=Vec::new();
    if let Some(high)=previous.filter(|_|same){for &uid in unseen{if uid>high{pending.insert(uid);arrived.push(uid);}}}
    pending.retain(|uid|unseen.contains(uid));
    let mut pending:Vec<_>=pending.into_iter().collect();pending.sort_unstable();arrived.sort_unstable();
    fresh["newUids"]=json!(pending);fresh["newCount"]=json!(pending.len());
    arrived
}
pub fn summaries(store:&Store)->Value{
    let mut out=serde_json::Map::new();for a in &store.data.accounts{if let Some(c)=store.data.cache.get(&bucket(&a.id,"INBOX")){out.insert(a.id.clone(),json!({"unread":c["unread"],"newCount":c["newCount"],"syncedAt":c["syncedAt"]}));}}
    Value::Object(out)
}
pub fn badge(app:&tauri::AppHandle){
    let backend=app.state::<Backend>();let Ok(s)=backend.store.lock() else{return};
    let count=s.data.accounts.iter().filter_map(|a|s.data.cache.get(&bucket(&a.id,"INBOX"))).filter_map(|c|c["unread"].as_u64()).sum::<u64>();
    let enabled=s.data.prefs.dock_badge;drop(s);
    if let Some(w)=app.get_webview_window("main"){let _=w.set_badge_count(if enabled&&count>0{Some(count.min(i64::MAX as u64) as i64)}else{None});}
}
struct Flight<'a>{set:&'a Mutex<HashSet<String>>,key:String}
impl Drop for Flight<'_>{fn drop(&mut self){if let Ok(mut s)=self.set.lock(){s.remove(&self.key);}}}
fn notify(app:&tauri::AppHandle,a:&Account,p:&Prefs,arrived:&[u64],fresh:&Value){
    if arrived.is_empty()||!p.notifications||p.muted_accounts.contains(&a.id){return;}
    // Limit bursts, even if grouping is disabled.
    let groups:Vec<Vec<u64>>=if p.group_notifications||arrived.len()>5{vec![arrived.to_vec()]}else{arrived.iter().map(|&u|vec![u]).collect()};
    for group in groups{let one=group.len()==1;let m=if one{fresh["rows"].as_array().and_then(|r|r.iter().find(|r|r["uid"].as_u64()==Some(group[0])))}else{None};
        let title=if p.notification_preview{m.map(|r|format!("{} · {}",text(r,"from"),a.label)).unwrap_or_else(||format!("{} New Messages",group.len()))}else if one{"New Mail".into()}else{format!("{} New Messages",group.len())};
        let body=if p.notification_preview{m.map(|r|text(r,"subject").to_owned()).unwrap_or_else(||format!("New mail in {}",a.label))}else{"You have new email.".into()};
        let mut n=app.notification().builder().title(title).body(body).extra("accountId",&a.id);
        if one{n=n.extra("uid",group[0]).extra("uidValidity",fresh["uidValidity"].clone());}
        if p.notification_sound{n=n.sound("default");}
        let result=n.show();app.state::<Backend>().diagnostics.record("notification",result.as_ref().map(|_|()).map_err(|_|"notification failed"),0);if let Err(e)=result{eprintln!("Notification unavailable: {}",err(e));}
    }
}
pub fn run(app:&tauri::AppHandle,id:&str,folder:&str)->Res<Value>{
    let backend=app.state::<Backend>();if backend.smoke{return Err("Network disabled during smoke test".into());}
    let k=bucket(id,folder);{let mut active=backend.sync_active.lock().map_err(err)?;if !active.insert(k.clone()){return Err("Sync Already Running".into());}}
    let _guard=Flight{set:&backend.sync_active,key:k.clone()};
    let (a,password,old)={let mut store=backend.store.lock().map_err(err)?;let a=store.account(id)?;let password=store.password(&a)?;let old=store.data.cache.get(&k).cloned().unwrap_or(Value::Null);(a,password,old)};
    let _=app.emit("mail-sync-start",json!({"accountId":id,"folder":folder}));
    let (mut fresh,unseen)=mail::incremental(&a,&password,folder,&old)?;
    let arrived=track_new(&old,&mut fresh,&unseen);fresh["syncedAt"]=json!(now());
    let prefs={let mut store=backend.store.lock().map_err(err)?;let latest=store.account(id)?;if !same_mailbox(&a,&latest)||store.data.cache.get(&k).unwrap_or(&Value::Null)!=&old{return Err("Mailbox Changed During Sync; Retry".into());}
        let mut next=store.data.clone();next.cache.insert(k,fresh.clone());store.save(next)?;store.data.prefs.clone()};
    if folder=="INBOX"{badge(app);notify(app,&a,&prefs,&arrived,&fresh);}
    let _=app.emit("mail-sync-updated",json!({"accountId":id,"folder":folder}));Ok(fresh)
}
pub fn start(app:tauri::AppHandle){
    std::thread::spawn(move||{
        let mut attempted:HashMap<String,(u64,u64)>=HashMap::new();
        loop{
            let backend=app.state::<Backend>();
            let snapshot=backend.store.try_lock().ok().map(|s|(s.data.accounts.iter().filter(|a|match a.credential_storage.as_str(){"vault"=>s.vault.contains(&a.id),"session"=>s.session_passwords.contains_key(&a.id),_=>true}).map(|a|a.id.clone()).collect::<Vec<_>>(),s.data.prefs.clone(),s.data.accounts.iter().filter_map(|a|s.data.cache.get(&bucket(&a.id,"INBOX")).and_then(|c|c["syncedAt"].as_u64()).map(|t|(a.id.clone(),t))).collect::<HashMap<_,_>>()));
            if let Some((accounts,prefs,synced))=snapshot{
                attempted.retain(|id,_|accounts.contains(id));
                let focused=app.get_webview_window("main").and_then(|w|w.is_focused().ok()).unwrap_or(false);
                if prefs.auto_sync&&(prefs.background_sync||focused){for id in accounts{
                    let last=synced.get(&id).copied().unwrap_or(0);let (next,delay)=attempted.get(&id).copied().unwrap_or((0,0));let t=now();
                    if t<next||t.saturating_sub(last)<prefs.sync_minutes*60{continue;}
                    // Each account has an independent retry schedule and no overlapping poll.
                    attempted.insert(id.clone(),(t+prefs.sync_minutes*60,delay));
                    let handle=app.clone();let account=id.clone();
                    // Run sequentially to bound the number of simultaneous IMAP connections.
                    let start=std::time::Instant::now();let result=run(&handle,&account,"INBOX");backend.diagnostics.record("background_sync",result.as_ref().map(|_|()).map_err(|e|e.as_str()),start.elapsed().as_millis());match result {Ok(_)=>{attempted.insert(id,(now()+prefs.sync_minutes*60,0));},Err(e)=>{let d=if delay==0{30}else{(delay*2).min(900)};attempted.insert(id.clone(),(now()+d,d));if e!="Sync Already Running"{let _=handle.emit("mail-sync-error",json!({"accountId":id,"folder":"INBOX","error":e}));}}}
                }}
            }
            std::thread::sleep(Duration::from_secs(5));
        }
    });
}
#[cfg(test)]mod tests{use super::*;#[test]fn baseline_reset_and_duplicate_detection(){let mut f=json!({"uidValidity":"1","highWater":9});assert!(track_new(&Value::Null,&mut f,&HashSet::from([8,9])).is_empty());let old=f;let mut f=json!({"uidValidity":"1","highWater":11});assert_eq!(track_new(&old,&mut f,&HashSet::from([9,10,11])),vec![10,11]);let old=f;let mut f=json!({"uidValidity":"1","highWater":11});assert!(track_new(&old,&mut f,&HashSet::from([11])).is_empty());assert_eq!(f["newCount"],1);let old=f;let mut f=json!({"uidValidity":"2","highWater":99});assert!(track_new(&old,&mut f,&HashSet::from([99])).is_empty());assert_eq!(f["newCount"],0);}}

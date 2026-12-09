'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const ui=fs.readFileSync('app/ui.js','utf8'),css=fs.readFileSync('app/style.css','utf8');
const fn=(name,next)=>vm.runInNewContext(ui.slice(ui.indexOf('function '+name+'('),ui.indexOf('\nfunction '+next+'('))+';'+name,{Date});
test('status copy counts have natural singular and plural labels, with separate uncertain submissions',()=>{
 const lines=fn('deliveryStatusLines','positionSyncDetails');
 const text=x=>Array.from(lines(x),v=>v[0]);
 assert.deepEqual(text({}),[]);assert.deepEqual(text({accepted:1}),['1 Sent copy pending']);
 assert.deepEqual(text({accepted:2,uncertain:1,sending:2}),['2 Sent copies pending','1 delivery needs review','2 submissions in progress']);
 assert.deepEqual(text({uncertain:3,sending:1}),['3 deliveries need review','1 submission in progress']);
});
test('sync timestamp uses local day, short time, and explicit empty state',()=>{
 const format=fn('syncTimestamp','deliveryStatusLines'),today=new Date(2026,11,9,16,56,41),yesterday=new Date(2026,11,8,7,2,59);
 assert.equal(format(0,today),'No successful sync yet');
 assert.equal(format(today.getTime()/1000,today),'Last synced: Today, '+today.toLocaleTimeString(undefined,{hour:'numeric',minute:'2-digit'}));
 assert.equal(format(yesterday.getTime()/1000,today),'Last synced: '+yesterday.toLocaleDateString()+', '+yesterday.toLocaleTimeString(undefined,{hour:'numeric',minute:'2-digit'}));
});
test('compact refresh is icon-only, labeled, and guarded while syncing; recovery remains conditional',()=>{
 assert.match(ui,/button\('Refresh Now','refresh',async\(\)=>\{/);
 assert.match(ui,/'outline sync-refresh',true\)/);
 assert.match(ui,/p\.refresh\.disabled=working\|\|busy/);
 assert.match(ui,/p\.recovery\.hidden=!lines\.length/);
 assert.match(ui,/if\(syncDetails!==p\|\|revision!==p\.revision\|\|p\.context!==syncDetailsContext\(\)\)return/);
 assert.match(css,/\.sync-details-popover button\.sync-refresh\{width:28px;height:28px;min-width:28px;min-height:28px/);
});
test('composer has a clipped single rounded frame and formatting menus are reparented to the dialog',()=>{
 assert.match(css,/\.rich-wrap\{position:relative;overflow:hidden;isolation:isolate\}/);
 assert.match(css,/\.rich-wrap \.editor-host\{border-radius:0 0 10px 10px;overflow:hidden\}/);
 assert.match(fs.readFileSync('app/rich.js','utf8'),/if\(popup\.parentElement!==dialog\)dialog\.append\(popup\)/);
});
test('SMTP acceptance is recorded before immediate copy; copy failures never replay SMTP or invent local UIDs',()=>{
 const main=fs.readFileSync('src-tauri/src/main.rs','utf8'),sync=fs.readFileSync('src-tauri/src/sync.rs','utf8'),mail=fs.readFileSync('src-tauri/src/mail.rs','utf8');
 const send=main.slice(main.indexOf('fn submit_with_sent_copy('),main.indexOf('#[tauri::command]\nasync fn mail_request'));
 assert.equal((send.match(/mail::submit\(/g)||[]).length,1);
 const ordered=['delivery::start(','mail::submit(','delivery::finish(&store.db, &id, "accepted")','delivery::schedule_retry(','sync::complete_sent_copy('].map(x=>send.indexOf(x));
 assert.ok(ordered.every((n,i)=>n>=0&&(!i||n>ordered[i-1])),ordered);
 assert.match(send,/sentCopyPending":recorded && copy\.is_none\(\)/);
 const copy=sync.slice(sync.indexOf('pub fn complete_sent_copy('),sync.indexOf('pub fn run('));
 assert.ok(copy.indexOf('mail::save_sent(')<copy.indexOf('delivery::finish(&store.db, mid, "copied")'));
 assert.ok(copy.indexOf('cache["syncedAt"] = Value::Null')<copy.indexOf('match run(app, &a.id, &dest)'));
 assert.doesNotMatch(copy,/mail::submit\(|prepare_send\(/);
 assert.match(mail,/pub fn save_sent\([^\n]+ -> Res<String>/);
 assert.match(main,/sync::complete_sent_copy\(&app,&a,&p,mid,&raw\)\?/);
 assert.match(sync,/let _ = complete_sent_copy\(app, &a, &password, &mid, &raw\)/);
});

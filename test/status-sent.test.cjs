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
test('SMTP acceptance is recorded before detached copy; copy failures never replay SMTP or invent local UIDs',()=>{
 const main=fs.readFileSync('src-tauri/src/main.rs','utf8'),sync=fs.readFileSync('src-tauri/src/sync.rs','utf8'),mail=fs.readFileSync('src-tauri/src/mail.rs','utf8');
 const send=main.slice(main.indexOf('fn submit_with_sent_copy('),main.indexOf('#[tauri::command]\nasync fn mail_request'));
 assert.equal((send.match(/mail::submit\(/g)||[]).length,1);
 const ordered=['delivery::start(','mail::submit(','delivery::finish(db, &id, "accepted")','queue_sent_copy(app, a, p, &id)'].map(x=>send.indexOf(x));
 assert.ok(ordered.every((n,i)=>n>=0&&(!i||n>ordered[i-1])),ordered);
 const [submission,worker]=send.split('fn queue_sent_copy(');
 assert.match(submission,/sentCopyPending":recorded/);
 assert.doesNotMatch(submission,/sync::complete_sent_copy\(|delivery::schedule_retry\(/);
 assert.match(worker,/drop\(tauri::async_runtime::spawn_blocking\(move \|\|/);
 assert.match(worker,/network::current\(\)/);
 const workerOrder=['network::enter(Some(operation))','store.check_mail_snapshot','delivery::accepted_copy','delivery::schedule_retry','sync::complete_sent_copy'].map(x=>worker.indexOf(x));
 assert.ok(workerOrder.every((n,i)=>n>=0&&(!i||n>workerOrder[i-1])),workerOrder);
 assert.doesNotMatch(worker,/mail::submit\(|prepare_send\(/);
 const copy=sync.slice(sync.indexOf('pub fn complete_sent_copy('),sync.indexOf('pub fn run('));
 assert.ok(copy.indexOf('mail::save_sent(')<copy.indexOf('delivery::finish(store.db.as_ref().ok_or("Mailbox locked")?, mid, "copied")'));
 assert.ok(copy.indexOf('cache["syncedAt"] = Value::Null')<copy.indexOf('match run(app, &a.id, &dest)'));
 assert.doesNotMatch(copy,/mail::submit\(|prepare_send\(/);
 assert.match(mail,/pub fn save_sent\([^\n]+ -> Res<String>/);
 assert.match(main,/sync::complete_sent_copy\(&app,&a,&p,mid,&raw\)\?/);
 assert.match(sync,/let _ = complete_sent_copy\(app, &a, &password, &mid, &raw\)/);
});

test('composer Send shows progress and restores controls on every outcome',()=>{
 const composer=fs.readFileSync('app/composer.js','utf8');
 assert.match(composer,/lock\(true\);sendProgress\(true\)/);
 assert.match(composer,/finally\{sendProgress\(false\);lock\(false\);\}/);
 assert.match(composer,/active\?'Sending…':'Send'/);
 assert.match(composer,/await writer\.discard\(\);finish\(\)/);
 assert.match(css,/\.compose-send\.is-sending svg\.loading-spinner\{animation:mailane-sync-spin/);
 assert.match(ui,/listen\('mail-delivery-changed',e=>\{if\(vaultState\.unlocked&&syncDetails\?\.account===e\.payload\.accountId\)refreshSyncDetailsRecovery\(\)/);
});

// Exercise the real composer submit handler with a controlled native bridge.
function sendFixture(delay=0,waitToSend=async()=>true){
 const source=fs.readFileSync('app/composer.js','utf8');
 const handler=source.slice(source.indexOf('f.onsubmit=async e=>'),source.indexOf('\n if(s.value)editor.engine.commands.focus();'));
 const events=[],err={textContent:''},f={isConnected:true};let busy=false,resolve,reject,markStarted;
 const started=new Promise(yes=>{markStarted=yes;});
 const response=new Promise((yes,no)=>{resolve=yes;reject=no;});
 const ctx=vm.createContext({pendingSend:null,snapshot:()=>({draftId:'d',accountId:'account'}),queueDelayedSend:async()=>{events.push('queued');},f,err,sendDelay:n=>n,prefs:{send_delay:delay},waitToSend,AbortController,delayController:null,delayFinished:null,cancelSend:{hidden:true,focus(){}},vaultState:{unlocked:true},d:{open:true},send:{querySelector:()=>({textContent:''})},saveStatus:{textContent:''},api:{send:()=>{events.push('smtp');markStarted();return response;}},s:{value:'account'},canLeave:()=>!busy,
 FormData:class{constructor(){return [['to','test@example.org'],['cc',''],['bcc','']];}},files:[],includeQuote:{checked:false},quote:{innerHTML:''},editor:{html:()=>''},sigContent:{innerHTML:''},outgoingContent:()=>({}),mode:'new',deliveryPending:false,confirm:()=>true,
 lock:v=>{busy=v;events.push(v?'locked':'unlocked');},sendProgress:v=>events.push(v?'sending':'ready'),authoriseMailAccount:async()=>true,
 writer:{touch:()=>{},flush:async()=>{events.push('draft-saved');},discard:async()=>{events.push('draft-discarded');}},finish:()=>events.push('closed'),toast:v=>events.push(v)});
 vm.runInContext(handler,ctx);return {events,err,resolve,reject,started,ctx,send:()=>f.onsubmit({preventDefault(){}})};
}
test('composer stays locked during SMTP, ignores duplicate submit and closes after acceptance with copy pending',async()=>{
 const t=sendFixture(),pending=t.send();await t.started;
 assert.ok(t.events.includes('smtp'));assert.ok(!t.events.includes('closed'));assert.ok(t.events.includes('sending'));
 await t.send();assert.equal(t.events.filter(x=>x==='smtp').length,1);
 t.resolve({accepted:['test@example.org'],rejected:[],deliveryRecorded:true,sentCopyPending:true});await pending;
 assert.deepEqual(t.events.slice(-5),['draft-discarded','closed','Message sent','ready','unlocked']);
});
test('definite SMTP rejection leaves draft recoverable and restores Send',async()=>{
 const t=sendFixture(),pending=t.send();await t.started;
 t.reject(new Error('Not Sent: offline'));await pending;
 assert.ok(!t.events.includes('closed'));assert.ok(!t.events.includes('draft-discarded'));assert.equal(t.ctx.deliveryPending,false);
 assert.match(t.err.textContent,/This attempt did not send a message/);assert.deepEqual(t.events.slice(-2),['ready','unlocked']);
});

test('send delay persists the draft and closes the composer before queuing',async()=>{
 const t=sendFixture(10);await t.send();assert.deepEqual(t.events,['locked','sending','draft-saved','closed','queued','ready','unlocked']);assert.equal(t.ctx.deliveryPending,false);
});
function queueFixture(){
 const source=fs.readFileSync('app/composer.js','utf8').split('function compose(')[0];const events=[];let advance,undo;
 const ctx=vm.createContext({AbortController,accounts:[{id:'a',email:'a@example.org'}],vaultState:{unlocked:true},view:'inbox',authoriseMailAccount:async()=>true,$:()=>({open:false}),compose:()=>events.push('reopened'),toast:()=>{},api:{draftSave:async()=>events.push('saved'),send:async()=>{events.push('smtp');return {accepted:['a']};},draftDelete:async()=>events.push('deleted')},waitToSend:(_,__,signal)=>new Promise(r=>{advance=r;signal.addEventListener('abort',()=>r(false),{once:true});})});
 vm.runInContext(source,ctx);ctx.showUndoNotice=(_,__,___,fn)=>{undo=fn;};ctx.clearUndoNotice=()=>{};
 return {ctx,events,advance:()=>advance(true),undo:()=>undo(),start:()=>ctx.queueDelayedSend({accountId:'a',draftId:'d',mode:'new'},{},10)};
}
test('undo reopens the saved draft without SMTP',async()=>{const t=queueFixture(),p=t.start();t.undo();await p;assert.deepEqual(t.events,['reopened']);});
test('vault lock prevents delayed SMTP',async()=>{const t=queueFixture(),p=t.start();t.ctx.vaultState.unlocked=false;t.advance();await p;assert.deepEqual(t.events,[]);});
test('delayed SMTP records uncertainty before sending and removes accepted draft',async()=>{const t=queueFixture(),p=t.start();t.advance();await p;assert.deepEqual(t.events,['saved','smtp','deleted']);});

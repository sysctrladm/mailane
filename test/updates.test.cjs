'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const source=fs.readFileSync('app/updates.js','utf8');
const release={version:'1.0.42',notes:'<img src=x>',downloadUrl:'https://github.com/sysctrladm/mailane/releases/download/v1.0.42/Mailane-Universal.dmg',releaseUrl:'https://github.com/sysctrladm/mailane/releases/tag/v1.0.42'};
function fixture(check=async()=>release){
 const calls=[],shown=[],timers=new Map(),delays=[];let timer=0;
 const document={hidden:false,busy:false,body:{classList:{contains:()=>false}},querySelector:()=>document.busy?{}:null};
 const ctx=vm.createContext({api:{checkUpdates:async automatic=>{calls.push(automatic);return check(automatic);}},prefs:{auto_update_check:true,skipped_update_version:''},vaultState:{unlocked:true},lockingView:false,document,$:()=>({open:true}),setTimeout:(fn,delay)=>{delays.push(delay);timers.set(++timer,fn);return timer;},clearTimeout:id=>timers.delete(id),shown});
 vm.runInContext(source+'\nshowUpdateDialog=release=>shown.push(release);showUpdateNotice=release=>shown.push(release);',ctx);
 return {ctx,calls,shown,timers,delays,document,flush:()=>vm.runInContext('startupUpdateTask',ctx),tick(){const [id,fn]=timers.entries().next().value;timers.delete(id);fn();}};
}
test('startup checks once, respects lock and automatic preference',async()=>{
 const f=fixture();
 f.ctx.prefs.auto_update_check=false;f.ctx.startUpdateCheck();assert.deepEqual(f.calls,[]);
 f.ctx.prefs.auto_update_check=true;f.ctx.vaultState.unlocked=false;f.ctx.startUpdateCheck();assert.deepEqual(f.calls,[]);
 f.ctx.vaultState.unlocked=true;f.ctx.startUpdateCheck();f.ctx.startUpdateCheck();await f.flush();
 assert.deepEqual(f.calls,[true]);assert.deepEqual(f.shown,[release]);
});
test('startup skip applies only to that version; manual check overrides it',async()=>{
 const f=fixture();f.ctx.prefs.skipped_update_version=release.version;
 f.ctx.startUpdateCheck();await f.flush();assert.deepEqual(f.shown,[]);
 const control={},status={isConnected:true};
 await f.ctx.manualUpdateCheck(control,status);assert.deepEqual(f.calls,[true,false]);assert.deepEqual(f.shown,[release]);assert.equal(control.disabled,false);
 const next=fixture();next.ctx.prefs.skipped_update_version='1.0.21';next.ctx.startUpdateCheck();await next.flush();assert.deepEqual(next.shown,[release]);
});
test('defer startup notification while another dialog is open or app is hidden',async()=>{
 const f=fixture();f.document.busy=true;f.ctx.startUpdateCheck();await f.flush();
 assert.deepEqual(f.shown,[]);assert.equal(f.timers.size,1);
 f.document.busy=false;f.document.hidden=true;f.tick();assert.deepEqual(f.shown,[]);
 f.document.hidden=false;f.tick();assert.deepEqual(f.shown,[release]);assert.equal(f.timers.size,0);
});
test('disable or lock discards a deferred update',async()=>{
 const f=fixture();f.document.busy=true;f.ctx.startUpdateCheck();await f.flush();f.ctx.vaultState.unlocked=false;f.tick();
 assert.deepEqual(f.shown,[]);assert.equal(f.timers.size,0);
 const g=fixture();g.document.busy=true;g.ctx.startUpdateCheck();await g.flush();g.ctx.prefs.auto_update_check=false;g.tick();assert.deepEqual(g.shown,[]);
});
test('automatic failure is silent and manual failure or latest version is visible',async()=>{
 const f=fixture(async()=>{throw 'Could not connect to GitHub';});f.ctx.startUpdateCheck();await f.flush();assert.deepEqual(f.shown,[]);
 const status={isConnected:true},control={};await f.ctx.manualUpdateCheck(control,status);assert.equal(status.textContent,'Could not connect to GitHub');assert.equal(control.disabled,false);
 const g=fixture(async()=>null);await g.ctx.manualUpdateCheck(control,status);assert.equal(status.textContent,"You're using the latest version.");assert.deepEqual(g.shown,[]);
});
test('a manual check queues behind startup and shows only one result',async()=>{
 let resolve;const f=fixture(automatic=>automatic?new Promise(r=>resolve=r):Promise.resolve(release));
 f.ctx.startUpdateCheck();const status={isConnected:true},control={};const task=f.ctx.manualUpdateCheck(control,status);
 assert.equal(control.disabled,true);resolve(release);await task;
 assert.deepEqual(f.calls,[true,false]);assert.deepEqual(f.shown,[release]);
});
test('late results never appear after lock or after leaving settings',async()=>{
 let resolve;const f=fixture(()=>new Promise(r=>resolve=r));f.ctx.startUpdateCheck();f.ctx.vaultState.unlocked=false;resolve(release);await f.flush();assert.deepEqual(f.shown,[]);
 const g=fixture();const status={isConnected:false};await g.ctx.manualUpdateCheck({},status);assert.deepEqual(g.shown,[]);
});
test('release transport uses a fixed HTTPS endpoint, bounded download metadata and explicit version checks',()=>{
 const rust=fs.readFileSync('src-tauri/src/updates.rs','utf8'),main=fs.readFileSync('src-tauri/src/main.rs','utf8');
 assert.match(rust,/https:\/\/api.github.com\/repos\/sysctrladm\/mailane\/releases\/latest/);
 assert.match(rust,/redirect\(redirect::Policy::none\(\)\)/);
 assert.match(rust,/timeout\(Duration::from_secs\(12\)\)/);
 assert.match(rust,/\.take\(MAX_BYTES \+ 1\)/);
 assert.match(rust,/asset.browser_download_url == download_url/);
 assert.match(main,/store.require_generation\(generation\)\?;\s*if automatic/);
 assert.match(main,/auto_update_check: true/);
 assert.doesNotMatch(source,/release\.notes/);
 assert.doesNotMatch(source,/innerHTML|fetch\(/);
 const version=JSON.parse(fs.readFileSync('package.json')).version;assert.ok(source.includes("MAILANE_VERSION='"+version+"'"));
 assert.ok(fs.readFileSync('app/ui.js','utf8').includes('scheduleStartupUpdateCheck();await Promise.all([switching,revealStartupWindow()])'));
});
test('bridge forwards only the automatic/manual flag to the dedicated native command',async()=>{
 const calls=[],window={__TAURI__:{core:{invoke:async(...args)=>calls.push(args)}}};
 vm.runInNewContext(fs.readFileSync('app/bridge.js','utf8'),{window});
 await window.mailAPI.checkUpdates(true);await window.mailAPI.checkUpdates(false);
 assert.equal(JSON.stringify(calls),JSON.stringify([['check_updates',{automatic:true}],['check_updates',{automatic:false}]]));
});

function menuFixture(check){
 const f=fixture(check),dialogs=[];
 const element=(tag,cls,text='')=>({tag,cls,textContent:text,children:[],open:false,isConnected:true,
  append(...children){this.children.push(...children);},setAttribute(){},addEventListener(){},focus(){},
  showModal(){this.open=true;},close(){this.open=false;},remove(){this.isConnected=false;}
 });
 f.document.body.append=d=>dialogs.push(d);
 f.document.querySelector=()=>dialogs.find(d=>d.open)||null;
 f.ctx.node=element;f.ctx.button=(label,_,action)=>Object.assign(element('button','',label),{action});
 f.ctx.$=()=>({open:false});
 return {...f,dialogs,dialog:()=>dialogs.at(-1),status:()=>dialogs.at(-1).children[1].children[0]};
}
test('compact manual dialog shows only the approved content and handles links and close',async()=>{
 const f=menuFixture(async()=>release),links=[];let fail=false;
 f.ctx.api.openLink=async url=>{links.push(url);if(fail)throw Error('offline');};
 vm.runInContext(source.slice(source.indexOf('function showUpdateDialog(')),f.ctx);
 const version=JSON.parse(fs.readFileSync('package.json')).version;
 assert.equal(f.ctx.showUpdateDialog(release),true);
 const d=f.dialog(),[head,body,foot]=d.children;
 assert.equal(head.children[0].textContent,'Update Available');
 assert.deepEqual(body.children.map(x=>x.textContent),['Mailane '+release.version+' is now available.','Current version: '+version,'']);
 assert.deepEqual(foot.children.map(x=>x.textContent),['Release Notes','Close','Download']);
 assert.equal(f.ctx.showUpdateDialog(release),false);
 const [notes,close,download]=foot.children;
 fail=true;await notes.action();assert.equal(body.children[2].textContent,'Could not open release notes.');assert.equal(d.open,true);
 fail=false;await notes.action();assert.equal(d.open,true);
 fail=true;await download.action();assert.equal(body.children[2].textContent,'Could not open the download.');assert.equal(download.disabled,false);assert.equal(d.open,true);
 fail=false;await download.action();assert.equal(d.open,false);
 assert.deepEqual(links,[release.releaseUrl,release.releaseUrl,release.downloadUrl,release.downloadUrl]);
 assert.equal(f.ctx.showUpdateDialog(release),true);await f.dialog().children[2].children[1].action();assert.equal(f.dialog().open,false);assert.equal(f.dialog().isConnected,false);
 assert.equal(f.ctx.showUpdateDialog(release),true);f.dialog().oncancel({preventDefault(){}});assert.equal(f.dialog().open,false);assert.equal(f.dialog().isConnected,false);
});
test('manual update dialog has approved dimensions and uses the app theme',()=>{
 const css=fs.readFileSync('app/style.css','utf8');
 assert.match(css,/\.update-dialog\{box-sizing:border-box;width:min\(440px,calc\(100vw - 32px\)\);height:180px;max-height:calc\(100vh - 32px\);padding:16px;border:1px solid var\(--line\);border-radius:10px;background:var\(--card\);color:var\(--ink\)/);
 assert.match(css,/\.update-dialog\[open\]\{display:flex;flex-direction:column\}/);
 assert.match(css,/\.update-dialog \.modal-head h2\{font-size:18px/);
 assert.match(css,/\.update-dialog \.modal-body\{padding:0;min-height:0;flex:1 1 auto;overflow:auto\}/);
 assert.match(css,/\.update-dialog \.modal-foot button\{box-sizing:border-box;height:30px;min-height:30px;padding:0 12px;font-size:13px/);
 assert.match(css,/\.update-dialog \.notice\{margin:0;font-size:13px/);
});
test('native menu checks manually even with automatic updates disabled or a skipped version',async()=>{
 const f=menuFixture(async()=>release);f.ctx.prefs.auto_update_check=false;f.ctx.prefs.skipped_update_version=release.version;
 await f.ctx.handleCheckUpdatesMenu();assert.deepEqual(f.calls,[false]);assert.deepEqual(f.shown,[release]);assert.equal(f.dialog().open,false);assert.equal(f.dialog().isConnected,false);
});
test('native menu displays current-version and connection-error results outside Settings',async()=>{
 const f=menuFixture(async()=>null);await f.ctx.handleCheckUpdatesMenu();assert.equal(f.dialog().open,true);assert.equal(f.status().textContent,"You're using the latest version.");
 const g=menuFixture(async()=>{throw Error('Connection failed');});await g.ctx.handleCheckUpdatesMenu();assert.equal(g.status().textContent,'Connection failed');
});
test('native menu shows an unlock requirement without making a network request',async()=>{
 const f=menuFixture();f.ctx.vaultState.unlocked=false;await f.ctx.handleCheckUpdatesMenu();
 assert.deepEqual(f.calls,[]);assert.equal(f.status().textContent,'Unlock Mailane to check for updates.');
});
test('native menu deduplicates repeated requests and ignores a dismissed result',async()=>{
 let resolve;const f=menuFixture(()=>new Promise(r=>resolve=r));const task=f.ctx.handleCheckUpdatesMenu();
 assert.equal(f.status().textContent,'Checking for updates…');f.ctx.handleCheckUpdatesMenu();assert.equal(f.dialogs.length,1);
 f.dialog().close();resolve(release);await task;assert.deepEqual(f.calls,[false]);assert.deepEqual(f.shown,[]);
});
test('native application menu inserts update item after About and dispatches the shared frontend handler',()=>{
 const rust=fs.readFileSync('src-tauri/src/main.rs','utf8'),ui=fs.readFileSync('app/ui.js','utf8');
 assert.match(rust,/cfg!\(target_os = "macos"\) && index == 0[\s\S]*?"mail-check-updates",\s*"Check for Updates",[\s\S]*?None::<&str>,\s*\)\?,\s*1,/);
 assert.match(rust,/"mail-check-updates" => "mail-check-updates"/);
 assert.match(ui,/listen\('mail-check-updates',handleCheckUpdatesMenu\)/);
});

test('startup scheduling is independent, delayed, and never duplicated',async()=>{
 const f=fixture();f.ctx.scheduleStartupUpdateCheck();f.ctx.scheduleStartupUpdateCheck();
 assert.deepEqual(f.calls,[]);assert.deepEqual(f.delays,[1500]);assert.equal(f.timers.size,1);
 f.tick();await f.flush();assert.deepEqual(f.calls,[true]);assert.deepEqual(f.shown,[release]);
 f.ctx.scheduleStartupUpdateCheck();assert.equal(f.timers.size,0);
});
test('temporary startup failures retry twice and show a newer release once',async()=>{
 let attempts=0;const f=fixture(async()=>{if(++attempts<3)throw Error('Could not connect to GitHub');return release;});
 f.ctx.scheduleStartupUpdateCheck();f.tick();await f.flush();assert.deepEqual(f.delays,[1500,10000]);assert.deepEqual(f.shown,[]);
 f.tick();await f.flush();assert.deepEqual(f.delays,[1500,10000,30000]);f.tick();await f.flush();
 assert.deepEqual(f.calls,[true,true,true]);assert.deepEqual(f.shown,[release]);assert.equal(f.timers.size,0);
});
test('persistent startup failure is bounded and silent',async()=>{
 const f=fixture(async()=>{throw Error('Could not connect to GitHub');});
 f.ctx.startUpdateCheck();await f.flush();f.tick();await f.flush();f.tick();await f.flush();
 assert.deepEqual(f.calls,[true,true,true]);assert.equal(f.timers.size,0);assert.deepEqual(f.shown,[]);
});
test('a successful no-update response is not retried',async()=>{
 const f=fixture(async()=>null);f.ctx.startUpdateCheck();await f.flush();
 assert.equal(f.timers.size,0);f.ctx.startUpdateCheck();assert.deepEqual(f.calls,[true]);assert.deepEqual(f.shown,[]);
});
test('lock and disabled automatic checks prevent scheduled retries',async()=>{
 const f=fixture(async()=>{throw Error('offline');});f.ctx.startUpdateCheck();await f.flush();
 f.ctx.vaultState.unlocked=false;f.tick();await f.flush();assert.deepEqual(f.calls,[true]);assert.equal(f.timers.size,0);
 const g=fixture(async()=>{throw Error('offline');});g.ctx.startUpdateCheck();await g.flush();
 g.ctx.prefs.auto_update_check=false;g.tick();await g.flush();assert.deepEqual(g.calls,[true]);assert.equal(g.timers.size,0);
});
test('a manual success cancels a pending automatic retry',async()=>{
 const f=fixture(async automatic=>{if(automatic)throw Error('offline');return release;});
 f.ctx.startUpdateCheck();await f.flush();assert.equal(f.timers.size,1);
 await f.ctx.manualUpdateCheck({}, {isConnected:true});assert.deepEqual(f.calls,[true,false]);assert.deepEqual(f.shown,[release]);assert.equal(f.timers.size,0);
});
test('notification display failure retains the release for a later attempt',async()=>{
 const f=fixture();let attempts=0;f.ctx.showUpdateNotice=r=>{if(++attempts===1)throw Error('window not ready');f.shown.push(r);return true;};
 f.ctx.startUpdateCheck();await f.flush();assert.deepEqual(f.shown,[]);assert.equal(f.timers.size,1);
 f.tick();assert.deepEqual(f.shown,[release]);assert.deepEqual(f.calls,[true]);assert.equal(f.timers.size,0);
});
test('native automatic slot releases failures, records outcomes, and completes after vault generation validation',()=>{
 const rust=fs.readFileSync('src-tauri/src/updates.rs','utf8'),main=fs.readFileSync('src-tauri/src/main.rs','utf8'),diag=fs.readFileSync('src-tauri/src/diagnostics.rs','utf8');
 assert.match(rust,/compare_exchange\(0, 1, Ordering::AcqRel, Ordering::Acquire\)/);
 assert.match(rust,/compare_exchange\(1, 0, Ordering::AcqRel, Ordering::Acquire\)/);
 assert.match(main,/store.require_generation\(generation\)\?;[\s\S]*?claim.complete\(\);/);
 for(const event of ['updateCheckAutomatic','updateCheckManual','updateAvailable','updateNotificationShown','updatePresentationFailed'])assert.ok(diag.includes('"'+event+'"'));
});

test('automatic notification cooldown persists across sessions, allows new releases, and tolerates storage failures',()=>{
 const store=new Map(),localStorage={getItem:k=>store.get(k),setItem:(k,v)=>store.set(k,v)};
 const f=fixture();f.ctx.localStorage=localStorage;
 f.ctx.rememberUpdateNotice(release.version,100000);
 const g=fixture();g.ctx.localStorage=localStorage;
 assert.equal(g.ctx.updateNoticeDue(release.version,100001),false);
 assert.equal(g.ctx.updateNoticeDue(release.version,100000+86400000-1),false);
 assert.equal(g.ctx.updateNoticeDue(release.version,100000+86400000),true);
 assert.equal(g.ctx.updateNoticeDue('99.0.0',100001),true);
 assert.equal(g.ctx.updateNoticeDue(release.version,99999),true);
 const h=fixture();h.ctx.localStorage={getItem(){throw Error('disabled')},setItem(){throw Error('disabled')}};
 h.ctx.rememberUpdateNotice(release.version,100000);assert.equal(h.ctx.updateNoticeDue(release.version,100001),false);
});
test('same-day automatic results are suppressed but manual checks still display the detailed dialog',async()=>{
 const f=fixture();f.ctx.rememberUpdateNotice(release.version);f.ctx.startUpdateCheck();await f.flush();
 assert.deepEqual(f.shown,[]);
 await f.ctx.manualUpdateCheck({}, {isConnected:true});assert.deepEqual(f.shown,[release]);
});
test('startup and manual checks use distinct UI paths',()=>{
 assert.match(source,/if\(showUpdateNotice\(release\)!==false\)/);
 assert.match(source,/if\(dialog\)closeUpdateDialog\(dialog\);showUpdateDialog\(release\)/);
 assert.match(source,/function showUpdateNotice\(release\)[\s\S]*?node\('aside','update-notification'\)/);
 assert.doesNotMatch(source.slice(source.indexOf('function showUpdateNotice'),source.indexOf('function updateSessionReady')),/showModal|\.focus\(/);
 assert.match(fs.readFileSync('app/ui.js','utf8'),/dismissPendingUpdate\(\);dismissUpdateNotice\(\);closeMessageMenu\(\);lockingView=true/);
 assert.equal(fs.existsSync('test/update-notification-preview.html'),true);
 assert.doesNotMatch(fs.readFileSync('app/index.html','utf8'),/update-notification-preview/);
});

test('actual compact notice opens only requested links, preserves focus, handles failure and dismisses on download',async()=>{
 const f=fixture(),cards=[],links=[],buttons=new Map();
 let fail=false;
 const element=(tag,cls,text='')=>({tag,cls,textContent:text,children:[],attributes:{},style:{},disabled:false,
  append(...children){this.children.push(...children);},setAttribute(k,v){this.attributes[k]=v;},
  remove(){const i=cards.indexOf(this);if(i>=0)cards.splice(i,1);},focus(){throw Error('Unexpected focus change');}});
 f.ctx.node=element;f.ctx.icon=name=>element('svg',name);
 f.ctx.button=(label,_,action,cls)=>{const b=Object.assign(element('button',cls,label),{action});buttons.set(label,b);return b;};
 f.document.body.append=card=>cards.push(card);
 const panel={hidden:false,getBoundingClientRect:()=>({left:360,top:50,right:1000,bottom:700})};
 const workspace={hidden:false,getBoundingClientRect:()=>({left:80,top:50,right:990,bottom:690})};
 f.document.getElementById=id=>id==='reader'?panel:id==='workspace'?workspace:null;
 let resized,disconnects=0;
 f.ctx.ResizeObserver=class{constructor(callback){resized=callback;}observe(){}disconnect(){disconnects++;}};
 f.ctx.getComputedStyle=()=>({display:'block',visibility:'visible',getPropertyValue:()=> '1px'});
 f.ctx.window={innerWidth:1012,innerHeight:712,addEventListener(){},removeEventListener(){}};

 f.ctx.api.openLink=async url=>{links.push(url);if(fail)throw Error('offline');};
 // Restore the actual implementation rather than fixture's presentation spy.
 vm.runInContext(source.slice(source.indexOf('function showUpdateNotice('),source.indexOf('function updateSessionReady(')),f.ctx);
 assert.equal(f.ctx.showUpdateNotice(release),true);assert.equal(cards.length,1);assert.equal(cards[0].tag,'aside');assert.equal(cards[0].style.right,'23px');assert.equal(cards[0].style.bottom,'23px');
 panel.hidden=true;resized();assert.equal(cards[0].style.right,'33px');assert.equal(cards[0].style.bottom,'33px');
 panel.hidden=false;resized();assert.equal(cards[0].style.right,'23px');
 assert.deepEqual(links,[]);
 await buttons.get('Release Notes').action();assert.deepEqual(links,[release.releaseUrl]);assert.equal(cards.length,1);
 fail=true;await buttons.get('Download').action();assert.equal(cards.length,1);assert.equal(buttons.get('Download').disabled,false);
 assert.equal(cards[0].children.at(-1).textContent,'Could not open the download.');
 fail=false;await buttons.get('Download').action();assert.equal(cards.length,0);assert.equal(disconnects,1);assert.deepEqual(links,[release.releaseUrl,release.downloadUrl,release.downloadUrl]);
 f.ctx.showUpdateNotice(release);buttons.get('Dismiss Update Notification').action();assert.equal(cards.length,0);
 f.ctx.vaultState.unlocked=false;assert.equal(f.ctx.showUpdateNotice(release),false);
});

test('notice stays 10 pixels inside the panel border without changing its size budget',()=>{
 const f=fixture(),border={left:1,right:1,top:1,bottom:1};
 const bounds=(rect,w=1200,h=800)=>JSON.parse(JSON.stringify(f.ctx.updateNoticeBounds(rect,border,w,h)));
 assert.deepEqual(bounds({left:500,top:48,right:1188,bottom:788}),{right:23,bottom:23,width:310,height:706});
 assert.deepEqual(bounds({left:340,top:48,right:610,bottom:590},640,600),{right:41,bottom:21,width:236,height:508});
 assert.equal(bounds({left:450,top:50,right:600,bottom:500},640,560),null);
});

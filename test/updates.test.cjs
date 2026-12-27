'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const source=fs.readFileSync('app/updates.js','utf8');
const release={version:'1.0.30',notes:'<img src=x>',downloadUrl:'https://github.com/sysctrladm/mailane/releases/download/v1.0.30/Mailane-Universal.dmg',releaseUrl:'https://github.com/sysctrladm/mailane/releases/tag/v1.0.30'};
function fixture(check=async()=>release){
 const calls=[],shown=[],timers=new Map(),delays=[];let timer=0;
 const document={hidden:false,busy:false,body:{classList:{contains:()=>false}},querySelector:()=>document.busy?{}:null};
 const ctx=vm.createContext({api:{checkUpdates:async automatic=>{calls.push(automatic);return check(automatic);}},prefs:{auto_update_check:true,skipped_update_version:''},vaultState:{unlocked:true},lockingView:false,document,$:()=>({open:true}),setTimeout:(fn,delay)=>{delays.push(delay);timers.set(++timer,fn);return timer;},clearTimeout:id=>timers.delete(id),shown});
 vm.runInContext(source+'\nshowUpdateDialog=release=>shown.push(release);',ctx);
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
 assert.match(source,/node\('p','update-note-text',release.notes\)/);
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
test('native menu checks manually even with automatic updates disabled or a skipped version',async()=>{
 const f=menuFixture(async()=>release);f.ctx.prefs.auto_update_check=false;f.ctx.prefs.skipped_update_version=release.version;
 await f.ctx.handleCheckUpdatesMenu();assert.deepEqual(f.calls,[false]);assert.deepEqual(f.shown,[release]);assert.equal(f.dialog().open,false);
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
 const f=fixture();let attempts=0;f.ctx.showUpdateDialog=r=>{if(++attempts===1)throw Error('window not ready');f.shown.push(r);return true;};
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

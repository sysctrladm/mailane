'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const {vaultLockShortcut,vaultLockMatch,shortcutDefs,shortcutValue,shortcutValid,shortcutMatch,shortcutConflict}=require('../app/shortcuts.js');
const ui=fs.readFileSync('app/ui.js','utf8'),settings=fs.readFileSync('app/settings.js','utf8'),css=fs.readFileSync('app/style.css','utf8');
const rust=fs.readFileSync('src-tauri/src/main.rs','utf8'),native=fs.readFileSync('src-tauri/src/vault_native.m','utf8');
const event={code:'KeyL',key:'L',metaKey:true,shiftKey:true};
const lockDef=shortcutDefs.find(d=>d[1]==='lockVault');
test('lock shortcut is editable, resettable and checked across mail and composer contexts',()=>{
 assert.equal(vaultLockShortcut,'Meta+Shift+KeyL');assert.equal(lockDef[0],'general');assert.ok(vaultLockMatch(event,{}));assert.ok(!vaultLockMatch({...event,isComposing:true},{}));
 assert.ok(shortcutValid(vaultLockShortcut,'lockVault'));assert.ok(shortcutValid('Meta+Shift+KeyB','lockVault'));
 assert.equal(shortcutConflict('compose',vaultLockShortcut,{})[1],'lockVault');
 assert.equal(shortcutConflict('send',vaultLockShortcut,{})[1],'lockVault');
 assert.equal(shortcutConflict('lockVault','Meta+KeyB',{})[1],'bold');
 assert.equal(shortcutConflict('lockVault','Meta+KeyN',{})[1],'compose');
 const assigned={shortcuts:{lockVault:'Meta+Shift+KeyB'}};
 assert.ok(!vaultLockMatch(event,assigned));assert.ok(vaultLockMatch({...event,code:'KeyB'},assigned));
 assert.equal(shortcutConflict('bold','Meta+Shift+KeyB',assigned)[1],'lockVault');
 assert.ok(!vaultLockMatch(event,{shortcuts:{lockVault:''}}));
 assert.ok(vaultLockMatch(event,{...assigned,custom_shortcuts:false}));
 assert.ok(vaultLockMatch(event,{shortcuts:{}}));
 assert.equal(shortcutMatch(event,{},'mail'),undefined);
 const old={shortcuts:{star:vaultLockShortcut,send:vaultLockShortcut}};
 assert.equal(shortcutValue(lockDef,old),'');assert.equal(shortcutMatch(event,old,'mail')[1],'star');assert.equal(shortcutMatch(event,old,'composer')[1],'send');
 const star=shortcutDefs.find(d=>d[1]==='star');assert.equal(shortcutValue(star,{}),'Meta+Shift+KeyT');
 assert.equal(shortcutValue(star,{shortcuts:{compose:'Meta+Shift+KeyT'}}),'');
 const editor=fs.readFileSync('app/settings-shortcuts.js','utf8');assert.doesNotMatch(editor,/Always Available|shortcut-fixed|shortcut is reserved/);assert.match(editor,/shortcutDefs.filter/);
});
test('assigned lock shortcut bypasses modal and editing guards but never interrupts shortcut recording',()=>{
 const start=ui.indexOf("document.addEventListener('keydown',e=>{\n // Recording must get the keys first");assert.ok(start>=0);
 const code=ui.slice(start,ui.indexOf('const modalOpen=',start));let calls=0,handler;
 const prefs={shortcuts:{lockVault:'Meta+Shift+KeyB'}};
 vm.runInNewContext(code+'},true);',{api:{},prefs,vaultState:{unlocked:true},vaultLockMatch,requestVaultLock:()=>{calls++;return Promise.resolve(true);},toast(){},document:{addEventListener(_,h,capture){assert.equal(capture,true);handler=h;},querySelector(){return true;}}});
 let prevented=0,stopped=0;const focused={...event,code:'KeyB',target:{closest(){return null;}},preventDefault(){prevented++;},stopImmediatePropagation(){stopped++;}};
 handler({...focused,target:{closest(){return true;}}});handler({...focused,defaultPrevented:true});handler({...focused,code:'KeyL'});assert.equal(calls,0);
 handler(focused);handler({...focused,repeat:true});assert.equal(calls,1);assert.equal(prevented,2);assert.equal(stopped,2);
});
function fixture(vault){let locks=0;const ctx=vm.createContext({api:{vault},vaultState:{unlocked:true},window:{},console:{error(){}},lockMailboxView(){locks++;ctx.vaultState.unlocked=false;}});
 vm.runInContext(ui.slice(ui.indexOf('let quitting=false,'),ui.indexOf('function lockMailboxView(){')),ctx);
 return {ctx,lock:()=>vm.runInContext('requestVaultLock()',ctx),reconcile:()=>vm.runInContext('reconcileVaultLock()',ctx),locks:()=>locks};
}
test('manual lock requests coalesce and only clear view after confirmed lock',async()=>{
 let resolve,calls=0;const f=fixture(op=>{assert.equal(op,'lock');calls++;return new Promise(r=>resolve=r);});const a=f.lock(),b=f.lock();assert.equal(a,b);assert.equal(calls,1);assert.equal(f.locks(),0);resolve({unlocked:false});assert.equal(await a,true);assert.equal(f.locks(),1);assert.equal(await f.lock(),false);
});
test('failed lock does not falsely mark an unlocked vault as locked',async()=>{
 const f=fixture(async()=>{throw Error('Lock failed');});await assert.rejects(f.lock(),/Lock failed/);assert.equal(f.locks(),0);assert.equal(f.ctx.vaultState.unlocked,true);
});
test('missed backend notification is reconciled without overlapping status reads',async()=>{
 let resolve,calls=0;const f=fixture(op=>{assert.equal(op,'lockState');calls++;return new Promise(r=>resolve=r);});const a=f.reconcile();await f.reconcile();assert.equal(calls,1);resolve({unlocked:false});await a;assert.equal(f.locks(),1);await f.reconcile();assert.equal(calls,1);
});
test('all manual entry points converge on one action and rail remains visible',()=>{
 assert.match(ui,/button\('Lock Vault','lock',\(\)=>requestVaultLock\(\)/);assert.match(ui,/r\.append\(lock,separator\);\}r\.append\(button\('Settings'/);
 assert.match(settings,/if\(op==='lock'\)return requestVaultLock\(\)/);assert.match(css,/#rail \.rail-button:not\(:last-child\):not\(\.rail-lock\)/);
 assert.match(ui,/document\.querySelectorAll\('dialog\[open\]'\)\.forEach\(d=>d\.close\(\)\)/);assert.match(ui,/location\.reload\(\)/);
});
test('native monitor uses sleep-inclusive application inactivity and publishes lock before badge updates',()=>{
 assert.match(native,/mach_continuous_time\(\)/);assert.match(native,/addLocalMonitorForEventsMatchingMask/);assert.match(native,/NSWorkspaceWillSleepNotification/);assert.match(native,/atomic_exchange\(&pending,false\)/);
 const monitor=rust.slice(rust.indexOf('fn start_vault_monitor('),rust.indexOf('async fn vault_request('));assert.ok(monitor.indexOf('app.emit(')<monitor.indexOf('sync::badge('));assert.match(monitor,/s\.enforce_vault_lock_sample\(\)/);
 assert.match(rust,/if op == "lockState" \{\s*return Ok\(json!\(\{"unlocked":s\.db\.is_some\(\) && s\.vault\.unlocked\(\)\}\)\);/);
});
test('Automatic Lock uses the approved ordered dropdown and saves mutually exclusive policies',async()=>{
 const code=settings.slice(settings.indexOf('function vaultIdleControls('),settings.indexOf('function vaultSettings('));
 function controls(prefs={},fail=false){
  const rows=[],calls=[];const ctx={prefs,node:tag=>({tag,options:[],replaceChildren(...items){this.options=items;},append(...items){this.options.push(...items);},setAttribute(k,v){this[k]=v;}}),Option:function(label,value){this.textContent=label;this.value=String(value);},setting:(title,description,control)=>({title,description,control}),setPref:async p=>{calls.push({...p});if(!fail)Object.assign(prefs,p);return !fail;}};
  vm.createContext(ctx);vm.runInContext(code,ctx);ctx.vaultIdleControls({append:(...r)=>rows.push(...r)});return {rows,policy:rows[0].control,calls,prefs};
 }
 const fresh=controls();assert.equal(fresh.rows.length,1);assert.equal(fresh.rows[0].title,'Automatic Lock');assert.equal(fresh.policy['aria-label'],'Automatic Lock');assert.equal(fresh.policy.value,'restart');assert.equal(fresh.calls.length,0);
 assert.deepEqual(fresh.policy.options.map(x=>[x.value,x.textContent]),[['1','After 1 Minute'],['5','After 5 Minutes'],['15','After 15 Minutes'],['30','After 30 Minutes'],['60','After 1 Hour'],['240','After 4 Hours'],['screen','On Screen Lock'],['restart','On App Restart']]);
 for(const value of ['1','5','15','30','60','240','screen','restart']){
  fresh.policy.value=value;await fresh.policy.onchange();assert.deepEqual(fresh.calls.at(-1),{vault_timeout:Number(value)||0,vault_screen_lock:value==='screen'});assert.equal(fresh.policy.value,value);assert.equal(controls(fresh.prefs).policy.value,value);
 }
 assert.doesNotMatch(settings,/setting\('Lock After'|setting\('Lock When Mac Is Locked'/);
 for(const [prefs,value] of [[{vault_timeout:0,vault_screen_lock:false},'restart'],[{vault_timeout:0,vault_screen_lock:true},'screen'],[{vault_timeout:1,vault_screen_lock:false},'1'],[{vault_timeout:240,vault_screen_lock:false},'240']])assert.equal(controls(prefs).policy.value,value);
 const legacy=controls({vault_timeout:15,vault_screen_lock:true});assert.equal(legacy.policy.value,'combined');assert.equal(legacy.policy.options.find(x=>x.value==='combined').textContent,'After 15 Minutes or On Screen Lock');assert.equal(legacy.calls.length,0);
 await legacy.policy.onchange();assert.equal(legacy.calls.length,0);legacy.policy.value='restart';await legacy.policy.onchange();assert.equal(legacy.policy.options.some(x=>x.value==='combined'),false);
 const failed=controls({vault_timeout:15,vault_screen_lock:true},true);failed.policy.value='restart';await failed.policy.onchange();assert.equal(failed.policy.value,'combined');assert.equal(failed.policy.disabled,false);
 failed.policy.value='invalid';await failed.policy.onchange();assert.equal(failed.calls.length,1);assert.equal(failed.policy.value,'combined');
 assert.match(rust,/fn vault_timeout\(\) -> u64 \{\s*0\s*\}/);assert.match(rust,/vault_timeout: vault_timeout\(\)/);assert.match(rust,/vault_screen_lock: false/);
 assert.match(rust,/#\[serde\(default\)\]\s*vault_screen_lock: bool/);
});
test('one minute is a normal persisted interval, and old screen protection is preserved',()=>{
 assert.match(rust,/VAULT_INTERVALS: \[u64; 6\] = \[1, 5, 15, 30, 60, 240\]/);
 assert.match(rust,/n == 0 \|\| VAULT_INTERVALS\.contains\(&n\)/);
 assert.doesNotMatch(rust,/smoke && n == 1/);
 const storage=fs.readFileSync('src-tauri/src/storage.rs','utf8');
 assert.doesNotMatch(storage,/data\.prefs\.vault_timeout = 5/);
 assert.match(storage,/data\.prefs\.vault_last_timeout = data\.prefs\.vault_timeout/);
 assert.match(storage,/if legacy_screen_default \{\s*data\.prefs\.vault_screen_lock = true;/);
 assert.match(rust,/prefs\.vault_last_timeout = prefs\.vault_timeout/);
});
test('only the appearance setting survives locked startup, and system mode follows macOS',()=>{
 const start=ui.indexOf("const gateThemeKey="),end=ui.indexOf('let preferenceTail=',start);assert.ok(start>=0&&end>start);
 const code=ui.slice(start,end),saved=new Map(),storage={getItem:k=>saved.get(k),setItem:(k,v)=>saved.set(k,v)};
 function boot(systemDark,localStorage=storage){const ctx={api:{},prefs:{theme:'system'},localStorage,document:{documentElement:{dataset:{}}},matchMedia:()=>({matches:systemDark})};vm.createContext(ctx);vm.runInContext(code,ctx);return ctx;}
 const first=boot(false);assert.equal(first.document.documentElement.dataset.theme,'light');first.saveGateTheme('dark');assert.deepEqual([...saved],[['mailane-gate-theme','dark']]);
 const reloaded=boot(false);assert.equal(reloaded.document.documentElement.dataset.theme,'dark');reloaded.saveGateTheme('light');assert.equal(boot(true).document.documentElement.dataset.theme,'light');
 reloaded.saveGateTheme('system');assert.equal(boot(true).document.documentElement.dataset.theme,'dark');assert.equal(boot(false).document.documentElement.dataset.theme,'light');
 reloaded.saveGateTheme('secret');assert.equal(saved.get('mailane-gate-theme'),'system');saved.set('mailane-gate-theme','invalid');assert.equal(boot(true).prefs.theme,'system');
 assert.equal(boot(true,{getItem(){throw Error('disabled');}}).document.documentElement.dataset.theme,'dark');
 assert.match(ui,/saveGateTheme\(prefs.theme\);theme\(\);preferenceSaved=/);
});
test('release fingerprint retains the approved geometry, compact optical size and separator',()=>{
 const path='M2.4 9.2C4.3 3.6 10.4 .2 16 3.1 M17.8 4.3C20.4 6.4 21.8 9.4 22 12.5 M2.1 11.2C2 12.7 2.1 14 2.5 15 M4.1 17.5C6 15.8 5.2 13.6 5.3 11.5C5.5 6.7 9.1 4.4 13 4.6C18.3 4.8 20.9 11 20 15.6L19.4 18.4 M6 19.2C6.9 18.5 7.4 17.7 7.7 16.8 M7.6 14.9C6.8 10.8 8.4 7.4 12.1 7.1C13.1 7 14.2 7.3 15.1 7.7 M16.5 9C19 12.1 17.8 18.6 15.7 20.7 M8.2 20.6C10.4 18.4 10.4 15.8 9.8 12.9C9.1 9.5 12.5 8.7 14.1 10.5C16.2 13.1 15.7 18.3 13.1 21.5 M10.5 21.4C11.5 20.4 12.1 19.2 12.5 18 M12.9 16.4C13.1 14.8 12.7 13 12.3 12';
 assert.ok(ui.includes("fingerprint:'"+path+"'"));assert.ok(ui.includes("n.setAttribute('viewBox','0 0 24 24')"));
 assert.match(css,/\.vault-touch-inline svg\{width:20px;height:20px;flex:none;stroke-width:1\.0\}/);
 assert.match(css,/\.vault-password-control \.vault-touch-inline\.icon-only\{flex-basis:36px;width:36px;margin-left:2px\}/);
 assert.match(css,/\.vault-touch-inline::before\{content:'';position:absolute;left:0;top:5px;bottom:5px;width:1px;background:var\(--line\)\}/);
 assert.match(css,/svg\.icon-fingerprint\{stroke-width:1\.0;stroke-linecap:round;stroke-linejoin:round\}/);
});
test('idle source is local AppKit input only; background traffic never renews the clock',()=>{
 assert.match(native,/NSEvent addLocalMonitorForEventsMatchingMask/);assert.doesNotMatch(native,/addGlobalMonitorForEventsMatchingMask|IOHIDSystem|CGEventSourceSecondsSinceLastEventType/);
 assert.match(native,/NSEventMaskKeyDown/);assert.match(native,/NSEventMaskScrollWheel/);assert.match(native,/mailane_idle_input\(&app_idle, mailane_continuous_seconds\(\)\)/);
 assert.match(rust,/if self.data.prefs.vault_timeout != prefs.vault_timeout/);
 assert.match(rust,/self.apply_idle_preferences\(&next.prefs\)/);
 assert.match(rust,/self.apply_idle_preferences\(&prefs\);\s*self.data.prefs = prefs/);
 assert.match(settings,/Based on inactivity in Mailane, even while using other apps/);
 assert.match(rust,/vault::native::observe_input\(\)/);
});
test('native smoke exercises the autonomous monitor and only smoke mode can inject idle',()=>{
 const smoke=fs.readFileSync('app/smoke.js','utf8');
 assert.match(rust,/if !state\.smoke \|\| seconds > 600/);
 assert.match(rust,/start_vault_monitor\(app.handle\(\).clone\(\)\);/);
 assert.match(smoke,/invoke\('smoke_idle',\{seconds:60\}\)/);assert.match(smoke,/Automatic lock event did not close Settings/);
 assert.match(ui,/!window\.__mailaneSmokeActive\|\|e\.payload\.automatic/);
 assert.match(rust,/record_idle\(idle, source, elapsed, timeout, lock\)/);
});

test('native activity is scoped to an enabled unlocked timer and permits idle system sleep',()=>{
 assert.match(native,/beginActivityWithOptions:NSActivityUserInitiatedAllowingIdleSystemSleep/);
 assert.match(native,/endActivity:idle_monitor_activity/);assert.match(native,/idle_monitor_activity = nil/);
 assert.match(rust,/vault::native::idle_monitor_active\(self\.data\.prefs\.vault_timeout > 0\)/);
 assert.match(rust,/vault::native::idle_monitor_active\(prefs.vault_timeout > 0\)/);
 const lock=rust.slice(rust.indexOf('fn lock_storage('),rust.indexOf('fn enforce_vault_lock('));assert.match(lock,/idle_monitor_active\(false\)/);
});
test('minimized smoke requires backend lock before restore, independently of status reconciliation',()=>{
 const smoke=fs.readFileSync('app/smoke.js','utf8');const cmd=rust.slice(rust.indexOf('async fn smoke_minimized_lock('),rust.indexOf('fn smoke_finish('));
 assert.match(cmd,/if !app\.state::<Backend>\(\)\.smoke/);assert.match(cmd,/window\.minimize\(\)/);assert.match(cmd,/window\.is_minimized\(\)/);
 assert.match(cmd,/store\.db\.is_none\(\) && !store\.vault\.unlocked\(\)/);assert.doesNotMatch(cmd,/enforce_vault_lock|vault_request|lock_storage/);
 assert.ok(cmd.indexOf('store.db.is_none()')<cmd.indexOf('window.unminimize()'));assert.match(cmd,/store.smoke_idle = None/);assert.doesNotMatch(cmd,/store.smoke_idle = Some/);
 assert.match(smoke,/for\(const settingsOpen of \[false,true\]\)/);assert.match(smoke,/await invoke\('smoke_minimized_lock'\);\s*window\.__mailaneMinimizedSmokeActive=true/);
});
test('returning from a hidden window keeps protected UI concealed until state is reconciled',async()=>{
 const f=fixture(async()=>({unlocked:true}));let unhidden=0;f.ctx.document={hidden:false,body:{classList:{remove(name){assert.equal(name,'vault-resume-check');unhidden++;}}}};
 await f.reconcile();assert.equal(unhidden,1);f.ctx.document.hidden=true;await f.reconcile();assert.equal(unhidden,1);
 f.ctx.window.__mailaneSmokeActive=true;f.ctx.document.hidden=false;await f.reconcile();assert.equal(unhidden,1);f.ctx.window.__mailaneMinimizedSmokeActive=true;await f.reconcile();assert.equal(unhidden,2);
 assert.match(css,/body\.vault-resume-check > :not\(#vault-gate\)\{visibility:hidden!important\}/);
});
test('shortcut editor uses fixed aligned columns and compact icon actions without inline error rows',()=>{
 const editor=fs.readFileSync('app/settings-shortcuts.js','utf8');
 assert.match(editor,/shortcut-action shortcut-clear',true/);assert.match(editor,/shortcut-action shortcut-cancel',true/);
 assert.match(editor,/e\.key==='Escape'\)\{stop\(\);return;\}/);assert.match(editor,/aria-invalid/);assert.doesNotMatch(editor,/row\.append\(error|node\('div','error'\)/);
 assert.match(css,/grid-template-columns:minmax\(0,1fr\) 108px 30px 30px/);assert.match(css,/\.shortcut-row \.shortcut-reset,#modal \.shortcut-row \.shortcut-cancel\{grid-column:4\}/);
});

test('security diagnostics distinguish timer, monitor delays, native dispatch and gate rendering',()=>{
 const d=fs.readFileSync('src-tauri/src/diagnostics.rs','utf8');
 for(const event of ['vaultMonitorBusy','vaultMonitorGap','vaultLockEvent','vaultUiGate','vaultReconcileFailed']){assert.ok(d.includes('"'+event+'"'));assert.ok(rust.includes('"'+event+'"'));}
 assert.match(d,/vaultTimerPolicy/);assert.match(rust,/record_vault_policy/);assert.match(d,/remaining_seconds=/);assert.match(d,/source=\{source\}/);assert.match(d,/app_minimized/);
 assert.match(ui,/api.diagnostics\('record','vaultUiGate'\)/);
 assert.match(ui,/api.diagnostics\('record','vaultReconcileFailed'\)/);
});

test('native window theme follows locked startup and explicit theme changes without repeated IPC',async()=>{
 const code=ui.slice(ui.indexOf('const gateThemeKey='),ui.indexOf('let preferenceTail='));
 const calls=[];const ctx={api:{windowTheme:async mode=>calls.push(mode)},prefs:{theme:'system'},localStorage:{getItem:()=> 'dark'},document:{documentElement:{dataset:{}}},matchMedia:()=>({matches:false})};
 vm.createContext(ctx);vm.runInContext(code,ctx);
 const flush=()=>vm.runInContext('nativeThemeTail',ctx);
 await flush();assert.deepEqual(calls,['dark']);
 ctx.theme();await flush();assert.deepEqual(calls,['dark']);
 ctx.prefs.theme='light';ctx.theme();await flush();assert.deepEqual(calls,['dark','light']);
 ctx.prefs.theme='system';ctx.theme();await flush();assert.deepEqual(calls,['dark','light',null]);
 assert.equal(ctx.document.documentElement.dataset.theme,'light');
});

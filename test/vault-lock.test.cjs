'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const {vaultLockShortcut,vaultLockMatch,shortcutDefs,shortcutValue,shortcutValid,shortcutMatch}=require('../app/shortcuts.js');
const ui=fs.readFileSync('app/ui.js','utf8'),settings=fs.readFileSync('app/settings.js','utf8'),css=fs.readFileSync('app/style.css','utf8');
const rust=fs.readFileSync('src-tauri/src/main.rs','utf8'),native=fs.readFileSync('src-tauri/src/vault_native.m','utf8');
const event={code:'KeyL',key:'L',metaKey:true,shiftKey:true};
test('reserved lock shortcut cannot trigger a message or composer shortcut, even with old preferences',()=>{
 assert.equal(vaultLockShortcut,'Meta+Shift+KeyL');assert.ok(vaultLockMatch(event));assert.ok(!vaultLockMatch({...event,isComposing:true}));
 assert.ok(!shortcutValid(vaultLockShortcut,'compose'));
 const old={shortcuts:{star:vaultLockShortcut,send:vaultLockShortcut}};
 for(const context of ['mail','composer'])assert.equal(shortcutMatch(event,old,context),undefined);
 const star=shortcutDefs.find(d=>d[1]==='star');assert.equal(shortcutValue(star,old),'Meta+Shift+KeyT');
 assert.equal(shortcutValue(star,{shortcuts:{...old.shortcuts,compose:'Meta+Shift+KeyT'}}),'');
 assert.equal(shortcutMatch({...event,code:'KeyT',key:'T'},{},'mail')[1],'star');
 assert.equal(shortcutMatch({...event,code:'KeyT',key:'T'},{shortcuts:{compose:'Meta+Shift+KeyT'}},'mail')[1],'compose');
 assert.equal(shortcutValue(star,{shortcuts:{compose:'Meta+Shift+KeyT'}}),'');
});
test('security shortcut is evaluated before modal, input, composer and bulk guards',()=>{
 const start=ui.indexOf("document.addEventListener('keydown',e=>{\n // Lock is a security action");assert.ok(start>=0);
 const code=ui.slice(start,ui.indexOf('const modalOpen=',start));let calls=0,handler;
 vm.runInNewContext(code+'},true);',{api:{},vaultState:{unlocked:true},vaultLockMatch,requestVaultLock:()=>{calls++;return Promise.resolve(true);},toast(){},document:{addEventListener(_,h,capture){assert.equal(capture,true);handler=h;},querySelector(){throw Error('modal guard reached');}}});
 let prevented=0,stopped=0;const focused={...event,target:{closest(){throw Error('editing guard reached');}},preventDefault(){prevented++;},stopImmediatePropagation(){stopped++;}};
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
test('native monitor uses sleep-inclusive physical inactivity and publishes lock before badge updates',()=>{
 assert.match(native,/mach_continuous_time\(\)/);assert.match(native,/kCGEventSourceStateHIDSystemState/);assert.match(native,/NSWorkspaceDidWakeNotification/);assert.match(native,/atomic_exchange\(&wake_idle,0\.0\)/);
 const monitor=rust.slice(rust.indexOf('fn start_vault_monitor('),rust.indexOf('async fn vault_request('));assert.ok(monitor.indexOf('app.emit(')<monitor.indexOf('sync::badge('));assert.match(monitor,/s\.enforce_vault_lock\(\)/);
 assert.match(rust,/if op == "lockState" \{\s*return Ok\(json!\(\{"unlocked":s\.db\.is_some\(\) && s\.vault\.unlocked\(\)\}\)\);/);
});
test('idle timeout defaults to Never without changing existing choices or screen lock',()=>{
 const fallback=settings.match(/timeout\.value=String\((prefs\.vault_timeout\?\?0)\)/);assert.ok(fallback);
 for(const [prefs,expected] of [[{},0],[{vault_timeout:0},0],[{vault_timeout:15},15]])assert.equal(vm.runInNewContext(fallback[1],{prefs}),expected);
 assert.match(rust,/fn vault_timeout\(\) -> u64 \{\s*0\s*\}/);assert.match(rust,/vault_timeout: vault_timeout\(\)/);
 assert.match(settings,/screen\.checked=prefs\.vault_screen_lock!==false/);
});

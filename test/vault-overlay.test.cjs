'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const src=['ui','dialogs','accounts','settings','settings-shortcuts','composer'].map(n=>fs.readFileSync('app/'+n+'.js','utf8')).join('\n');
test('all nine settings categories have distinct matching icons',()=>{
 const declaration=src.match(/const settingsNavigation=\[[^\n]+/)[0];
 const items=vm.runInNewContext(declaration+';settingsNavigation');
 assert.equal(items.length,9);assert.equal(new Set(items.map(x=>x[1])).size,9);
 assert.deepEqual(Array.from(items,x=>x[0]),['General','Mail Accounts','Credential Vault','Appearance','Keyboard Shortcuts','Synchronisation','Notifications','Diagnostics','About']);
 assert.match(src,/button\(name,ic,\(\)=>settings\(name\)/);
});
test('vault settings refresh defers while an overlay is open and preserves scroll on refresh',()=>{
 const scroller={scrollTop:133};let calls=0,overlay=true;
 const section={closest:()=>scroller,replaceChildren:()=>{calls++;scroller.scrollTop=0;}};
 const document={querySelector:sel=>sel.includes('settings-vault-dialog')?(overlay?{}:null):section};
 const code=src.slice(src.indexOf('let vaultSettingsNeedsRefresh=false;'),src.indexOf('function vaultPrompt('));
 const ctx={document,vaultSettings:()=>{}};vm.createContext(ctx);vm.runInContext(code,ctx);
 vm.runInContext('refreshVaultSettings()',ctx);assert.equal(calls,0);assert.equal(vm.runInContext('vaultSettingsNeedsRefresh',ctx),true);assert.equal(scroller.scrollTop,133);
 overlay=false;vm.runInContext('refreshVaultSettings()',ctx);assert.equal(calls,1);assert.equal(scroller.scrollTop,133);assert.equal(vm.runInContext('vaultSettingsNeedsRefresh',ctx),false);
});

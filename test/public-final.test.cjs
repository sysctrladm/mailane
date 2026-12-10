'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const read=p=>fs.readFileSync(p,'utf8');
function section(source,start,end){const a=source.indexOf(start),b=source.indexOf(end,a+start.length);assert.ok(a>=0&&b>a);return source.slice(a,b);}
test('folder refresh safely handles external deletion, rename and obsolete account responses',()=>{
 const calls=[],ctx={accountId:'a',vaultState:{unlocked:true},folders:[{path:'Project'}],view:'custom',folder:'Project',rail:()=>calls.push('rail'),pickFolder:(...args)=>calls.push(args)};
 vm.createContext(ctx);vm.runInContext(section(read('app/accounts.js'),'function applyFolderSnapshot(','function showFolders('),ctx);
 assert.equal(ctx.applyFolderSnapshot('b',[]),false);assert.equal(ctx.folders.length,1);
 assert.equal(ctx.applyFolderSnapshot('a',[{path:'Project'}]),true);assert.equal(calls.pop(),'rail');
 assert.equal(ctx.applyFolderSnapshot('a',[{path:'New'}],'Project','New'),true);assert.deepEqual(calls.pop(),['New','custom']);
 assert.equal(ctx.applyFolderSnapshot('a',[]),true);assert.deepEqual(calls.pop(),['INBOX']);
 ctx.vaultState.unlocked=false;assert.equal(ctx.applyFolderSnapshot('a',[{path:'private'}]),false);assert.equal(ctx.folders.length,0);
});
test('preference saves are serialized, and older failures cannot roll back newer preferences',async()=>{
 const requests=[],errors=[],themes=[],ctx={saveGateTheme:t=>themes.push(t),prefs:{theme:'system',sidebar:true},vaultState:{unlocked:true},theme:()=>{},render:()=>{},toast:e=>errors.push(e),api:{prefs:p=>new Promise((resolve,reject)=>requests.push({p,resolve,reject}))}};
 vm.createContext(ctx);vm.runInContext(section(read('app/ui.js'),'let preferenceTail=',"matchMedia('(prefers-color-scheme: dark)').addEventListener('change',theme);"),ctx);
 const first=ctx.setPref({theme:'light'}),second=ctx.setPref({theme:'dark'});await new Promise(r=>setImmediate(r));assert.equal(requests.length,1);assert.equal(ctx.prefs.theme,'dark');requests[0].reject(Error('first failed'));assert.equal(await first,false);await new Promise(r=>setImmediate(r));assert.equal(requests.length,2);assert.equal(ctx.prefs.theme,'dark');requests[1].resolve({theme:'dark'});assert.equal(await second,true);
 const third=ctx.setPref({theme:'light'});await new Promise(r=>setImmediate(r));requests[2].reject(Error('third failed'));assert.equal(await third,false);assert.equal(ctx.prefs.theme,'dark');
 ctx.vaultState.unlocked=false;assert.equal(await ctx.setPref({sidebar:false}),false);assert.equal(requests.length,3);assert.equal(ctx.prefs.sidebar,true);assert.equal(errors.length,3);assert.deepEqual(themes,['dark']);
});
test('old vault sessions cannot export files or apply credential backups after re-unlock',()=>{
 const main=read('src-tauri/src/main.rs'),save=section(main,'async fn save_attachment(','// Only the file explicitly'),vault=section(main,'async fn vault_request(','async fn diagnostics_request('),pick=section(main,'async fn pick_inline_image(','fn quit_confirmed(');
 for(const source of [save,vault,pick]){assert.match(source,/unlocked_generation\(\)\?/);assert.match(source,/require_generation\(generation\)\?/);}
 assert.ok(save.indexOf('require_generation(generation)?')<save.indexOf('file.write_all(&bytes)'));assert.match(save,/create_new\(true\)/);assert.match(save,/resolved_parent.starts_with\(&profile\)/);
 const security=read('src-tauri/src/vault.rs');assert.match(security,/verified\.secrets\.0 != active\.secrets\.0/);assert.match(security,/parent.starts_with\(&profile\)/);
 assert.doesNotMatch(read('src-tauri/src/network.rs'),/cancel_vault|vault: bool/);
});
test('normal preference persistence does not traverse the mailbox cache',()=>{
 const main=read('src-tauri/src/main.rs'),branch=section(main,'if op == "prefs" {','let mut next = self.data.clone();\n        match op');
 const reduced=branch.indexOf('if prefs.cache_body_mib < self.data.prefs.cache_body_mib'),clone=branch.indexOf('self.data.clone()');assert.ok(reduced>=0&&clone>reduced);assert.match(branch,/storage::persist_preferences/);assert.match(read('src-tauri/src/storage.rs'),/fn persist_preferences[\s\S]*?put\(c, "prefs",/);
});
test('CI continues diagnostics after failure but packaging requires every validation and unchanged source',()=>{
 const workflow=read('.github/workflows/macos.yml');
 for(const id of ['npm_audit','rust_format','rust_lint','js_syntax','js_tests','python_tests','rust_tests'])assert.match(workflow,new RegExp('steps\\.'+id+'\\.outcome'));
 assert.match(workflow,/test "\$RESULTS" = 'success success success success success success success'/);assert.match(workflow,/git diff --exit-code HEAD -- src-tauri\/src src-tauri\/Cargo.lock package-lock.json/);
 assert.match(workflow,/      - name: Build universal native application\n        run:/);assert.doesNotMatch(workflow,/continue-on-error: true/);assert.match(read('build/publish-release.sh'),/build\/RELEASE-HOLD/);
});

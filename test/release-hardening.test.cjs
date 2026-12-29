'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs');
const {pruneMessageKeys}=require('../app/mail-list.js');
const {threadKey,groupMessages}=require('../app/conversations.js');
const read=p=>fs.readFileSync(p,'utf8');
test('bulk selection pruning preserves order and membership across large synthetic pages',()=>{
 const rows=Array.from({length:100000},(_,i)=>({key:String(i)}));
 const keys=new Set(['missing','99999','0','50000']);
 assert.deepEqual([...pruneMessageKeys(keys,rows,x=>x.key)],['99999','0','50000']);
 assert.equal(pruneMessageKeys(new Set(rows.map(x=>x.key)),rows,x=>x.key).size,rows.length);
});
test('directed thread root selection is stable across large chains and row order',()=>{
 const root='<root@example.org>',group=Array.from({length:10001},(_,i)=>({accountId:'a',folder:i%2?'INBOX':'Sent',uidValidity:'1',uid:i,date:i%3?'2026-01-01':'invalid',messageId:i?'<'+i+'@example.org>':root,inReplyTo:i===1?root:i?'<'+(i-1)+'@example.org>':''}));
 const key=JSON.stringify(['a',root]);assert.equal(threadKey(group),key);assert.equal(threadKey(group.slice().reverse()),key);assert.equal(groupMessages(group).length,1);
 const lone={accountId:'a',folder:'INBOX',uidValidity:'1',uid:10002};assert.equal(threadKey([lone]),JSON.stringify(['a','INBOX','1',10002]));
});
test('one arrow-free spinner serves Send and sync; refresh action is not animated',()=>{
 const ui=read('app/ui.js'),css=read('app/style.css'),compose=read('app/composer.js'),settings=read('app/settings.js');
 assert.match(ui,/spinner:'M12 3a9 9 0 1 1-9 9'/);assert.match(ui,/working&&!locked\?'spinner':ic/);
 assert.match(compose,/icon\(active\?'spinner':'send'\)/);assert.match(compose,/button\('Save and Close','save'/);
 assert.match(settings,/statusRow.firstElementChild.querySelector\('h3'\).append\(state\)/);
 assert.doesNotMatch(css,/\[data-sync-state=syncing\] svg\{animation:/);assert.match(css,/prefers-reduced-motion:reduce\)\{\.compose-send\.is-sending svg\.loading-spinner\{animation:none\}/);
});
// Match the complete fail-closed peer check, irrespective of rustfmt line breaks.
const pinnedPeerCheck=/\|\|\s*response\s*\.\s*remote_addr\(\s*\)\s*\.\s*is_none_or\(\s*\|addr\|\s*!\s*addresses\s*\.\s*contains\(\s*&addr\s*\)\s*\)/;
function assertImageConsent(gate){
 const consent=gate.indexOf('!confirm('),request=gate.indexOf('await api.fetchRemoteImage(remote)');
 assert.ok(consent>=0&&request>=0&&consent<request,'consent must exist before native image request');
 assert.match(gate,/if\s*\([^\n]*!confirm\([^\n]*\)\)\s*return;/);
}
test('external image loading remains consent-gated with data-only rendering and restrictive native transport',()=>{
 const ui=read('app/ui.js'),remote=read('src-tauri/src/remote_image.rs');
 const start=ui.indexOf("const load=button('Load External Image"),end=ui.indexOf('holder.append(load)',start);
 assert.ok(start>=0&&end>start,'external image action must exist');
 const gate=ui.slice(start,end);
 assertImageConsent(gate);
 assert.match(gate,/imageNode\(src,alt\)/);assert.match(gate,/const src='data:'/);
 for(const check of ['.https_only(true)','.no_proxy()','.redirect(redirect::Policy::none())','.retry(reqwest::retry::never())','.resolve_to_addrs(&host, &addresses)','MAX_BYTES as u64 + 1','png_ok(&bytes)','jpeg_ok(&bytes)'])assert.ok(remote.includes(check),check);
 assert.match(remote,pinnedPeerCheck,'missing or unpinned peer addresses must be refused');
});
test('image security assertions survive Rust formatting but reject missing or weakened checks',()=>{
 const compact='|| response.remote_addr().is_none_or(|addr| !addresses.contains(&addr))';
 const formatted='|| response\n    .remote_addr()\n    .is_none_or(|addr| !addresses.contains(&addr))';
 for(const source of [compact,formatted]) assert.match(source,pinnedPeerCheck);
 for(const source of ['',compact.replace('!addresses','addresses'),compact.replace('is_none_or','is_some_and'),compact.replace('||','&&')])assert.doesNotMatch(source,pinnedPeerCheck);
 const consent="if(!confirm('Load?'))return;",request='await api.fetchRemoteImage(remote)';
 assert.doesNotThrow(()=>assertImageConsent(consent+request));
 for(const gate of [request,consent,request+consent,consent.replace('return;','{}')+request])assert.throws(()=>assertImageConsent(gate));
});
test('SMTP cancellation is tied to the registered scope and never creates another submission',()=>{
 const mail=read('src-tauri/src/mail.rs'),submit=mail.slice(mail.indexOf('pub fn submit('),mail.indexOf('pub fn save_sent('));
 assert.match(submit,/Not Sent: Missing network operation/);assert.match(submit,/tokio::select!/);assert.match(submit,/cancelled\(Some\(operation\)\)/);assert.equal((submit.match(/send_raw\(/g)||[]).length,1);assert.match(submit,/delivery may be uncertain/);
});
test('sync conflict retry is bounded and keeps the original operation',()=>{
 const s=read('src-tauri/src/sync.rs'),retry=s.slice(s.indexOf('let mut retried = false;'),s.indexOf('badge(app);',s.indexOf('let mut retried = false;')));
 assert.match(retry,/if retried \{\s*return Err/);assert.match(retry,/old = current.clone\(\);\s*retried = true;\s*continue;/);assert.match(retry,/network::check\(\)\?/);assert.doesNotMatch(retry,/\.begin\(|complete_sent_copy\(/);
});
test('compact DMG remains conditional on verified smaller output and release hold',()=>{
 const ci=read('.github/workflows/macos.yml');assert.match(ci,/hdiutil convert "\$DMG" -format ULMO -o "\$SMALL" && hdiutil verify "\$SMALL"/);assert.match(ci,/\$\(stat -f%z "\$SMALL"\) -lt \$\(stat -f%z "\$DMG"\)/);assert.match(read('build/publish-release.sh'),/build\/RELEASE-HOLD/);
});

'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const {mailLinkURL}=require('../app/rich.js');
test('mail links reject unsafe schemes, user-info, hidden controls and empty mailto addresses',()=>{
 assert.equal(mailLinkURL('https://example.com/path'),'https://example.com/path');
 assert.equal(mailLinkURL('mailto:person@example.com'),'mailto:person@example.com');
 for(const value of ['javascript:alert(1)','file:///tmp/x','//example.com','https://user:pass@example.com','https://example.com/\n','https://example.com/\u202eexe','mailto:',' https://example.com'])assert.equal(mailLinkURL(value),null,value);
});
test('external images require independent explicit consent and WebKit cannot fetch remote URLs',()=>{
 const ui=fs.readFileSync('app/ui.js','utf8');const config=JSON.parse(fs.readFileSync('src-tauri/tauri.conf.json','utf8'));
 assert.match(config.app.security.csp,/(?:^|; )img-src 'self' data:;/);
 const gate=ui.indexOf("if(!rasterData.test(url)&&!url.startsWith('cid:'))"),permission=ui.indexOf("if(!permission)return node('span','blocked-image'");assert.ok(gate>=0&&permission>gate);
 assert.doesNotMatch(ui,/imageNode\(remote,/);
 assert.match(ui,/confirm\('Load this image from '/);
 assert.match(ui,/await api\.fetchRemoteImage\(remote\)/);
 assert.match(ui,/imageNode\(src,alt\)/);
});
test('conversation retains freshly loaded body and current list flags',()=>{
 const row={uid:1,body:'old',unread:false,star:true};
 const loaded={uid:1,body:'fresh',unread:true,star:false};
 const state={headers:[],loaded:new Map([[1,loaded]]),removed:new Set()};
 const context={rows:[row],id:m=>m.uid,relatedMessages:(_a,m)=>m};
 vm.runInNewContext(fs.readFileSync('app/conversation-view.js','utf8'),context);
 const members=context.conversationMembers(state,row);
 assert.equal(members[0].body,'fresh');assert.equal(members[0].unread,false);assert.equal(members[0].star,true);
});

test('automatic builds run only on main, skip documentation-only pushes, and keep manual builds and release gates',()=>{
 const workflow=fs.readFileSync('.github/workflows/macos.yml','utf8');
 const triggers=workflow.split('on:\n')[1].split('permissions:\n')[0];
 assert.equal(triggers,"  push:\n    branches: [main]\n    paths-ignore:\n      - 'README.md'\n      - 'RELEASE-NOTES.md'\n  workflow_dispatch:\n    inputs:\n      full_compatibility:\n        description: Also test macOS 26 on Apple Silicon and Intel\n        type: boolean\n        default: false\n");
 const release=workflow.split('  release:\n')[1];
 assert.ok(release);assert.match(release,/release_ready == 'true' && github.ref == 'refs\/heads\/main'/);
 assert.match(workflow,/python3 build\/check-macos-audit\.py/);
 assert.match(release,/needs: \[build, native-test, dependency-audit\]/);
 assert.match(workflow,/if \[\[ -f build\/RELEASE-HOLD \]\]; then echo "release_ready=false"/);
 const audit=fs.readFileSync('build/check-macos-audit.py','utf8');
 assert.match(audit,/'--deny', 'unsound',\s*'--deny', 'yanked'/);
});

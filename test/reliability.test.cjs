'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const {mailLinkURL,remoteImageURL}=require('../app/rich.js');
test('mail links reject unsafe schemes, user-info, hidden controls and empty mailto addresses',()=>{
 assert.equal(mailLinkURL('https://example.com/path'),'https://example.com/path');
 assert.equal(mailLinkURL('mailto:person@example.com'),'mailto:person@example.com');
 for(const value of ['javascript:alert(1)','file:///tmp/x','//example.com','https://user:pass@example.com','https://example.com/\n','https://example.com/\u202eexe','mailto:',' https://example.com'])assert.equal(mailLinkURL(value),null,value);
});
test('remote images accept only HTTPS DNS names on default port',()=>{
 assert.equal(remoteImageURL('https://images.example.com/photo.png'),'https://images.example.com/photo.png');
 assert.equal(remoteImageURL('https://images.example.com:443/photo.png'),'https://images.example.com/photo.png');
 for(const url of ['http://images.example.com/x','https://user:pass@example.com/x','https://example.com:8443/x','https://127.0.0.1/x','https://2130706433/x','https://0x7f000001/x','https://[::1]/x','https://100.64.0.1/x','https://192.168.1.1/x','https://8.8.8.8/x','https://foo.local/x','https://foo.internal/x','https://foo.home.arpa/x','https://foo.localhost/x','https://example.com./x','file:///tmp/x','https://printer/x'])assert.equal(remoteImageURL(url),null,url);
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

test('develop pushes run CI but public release remains main-only',()=>{
 const workflow=fs.readFileSync('.github/workflows/macos.yml','utf8');
 assert.match(workflow,/push:\s*branches: \[main, develop,/);
 const release=workflow.split('  release:\n')[1];
 assert.ok(release);assert.match(release,/release_ready == 'true' && github.ref == 'refs\/heads\/main'/);
 assert.match(workflow,/cargo \+1\.95\.0 audit --file src-tauri\/Cargo\.lock/);
 assert.match(release,/needs: \[build, intel-test, dependency-audit\]/);
 assert.match(workflow,/if \[\[ -f build\/RELEASE-HOLD \]\]; then echo "release_ready=false"/);
 assert.match(workflow,/--deny unsound --deny yanked/);
});

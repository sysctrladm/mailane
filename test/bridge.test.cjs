const {test}=require('node:test');
const assert=require('node:assert/strict');
const vm=require('node:vm');
const fs=require('node:fs');
const script=fs.readFileSync('app/bridge.js','utf8');
function init(invoke){const window={__TAURI__:{core:{invoke}}};vm.runInNewContext(script,{window,Error});return window.mailAPI;}
test('bridge unavailable in ordinary browser',()=>{const window={};vm.runInNewContext(script,{window});assert.equal(window.mailAPI,undefined);});
test('all UI calls map to Rust operations',async()=>{
 const calls=[];const api=init(async(cmd,args)=>{calls.push(JSON.stringify([cmd,args]));return true;});const m={uid:1}, a={email:'a@example.com'}, p={pane:false};
 const cases=[['state',[],{}],['prefs',[p],p],['saveAccount',[a],a],['removeAccount',['a'],{id:'a',clearCredentials:true}],['removeAccount',['a',false],{id:'a',clearCredentials:false}],['folders',['a'],{id:'a'}],['cache',['a','INBOX'],{id:'a',folder:'INBOX'}],['sync',['a','INBOX'],{id:'a',folder:'INBOX'}],['read',[m],m],['action',[m,'star'],{message:m,action:'star'}],['send',['a',m],{id:'a',message:m}]];
 for(const [op,args,data] of cases){await api[op](...args);assert.equal(calls.at(-1),JSON.stringify(['mail_request',{op,data}]));}
});
test('IPC rejection is surfaced to UI',async()=>{const api=init(async()=>{throw 'Keychain unavailable';});await assert.rejects(api.state(),/Keychain unavailable/);});
test('all frontend assets are present and no Electron references in package',()=>{const p=JSON.parse(fs.readFileSync('package.json'));assert.equal(p.version,'0.2.7');assert.ok(!JSON.stringify(p).includes('electron'));const html=fs.readFileSync('app/index.html','utf8');for(const m of html.matchAll(/(?:src|href)="([^"#]+)"/g)){if(m[1]!=='vendor/editor.js'||process.env.MAILANE_REQUIRE_EDITOR==='1')assert.ok(fs.existsSync('app/'+m[1]),m[1]);}});

test('Unicode mail body and subject cross the IPC bridge unchanged',async()=>{const message={subject:'سلام / שלום',body:'مرحبا بالعالم\nEnglish 123\nשלום עולם\nاردو'};const api=init(async(cmd,args)=>{assert.equal(cmd,'mail_request');assert.deepEqual(JSON.parse(JSON.stringify(args.data.message)),message);return {accepted:['a@example.com'],rejected:[]};});await api.send('account',message);});

test('reply all excludes own addresses and deduplicates recipients',()=>{const {replyRecipients}=require('../app/rich.js');const result=replyRecipients({replyTo:'Sender@example.com',to:['me@example.com','sender@example.com','other@example.com'],cc:['other@example.com','cc@example.com']},['ME@example.com'],'replyAll');assert.deepEqual(result,{to:'Sender@example.com, other@example.com',cc:'cc@example.com'});});
test('attachment and signature requests map to native operations',async()=>{const calls=[];const api=init(async(cmd,args)=>{calls.push([cmd,JSON.parse(JSON.stringify(args))]);return true;});await api.signature('a','<b>Work</b>',true);await api.attachment({uid:1},0);await api.saveFile('a.txt','YQ==');assert.deepEqual(calls,[['mail_request',{op:'signature',data:{id:'a',signature:'<b>Work</b>',replies:true,enabled:true}}],['mail_request',{op:'attachment',data:{message:{uid:1},index:0}}],['save_attachment',{name:'a.txt',data:'YQ=='}]]);});
test('draft bridge calls preserve private recipients and attachments',async()=>{const calls=[];const api=init(async(cmd,args)=>{calls.push([cmd,JSON.parse(JSON.stringify(args))]);return true;});const d={draftId:'uuid',accountId:'a',bcc:'blind@example.invalid',html:'<b>سلام</b>',files:[{name:'a.txt',data:'YQ=='}]};await api.draftSave(d);await api.draftList('a');await api.draftGet('a','uuid');await api.draftDelete('a','uuid');assert.deepEqual(calls.map(x=>x[1]),[{op:'draftSave',data:d},{op:'draftList',data:{accountId:'a'}},{op:'draftGet',data:{accountId:'a',draftId:'uuid'}},{op:'draftDelete',data:{accountId:'a',draftId:'uuid'}}]);});

test('inline image picker is a native command and cancellation is returned unchanged',async()=>{const calls=[];const api=init(async(cmd,args)=>{calls.push([cmd,args]);return null;});assert.equal(await api.pickImage(),null);assert.equal(calls[0][0],'pick_inline_image');});

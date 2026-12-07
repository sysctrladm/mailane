const {test}=require('node:test');
const assert=require('node:assert/strict');
const vm=require('node:vm');
const fs=require('node:fs');
const script=fs.readFileSync('app/bridge.js','utf8');
function init(invoke){const window={__TAURI__:{core:{invoke}}};vm.runInNewContext(script,{window,Error});return window.mailAPI;}
test('bridge unavailable in ordinary browser',()=>{const window={};vm.runInNewContext(script,{window});assert.equal(window.mailAPI,undefined);});
test('all UI calls map to Rust operations',async()=>{
 const calls=[];const api=init(async(cmd,args)=>{calls.push(JSON.stringify([cmd,args]));return true;});const m={uid:1}, a={email:'a@example.com'}, p={pane:false};
 const cases=[['state',[],{}],['prefs',[p],p],['saveAccount',[a],a],['removeAccount',['a'],{id:'a'}],['folders',['a'],{id:'a'}],['cache',['a','INBOX'],{id:'a',folder:'INBOX'}],['sync',['a','INBOX'],{id:'a',folder:'INBOX'}],['read',[m],m],['action',[m,'star'],{message:m,action:'star'}],['send',['a',m],{id:'a',message:m}]];
 for(const [op,args,data] of cases){await api[op](...args);assert.equal(calls.at(-1),JSON.stringify(['mail_request',{op,data}]));}
});
test('IPC rejection is surfaced to UI',async()=>{const api=init(async()=>{throw 'Keychain unavailable';});await assert.rejects(api.state(),/Keychain unavailable/);});
test('all frontend assets are present and no Electron references in package',()=>{const p=JSON.parse(fs.readFileSync('package.json'));assert.equal(p.version,'0.2.1');assert.ok(!JSON.stringify(p).includes('electron'));const html=fs.readFileSync('app/index.html','utf8');for(const m of html.matchAll(/(?:src|href)="([^"#]+)"/g)){assert.ok(fs.existsSync('app/'+m[1]),m[1]);}});

test('Unicode mail body and subject cross the IPC bridge unchanged',async()=>{const message={subject:'سلام / שלום',body:'مرحبا بالعالم\nEnglish 123\nשלום עולם\nاردو'};const api=init(async(cmd,args)=>{assert.equal(cmd,'mail_request');assert.deepEqual(JSON.parse(JSON.stringify(args.data.message)),message);return {accepted:['a@example.com'],rejected:[]};});await api.send('account',message);});

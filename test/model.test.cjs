const test=require('node:test');const assert=require('node:assert/strict');const {normalize,sameMailbox,key,match,checkRef}=require('../app/model.cjs');
const input={email:'Me@gmail.com',label:'Personal',imapHost:'imap.gmail.com',imapPort:993,smtpHost:'smtp.gmail.com',smtpPort:587,smtpSecure:false};
test('account nickname and default username',()=>{const a=normalize(input);assert.equal(a.label,'Personal');assert.equal(a.username,'me@gmail.com');assert.equal(a.smtpSecure,false);});
test('editing preserves identity and recognises mailbox changes',()=>{const a=normalize(input);const b=normalize({...input,label:'Work'},a);assert.equal(a.id,b.id);assert.equal(b.label,'Work');assert(sameMailbox(a,b));assert(!sameMailbox(a,normalize({...input,username:'another'},a)));});
test('invalid server and port rejected',()=>{assert.throws(()=>normalize({...input,imapHost:'https://bad.com'}));assert.throws(()=>normalize({...input,smtpPort:99999}));});
test('Microsoft password accounts rejected with explicit reason',()=>assert.throws(()=>normalize({...input,email:'test@outlook.com'}),/OAuth/));
test('message key scopes UID to account folder and UID validity',()=>{const m={accountId:'a',folder:'INBOX',uidValidity:'1',uid:1};assert.notEqual(key(m),key({...m,folder:'Sent'}));assert.notEqual(key(m),key({...m,uidValidity:'2'}));assert.notEqual(key(m),key({...m,accountId:'b'}));assert.equal(checkRef(m),m);assert.throws(()=>checkRef({...m,uid:0}));});
test('cached search is case insensitive',()=>{assert(match({subject:'Hello WORLD'},'world'));assert(!match({subject:'Hello'},'world'));});

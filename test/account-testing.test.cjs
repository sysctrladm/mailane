'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const source=fs.readFileSync('app/accounts.js','utf8'),css=fs.readFileSync('app/style.css','utf8');
function fixture(unlocked=true){
 const classes=new Set(),attrs={},save={disabled:false,children:[],classList:{toggle:(k,v)=>v?classes.add(k):classes.delete(k)},replaceChildren(...v){this.children=v;},setAttribute(k,v){attrs[k]=v;},focus(){this.focused=true;}},cancel={},pw={type:'password',value:'test-only'},f={elements:[pw],isConnected:true},feedback={},progress={},err={},d={open:true,setAttribute(){},removeAttribute(){},close(){this.closed=true;this.open=false;}};
 let resolve,reject,calls=0;const response=new Promise((yes,no)=>{resolve=yes;reject=no;});
 const ctx=vm.createContext({save,cancel,pw,f,feedback,progress,err,d,sc:{checked:false},a:null,vaultState:{unlocked},accounts:[],prefs:{},senderFor:require('../app/multi-account.js').senderFor,api:{saveAccount:()=>{calls++;return response;}},FormData:class{constructor(){return [['password','test-only']];}},icon:name=>({icon:name}),node:(tag,cls,text)=>({tag,cls,text}),setInterval:()=>1,clearInterval:()=>{},toast:()=>{},switchAccount:async()=>{}});
 vm.runInContext(source.slice(source.indexOf('function accountTestProgress('),source.indexOf('function accountForm(')),ctx);
 vm.runInContext(source.slice(source.indexOf(' f.onsubmit=async e=>'),source.indexOf('\n}\n\nfunction customFolders')),ctx);
 return {save,cancel,classes,attrs,err,d,f,ctx,resolve,reject,calls:()=>calls,submit:()=>f.onsubmit({preventDefault(){}})};
}
test('account testing uses shared spinner, prevents duplicate submission and restores on success',async()=>{
 const t=fixture(),pending=t.submit();assert.equal(t.calls(),1);assert.equal(t.save.disabled,true);assert.equal(t.cancel.disabled,true);assert.ok(t.classes.has('is-testing'));assert.equal(t.attrs['aria-busy'],'true');assert.equal(t.save.children[0].icon,'spinner');assert.equal(t.save.children[1].text,'Testing…');
 await t.submit();assert.equal(t.calls(),1);t.resolve([{id:'test'}]);await pending;assert.equal(t.save.disabled,false);assert.equal(t.attrs['aria-busy'],'false');assert.equal(t.save.children.length,1);assert.equal(t.save.children[0].text,'Test and Save');assert.ok(t.d.closed);assert.ok(!t.classes.has('is-testing'));
});
test('account testing restores controls and displays errors on rejection or locked vault',async()=>{
 const t=fixture(),pending=t.submit();t.reject(new Error('Connection failed'));await pending;assert.equal(t.err.textContent,'Connection failed');assert.equal(t.save.disabled,false);assert.equal(t.cancel.disabled,false);assert.equal(t.attrs['aria-busy'],'false');assert.equal(t.save.children[0].text,'Test and Save');assert.ok(t.save.focused);assert.ok(!t.d.closed);
 const locked=fixture(false);await locked.submit();assert.equal(locked.calls(),0);assert.equal(locked.err.textContent,'Unlock Mailane first.');assert.equal(locked.save.children[0].text,'Test and Save');assert.equal(locked.attrs['aria-busy'],'false');
});
test('account testing button keeps its width and uses existing reduced-motion spinner behavior',()=>{
 assert.match(source,/save=node\('button','primary account-test-save','Test and Save'\)/);assert.match(css,/\.account-test-save\{width:132px;flex:none/);assert.match(css,/\.account-test-save svg\{width:15px;height:15px;flex:none\}/);assert.match(css,/@media\(prefers-reduced-motion:reduce\)\{\.loading-spinner\{animation:none\}/);
});
test('late account verification cannot restore accounts or close another dialog after lock',async()=>{
 const t=fixture(),pending=t.submit();t.ctx.vaultState.unlocked=false;t.f.isConnected=false;t.resolve([{id:'stale'}]);await pending;assert.equal(t.ctx.accounts.length,0);assert.ok(!t.d.closed);assert.equal(t.save.disabled,false);
});

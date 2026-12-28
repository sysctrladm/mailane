'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const helpers=require('../app/mail-list.js'),ui=fs.readFileSync('app/ui.js','utf8');
const m=uid=>({accountId:'a',folder:'INBOX',uidValidity:'7',uid});
function fixture(page){
 const calls=[],timers=[],errors=[],selected=m(100),container={scrollTop:800,scrollHeight:1000,clientHeight:200,children:[],getBoundingClientRect:()=>({top:0}),querySelector:()=>({})};
 const ctx=vm.createContext({...helpers,api:{page:async(...args)=>{calls.push(args);return page(...args);}},vaultState:{unlocked:true},lockingView:false,current:()=>({id:'a'}),isDemo:()=>false,allAccounts:()=>false,busy:false,bulkBusy:false,pendingActions:new Set(),historyScrollBlocked:false,historyFillTimer:null,historyFillBudget:12,document:{hidden:false,body:{classList:{contains:()=>false}},querySelector:()=>null},serverPage:null,query:'',view:'inbox',accountId:'a',folder:'INBOX',rows:[selected,m(1)],total:200,unreadOnly:false,folderStats:{uidValidity:'7',unread:0},loadId:0,readId:0,selected,$:()=>container,authoriseMailAccount:async()=>true,clearBulk(){throw Error('automatic history must preserve selection');},list(){},refreshVisible(){},toast:x=>errors.push(x),setTimeout:fn=>{timers.push(fn);return timers.length;}});
 vm.runInContext(ui.slice(ui.indexOf('function preserveHistoryScroll('),ui.indexOf('function messageListOptions(')),ctx);
 return {ctx,calls,timers,errors,selected,container};
}
test('scrolling the cached list starts at page zero and merges newer pages without losing selection',async()=>{
 const f=fixture(async(a,box,before)=>before?{rows:[m(99),m(98)],uidValidity:'7',nextCursor:0}:{rows:[m(100)],uidValidity:'7',nextCursor:100});
 await f.ctx.loadHistoryNearEnd();
 assert.equal(f.calls[0][2],0);assert.equal(f.ctx.selected,f.selected);assert.equal(f.ctx.rows.length,2);assert.equal(f.timers.length,1);
 // The first page contained only already cached mail; follow its cursor.
 await f.ctx.loadHistoryNearEnd();
 assert.equal(f.calls[1][2],100);assert.deepEqual(Array.from(f.ctx.rows,r=>r.uid),[100,99,98,1]);assert.equal(f.ctx.rows[0],f.selected);
 await f.ctx.loadHistoryNearEnd();assert.equal(f.calls.length,2);
});
test('empty mailbox, lock, search, and a busy request do not start automatic history',async()=>{
 const f=fixture(async()=>{throw Error('unexpected request');});
 f.ctx.total=0;f.ctx.rows=[];await f.ctx.loadHistoryNearEnd(true);
 f.ctx.total=200;f.ctx.query='search';await f.ctx.loadHistoryNearEnd(true);
 f.ctx.query='';f.ctx.vaultState.unlocked=false;await f.ctx.loadHistoryNearEnd(true);
 f.ctx.vaultState.unlocked=true;f.ctx.busy=true;await f.ctx.loadHistoryNearEnd(true);
 assert.equal(f.calls.length,0);
});
test('a failed automatic request stops until refreshed and keeps cached mail',async()=>{
 const f=fixture(async()=>{throw Error('network failure');});await f.ctx.loadHistoryNearEnd();
 assert.equal(f.ctx.rows.length,2);assert.equal(f.ctx.historyScrollBlocked,true);assert.equal(f.errors.length,1);
 await f.ctx.loadHistoryNearEnd();assert.equal(f.calls.length,1);
});
test('history controls contain no navigation buttons, but retain explicit server search',()=>{
 const controls=ui.slice(ui.indexOf('function pageControls('),ui.indexOf('function messageListOptions('));
 assert.doesNotMatch(controls,/Browse Mail History|Latest Messages|Older Messages|Search More Folders|Search All Folders/);
 assert.match(controls,/button\('Search Server'/);
 assert.match(ui,/addEventListener\('wheel'[\s\S]*?loadHistoryNearEnd\(true\)/);
});
test('an in-flight automatic history result cannot populate a different or locked mailbox',async()=>{
 let resolve;const f=fixture(()=>new Promise(r=>resolve=r));
 const pending=f.ctx.loadHistoryNearEnd();await new Promise(setImmediate);assert.equal(typeof resolve,"function");
 f.ctx.loadId++;f.ctx.accountId='other';f.ctx.rows=[];f.ctx.vaultState.unlocked=false;
 resolve({rows:[m(9)],uidValidity:'7',nextCursor:0});await pending;
 assert.equal(f.ctx.rows.length,0);assert.equal(f.ctx.serverPage,null);
});
test('nonadvancing cursor stops instead of repeatedly requesting the same page',async()=>{
 const f=fixture(async()=>({rows:[],uidValidity:'7',nextCursor:100}));
 f.ctx.serverPage={query:'',validity:'7',next:100};
 await f.ctx.loadHistoryNearEnd();assert.equal(f.ctx.historyScrollBlocked,true);assert.equal(f.calls.length,1);
});
test('underfilled and bounded history schedules the first page and stops when its budget is exhausted',async()=>{
 const f=fixture(async()=>({rows:[m(100)],uidValidity:'7',nextCursor:100}));
 f.container.scrollTop=0;f.container.scrollHeight=100;f.container.clientHeight=200;
 f.ctx.queueHistoryFill(f.container);assert.equal(f.timers.length,1);
 f.ctx.historyFillBudget=0;await f.ctx.loadHistoryNearEnd(true);assert.equal(f.calls.length,0);
});
test('unified pagination retains cached rows and advances each account independently',async()=>{
 const source=fs.readFileSync('app/unified-mail.js','utf8'),{orderedMail}=require('../app/multi-account.js');
 const a=m(100),b={...m(100),accountId:'b'},calls=[];
 const ctx=vm.createContext({...helpers,orderedMail,allAccounts:()=>true,api:{page:async(id,f,before)=>{calls.push([id,f,before]);return {rows:[{...m(before?98:99),accountId:id}],uidValidity:'7',nextCursor:before?0:id==='a'?99:0};}},busy:false,bulkBusy:false,view:'inbox',query:'',unreadOnly:false,loadId:0,accounts:[{id:'a'},{id:'b'}],serverPage:null,rows:[a,b],allCaches:new Map(),allReadErrors:new Map(),selected:a,unifiedCurrent:()=>true,forAccounts:async(items,fn)=>{for(const item of items)await fn(item);},resolveAllFolder:async id=>id==='a'?'INBOX':'Inbox.B',preserveHistoryScroll:fn=>fn(),refreshVisible(){},reader(){},list(){},updateFolderCount(){},updateAllFooter(){},toast(){},clearBulk(){throw Error('selection should survive automatic history');}});
 vm.runInContext(source.slice(source.indexOf('async function browseAllAccounts('),source.indexOf('async function groupedBulkAction(')),ctx);
 await ctx.browseAllAccounts(false,false,true);
 assert.equal(ctx.rows.length,4);assert.equal(ctx.selected,a);assert.equal(ctx.serverPage.next,1);
 await ctx.browseAllAccounts(true,false,true);
 assert.deepEqual(calls,[['a','INBOX',0],['b','Inbox.B',0],['a','INBOX',99]]);
 assert.equal(ctx.rows.length,5);assert.equal(ctx.serverPage.next,0);
});

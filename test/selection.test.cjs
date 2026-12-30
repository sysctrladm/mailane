const {test}=require('node:test'),assert=require('node:assert/strict');
const {selectionChange}=require('../app/selection');
const {shortcutMatch,shortcutValid}=require('../app/shortcuts');
test('command-style selection toggles and removes stale IDs',()=>{assert.deepEqual(selectionChange(['a','b','c'],['a','stale'],'a','b',false),['a','b']);assert.deepEqual(selectionChange(['a','b','c'],['a','b'],'a','b',false),['a']);});
test('shift selection works in both directions and stays within displayed rows',()=>{assert.deepEqual(selectionChange(['a','b','c','d'],[],'d','b',true),['b','c','d']);assert.deepEqual(selectionChange(['a','b','c'],[],'missing','c',true),['c']);});
test('delete and forward delete default to trash only in mail context',()=>{for(const code of ['Backspace','Delete']){assert.equal(shortcutMatch({code},{},'mail')[1],'trash');assert.equal(shortcutMatch({code},{},'composer'),undefined);assert.equal(shortcutMatch({code},{shortcuts:{trash:'Meta+Backspace'}},'mail'),undefined);}assert.ok(shortcutValid('Delete','trash'));assert.ok(!shortcutValid('Delete','compose'));assert.equal(shortcutMatch({code:'KeyA',metaKey:true},{},'mail')[1],'selectAll');});

test('bulk actions continue after individual failures and report unsuccessful items',async()=>{const {applySelected}=require('../app/selection');const attempted=[];const r=await applySelected(['a','b','c'],async item=>{attempted.push(item);if(item==='b')throw Error('server unavailable');});assert.deepEqual(attempted,['a','b','c']);assert.deepEqual(r,{success:2,failed:['b']});});

test('after removal open next visible row, or previous at end',()=>{const {nextAfterRemoval}=require('../app/selection');const before=['a','b','c','d','e'];assert.equal(nextAfterRemoval(before,['a','c','d','e'],['b']),'c');assert.equal(nextAfterRemoval(before,['a','b','c','d'],['e']),'d');assert.equal(nextAfterRemoval(before,['a','d','e'],['b','c']),'d');assert.equal(nextAfterRemoval(before,[],before),null);assert.equal(nextAfterRemoval(before,['a','new'],['b','c','d','e']),'a');assert.equal(nextAfterRemoval(before,['new'],['a']),null);});

 test('action feedback distinguishes trash, deletion, archive, flags and partial failures',()=>{const {mailActionFeedback:f}=require('../app/selection');for(const [action,label] of Object.entries({trash:'Moved to Trash',permanentDelete:'Permanently Deleted',archive:'Archived',read:'Marked as Read',unread:'Marked as Unread',move:'Moved',junk:'Moved to Junk',star:'Added to Todo',unstar:'Removed from Todo'})){assert.equal(f(action,1),'1 Email '+label);assert.equal(f(action,5),'5 Emails '+label);}assert.equal(f('trash',2,1),'2 Emails Moved to Trash · 1 Email Failed; Refresh Before Retrying');assert.equal(f('trash',0,2),'2 Emails Failed; Refresh Before Retrying');assert.match(f('archive',1,0,false),/^1 Email Archived · Local cache could not be saved/);});

const {selectionStatus}=require('../app/selection');
test('bulk menu changes to Deselect All only when every loaded matching message is selected',()=>{
 const loaded=['a','b','c'];assert.equal(selectionStatus(loaded,[]).label,'Select All Loaded');
 assert.equal(selectionStatus(loaded,['a','b','stale']).label,'Select All Loaded');
 const full=selectionStatus(loaded,new Set(loaded),784);assert.equal(full.label,'Deselect All');assert.equal(full.counter,'3 of 784 Selected');assert.match(full.scope,/3 loaded matching emails/);
 assert.equal(selectionStatus([...loaded,'d'],loaded,784).label,'Select All Loaded');
});
test('bulk selection counts use the filtered loaded scope when total is unknown',()=>{
 assert.equal(selectionStatus([],['stale']).all,false);
 assert.equal(selectionStatus(['a','a','b'],['a','a','stale']).counter,'1 of 2 Selected');
 assert.equal(selectionStatus(['a','b'],['a','b'],1).counter,'2 of 2 Selected');
 assert.equal(selectionStatus(['a','b'],['a','b'],null).counter,'2 of 2 Selected');
});

const {rowSelectionChange}=require('../app/selection');
test('native row ranges retain their anchor and shrink when reversing direction',()=>{
 const items=['a','b','c','d','e'];let state=rowSelectionChange(items,['b'],'b','e',true);
 assert.deepEqual(state,{keys:['b','c','d','e'],anchor:'b'});
 state=rowSelectionChange(items,state.keys,state.anchor,'c',true);assert.deepEqual(state,{keys:['b','c'],anchor:'b'});
 state=rowSelectionChange(items,state.keys,state.anchor,'a',true);assert.deepEqual(state,{keys:['a','b'],anchor:'b'});
});
test('Cmd toggles individual rows; hidden selections survive explicit toggles but not a new visible range',()=>{
 const items=['a','b','c'];let state=rowSelectionChange(items,['a','hidden'],'a','c',false);
 assert.deepEqual(state,{keys:['a','hidden','c'],anchor:'c'});
 state=rowSelectionChange(items,state.keys,state.anchor,'a',false);assert.deepEqual(state,{keys:['hidden','c'],anchor:'a'});
 assert.deepEqual(rowSelectionChange(items,state.keys,state.anchor,'b',true),{keys:['a','b'],anchor:'a'});
 assert.deepEqual(rowSelectionChange(items,[],null,'b',true),{keys:['b'],anchor:'b'});
});
test('row gesture seeds the current message without loading or marking other messages read',()=>{
 const fs=require('node:fs'),vm=require('node:vm'),ui=fs.readFileSync('app/ui.js','utf8');
 const messages=['a','b','c','d'].map(key=>({key,unread:true})),focus=[];
 const ctx=vm.createContext({rowSelectionChange,bulkKeys:new Set(),selectionAnchor:'a',bulkBusy:false,selected:messages[0],conversation:{},readId:0,id:m=>m.key,listThreadRows:()=>messages.map(m=>({m})),drawSelection(){},focusMessageRow:k=>focus.push(k),messages});
 vm.runInContext(ui.slice(ui.indexOf('function chooseBulk('),ui.indexOf('function selectAllMessages(')),ctx);
 vm.runInContext('chooseBulk(messages[2],true)',ctx);assert.deepEqual([...ctx.bulkKeys],['a','b','c']);assert.equal(ctx.selected,null);assert.equal(ctx.conversation,null);assert.equal(ctx.readId,1);
 vm.runInContext('chooseBulk(messages[1],true)',ctx);assert.deepEqual([...ctx.bulkKeys],['a','b']);assert.equal(ctx.selectionAnchor,'a');assert.deepEqual(focus,['c','b']);assert.ok(messages.every(m=>m.unread));
});

test('opening a row removed by auto-read returns keyboard focus to the list',()=>{
 const fs=require('node:fs'),vm=require('node:vm'),ui=fs.readFileSync('app/ui.js','utf8');
 const {adjacentMessageKey}=require('../app/mail-list');
 const messages=['a','b','c'].map(key=>({key,unread:true}));let historyLoads=0,active='divider';const focusOptions=[];const container={children:[],focus(options){active=this;focusOptions.push(options.preventScroll);},contains(target){return target===this;}};
 const ctx=vm.createContext({$:()=>container,document:{body:{},documentElement:{dataset:{}},querySelector:()=>null,get activeElement(){return active;}},window:{getSelection:()=>({isCollapsed:true})},view:'inbox',bulkBusy:false,bulkKeys:new Set(),selected:null,selectionAnchor:null,navigationHistory:null,historyFillBudget:12,loadHistoryNearEnd:()=>{historyLoads++;},rows:messages,id:m=>m.key,listThreadRows:()=>messages.filter(m=>m.unread).map(m=>({m})),adjacentMessageKey,openMessage(m){ctx.selected=m;ctx.navigationHistory={key:m.key,order:messages.filter(x=>x.unread).map(x=>x.key)};m.unread=false;}});
 vm.runInContext(ui.slice(ui.indexOf('function focusMessageRow('),ui.indexOf('// Choose from the pre-action filtered order')),ctx);
 ctx.openFromList(messages[0]);assert.equal(active,container);assert.equal(ctx.selected.key,'a');
 for(const key of ['b','c','c']){assert.equal(ctx.navigateMessages({key:'ArrowDown',target:active}),true);assert.equal(ctx.selected.key,key);assert.equal(active,container);}
 assert.deepEqual(focusOptions,[true,true,true]);assert.equal(historyLoads,1);
});

test('WebKit rejecting message button focus falls back to the list, and stale outside text selection does not block navigation',()=>{
 const fs=require('node:fs'),vm=require('node:vm'),ui=fs.readFileSync('app/ui.js','utf8');
 const {adjacentMessageKey}=require('../app/mail-list');
 const messages=['a','b'].map(key=>({key})),filter={closest:()=>null},outsideText={},insideText={},focusCalls=[];
 const doc={body:{},documentElement:{dataset:{}},activeElement:filter,querySelector:()=>null};
 const selection={isCollapsed:false,anchorNode:outsideText,focusNode:outsideText};
 const target={getClientRects:()=>[{}],focus(){focusCalls.push('button');},closest:()=>null};
 const row={dataset:{key:'a'},querySelector:()=>target,scrollIntoView(){}};
 const container={children:[row],closest:()=>null,focus(){focusCalls.push('list');doc.activeElement=this;},contains(el){return el===this||el===target||el===insideText;}};
 const ctx=vm.createContext({$:()=>container,document:doc,window:{getSelection:()=>selection},view:'inbox',bulkBusy:false,bulkKeys:new Set(),selected:null,selectionAnchor:null,navigationHistory:null,historyFillBudget:12,loadHistoryNearEnd(){},rows:messages,id:m=>m.key,listThreadRows:()=>messages.map(m=>({m})),adjacentMessageKey,openMessage(m){ctx.selected=m;}});
 vm.runInContext(ui.slice(ui.indexOf('function focusMessageRow('),ui.indexOf('// Choose from the pre-action filtered order')),ctx);
 ctx.openFromList(messages[0]);assert.equal(doc.activeElement,container);assert.deepEqual(focusCalls,['button','list']);
 assert.equal(ctx.navigateMessages({key:'ArrowDown',target:doc.activeElement}),true);assert.equal(ctx.selected.key,'b');
 // Do not steal keys from a selection actually being made inside the list.
 selection.anchorNode=insideText;selection.focusNode=insideText;
 assert.equal(ctx.navigateMessages({key:'ArrowUp',target:container}),false);
 assert.equal(ctx.navigateMessages({key:'ArrowUp',target:filter}),false);
 // If the button accepts focus, don't steal it back.
 target.focus=()=>{doc.activeElement=target;};ctx.focusMessageRow('a');assert.equal(doc.activeElement,target);
});

test('deferred message focus retries once after rendering and cannot steal focus or cross a lock or navigation',()=>{
 const fs=require('node:fs'),vm=require('node:vm'),ui=fs.readFileSync('app/ui.js','utf8');
 const make=()=>{
  const selected={key:'a'},previous={},other={},queue=[],doc={activeElement:previous,hidden:false,querySelector:()=>null};
  let ready=false,attempts=0;
  const target={getClientRects:()=>[{}],focus(){attempts++;if(ready)doc.activeElement=target;}};
  const row={dataset:{key:'a'},querySelector:()=>target,scrollIntoView(){}};
  const container={children:[row],focus(){if(ready)doc.activeElement=container;}};
  const ctx=vm.createContext({$:()=>container,document:doc,selected,bulkKeys:new Set(),id:m=>m.key,readId:1,loadId:2,vaultState:{unlocked:true},lockingView:false,requestAnimationFrame:fn=>queue.push(fn)});
  vm.runInContext(ui.slice(ui.indexOf('function focusMessageRow('),ui.indexOf('function openFromList(')),ctx);
  ctx.focusMessageRow('a');assert.equal(queue.length,1);
  return {ctx,doc,target,other,queue,ready:()=>ready=true,attempts:()=>attempts,flush:()=>queue.shift()()};
 };
 const success=make();success.ready();success.flush();assert.equal(success.doc.activeElement,success.target);assert.equal(success.attempts(),2);
 const blocked=make();blocked.flush();assert.equal(blocked.attempts(),2);assert.equal(blocked.queue.length,0);
 for(const cancel of [f=>f.doc.activeElement=f.other,f=>f.ctx.readId++,f=>f.ctx.loadId++,f=>f.ctx.vaultState.unlocked=false,f=>f.doc.querySelector=()=>({open:true})]){
  const f=make();f.ready();cancel(f);f.flush();assert.notEqual(f.doc.activeElement,f.target);assert.equal(f.attempts(),1);
 }
});

test('native smoke readiness waits for closed modal hit-testing and asserts actual focus without assigning it',async()=>{
 const fs=require('node:fs'),vm=require('node:vm'),source=fs.readFileSync('app/smoke.js','utf8');
 const row={getBoundingClientRect:()=>({left:0,top:0,width:100,height:20}),contains:x=>x===row,scrollIntoView(){}},box={tabIndex:-1};
 let waits=0,open=true,hit=null,focused=false;
 const document={activeElement:{},hidden:false,hasFocus:()=>true,body:{className:''},querySelector:s=>s==='dialog[open]'?(open?{}:null):row,querySelectorAll:()=>[],elementFromPoint:()=>hit};
 const ctx=vm.createContext({document,$:()=>box,getComputedStyle:()=>({visibility:'visible'}),assert:(ok,msg)=>assert.ok(ok,msg),wait:async()=>{waits++;if(waits===3){open=false;hit=row;}if(waits===5)focused=true;}});
 vm.runInContext(source.slice(source.indexOf(' const focusDetails='),source.indexOf(' const formatControl='))+'\nthis.ready=waitForMailboxInput;this.checkFocus=waitForMessageFocus;',ctx);
 await ctx.ready();assert.equal(waits,3);await ctx.checkFocus(()=>focused,'Focus failed');assert.equal(waits,5);
 // A permanently blocked target is not silently accepted.
 open=true;hit=null;await assert.rejects(ctx.ready(),/Mailbox was not ready for input/);
});

'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const helpers=require('../app/mail-list.js'),{orderedMail}=require('../app/multi-account.js');
const ui=fs.readFileSync('app/ui.js','utf8');
const m=(uid,accountId='a',uidValidity='7',extra={})=>({accountId,folder:'INBOX',uidValidity,uid,date:new Date(uid*1000).toISOString(),unread:true,...extra});
const key=m=>JSON.stringify([m.accountId,m.folder,m.uidValidity,m.uid]);
const cache=(rows,validity='7')=>({rows,uidValidity:validity,total:210,unread:4,syncedAt:100});
const deferred=()=>{let resolve;const promise=new Promise(r=>resolve=r);return {promise,resolve};};
function fixture(unified=false){
 const older=m(1,'a','7',{body:'open mail'}),recent=m(10),fresh=m(11),timers=new Map(),calls=[],container={scrollTop:80},pane={scrollTop:50,querySelector:()=>null};
 const ctx=vm.createContext({...helpers,orderedMail,id:key,accountId:unified?'@all':'a',folder:'INBOX',view:'inbox',accounts:[{id:'a'},{id:'b'}],vaultState:{unlocked:true},lockingView:false,accountSwitchRevision:0,mailRefreshRevision:0,loadId:1,readId:2,busy:false,bulkBusy:false,pendingActions:new Set(),allRefreshTimer:null,allCaches:new Map([['a',{...cache([recent]),folder:'INBOX'}]]),allReadErrors:new Map(),rows:[recent,older],selected:older,bulkKeys:new Set([key(older)]),expandedThreads:new Set(['thread']),conversation:null,folderStats:cache([recent]),total:209,serverPage:unified?{query:'',accounts:{a:{validity:'7',next:1}},next:1}:{query:'',validity:'7',next:1},historyScrollBlocked:false,historyFillBudget:12,syncDetails:null,syncStates:{},syncErrors:{},allAccounts:()=>unified,includesAccount:a=>['a','b'].includes(a),refreshSummaries:async()=>{},rail(){},updateAccountCounts(){},updateSyncStatus(){},updateAllFooter(){},$:name=>name==='messages'?container:pane,
 api:{cache:async()=>cache([fresh,{...recent,unread:false}])},getAllPart:async a=>({...cache(a==='a'?[fresh,recent]:[m(11,'b')]),folder:'INBOX'}),forAccounts:async(items,fn)=>{for(const a of items)await fn(a);},aggregateCaches:()=>({rows:orderedMail([...ctx.allCaches.values()].flatMap(c=>c.rows)),total:420,unread:8}),
 setTimeout:fn=>{const t=Symbol();timers.set(t,fn);return t;},clearTimeout:t=>timers.delete(t),refreshVisible:()=>calls.push('paint'),reader:()=>calls.push('reader'),preserveHistoryScroll:fn=>{calls.push('anchor');fn();},readerContentChanged:(a,b)=>a.body!==b.body||a.unread!==b.unread});
 vm.runInContext(ui.slice(ui.indexOf('function updateCache('),ui.indexOf('function closeSyncDetails(')),ctx);
 vm.runInContext(ui.slice(ui.indexOf('function scheduleMailboxCacheRefresh('),ui.indexOf('async function notificationOpen(')),ctx);
 const flush=async()=>{const [t,fn]=timers.entries().next().value;timers.delete(t);await fn();};
 const event=(accountId='a',folder='INBOX')=>ctx.syncEvent({accountId,folder});
 return {ctx,older,recent,fresh,timers,calls,container,flush,event};
}
test('new mail enters the paged individual list, retaining history, selected body, scroll anchor and expanded threads',async()=>{
 const f=fixture();await f.event();await f.flush();
 assert.deepEqual(Array.from(f.ctx.rows,x=>x.uid),[11,10,1]);assert.equal(f.ctx.rows[1].unread,false);
 assert.equal(f.ctx.selected.body,'open mail');assert.equal(f.ctx.readId,2);assert.equal(f.ctx.serverPage.next,1);assert.equal(f.ctx.total,210);assert.equal(f.ctx.folderStats.unread,4);assert.ok(f.ctx.expandedThreads.has('thread'));assert.ok(f.ctx.bulkKeys.has(key(f.older)));assert.ok(f.calls.includes('anchor'));
 await f.event();await f.flush();assert.equal(f.ctx.rows.length,3);
});
test('at the top the new mail is visible without scrolling away; ordinary cache mode still refreshes',async()=>{
 const f=fixture();f.container.scrollTop=0;f.ctx.serverPage=null;f.ctx.selected=f.recent;f.ctx.bulkKeys.clear();await f.event();await f.flush();
 assert.deepEqual(Array.from(f.ctx.rows,x=>x.uid),[11,10]);assert.equal(f.ctx.selected.uid,10);assert.equal(f.container.scrollTop,0);assert.ok(!f.calls.includes('anchor'));
});
test('All Accounts retains history and never deduplicates across account identities',async()=>{
 const f=fixture(true);await f.event('b');await f.flush();
 assert.equal(f.ctx.rows.length,4);assert.equal(f.ctx.rows.filter(x=>x.uid===11).length,2);assert.equal(f.ctx.selected.uid,1);assert.equal(f.ctx.serverPage.accounts.a.next,1);
});
test('background sync waits for paging and actions and rejects stale in-flight results',async()=>{
 const f=fixture();f.ctx.busy=true;await f.event();await f.flush();assert.equal(f.calls.length,0);
 f.ctx.busy=false;f.ctx.loadId++;f.ctx.pendingActions.add('action');await f.flush();assert.equal(f.calls.length,0);
 f.ctx.pendingActions.clear();await f.flush();assert.equal(f.ctx.rows[0].uid,11);
 const slow=deferred();f.ctx.api.cache=()=>slow.promise;await f.event();const inflight=f.flush();f.ctx.loadId++;f.ctx.vaultState.unlocked=false;f.ctx.rows=[];slow.resolve(cache([m(12)]));await inflight;assert.equal(f.ctx.rows.length,0);
});
test('coalesces updates and discards a superseded response while preserving active server search',async()=>{
 const f=fixture();f.ctx.serverPage.query='subject search';const slow=deferred();f.ctx.api.cache=()=>slow.promise;
 await f.event();const inflight=f.flush();f.ctx.api.cache=async()=>cache([m(12),{...f.recent,unread:false}]);await f.event();await f.flush();slow.resolve(cache([m(99),f.recent]));await inflight;
 assert.deepEqual(Array.from(f.ctx.rows,x=>x.uid),[10,1]);assert.equal(f.ctx.rows[0].unread,false);
});
test('changed UIDVALIDITY discards stale history and invalidates its pagination cursor',async()=>{
 const f=fixture();f.ctx.api.cache=async()=>cache([m(1,'a','8')],'8');await f.event();await f.flush();
 assert.equal(f.ctx.serverPage,null);assert.equal(f.ctx.rows.length,1);assert.equal(f.ctx.rows[0].uidValidity,'8');assert.equal(f.ctx.selected,null);
});
test('unrelated folder event only updates counts and status',async()=>{const f=fixture();await f.event('a','Sent');assert.equal(f.timers.size,0);assert.equal(f.ctx.rows.length,2);});
test('fresh headers and flags replace old ones but fetched bodies survive absent cache fields',()=>{
 const old=m(1,'a','7',{body:'existing',unread:true});const result=helpers.mergeSyncedMail([old],[m(1,'a','7',{unread:false}),m(2)]);
 assert.equal(result[0].body,'existing');assert.equal(result[0].unread,false);assert.equal(result.length,2);
});
test('a summary request cannot delay display of newly synced mail',async()=>{
 const f=fixture();const slow=deferred();f.ctx.refreshSummaries=()=>slow.promise;
 const event=f.event();await f.flush();assert.equal(f.ctx.rows[0].uid,11);
 slow.resolve();await event;
});
test('paging started during cache retrieval retries using the new foreground snapshot',async()=>{
 const f=fixture();const slow=deferred();f.ctx.api.cache=()=>slow.promise;
 await f.event();const inflight=f.flush();f.ctx.loadId++;f.ctx.rows.push(m(2));f.ctx.busy=true;
 slow.resolve(cache([m(99)]));await inflight;assert.equal(f.ctx.rows.some(x=>x.uid===99),false);
 f.ctx.api.cache=async()=>cache([f.fresh,f.recent]);f.ctx.busy=false;await f.flush();
 assert.deepEqual(Array.from(f.ctx.rows,x=>x.uid),[11,10,2,1]);
});
test('new unread reply updates the collapsed conversation without changing its expansion state',async()=>{
 const f=fixture();const {conversationRows}=require('../app/conversations.js');
 const parent={...f.recent,messageId:'<root@example.test>',unread:false};
 const reply={...f.fresh,messageId:'<reply@example.test>',inReplyTo:'<root@example.test>'};
 f.ctx.rows=[parent,f.older];f.ctx.api.cache=async()=>cache([reply,parent]);await f.event();await f.flush();
 const group=conversationRows(f.ctx.rows,true,new Set()).find(x=>x.count===2);
 assert.equal(group.unread,true);assert.equal(group.closed,true);assert.equal(group.count,2);
});

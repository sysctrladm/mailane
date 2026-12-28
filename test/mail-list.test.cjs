const {test}=require('node:test');
const assert=require('node:assert/strict');
const {mergeMessagePage,reconcileMessageRows}=require('../app/mail-list.js');
const m=(uid,folder='INBOX',uidValidity='1',accountId='a')=>({uid,folder,uidValidity,accountId});
test('history pages deduplicate by complete IMAP identity and preserve existing object',()=>{const first={...m(2),body:'cached'}, next=m(1);const result=mergeMessagePage([first],[m(2),next,m(2,'Sent'),m(2,'INBOX','2'),m(2,'INBOX','1','b')]);assert.equal(result.length,5);assert.equal(result[0],first);assert.equal(result[1],next);});
test('row reconciliation retains existing nodes and removes only obsolete rows',()=>{let removals=0,moves=0;const c={children:[],get firstElementChild(){return this.children[0]||null;},insertBefore(n,b){const i=this.children.indexOf(n);if(i>=0)this.children.splice(i,1);const j=this.children.indexOf(b);this.children.splice(j<0?this.children.length:j,0,n);moves++;}};const make=()=>({get nextElementSibling(){return c.children[c.children.indexOf(this)+1]||null;},remove(){c.children.splice(c.children.indexOf(this),1);removals++;}});const a=make(),b=make(),d=make();c.children=[a,b,d];reconcileMessageRows(c,[a,b]);assert.deepEqual(c.children,[a,b]);assert.equal(removals,1);assert.equal(moves,0);reconcileMessageRows(c,[b,a,d]);assert.deepEqual(c.children,[b,a,d]);assert.equal(moves,2);});
test('cross-folder starred rows sort by date without merging folder identities',()=>{const {sortStarredRows}=require('../app/mail-list.js');const older={...m(1,'Inbox'),date:'2024-01-01'},newer={...m(1,'Sent'),date:'2025-01-01'};const rows=[older,newer];assert.deepEqual(sortStarredRows(rows),[newer,older]);assert.deepEqual(rows,[older,newer]);});
test('automatic history loading requires active pagination, scroll proximity and no pending request',()=>{const {shouldLoadHistory}=require('../app/mail-list.js');const atEnd={scrollTop:800,scrollHeight:1000,clientHeight:200},state={next:10,busy:false,blocked:false};assert.equal(shouldLoadHistory(atEnd,state),true);for(const extra of [{next:0},{busy:true},{blocked:true}])assert.equal(shouldLoadHistory(atEnd,{...state,...extra}),false);assert.equal(shouldLoadHistory({...atEnd,scrollTop:100},state),false);assert.equal(shouldLoadHistory({scrollTop:0,scrollHeight:200,clientHeight:200},state),false);});

const {adjacentMessageKey,stackedListHeight}=require('../app/mail-list.js');
test('keyboard navigation follows displayed row order and stops at both ends',()=>{
 const visible=['a','c','b'];
 assert.equal(adjacentMessageKey(visible,'a',[],1),'c');
 assert.equal(adjacentMessageKey(visible,'b',[],-1),'c');
 assert.equal(adjacentMessageKey(visible,'a',[],-1),null);
 assert.equal(adjacentMessageKey(visible,'b',[],1),null);
 assert.equal(adjacentMessageKey(visible,null,[],1),'a');
 assert.equal(adjacentMessageKey([],null,[],1),null);
});
test('navigation survives auto-read removal without jumping to hidden rows',()=>{
 const previous=['a','b','c','d','e'],visible=['a','d','e'];
 assert.equal(adjacentMessageKey(visible,'b',previous,1),'d');
 assert.equal(adjacentMessageKey(visible,'c',previous,-1),'a');
 assert.equal(adjacentMessageKey(visible,'missing',previous,1),null);
 assert.equal(adjacentMessageKey(['a'],'b',previous,1),null);
});
test('bottom layout clamps preferred height while preserving room for both panels',()=>{
 for(const height of [0,100,480,740,1200]){
  const base=stackedListHeight(height,null);
  assert.ok(base.list>=Math.round(base.minList)&&base.list<=Math.round(base.maxList));
  assert.equal(stackedListHeight(height,99999).list,Math.round(base.maxList));
  assert.equal(stackedListHeight(height,-99999).list,Math.round(base.minList));
 }
 assert.equal(stackedListHeight(740,null).list,311);
});
test('starred ordering preserves tie-breakers and parses each timestamp only once',()=>{
 const {sortStarredRows}=require('../app/mail-list.js');const rows=[{...m(1,'Z'),date:'invalid'},{...m(1,'A'),date:'invalid'},{...m(2,'A'),date:'invalid'},{...m(3),date:'2025-01-01'}];
 const original=Date.parse;let count=0;Date.parse=(...args)=>{count++;return original(...args);};try{assert.deepEqual(sortStarredRows(rows),[rows[3],rows[2],rows[1],rows[0]]);assert.equal(count,rows.length);}finally{Date.parse=original;}
});

test('automatic history uses server cursors, not sparse cached UIDs, and skips truly empty folders',()=>{
 const {historyPageCursor}=require('../app/mail-list.js'),base={serverPage:null,query:'',view:'inbox',total:200,rows:[m(200),m(1)],unreadOnly:false,unread:0};
 assert.equal(historyPageCursor(base),0);
 assert.equal(historyPageCursor({...base,total:2}),null);
 assert.equal(historyPageCursor({...base,total:0,rows:[]}),null);
 assert.equal(historyPageCursor({...base,view:'drafts'}),null);
 assert.equal(historyPageCursor({...base,query:'needle'}),null);
 assert.equal(historyPageCursor({...base,serverPage:{query:'',next:91}}),91);
 assert.equal(historyPageCursor({...base,serverPage:{query:'',next:0}}),null);
 assert.equal(historyPageCursor({...base,query:'needle',serverPage:{query:'needle',next:11}}),11);
 assert.equal(historyPageCursor({...base,query:'changed',serverPage:{query:'needle',next:11}}),null);
 assert.equal(historyPageCursor({...base,unreadOnly:true,unread:0}),null);
 assert.equal(historyPageCursor({...base,unreadOnly:true,unread:3}),0);
 assert.equal(historyPageCursor({...base,view:'starred'}),null);
 assert.equal(historyPageCursor({...base,view:'starred',serverPage:{query:'',next:4}}),4);
});
test('underfilled lists can continue history automatically; a zero-sized list cannot',()=>{
 const {shouldLoadHistory}=require('../app/mail-list.js'),state={next:true,busy:false,blocked:false,allowUnderfill:true};
 assert.equal(shouldLoadHistory({scrollTop:0,scrollHeight:100,clientHeight:200},state),true);
 assert.equal(shouldLoadHistory({scrollTop:0,scrollHeight:0,clientHeight:0},state),false);
});
test('Todo cursor must advance or finish and cannot just rotate identical folders',()=>{
 const {historyCursorsAdvanced}=require('../app/mail-list.js'),old=[{folder:'A',before:0},{folder:'B',before:20}];
 assert.equal(historyCursorsAdvanced(old,[old[1],old[0]]),false);
 assert.equal(historyCursorsAdvanced(old,[old[1],{folder:'A',before:100}]),true);
 assert.equal(historyCursorsAdvanced(old,[old[0],{folder:'B',before:21}]),false);
 assert.equal(historyCursorsAdvanced(old,[old[1]]),true);
 assert.equal(historyCursorsAdvanced(old,[]),true);
});

'use strict';
const {test}=require('node:test');const assert=require('node:assert/strict');
const {headerIds,conversationIds,groupMessages,relatedMessages,conversationRows,threadKey,splitPlainQuotes}=require('../app/conversations.js');
const msg=(uid,props={})=>({accountId:'a',folder:'INBOX',uidValidity:'1',uid,subject:'Backup report',date:`2026-12-${String(uid).padStart(2,'0')}T00:00:00Z`,...props});
test('exact Message-ID chains connect across folders, even with missing ancestor',()=>{const a=msg(1,{messageId:'<a@example.test>'}),b=msg(2,{messageId:'<b@example.test>',inReplyTo:'<a@example.test>',folder:'Sent'}),c=msg(3,{messageId:'<c@example.test>',references:'<a@example.test>\r\n <b@example.test>'}),d=msg(4,{references:'<a@example.test>',accountId:'other'});assert.deepEqual(relatedMessages(c,[a,b,d]).map(m=>m.uid),[3,2,1]);assert.equal(groupMessages([b,c]).length,1);assert.equal(groupMessages([a,b,c,d]).length,2);});
test('same subject never merges unrelated reports or drafts',()=>{const a=msg(1,{messageId:'<report1@example.test>'}),b=msg(2,{messageId:'<report2@example.test>'}),c=msg(3,{draftId:'draft',messageId:a.messageId});assert.equal(groupMessages([a,b,c]).length,3);});
test('missing or malformed message ID does not link unrelated mail',()=>{assert.deepEqual(headerIds('abc <> <bad> <a@x> <a@x> <b@y>'),['<a@x>','<b@y>']);assert.deepEqual(conversationIds(msg(1,{messageId:'<a@x> <b@x>',inReplyTo:'<c@x>'})),['<a@x>','<c@x>']);assert.equal(groupMessages([msg(1),msg(2)]).length,2);});
test('folder copies remain distinct and repeated identical IMAP identity deduplicates',()=>{const a=msg(1,{messageId:'<a@x>'}),b={...a,folder:'Sent'};assert.equal(relatedMessages(a,[a,b,a]).length,2);});
test('threads start collapsed; selection can still address every matching row',()=>{const a=msg(3,{messageId:'<a@x>'}),b=msg(2,{inReplyTo:'<a@x>'}),c=msg(1);const list=[a,c,b],expanded=new Set();assert.deepEqual(conversationRows(list,true,expanded).map(x=>x.m.uid),[3,1]);assert.deepEqual(conversationRows(list,true,expanded,true).map(x=>x.m.uid),[3,2,1]);expanded.add(threadKey([a,b]));assert.deepEqual(conversationRows(list,true,expanded).map(x=>x.m.uid),[3,2,1]);assert.deepEqual(conversationRows(list,false,expanded).map(x=>x.m.uid),[3,1,2]);});
test('new reply does not change the root key or expanded state',()=>{const a=msg(1,{messageId:'<a@x>'}),b=msg(2,{messageId:'<b@x>',references:'<a@x>'}),c=msg(3,{messageId:'<c@x>',references:'<a@x> <b@x>'});const key=threadKey([b,a]);assert.equal(threadKey([c,b,a]),key);assert.equal(conversationRows([c,b,a],true,new Set([key])).length,3);});
test('filtering hides nonmatching messages but retains loaded conversation counts',()=>{const a=msg(1,{messageId:'<a@x>'}),b=msg(2,{inReplyTo:'<a@x>',unread:true}),c=msg(3,{inReplyTo:'<a@x>',unread:true});const list=[c,b,a],key=threadKey(list);const filtered=conversationRows(list,true,new Set([key]),false,[c,b]);assert.equal(filtered.length,2);assert.equal(filtered[0].count,3);assert.equal(filtered[0].visibleCount,2);assert.equal(filtered[0].key,key);});
test('mixed-language plain quote folding preserves every line',()=>{const raw='سلام\n> Earlier reply\nThanks\n-------- Original Message --------\nSubject: Hello\nمتن اصلی';const parts=splitPlainQuotes(raw);assert.deepEqual(parts.map(x=>x.quoted),[false,true,false,true]);assert.equal(parts.map(x=>x.text).join('\n'),raw);});
test('hierarchical replies follow their actual parents, not date or subject alone',()=>{
 const root=msg(1,{messageId:'<root@x>'}),left=msg(2,{messageId:'<left@x>',inReplyTo:'<root@x>'}),right=msg(3,{messageId:'<right@x>',inReplyTo:'<root@x>'}),nested=msg(4,{messageId:'<nested@x>',references:'<root@x> <left@x>',inReplyTo:'<left@x>'});
 const all=[nested,right,left,root],key=threadKey(all);assert.deepEqual(conversationRows(all,true,new Set([key])).map(x=>[x.m.uid,x.depth]),[[1,0],[2,1],[4,2],[3,1]]);
 assert.deepEqual(conversationRows(all,true,new Set([key]),false,[root,nested,right]).map(x=>[x.m.uid,x.depth]),[[1,0],[3,1],[4,1]]);
});
test('malformed cyclic headers never loop or drop stored messages',()=>{
 const a=msg(1,{messageId:'<a@x>',inReplyTo:'<b@x>'}),b=msg(2,{messageId:'<b@x>',inReplyTo:'<a@x>'});const result=conversationRows([a,b],true,new Set(),true);
 assert.equal(result.length,2);assert.equal(new Set(result.map(x=>x.m.uid)).size,2);assert.deepEqual(result.map(x=>x.depth),[0,1]);
});
test('duplicate message IDs are resolved only when a stored parent is unambiguous',()=>{
 const a=msg(1,{messageId:'<a@x>'}),copy={...a,folder:'Sent'},b=msg(2,{messageId:'<b@x>',inReplyTo:'<a@x>'});const parents=require('../app/conversations.js').conversationHierarchy([a,copy,b]);assert.equal(parents.get(JSON.stringify(['a','INBOX','1',2])),JSON.stringify(['a','INBOX','1',1]));
 const other={...b,folder:'Archive'};assert.equal(require('../app/conversations.js').conversationHierarchy([a,copy,other]).size,0);
});

test('reply guides continue through nested rows only when a sibling follows',()=>{
 const {conversationGuides}=require('../app/conversations.js');const guide=depths=>conversationGuides(depths.map(depth=>({depth})));
 const actual=guide([0,1,2,1]);assert.deepEqual(actual.map(x=>[x.guideAncestors,x.guideContinues,x.guideChildren,x.guideLast]),[[[],false,true,false],[[],true,true,false],[[0],false,false,false],[[],false,false,true]]);
 assert.deepEqual(guide([0,1,2,2,1,2]).map(x=>x.guideAncestors),[[],[],[0],[0],[],[]]);
});
test('guides terminate at collapsed groups, disconnected roots and capped visual depth',()=>{
 const {conversationGuides}=require('../app/conversations.js');const guide=depths=>conversationGuides(depths.map(depth=>({depth})));
 assert.deepEqual(guide([0]),[{guideAncestors:[],guideContinues:false,guideChildren:false,guideLast:true}]);
 const forest=guide([0,1,0,1]);assert.equal(forest[1].guideContinues,false);assert.equal(forest[2].guideChildren,true);
 const deep=guide([0,1,2,3,4,5,6]);assert.equal(deep[3].guideChildren,true);assert.equal(deep[4].guideChildren,false);assert.equal(deep[5].guideContinues,true);assert.equal(deep.at(-1).guideContinues,false);assert.ok(deep.every(r=>r.guideAncestors.every(n=>n>=0&&n<4)));
});
test('repeated reply subjects are hidden only when an actual visible parent and nonblank preview exist',()=>{
 const {sameReplySubject}=require('../app/conversations.js');assert.equal(sameReplySubject('سلام','RE: Re: سلام'),true);assert.equal(sameReplySubject('Status','Re: New status'),false);assert.equal(sameReplySubject('Status','FW: Status'),false);assert.equal(sameReplySubject('',''),false);
 const root=msg(1,{messageId:'<root@x>',subject:'Status'}),reply=msg(2,{messageId:'<reply@x>',inReplyTo:'<root@x>',subject:'RE: Status',preview:'Update'}),changed=msg(3,{inReplyTo:'<root@x>',subject:'Other',preview:'Update'}),blank=msg(4,{inReplyTo:'<root@x>',subject:'RE: Status',preview:' '});const all=[root,reply,changed,blank];
 assert.deepEqual(conversationRows(all,true,new Set(),true).map(x=>x.repeatSubject),[false,true,false,false]);assert.equal(conversationRows(all,true,new Set(),true,[reply])[0].repeatSubject,false);assert.equal(conversationRows(all,true,new Set())[0].repeatSubject,false);
});

test('separate forwards sharing an original keep their own replies, roots and expand controls',()=>{
 const original=msg(1,{messageId:'<original@x>',subject:'رکورد ptr'});
 const a=msg(2,{messageId:'<forward-a@x>',references:'<original@x>',inReplyTo:'<original@x>',subject:'FW: رکورد ptr'});
 const b=msg(3,{messageId:'<forward-b@x>',references:'<original@x>',inReplyTo:'<original@x>',subject:'Fwd: رکورد ptr'});
 const ar=msg(4,{messageId:'<reply-a@x>',references:'<original@x> <forward-a@x>',inReplyTo:'<forward-a@x>',subject:'RE: FW: رکورد ptr'});
 const br=msg(5,{messageId:'<reply-b@x>',references:'<original@x> <forward-b@x>',inReplyTo:'<forward-b@x>',subject:'RE: رکورد ptr'});
 const list=[br,ar,b,a],keyA=threadKey([a,ar]),keyB=threadKey([b,br]);
 assert.notEqual(keyA,keyB);assert.equal(keyA,JSON.stringify(['a','<forward-a@x>']));assert.equal(keyB,JSON.stringify(['a','<forward-b@x>']));
 assert.deepEqual(groupMessages(list).map(g=>g.map(m=>m.uid)),[[5,3],[4,2]]);
 assert.equal(groupMessages([...list,original]).length,3);
 assert.deepEqual(relatedMessages(ar,[...list,original]).map(m=>m.uid),[4,2]);
 assert.deepEqual(conversationRows(list,true,new Set([keyA])).map(x=>[x.m.uid,x.depth,x.count,x.closed]),[[3,0,2,true],[2,0,2,false],[4,1,2,false]]);
 assert.deepEqual(conversationRows(list.slice().reverse(),true,new Set()).map(x=>x.key).sort(),[keyA,keyB].sort());
});
test('explicit reply parent wins over stale References; absent intermediate parents retain valid chains',()=>{
 const a=msg(1,{messageId:'<a@x>'}),b=msg(2,{messageId:'<b@x>'});
 const reply=msg(3,{messageId:'<reply@x>',references:'<a@x>',inReplyTo:'<b@x>'});
 const nested=msg(4,{messageId:'<nested@x>',references:'<b@x> <reply@x> <missing@x>',inReplyTo:'<missing@x>'});
 const another=msg(5,{messageId:'<another@x>',references:'<a@x>'});
 assert.deepEqual(groupMessages([a,b,reply,nested,another]).map(g=>g.map(m=>m.uid)),[[1,5],[2,3,4]]);
 assert.deepEqual(groupMessages([a,nested,reply,b,another]).map(g=>g.map(m=>m.uid)),[[1,5],[4,3,2]]);
});
test('conflicting inferred parent claims do not merge independent stored roots',()=>{
 const a=msg(1,{messageId:'<a@x>'}),b=msg(2,{messageId:'<b@x>'});
 const c=msg(3,{messageId:'<c@x>',references:'<a@x> <missing@x>'}),d=msg(4,{messageId:'<d@x>',references:'<b@x> <missing@x>'});
 assert.deepEqual(groupMessages([a,b,c,d]).map(g=>g.map(m=>m.uid)),[[1],[2],[3,4]]);
});
test('collapsed rows reflect any loaded unread message while expanded and normal rows retain individual flags',()=>{
 const a=msg(1,{messageId:'<a@x>',unread:false}),b=msg(2,{inReplyTo:'<a@x>',unread:true}),c=msg(3,{inReplyTo:'<a@x>',unread:false});
 const list=[c,b,a],key=threadKey(list),collapsed=()=>conversationRows(list,true,new Set());
 assert.deepEqual(collapsed().map(x=>[x.m.uid,x.unread]),[[1,true]]);
 assert.equal(a.unread,false);
 assert.deepEqual(conversationRows(list,true,new Set([key])).map(x=>[x.m.uid,x.unread]),[[1,false],[2,true],[3,false]]);
 assert.deepEqual(conversationRows(list,false,new Set()).map(x=>[x.m.uid,x.unread]),[[3,false],[2,true],[1,false]]);
 assert.equal(conversationRows(list,true,new Set(),false,[a])[0].unread,true);
 b.unread=false;assert.equal(collapsed()[0].unread,false);c.unread=true;assert.equal(collapsed()[0].unread,true);
});

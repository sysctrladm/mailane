'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {ALL_ACCOUNTS,scopeAccount,summaryFor,scopeFolder,orderedMail,draftRows,groupedMessages,senderFor,sendDelay,waitToSend}=require('../app/multi-account.js');
const accounts=[{id:'a',label:'Personal'},{id:'b',label:'Work'}];
const message=(accountId,folder='INBOX',uid=1,date='2026-12-19')=>({accountId,folder,uid,uidValidity:'1',date});
test('combined scope sums unread and Todo, with incomplete synchronization distinguished',()=>{
 const summaries={a:{unread:2,todo:4,todoComplete:true,syncedAt:100},b:{unread:3,todo:1,todoComplete:false,syncedAt:90}};
 assert.deepEqual(summaryFor(accounts,summaries,ALL_ACCOUNTS),{unread:5,todo:5,todoComplete:false,syncedAt:90});
 assert.equal(summaryFor(accounts,{a:summaries.a},ALL_ACCOUNTS).syncedAt,null);
 assert.equal(scopeAccount(accounts,ALL_ACCOUNTS).label,'All Accounts');
 assert.equal(scopeAccount([],ALL_ACCOUNTS),undefined);
});
test('each account uses its own special-use folder paths',()=>{
 assert.equal(scopeFolder('sent',[{specialUse:'\\Sent',path:'INBOX.Sent'}]),'INBOX.Sent');
 assert.equal(scopeFolder('archive',[{specialUse:'\\All',path:'All Mail'}]),'All Mail');
 assert.equal(scopeFolder('junk',[]),undefined);
});
test('message ordering, deduplication and bulk grouping include account and folder identity',()=>{
 const a=message('a'),b=message('b','INBOX',1,'2026-12-20'),c=message('a','Sent');
 const rows=orderedMail([a,b,c,a]);assert.equal(rows.length,3);assert.equal(rows[0],b);
 assert.deepEqual([...groupedMessages(rows).keys()],['b','a']);
 assert.equal(groupedMessages(rows).get('a').length,2);
});
test('new compose uses default or first account while reply and drafts retain owner',()=>{
 assert.equal(senderFor(accounts,null,null,ALL_ACCOUNTS),'a');
 assert.equal(senderFor(accounts,null,{accountId:'b'},ALL_ACCOUNTS),'b');
 assert.equal(senderFor(accounts,{accountId:'a'},{accountId:'b'},ALL_ACCOUNTS),'a');
 assert.equal(senderFor(accounts,null,null,'b'),'b');
 assert.equal(senderFor(accounts,null,null,'removed'),'a');
 assert.equal(senderFor([],null,null,'removed'),'');
 assert.equal(senderFor(accounts,{accountId:'removed'},null,ALL_ACCOUNTS),'');
 assert.equal(draftRows([{draftId:'x',accountId:'wrong',to:'x@example.invalid'}],'b')[0].accountId,'b');
});
test('send delay defaults and cancellation are deterministic',async()=>{
 assert.deepEqual([0,5,10,15,30,60].map(sendDelay),[0,5,10,15,30,60]);
 assert.equal(sendDelay(6),10);assert.equal(sendDelay(undefined),10);
 const controller=new AbortController(),updates=[];
 const pending=waitToSend(10,n=>updates.push(n),controller.signal,()=>0);
 controller.abort();assert.equal(await pending,false);assert.deepEqual(updates,[10]);
 assert.equal(await waitToSend(0,()=>{},controller.signal),false);
 assert.equal(await waitToSend(0,()=>{},new AbortController().signal),true);
});

const {test}=require('node:test');
const assert=require('node:assert/strict');
const {draftWriter}=require('../app/drafts.js');
const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));
test('blank composer does not create a draft; edits autosave',async()=>{let body='',saved=[];const w=draftWriter({snapshot:()=>body,save:async d=>saved.push(d),remove:async()=>{},report:()=>{},delay:10});await w.flush();assert.deepEqual(saved,[]);body='سلام';w.touch();await wait(40);assert.deepEqual(saved,['سلام']);body='Updated';w.touch();await w.flush();assert.equal(saved.at(-1),'Updated');w.stop();});
test('discard queues behind in-flight save and prevents resurrection',async()=>{let resolve,record=null;const started=new Promise(r=>resolve=r);let finish;const blocked=new Promise(r=>finish=r);const w=draftWriter({snapshot:()=>({html:'<b>Draft</b>',bcc:'blind@example.invalid'}),save:async d=>{resolve();await blocked;record=d;},remove:async()=>{record=null;},report:()=>{},delay:5});w.touch();await started;const discard=w.discard();w.touch();finish();await discard;await wait(20);assert.equal(record,null);});
test('failed save is surfaced and can be retried',async()=>{let fail=true,states=[];const w=draftWriter({snapshot:()=>({}),save:async()=>{if(fail)throw Error('disk full');},remove:async()=>{},report:(s,e)=>states.push([s,e?.message])});w.touch();await assert.rejects(w.flush(),/disk full/);assert.deepEqual(states.at(-1),['error','disk full']);fail=false;await w.flush();assert.equal(states.at(-1)[0],'saved');w.stop();});
test('failed deletion keeps composer recoverable',async()=>{let fail=true;const w=draftWriter({snapshot:()=>({}),save:async()=>{},remove:async()=>{if(fail)throw Error('delete failed');},report:()=>{},existing:true});await assert.rejects(w.discard(),/delete failed/);await w.flush();fail=false;await w.discard();});

const {watchComposerClose}=require('../app/drafts.js');
test('queued close event from previous dialog does not destroy active composer',()=>{
 const dialog=new EventTarget();dialog.open=true;const form={isConnected:true};let cleaned=0;
 watchComposerClose(dialog,form,()=>cleaned++);
 dialog.dispatchEvent(new Event('close'));assert.equal(cleaned,0);
 dialog.open=false;dialog.dispatchEvent(new Event('close'));assert.equal(cleaned,1);
 dialog.dispatchEvent(new Event('close'));assert.equal(cleaned,1);
});
test('replaced composer is cleaned without affecting new connected form',()=>{
 const dialog=new EventTarget();dialog.open=true;const old={isConnected:false},current={isConnected:true};let a=0,b=0;
 watchComposerClose(dialog,old,()=>a++);const stop=watchComposerClose(dialog,current,()=>b++);
 dialog.dispatchEvent(new Event('close'));assert.equal(a,1);assert.equal(b,0);
 stop();dialog.open=false;dialog.dispatchEvent(new Event('close'));assert.equal(b,0);
});

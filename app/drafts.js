'use strict';
// Keep at most one save in flight. Coalesce queued revisions instead of retaining
// full attachment snapshots. A discard waits for the current write, not stale edits.
function draftWriter({snapshot,save,remove,report,delay=650,existing=false}){
 let timer=null,maximum=null,running=null,changed=existing,closed=false,revision=0,savedRevision=0,requested=0;
 const cancelTimer=()=>{clearTimeout(timer);clearTimeout(maximum);timer=maximum=null;};
 async function drain(){
  try{
   while(!closed&&savedRevision<requested){
    const rev=revision;
    try{const data=snapshot();report('saving');await save(data);savedRevision=rev;if(!closed&&revision===rev)report('saved');}
    catch(e){if(!closed)report('error',e);throw e;}
   }
  }finally{running=null;}
 }
 function flush(){
  cancelTimer();if(closed)return running||Promise.resolve();requested=revision;
  if(running)return running;if(savedRevision>=requested)return Promise.resolve();
  running=Promise.resolve().then(drain);return running;
 }
 function touch(){if(closed)return;changed=true;revision++;report('waiting');clearTimeout(timer);timer=setTimeout(()=>{flush().catch(()=>{});},delay);if(maximum===null)maximum=setTimeout(()=>{flush().catch(()=>{});},Math.max(3000,delay));}
 async function discard(){cancelTimer();closed=true;try{if(running)await running.catch(()=>{});await remove();}catch(e){closed=false;report('error',e);throw e;}}
 function stop(){cancelTimer();closed=true;}
 return {touch,flush,discard,stop,hasChanges:()=>changed};
}
// Draft IDs are stable but native deletion is scoped to the stored From account.
// Track the last acknowledged save, not the current (possibly unsaved) selector.
function draftPersistence(api,draftId,storedAccount=null){
 let account=storedAccount;
 return {save:async data=>{await api.draftSave(data);account=data.accountId;},remove:async()=>{if(account!==null)await api.draftDelete(account,draftId);account=null;}};
}
// A dialog's close event is queued by WebKit. It may arrive after the shared
// dialog has already been reopened for a different composer. Ignore that event
// while this form is still the active, connected contents of an open dialog.
function watchComposerClose(dialog,form,cleanup){
 let watching=true;
 function stop(){if(!watching)return;watching=false;dialog.removeEventListener('close',onClose);}
 function onClose(){if(!watching||(dialog.open&&form.isConnected))return;stop();cleanup();}
 dialog.addEventListener('close',onClose);
 return stop;
}
if(typeof module!=='undefined')module.exports={draftWriter,draftPersistence,watchComposerClose};

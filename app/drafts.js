'use strict';
// Serialize writes and deletion so an in-flight autosave cannot recreate a discarded draft.
function draftWriter({snapshot,save,remove,report,delay=650,existing=false}){
 let timer=null,maximum=null,tail=Promise.resolve(),changed=existing,closed=false,revision=0;
 const cancelTimer=()=>{clearTimeout(timer);clearTimeout(maximum);timer=maximum=null;};
 function enqueue(fn){const task=tail.then(fn);tail=task.catch(()=>{});return task;}
 function flush(){cancelTimer();if(closed||!changed)return tail;const rev=revision;let data;try{data=snapshot();}catch(e){report('error',e);return Promise.reject(e);}report('saving');return enqueue(()=>save(data)).then(()=>{if(revision===rev)report('saved');},e=>{report('error',e);throw e;});}
 function touch(){if(closed)return;changed=true;revision++;report('waiting');clearTimeout(timer);timer=setTimeout(()=>{flush().catch(()=>{});},delay);if(maximum===null)maximum=setTimeout(()=>{flush().catch(()=>{});},Math.max(3000,delay));}
 async function discard(){cancelTimer();closed=true;try{await enqueue(remove);}catch(e){closed=false;report('error',e);throw e;}}
 function stop(){cancelTimer();closed=true;}
 return {touch,flush,discard,stop,hasChanges:()=>changed};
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
if(typeof module!=='undefined')module.exports={draftWriter,watchComposerClose};

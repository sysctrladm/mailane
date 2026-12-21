'use strict';
// This identifier is a UI scope only. Never send it to an IMAP, SMTP or draft operation.
const ALL_ACCOUNTS='@all';
function scopeAccount(accounts,id){
 return id===ALL_ACCOUNTS&&accounts.length?{id:ALL_ACCOUNTS,label:'All Accounts',email:''}:accounts.find(a=>a.id===id);
}
function summaryFor(accounts,summaries,id){
 if(id!==ALL_ACCOUNTS)return summaries[id];
 const entries=accounts.map(a=>summaries[a.id]||{});
 return {unread:entries.reduce((n,s)=>n+(Number(s.unread)||0),0),todo:entries.reduce((n,s)=>n+(Number(s.todo)||0),0),todoComplete:entries.every(s=>s.todoComplete),syncedAt:entries.every(s=>s.syncedAt)?Math.min(...entries.map(s=>s.syncedAt)):null};
}
function scopeFolder(view,folders){
 if(view==='inbox')return 'INBOX';
 const role='\\'+view[0].toUpperCase()+view.slice(1);
 return folders.find(f=>f.specialUse===role)?.path||(view==='archive'?folders.find(f=>f.specialUse==='\\All')?.path:undefined);
}
function isTrashMessage(message,folderList){
 return !!message&&!!folderList?.some(f=>f.specialUse==='\\Trash'&&f.path===message.folder);
}
function trashSelectionKind(items,isTrash){
 const count=items.filter(isTrash).length;
 return count===0?'normal':count===items.length?'trash':'mixed';
}
function orderedMail(rows){
 const key=m=>JSON.stringify([m.accountId,m.folder,m.uidValidity,m.uid]);
 return [...new Map(rows.map(m=>[key(m),m])).values()].sort((a,b)=>(Date.parse(b.date)||0)-(Date.parse(a.date)||0)||key(a).localeCompare(key(b)));
}
function draftRows(drafts,account){
 return drafts.map(d=>({...d,accountId:account,folder:'local-drafts',uidValidity:d.draftId,uid:1,from:d.to||'No Recipient',address:d.to||'',subject:d.subject||'(No Subject)',preview:d.deliveryPending?'Delivery uncertain · '+d.preview:d.preview,unread:false}));
}
function groupedMessages(items){
 const groups=new Map();
 for(const m of items){if(!groups.has(m.accountId))groups.set(m.accountId,[]);groups.get(m.accountId).push(m);}
 return groups;
}
function senderFor(accounts,draft,message,scope){
 const id=draft?.accountId||message?.accountId;
 if(id)return accounts.some(a=>a.id===id)?id:'';
 return accounts.some(a=>a.id===scope)?scope:(accounts[0]?.id||'');
}
const SEND_DELAYS=[0,5,10,15,30,60];
function sendDelay(value){return SEND_DELAYS.includes(value)?value:10;}
// Cancellation is settled exactly once. Closing or locking the window cancels;
// sleep, wall-clock changes and slow timers never trigger an early transmission.
function waitToSend(seconds,update,signal,clock=()=>performance.now()){
 if(signal.aborted)return Promise.resolve(false);
 if(!seconds)return Promise.resolve(true);
 return new Promise(resolve=>{
  const start=clock();let timer=null,done=false;
  function finish(yes){if(done)return;done=true;clearTimeout(timer);signal.removeEventListener('abort',cancel);resolve(yes);}
  function cancel(){finish(false);}
  function tick(){if(signal.aborted){cancel();return;}const remaining=Math.max(0,Math.ceil(seconds-(clock()-start)/1000));if(!remaining){finish(true);return;}update(remaining);timer=setTimeout(tick,Math.min(200,remaining*1000));}
  signal.addEventListener('abort',cancel,{once:true});tick();
 });
}
if(typeof module!=='undefined')module.exports={isTrashMessage,trashSelectionKind,ALL_ACCOUNTS,scopeAccount,summaryFor,scopeFolder,orderedMail,draftRows,groupedMessages,senderFor,SEND_DELAYS,sendDelay,waitToSend};

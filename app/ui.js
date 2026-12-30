'use strict';
const $=id=>document.getElementById(id), api=window.mailAPI;
// WebKit can retain keyboard focus styling when a clicked row is replaced.
document.addEventListener('pointerdown',()=>{document.documentElement.dataset.inputMode='pointer';},true);
document.addEventListener('keydown',()=>{document.documentElement.dataset.inputMode='keyboard';},true);
const paths={
 play:'M8 5l12 7-12 7z',
 shortcutClear:'M9 5h12v14H9l-7-7z M12 9l6 6 M18 9l-6 6',
 eye:'M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z M15 12a3 3 0 1 1-6 0 3 3 0 0 1 6 0z',
 eyeOff:'M3 3l18 18 M10 5.2c.7-.1 1.3-.2 2-.2 6.5 0 10 7 10 7a18 18 0 0 1-3.1 3.8 M6.2 6.2C3.6 8.3 2 12 2 12s3.5 7 10 7c1.8 0 3.4-.5 4.8-1.3 M9.9 9.9a3 3 0 0 0 4.2 4.2',
 fingerprint:'M2.4 9.2C4.3 3.6 10.4 .2 16 3.1 M17.8 4.3C20.4 6.4 21.8 9.4 22 12.5 M2.1 11.2C2 12.7 2.1 14 2.5 15 M4.1 17.5C6 15.8 5.2 13.6 5.3 11.5C5.5 6.7 9.1 4.4 13 4.6C18.3 4.8 20.9 11 20 15.6L19.4 18.4 M6 19.2C6.9 18.5 7.4 17.7 7.7 16.8 M7.6 14.9C6.8 10.8 8.4 7.4 12.1 7.1C13.1 7 14.2 7.3 15.1 7.7 M16.5 9C19 12.1 17.8 18.6 15.7 20.7 M8.2 20.6C10.4 18.4 10.4 15.8 9.8 12.9C9.1 9.5 12.5 8.7 14.1 10.5C16.2 13.1 15.7 18.3 13.1 21.5 M10.5 21.4C11.5 20.4 12.1 19.2 12.5 18 M12.9 16.4C13.1 14.8 12.7 13 12.3 12',

 conversation:'M3 6v10a2 2 0 0 0 2 2h3 M3 12h5 M9 6h12 M12 12h9 M12 18h9',
 appearance:'M12 3v2 M12 19v2 M3 12h2 M19 12h2 M5.6 5.6 7 7 M17 17l1.4 1.4 M5.6 18.4 7 17 M17 7l1.4-1.4 M16 12a4 4 0 1 1-8 0 4 4 0 0 1 8 0z',
 keyboard:'M4 6h16a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2z M6 10h.01 M10 10h.01 M14 10h.01 M18 10h.01 M6 14h.01 M10 14h8',
 bell:'M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9 M10 21h4',
 activity:'M2 12h5l3-8 4 16 3-8h5',
 info:'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0 M12 11v6 M12 7h.01',

 lock:'M7 10V7a5 5 0 0 1 10 0v3 M5 10H19Q20 10 20 11V21H4V11Q4 10 5 10Z',
 copy:'M8 8h12v12H8z M16 8V4H4v12h4',
 mailCheck:'M12 19H5A2 2 0 0 1 3 17V6A2 2 0 0 1 5 4H19A2 2 0 0 1 21 6V12 M3 6L12 12L21 6 M15 18L18 21L23 15',replyAll:'m9 5-6 6 6 6 M14 5l-6 6 6 6 M8 11h7a6 6 0 0 1 6 6',forward:'m15 5 6 6-6 6 M21 11h-9a8 8 0 0 0-8 8',paperclip:'M21 11.5l-8.5 8.5a6 6 0 0 1-8.5-8.5l9-9a4 4 0 0 1 5.7 5.7l-9 9a2 2 0 0 1-2.8-2.8l8.5-8.5',download:'M12 3v12m-5-5 5 5 5-5M4 16v5h16v-5',pencil:'m4 16-1 5 5-1L20 8l-4-4z M13 7l4 4',
 inbox:'M4 4h16l2 12v3a1 1 0 0 1-1 1H3a1 1 0 0 1-1-1v-3L4 4z M2 15h5l2 3h6l2-3h5',
 todo:'M13 5h8 M13 12h8 M13 19h8 M3 11l2 2 4-4 M3 3h6v5H3z M3 16h6v5H3z',
 compose:'M13 5H5a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-8 M16 4l4 4 M10 14l-1 4 4-1 8-8a2.8 2.8 0 0 0-4-4z',
 junk:'M12 3 3 20h18L12 3z M12 9v5 M12 17h.01',
 folder:'M3 7a2 2 0 0 1 2-2h5l2 3h7a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z',
 send:'m3 10 18-7-7 18-3-8-8-3z M11 13 21 3',
 draft:'M6 3h8l5 5v11a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2z M14 3v6h5 M8 13h7 M8 17h5',
 trash:'M3 6h18 M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2 M5 6l1 13a2 2 0 0 0 2 2h8a2 2 0 0 0 2-2l1-13 M10 10v7 M14 10v7',
 settings:'M10 3h4l.6 2.6 1.7.9 2.6-.8 2 3.4-2 1.8v2.2l2 1.8-2 3.4-2.6-.8-1.7.9L14 21h-4l-.6-2.6-1.7-.9-2.6.8-2-3.4 2-1.8v-2.2l-2-1.8 2-3.4 2.6.8 1.7-.9L10 3z M15.1 12a3.1 3.1 0 1 1-6.2 0 3.1 3.1 0 0 1 6.2 0z',
 search:'M16 10a6 6 0 1 1-12 0 6 6 0 0 1 12 0z M14.5 14.5 20 20',
 restore:'M3 11a9 9 0 1 1 3 7 M3 4v7h7',
 refresh:'M20 10a8 8 0 1 0-2 8 M20 4v6h-6',
 spinner:'M12 3a9 9 0 1 1-9 9',
 save:'M5 3h12l4 4v13a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V5a2 2 0 0 1 2-2z M7 3v6h10V3 M7 21v-8h10v8',
 pane:'M5 4h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2z M15 4v16',
 sidebar:'M5 4h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2z M9 4v16',
 archive:'M4 4h16a1 1 0 0 1 1 1v3a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1z M5 9v10a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V9 M10 13h4',
 reply:'m9 5-6 6 6 6 M3 11h9a8 8 0 0 1 8 8',close:'M6 6l12 12 M18 6 6 18',plus:'M12 5v14 M5 12h14',
 mail:'M5 5h14a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2z M3 7l9 6 9-6',
 spark:'M12 2l2.5 7.5L22 12l-7.5 2.5L12 22l-2.5-7.5L2 12l7.5-2.5z',filter:'M4 6h16 M7 12h10 M10 18h4',check:'M4 12l5 5L20 6',chevron:'m9 5 7 7-7 7',down:'m6 9 6 6 6-6',more:'M5 12h.01 M12 12h.01 M19 12h.01',syncOK:'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0 M8 12l3 3 5-6',syncError:'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0 M12 7v5 M12 16h.01',syncOffline:'M3 3l18 18 M2 8a16 16 0 0 1 4-2 M10 5a16 16 0 0 1 12 3 M5 12a11 11 0 0 1 5-2 M15 10a11 11 0 0 1 4 2 M8 16a6 6 0 0 1 7-1 M12 20h.01',syncPaused:'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0 M10 9v6 M14 9v6',syncUnknown:'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0 M12 7v5l3 2'};
function node(tag,cls='',txt){const n=document.createElement(tag);if(cls)n.className=cls;if(txt!==undefined)n.textContent=txt;return n;}
// Isolate user-authored text from the direction of the application chrome.
function directional(tag,cls,txt){const n=node(tag,cls,txt);n.dir='auto';return n;}
function quoteDetails(content){const d=node('details','quoted-content');d.append(node('summary','','Quoted text'),content);return d;}
function messageText(txt,collapse=true){if(!collapse)return directional('div','bodytext bidi-text',txt);const root=node('div','bodytext bidi-text');for(const part of splitPlainQuotes(txt)){const text=directional('div','plain-paragraph',part.text);root.append(part.quoted?quoteDetails(text):text);}return root;}
function readActionIcon(unread){return unread?'mailCheck':'mail';}
function icon(name){const n=document.createElementNS('http://www.w3.org/2000/svg','svg');n.setAttribute('viewBox','0 0 24 24');n.setAttribute('aria-hidden','true');if(name==='lock')n.setAttribute('class','icon-lock');if(name==='fingerprint')n.setAttribute('class','icon-fingerprint');if(name==='more')n.setAttribute('class','icon-more');if(name==='spinner')n.setAttribute('class','loading-spinner');const p=document.createElementNS(n.namespaceURI,'path');p.setAttribute('d',paths[name]||paths.mail);n.append(p);return n;}
function button(label,ic,fn,cls='',only=false){const b=node('button',cls);b.type='button';if(only){b.classList.add('icon-only');b.title=label;}b.setAttribute('aria-label',label);if(ic)b.append(icon(ic));if(!only)b.append(document.createTextNode(label));b.addEventListener('click',fn);return b;}
const empty=(ic,title,description,action)=>{const e=node('div','empty');e.append(icon(ic),node('strong','',title),node('p','',description));if(action)e.append(action);return e;};
let vaultState={exists:false,unlocked:false};
let summaries={},folderStats={},syncStates={},syncErrors={},accounts=[],prefs={confirm_quit:true,auto_update_check:true,skipped_update_version:"",send_delay:10,last_account:"",default_account:"",recipient_suggestions:true,auto_sync:true,background_sync:true,sync_minutes:1,notifications:true,notification_sound:true,notification_tone:'default',dock_badge:true,notification_preview:false,group_notifications:true,muted_accounts:[],hidden_folders:{},debug_logging:false,log_level:"debug",log_days:7,pane:true,sidebar:true,theme:'system',compact:true,spacious:false,interface_font_size:13,reading_font_size:14,show_sender_avatars:false,show_message_preview:false,sender_email_only:false,group_conversations:true,list_width:null,reader_position:'right',list_height:null},accountId=null,folders=[],folder='INBOX',view='inbox',rows=[],total=0,selected=null,query='',unreadOnly=false,loadId=0,readId=0,busy=false,toastTimer, searchInput;
let serverPage=null,historyScrollBlocked=false,historyFillTimer=null,historyFillBudget=12,accountSwitchRevision=0,summaryRevision=0;
let navigationHistory=null;
let undoDeletes=[];
let allFolders=new Map(),allCaches=new Map(),allRefreshTimer=null,allReadErrors=new Map(),mailRefreshRevision=0;
let conversation=null,conversationDismissedKey=null;const expandedThreads=new Set();
const threadEnabled=()=>prefs.group_conversations===true&&view!=='drafts';
const listThreadRows=()=>conversationRows(rows,threadEnabled(),expandedThreads,false,filtered());
let bulkKeys=new Set(),selectionAnchor=null,bulkBusy=false;
const pendingActions=new Set();
const id=m=>JSON.stringify([m.accountId,m.folder,m.uidValidity,m.uid]);
const isDemo=()=>accountId==='demo'&&window.__mailaneSmoke===true;const current=()=>scopeAccount(accounts,accountId);const allAccounts=()=>accountId===ALL_ACCOUNTS;const scopeSummary=()=>summaryFor(accounts,summaries,accountId);const includesAccount=a=>allAccounts()?accounts.some(x=>x.id===a):accountId===a;const nice=f=>f?.specialUse==='\\Sent'?'Sent Items':f?.specialUse==='\\Trash'?'Trash':f?.specialUse==='\\Junk'?'Junk':f?.specialUse==='\\Archive'?'Archive':f?.specialUse==='\\Drafts'?'Drafts':f?.path==='INBOX'?'Inbox':f?.name||folder;
const demoFolders=[{path:'INBOX',name:'Inbox'},{path:'Sent',name:'Sent',specialUse:'\\Sent'},{path:'Archive',name:'Archive',specialUse:'\\Archive'},{path:'Drafts',name:'Drafts',specialUse:'\\Drafts'},{path:'Trash',name:'Trash',specialUse:'\\Trash'},{path:'Junk',name:'Junk',specialUse:'\\Junk'},{path:'Projects',name:'Projects',specialUse:''}];
function toast(t){$('toast').textContent=t;clearTimeout(toastTimer);toastTimer=setTimeout(()=>$('toast').textContent='',5500);}
function needsMailSync(cached,p,force,now=Date.now()/1000){return !!(force||!cached?.syncedAt||(p.auto_sync&&now-cached.syncedAt>=Math.max(60,(p.sync_minutes||1)*60)));}
function status(t=''){const key=JSON.stringify([accountId,folder]);syncStates[key]=t;updateSyncStatus();}
function syncErrorState(error,online){if(!online)return 'Offline';if(error==='Sync Already Running')return 'Syncing…';if(error==='Mailbox Changed During Sync; Retry')return 'Sync Needs Retry';if(error==='Account Locked or Changed; Refresh Mail')return 'Account Changed';return 'Connection Failed';}
function syncPresentation(online,auto,states,hasSync){if(!online)return ['Offline','syncOffline','offline'];if(states.includes('Syncing…'))return ['Synchronizing…','spinner','syncing'];if(states.includes('Connection Failed')||states.includes('Offline'))return ['Connection Failed','syncError','failed'];if(states.includes('Account Changed'))return ['Account Changed','syncPaused','paused'];if(!auto)return ['Sync Paused','syncPaused','paused'];if(states.includes('Sync Needs Retry'))return ['Sync Needs Retry','syncUnknown','unknown'];if(hasSync||states.includes('Up to Date'))return ['Up to Date','syncOK','current'];return ['Not Yet Synced','syncUnknown','unknown'];}
function currentSyncPresentation(){if(current()?.credentialStorage==='vault'&&!vaultState.unlocked)return ['Vault Locked','syncPaused','paused'];const keys=scopeSyncKeys();return syncPresentation(navigator.onLine,prefs.auto_sync,keys.map(k=>syncStates[k]),!!(view==='drafts'?scopeSummary()?.syncedAt:folderStats.syncedAt));}
function updateSyncStatus(){const [state,ic,kind]=currentSyncPresentation();const last=(view==='drafts'?scopeSummary()?.syncedAt:folderStats.syncedAt);for(const b of document.querySelectorAll('.sync-status,.sync-toolbar-status')){b.dataset.syncState=kind;b.replaceChildren(icon(ic));if(!b.classList.contains('icon-only'))b.append(node('span','sync-status-label',state));b.setAttribute('aria-label',state+' — Sync Details');b.setAttribute('aria-haspopup','dialog');b.setAttribute('aria-expanded',String(!!syncDetails&&syncDetails.context===syncDetailsContext()));b.title=state+(last?' · Last Synced: '+new Date(last*1000).toLocaleString():'')+' · Click for Details';}updateSyncDetails();}
async function refreshSummaries(){if(!api||isDemo()||!vaultState.unlocked)return;const revision=++summaryRevision;try{const next=await api.syncSummary();if(vaultState.unlocked&&revision===summaryRevision){summaries=next;updateTodoCount();updateAccountCounts();}}catch{} }
function updateCache(c){folderStats=c||{};rows=c?.rows||[];bulkKeys=pruneMessageKeys(bulkKeys,rows,id);total=c?.total||0;if(selected){const updated=rows.find(x=>id(x)===id(selected));if(updated)selected={...selected,...updated};else{selected=null;++readId;}}}
function closeSyncDetails(){syncDetails=null;document.querySelector('.sync-details-popover')?.remove();document.querySelectorAll('.sync-status,.sync-toolbar-status').forEach(b=>b.setAttribute('aria-expanded','false'));}
// Recovery is deliberately separate from composing or submitting mail.
async function showDeliveryRecovery(target){
 const c=modal('Delivery Recovery'),status=node('p','notice','Loading delivery records…'),records=node('div','');c.append(node('p','notice','Retrying a Sent copy never submits the email again. Check your provider before resending uncertain deliveries.'),status,records);
 let working=false;
 async function refresh(){
  try{const items=await api.deliveryRecovery(target);if(!c.isConnected)return;records.replaceChildren();status.textContent=items.length?`Showing ${items.length}${items.length===50?' oldest':''} unresolved delivery records.`:'No unresolved delivery records.';
   for(const r of items){const section=node('div','setting delivery-recovery-row'),info=node('div','delivery-recovery-info'),actions=node('div','delivery-recovery-actions');info.append(node('strong','',r.state==='accepted'?'Sent Copy Pending':r.state==='sending'?'Submission In Progress':'Delivery Uncertain'),node('p','notice',new Date(r.created*1000).toLocaleString()),node('small','notice',String(r.id)));if(!r.sameEndpoint)info.append(node('p','notice','Mail server settings changed. Automatic copy recovery is unavailable.'));section.append(info,actions);records.append(section);
    async function run(fn){if(working)return;working=true;records.querySelectorAll('button').forEach(b=>b.disabled=true);try{await fn();await refresh();}catch(e){if(c.isConnected)status.textContent=e.message;}finally{working=false;if(c.isConnected)records.querySelectorAll('button').forEach(b=>b.disabled=false);}}
    if(r.state==='accepted'&&r.sameEndpoint)actions.append(button('Retry Sent Copy',null,()=>run(async()=>{if(await authoriseMailAccount(target))await api.retrySentCopy(target,r.id);}), 'outline'));
    if(r.state==='accepted'||r.state==='uncertain')actions.append(button('Discard Record',null,()=>{if(confirm('Discard this local recovery record? This does not delete server mail or resend it. A pending Sent copy will no longer be recoverable from this record. Check your provider first.'))run(()=>api.dismissDelivery(target,r.id));},'outline'));
   }
  }catch(e){if(c.isConnected)status.textContent=e.message;}
 }
 await refresh();
}
let syncDetails=null;const syncDetailsRefreshes=new Set();
function syncDetailsRefreshKey(){return JSON.stringify([accountId,folder,view]);}
function syncDetailsContext(){return JSON.stringify([accountId,folder,view,!!prefs.sidebar]);}
function syncTimestamp(seconds,now=new Date()){
 if(!seconds)return 'No successful sync yet';const t=new Date(seconds*1000),time=t.toLocaleTimeString(undefined,{hour:'numeric',minute:'2-digit'});return 'Last synced: '+(t.toDateString()===now.toDateString()?'Today':t.toLocaleDateString())+', '+time;
}
function deliveryStatusLines(summary){const lines=[];const pending=summary.accepted||0,uncertain=summary.uncertain||0,sending=summary.sending||0;if(pending)lines.push([pending+' Sent '+(pending===1?'copy':'copies')+' pending','syncUnknown']);if(uncertain)lines.push([uncertain+' '+(uncertain===1?'delivery needs':'deliveries need')+' review','syncError']);if(sending)lines.push([sending+' '+(sending===1?'submission':'submissions')+' in progress','syncUnknown']);return lines;}
function positionSyncDetails(p){if(!p||!p.c.isConnected)return;const anchor=document.querySelector(prefs.sidebar?'.sync-status':'.sync-toolbar-status');if(!anchor||!anchor.getClientRects().length)return;anchor.setAttribute('aria-expanded','true');anchor.setAttribute('aria-haspopup','dialog');const a=anchor.getBoundingClientRect(),c=p.c;c.style.left=Math.max(8,Math.min(a.left,innerWidth-c.offsetWidth-8))+'px';const below=a.bottom+6,above=a.top-c.offsetHeight-6;c.style.top=Math.max(8,Math.min(below+c.offsetHeight<=innerHeight-8?below:above,innerHeight-c.offsetHeight-8))+'px';}
function updateSyncDetails(){const p=syncDetails;if(!p)return;if(p.context!==syncDetailsContext()){closeSyncDetails();return;}const [state,ic,kind]=currentSyncPresentation(),working=kind==='syncing'||syncDetailsRefreshes.has(syncDetailsRefreshKey()),locked=current()?.credentialStorage==='vault'&&!vaultState.unlocked;p.symbol.dataset.syncState=working&&!locked?'syncing':kind;p.symbol.replaceChildren(icon(working&&!locked?'spinner':ic));p.title.textContent=working&&!locked?'Synchronizing…':state;p.refresh.hidden=locked;p.refresh.disabled=working||busy;p.refresh.removeAttribute('data-sync-state');p.unlock.hidden=!locked;p.progress.hidden=!working||locked;p.last.textContent=syncTimestamp(view==='drafts'?scopeSummary()?.syncedAt:folderStats.syncedAt);const errors=[...new Set(scopeSyncKeys().map(k=>syncErrors[k]).filter(Boolean).concat(allAccounts()?[...allReadErrors.values()]:[]))];p.errors.replaceChildren(...errors.map(e=>node('p','error',e)));p.errors.hidden=!errors.length;positionSyncDetails(p);}
async function refreshSyncDetailsRecovery(){const p=syncDetails;if(!p||!api?.deliverySummary||isDemo())return;const revision=++p.revision;try{const summary=allAccounts()?await combinedDeliverySummary():await api.deliverySummary(p.account);if(syncDetails!==p||revision!==p.revision||p.context!==syncDetailsContext())return;const lines=deliveryStatusLines(summary);p.recovery.replaceChildren();for(const [text,ic] of lines){const row=node('div','sync-recovery-line');row.append(icon(ic),node('span','',text));p.recovery.append(row);}if(lines.length&&api.deliveryRecovery)p.recovery.append(button('Delivery Recovery',null,()=>allAccounts()?chooseAccountAction('Delivery Recovery',showDeliveryRecovery):showDeliveryRecovery(p.account),'outline sync-recovery-button'));p.recovery.hidden=!lines.length;positionSyncDetails(p);}catch{/* Keep the last known recovery status on a transient read failure. */}}
function showSyncDetails(e){const anchor=e?.currentTarget||document.querySelector(prefs.sidebar?'.sync-status':'.sync-toolbar-status');if(!anchor)return;if(syncDetails){closeSyncDetails();return;}const c=node('div','app-popover sync-details-popover');c.setAttribute('role','dialog');c.setAttribute('aria-label','Synchronisation');const h=node('div','popover-heading'),symbol=node('span','sync-detail-symbol'),title=node('strong','sync-detail-title');title.setAttribute('aria-live','polite');const refresh=button('Refresh Now','refresh',async()=>{const key=syncDetailsRefreshKey();if(syncDetailsRefreshes.has(key)||busy||currentSyncPresentation()[2]==='syncing')return;syncDetailsRefreshes.add(key);updateSyncDetails();try{await load(true,true);}finally{syncDetailsRefreshes.delete(key);updateSyncDetails();refreshSyncDetailsRecovery();}},'outline sync-refresh',true),last=node('p','notice sync-last'),errors=node('div','sync-detail-errors'),progress=node('div','sync-detail-progress'),recovery=node('div','sync-recovery'),unlock=button('Unlock Vault',null,()=>{closeSyncDetails();unlockMailVault();},'outline sync-recovery-button');progress.setAttribute('role','progressbar');progress.setAttribute('aria-label','Synchronizing mailboxes');progress.append(node('span'));recovery.hidden=true;h.append(symbol,title,refresh);c.append(h,last,progress,errors,unlock,recovery);document.body.append(c);syncDetails={c,symbol,title,refresh,last,errors,progress,recovery,unlock,account:accountId,context:syncDetailsContext(),revision:0};updateSyncDetails();refreshSyncDetailsRecovery();}

function folderCountText(v,total,unread,items){const count=v==='starred'?items.filter(m=>m.star).length:total;const n=v==='starred'?items.filter(m=>m.star&&m.unread).length:unread;return Number(count).toLocaleString()+' '+(count===1?'Email':'Emails')+(v==='drafts'||n==null?'':' · '+Number(n).toLocaleString()+' Unread');}
function updateFolderCount(){$('count').textContent=folderCountText(view,total,folderStats.unread,rows)+(view==='starred'&&(!serverPage||serverPage.next||serverPage.failedFolders)?' · Loaded':'');}
function readerContentChanged(a,b){return ['from','address','subject','date','body','html','readError','unread','star','mimeVersion'].some(k=>a[k]!==b[k])||['to','cc','bcc','attachments'].some(k=>JSON.stringify(a[k])!==JSON.stringify(b[k]));}
function refreshVisible(refreshReader=true){const scroll=$('messages').scrollTop,hadBulk=!!document.querySelector('#list-actions.selecting');rail();updateAccountCounts();listActions();list();if(refreshReader&&(hadBulk||bulkKeys.size||conversation))reader();$('messages').scrollTop=scroll;updateFolderCount();updateSyncStatus();}

// Cache only appearance here, never account or mailbox preferences.
const gateThemeKey='mailane-gate-theme';
function validGateTheme(value){return ['system','light','dark'].includes(value);}
function readGateTheme(){try{const value=localStorage.getItem(gateThemeKey);if(validGateTheme(value))return value;}catch{}return 'system';}
function saveGateTheme(value){if(validGateTheme(value))try{localStorage.setItem(gateThemeKey,value);}catch{}}
let nativeThemeRequested, nativeThemeTail=Promise.resolve();
function theme(){
 const mode=validGateTheme(prefs.theme)?prefs.theme:'system';
 document.documentElement.dataset.theme=mode==='system'?(matchMedia('(prefers-color-scheme: dark)').matches?'dark':'light'):mode;
 if(!api?.windowTheme||nativeThemeRequested===mode)return;
 nativeThemeRequested=mode;
 nativeThemeTail=nativeThemeTail.then(async()=>{
  if(nativeThemeRequested!==mode)return;
  try{await api.windowTheme(mode==='system'?null:mode);}
  catch{if(nativeThemeRequested===mode)nativeThemeRequested=undefined;}
 });
}
if(api)prefs.theme=readGateTheme();theme();
// Startup is independent of network sync and never unlocks the vault.
// Native readiness is one-shot per process, including after a lock reload.
async function revealStartupWindow(){
 if(!api?.startupReady)return;
 await nativeThemeTail;
 try{await api.startupReady();}catch(e){console.error('Could not show startup window',e);}
}
let preferenceTail=Promise.resolve(),preferenceRevision=0,preferenceSaved={},preferenceLatest=new Map();
async function setPref(p){
 const rev=++preferenceRevision;for(const k of Object.keys(p)){if(!Object.prototype.hasOwnProperty.call(preferenceSaved,k))preferenceSaved[k]=prefs[k];preferenceLatest.set(k,rev);}
 prefs={...prefs,...p};theme();render();
 const task=preferenceTail.then(async()=>{
  if(api){if(!vaultState.unlocked)throw Error('Mailbox locked');const saved=await api.prefs(p);for(const k of Object.keys(p))preferenceSaved[k]=Object.prototype.hasOwnProperty.call(saved,k)?saved[k]:p[k];if(Object.hasOwn(p,'theme'))saveGateTheme(preferenceSaved.theme);}
  else{const saved={...prefs,...preferenceSaved,...p};localStorage.setItem('mailane-prefs',JSON.stringify(saved));Object.assign(preferenceSaved,p);}
 });
 preferenceTail=task.catch(()=>{});
 try{await task;return true;}catch(e){for(const k of Object.keys(p))if(preferenceLatest.get(k)===rev)prefs[k]=preferenceSaved[k];theme();render();toast(e.message);return false;}
}
matchMedia('(prefers-color-scheme: dark)').addEventListener('change',theme);
function togglePane(){setPref({pane:!prefs.pane});}
function toggleSidebar(){setPref({sidebar:!prefs.sidebar});}
function pickFolder(path,v='inbox'){clearTimeout(allRefreshTimer);allCaches.clear();allReadErrors.clear();busy=false;conversation=null;expandedThreads.clear();serverPage=null;clearBulk();++readId;folder=path;view=v;selected=null;rows=[];total=0;folderStats={};query='';unreadOnly=false;render();load();}
function roleFolder(role){if(allAccounts()){const v=role.slice(1).toLowerCase();pickFolder(v==='drafts'?'local-drafts':v,v);return;}if(role==='\\Drafts'){pickFolder('local-drafts','drafts');return;}const f=folders.find(x=>x.specialUse===role);if(f)pickFolder(f.path,role.slice(1).toLowerCase());else toast('This account does not have that folder.');}
function navigationItems(){return [['Inbox','inbox',()=>pickFolder('INBOX'),view==='inbox'&&folder==='INBOX'],['Sent','send',()=>roleFolder('\\Sent'),view==='sent'],['Drafts','draft',()=>roleFolder('\\Drafts'),view==='drafts'],['Archive','archive',()=>roleFolder('\\Archive'),view==='archive'],['Junk','junk',()=>roleFolder('\\Junk'),view==='junk'],['Trash','trash',()=>roleFolder('\\Trash'),view==='trash']];}
function todoItem(){return ['Todo','todo',()=>pickFolder('INBOX','starred'),view==='starred'];}
function todoAction(m,callback){const b=button(m.star?'Remove from Todo':'Add to Todo','todo',callback,'todo-action'+(m.star?' marked':''),true);b.setAttribute('aria-pressed',String(!!m.star));return b;}
function rail(){const r=$('rail-controls'),side=$('sidebar');r.replaceChildren();side.replaceChildren();const active=Boolean(current());if(active){r.append(button('Compose','compose',()=>compose(),'rail-button',true));for(const [l,i,f,on] of [...navigationItems(),todoItem()])r.append(button(l,i,f,'rail-button '+(on?'active':''),true));r.append(button('Manage Folders','folder',showFolders,'rail-button',true));side.append(button('Compose','compose',()=>compose(),'primary compose-button'));for(const [l,i,f,on] of navigationItems()){const b=button(l,i,f,'folder-button '+(on?'active':''));if(on)b.setAttribute('aria-current','page');if(i==='inbox'&&scopeSummary()?.unread>0)b.append(node('span','folder-count',Number(scopeSummary().unread).toLocaleString()));side.append(b);}const separator=node('div','folder-section-divider');separator.setAttribute('role','separator');side.append(separator);const [todoLabel,todoIcon,todoClick,todoActive]=todoItem();const todoButton=button(todoLabel,todoIcon,todoClick,'folder-button '+(todoActive?'active':''));if(todoActive)todoButton.setAttribute('aria-current','page');todoButton.dataset.todoCounter="";renderTodoCount(todoButton);side.append(todoButton);for(const f of customFolders(folders).filter(f=>!hiddenFolder(f))){const b=button(f.name,'folder',()=>pickFolder(f.path,'custom'),'folder-button '+(folder===f.path?'active':''));if(folder===f.path)b.setAttribute('aria-current','page');side.append(b);}side.append(button('Manage Folders','more',showFolders,'folder-button more-folders'));side.append(node('div','spacer'),button('Sync Status',null,showSyncDetails,'sync-status'));updateSyncStatus();}r.append(node('div','spacer'));if(api&&vaultState.unlocked){const lock=button('Lock Vault','lock',()=>requestVaultLock().catch(e=>toast(e.message)),'rail-button rail-lock',true);const key=shortcutValue(lockShortcutDef,prefs);lock.title='Lock Vault'+(key?' ('+shortcutDisplay(key)+')':'');if(key)lock.setAttribute('aria-keyshortcuts',key.split('+').map(part=>({Ctrl:'Control',Comma:',',Period:'.',Slash:'/'}[part]||part.replace(/^(Key|Digit)/,''))).join('+'));const separator=node('div','rail-lock-divider');separator.setAttribute('role','separator');r.append(lock,separator);}r.append(button('Settings','settings',settings,'rail-button rail-settings',true));}
function renderTodoCount(b){const demo=isDemo(),summary=scopeSummary(),n=demo?(window.demoMessages||[]).filter(m=>m.star&&m.accountId===accountId).length:summary?.todo||0;let count=b.querySelector('.folder-count');if(!n){count?.remove();return;}if(!count){count=node('span','folder-count');b.append(count);}count.textContent=Number(n).toLocaleString();count.title=demo||summary?.todoComplete?'Tagged emails':'Known tagged emails; some folders have not synchronized';}
function updateTodoCount(){const b=document.querySelector('#sidebar [data-todo-counter]');if(b)renderTodoCount(b);}
function accountMenu(){const account=current(),label=account?.label||'Add Account',wrap=node('div','account-wrap'),trigger=button(label,null,()=>{if(!current()){accountForm();return;}menu.hidden=!menu.hidden;trigger.setAttribute('aria-expanded',String(!menu.hidden));},'account-trigger');trigger.replaceChildren(directional('span','account-trigger-label',label),icon(account?'down':'plus'));trigger.title=label;trigger.setAttribute('aria-label',account?'Choose Account: '+label:'Add Account');trigger.setAttribute('aria-expanded','false');const menu=node('div','app-popover account-menu');menu.hidden=true;for(const a of [...(accounts.length>1?[{id:ALL_ACCOUNTS,label:'All Accounts',email:'Combined Mailboxes'}]:[]),...accounts]){const b=button('',null,()=>switchAccount(a.id),'account-option');b.title=a.label+' · '+a.email;b.setAttribute('aria-label','Switch to '+a.label);const av=node('span','account-avatar',a.label.slice(0,1).toUpperCase()),text=node('span','account-info');text.append(directional('strong','',a.label),node('small','',a.email));b.replaceChildren(av,text);b.dataset.accountId=a.id;const count=node('span','folder-count',summaryFor(accounts,summaries,a.id)?.unread>0?Number(summaryFor(accounts,summaries,a.id).unread).toLocaleString():'');b.append(count);if(a.id===accountId){b.classList.add('current-account');b.setAttribute('aria-current','true');b.append(node('span','account-active-label','Active'));}menu.append(b);}menu.append(button('Add Account','plus',()=>accountForm(),'account-add'),button('Manage Accounts','settings',settings,'account-add'));wrap.append(trigger,menu);return wrap;}
document.addEventListener('click',e=>{if(!e.target.closest('.sync-details-popover,.sync-status,.sync-toolbar-status'))closeSyncDetails();const menu=document.querySelector('.account-menu');if(menu&&!menu.hidden&&!e.target.closest('.account-wrap')){menu.hidden=true;document.querySelector('.account-trigger')?.setAttribute('aria-expanded','false');}});
document.addEventListener('keydown',e=>{if(e.key!=='Escape'||$('modal').open)return;const details=document.querySelector('.sync-details-popover'),menu=document.querySelector('.account-menu');if(details){closeSyncDetails();e.preventDefault();}else if(menu&&!menu.hidden){menu.hidden=true;document.querySelector('.account-trigger')?.setAttribute('aria-expanded','false');e.preventDefault();}});window.addEventListener('resize',closeSyncDetails);
function updateAccountCounts(){for(const b of document.querySelectorAll('.account-option[data-account-id]')){const n=b.querySelector('.folder-count'),count=summaryFor(accounts,summaries,b.dataset.accountId)?.unread;if(n)n.textContent=count>0?Number(count).toLocaleString():'';}}
function heading(){const title=view==='drafts'?'Drafts':view==='starred'?'Todo':allAccounts()?({inbox:'Inbox',sent:'Sent Items',archive:'Archive',junk:'Junk',trash:'Trash'}[view]||'Inbox'):nice(folders.find(f=>f.path===folder));$('heading').textContent=title;updateFolderCount();$('list-label').textContent=title;const a=$('heading-actions');a.replaceChildren(button('Refresh','refresh',()=>load(true,true),'',true),button(prefs.pane?'Hide Reading Pane':'Show Reading Pane','pane',togglePane,'',true));const t=$('title-actions'),l=$('title-leading');l.replaceChildren(button(prefs.sidebar?'Hide Sidebar':'Show Sidebar','sidebar',toggleSidebar,'sidebar-toggle',true));t.replaceChildren();if(current()){if(!prefs.sidebar)t.append(button('Sync Status','refresh',showSyncDetails,'sync-toolbar-status',true));if(selected&&prefs.pane)t.append(button('Back to Message List','inbox',()=>{selected=null;++readId;render();},'narrow-back',true));}const searchHost=$('title-search');searchHost.hidden=!current();if(current()){if(!searchInput?.isConnected){const search=node('label','global-search');search.append(icon('search'));searchInput=node('input');searchInput.type='search';searchInput.dir='auto';searchInput.placeholder='Search Mail';searchInput.setAttribute('aria-label','Search Cached Messages; Enter to Search Server');searchInput.onkeydown=e=>{if(e.key==='Enter'&&view!=='drafts'&&!isDemo()){e.preventDefault();browseServer(0,true);}};searchInput.addEventListener('input',()=>{query=searchInput.value;historyScrollBlocked=false;historyFillBudget=12;if(serverPage){serverPage=null;load();return;}clearBulk();listActions();list();reader();});search.append(searchInput);$('title-search').append(search);}if(searchInput.value!==query)searchInput.value=query;}else if(searchInput){searchInput.value='';}t.append(accountMenu());updateSyncStatus();}
function filtered(){const raw=query.trim(),q=raw.toLowerCase(),serverSearch=serverPage?.query===raw;return rows.filter(m=>(view!=='starred'||m.star)&&(!unreadOnly||m.unread)&&(!q||serverSearch||[m.from,m.address,m.subject,m.preview,m.body,...(Array.isArray(m.to)?m.to:[]),...(Array.isArray(m.cc)?m.cc:[])].filter(Boolean).join(' ').toLowerCase().includes(q)));}
function avatar(m){const str=m.initials||String(m.from).split(/\s+/).slice(0,2).map(w=>w[0]?.toUpperCase()).join('');return node('div','avatar a'+(m.uid%5),str.slice(0,2));}
function date(s,now=new Date()){const d=new Date(s);if(Number.isNaN(+d))return '';return d.toDateString()===now.toDateString()?d.toLocaleTimeString(undefined,{hour:'numeric',minute:'2-digit'}):d.toLocaleDateString(undefined,{month:'short',day:'numeric',...(d.getFullYear()!==now.getFullYear()?{year:'numeric'}:{})});}
function dated(cls,s){const n=node('span',cls,date(s)),d=new Date(s);if(!Number.isNaN(+d))n.title=d.toLocaleString();return n;}

function clearBulk(){closeMessageMenu();closeBulkMenu();bulkKeys.clear();selectionAnchor=null;}
function selectableMessages(){return filtered().filter(m=>!m.draftId);}
function bulkMessages(){return selectableMessages().filter(m=>bulkKeys.has(id(m)));}
function bulkSelectionStatus(){return selectionStatus(selectableMessages().map(id),bulkKeys,view==='inbox'&&!unreadOnly&&!query.trim()&&!serverPage?total:null);}
function deselectAllMessages(){if(bulkBusy)return;clearBulk();drawSelection();}
function toggleLoadedSelection(){if(bulkBusy)return;if(bulkSelectionStatus().all)deselectAllMessages();else selectAllMessages();}
function drawSelection(){const scroll=$('messages').scrollTop;listActions();list();reader();$('messages').scrollTop=scroll;}
function chooseBulk(m,range=false){
 const keys=listThreadRows().map(x=>x.m).filter(x=>!x.draftId).map(id),target=id(m);
 if(!keys.includes(target)||bulkBusy)return;
 const previous=bulkKeys.size?[...bulkKeys]:selected&&keys.includes(id(selected))?[id(selected)]:[];
 const next=rowSelectionChange(keys,previous,selectionAnchor??(selected?id(selected):null),target,range);
 bulkKeys=new Set(next.keys);selectionAnchor=next.anchor;selected=null;conversation=null;++readId;drawSelection();focusMessageRow(target);
}
function selectAllMessages(){if(view==='drafts'||bulkBusy)return;bulkKeys=new Set(selectableMessages().map(id));selectionAnchor=null;selected=null;conversation=null;++readId;drawSelection();}
function preserveHistoryScroll(renderRows){
 const container=$('messages'),top=container.getBoundingClientRect().top;
 const anchor=[...container.children].find(el=>el.dataset.key&&el.getBoundingClientRect().bottom>top);
 const key=anchor?.dataset.key,offset=key?anchor.getBoundingClientRect().top-top:0;
 renderRows();
 if(key){const current=[...container.children].find(el=>el.dataset.key===key);if(current)container.scrollTop+=current.getBoundingClientRect().top-container.getBoundingClientRect().top-offset;}
}
function automaticHistoryCursor(){
 if(!api?.page||!vaultState.unlocked||lockingView||!current()||isDemo()||busy||bulkBusy||pendingActions.size||historyScrollBlocked||document.hidden||document.body.classList.contains('vault-resume-check')||document.querySelector('dialog[open],.message-context-menu,.bulk-more-menu,.account-menu:not([hidden]),.sync-details-popover'))return null;
 return historyPageCursor({serverPage,query,view,total,rows,unreadOnly,unread:folderStats.unread});
}
function queueHistoryFill(container,continueAtEnd=false){
 if(historyFillTimer!==null||historyFillBudget<=0||automaticHistoryCursor()===null)return;
 if(!continueAtEnd&&container.scrollHeight>container.clientHeight&&container.querySelector('[data-key]'))return;
 const revision=loadId;
 historyFillTimer=setTimeout(()=>{historyFillTimer=null;if(revision===loadId)void loadHistoryNearEnd(true);else queueHistoryFill(container);},80);
}
async function loadHistoryNearEnd(allowUnderfill=false){
 const before=automaticHistoryCursor(),container=$('messages');
 if(before===null||historyFillBudget<=0||!shouldLoadHistory(container,{next:true,busy:false,blocked:false,allowUnderfill}))return;
 const previousCount=rows.length,initialRevision=loadId;
 historyFillBudget--;
 const request=browseServer(before,false,true),revision=loadId;
 if(initialRevision===revision)return;
 try{await request;}catch(e){if(revision===loadId){historyScrollBlocked=true;toast(e.message||String(e));list();}return;}
 // A recent server page can contain only cached UIDs. Advance to its next
 // cursor so the user is not stranded at the bottom of an unchanged list.
 if(revision===loadId&&rows.length<=previousCount)queueHistoryFill(container,true);
}
async function browseStarred(continuation=false,interactive=true){
 if(!api?.starredPage||busy||bulkBusy||isDemo())return;const a=accountId,q=query.trim(),unread=unreadOnly,token=++loadId;const previous=continuation?serverPage:null;busy=true;
 try{if(interactive){if(!await authoriseMailAccount(a)){if(token===loadId)historyScrollBlocked=true;return;}}else if((current()?.credentialStorage==='vault'&&!vaultState.unlocked))return;
 if(token!==loadId)return;const result=await api.starredPage(a,previous?.cursors??null,q,unread);if(token!==loadId||a!==accountId||view!=='starred'||q!==query.trim()||unread!==unreadOnly||!vaultState.unlocked)return;
 if(previous&&!historyCursorsAdvanced(previous.cursors,result.cursors||[]))throw Error('Todo history cursor did not advance; refresh to retry.');
 const failures=(previous?.failedFolders||0)+(result.failedFolders||0);serverPage={query:q,cursors:result.cursors||[],next:result.cursors?.length||0,failedFolders:failures,starred:true};rows=sortStarredRows(continuation?mergeMessagePage(rows,result.rows||[]):result.rows||[]);total=rows.length;if(!continuation){clearBulk();selected=null;++readId;}if(continuation)preserveHistoryScroll(()=>{refreshVisible();reader();});else{refreshVisible();reader();}if(failures)toast(failures+' Folder(s) Could Not Be Searched; Refresh to Retry');
 }catch(e){if(token===loadId){historyScrollBlocked=true;toast(e.message);}}finally{if(token===loadId){busy=false;list();updateFolderCount();}}
}
async function browseServer(before=0,search=false,automatic=false){
 if(search){historyScrollBlocked=false;historyFillBudget=12;}
 if(allAccounts())return browseAllAccounts(!!before,search,automatic);
 if(view==='starred')return browseStarred(!!before);
 if(!api?.page||isDemo()||view==='drafts'||busy||bulkBusy)return;const a=accountId,f=folder,v=view,q=query.trim(),unread=unreadOnly,filter=unread?'unread':'all',token=++loadId,validity=serverPage?.validity||folderStats.uidValidity||'';busy=true;if(automatic)list();
 try{if(!await authoriseMailAccount(a)){if(token===loadId)historyScrollBlocked=true;return;}if(token!==loadId)return;const result=await api.page(a,f,before,validity,search?q:(serverPage?.query||''),filter);if(token!==loadId||a!==accountId||f!==folder||v!==view||q!==query.trim()||unread!==unreadOnly||!vaultState.unlocked)return;const next=Number(result.nextCursor)||0;if(before&&next>=before)throw Error('Mail history cursor did not advance; refresh to retry.');serverPage={query:search?q:(serverPage?.query||''),validity:result.uidValidity,next};if(before||automatic){rows=mergeMessagePage(rows,result.rows||[]).sort((a,b)=>b.uid-a.uid);preserveHistoryScroll(refreshVisible);}else{clearBulk();selected=null;++readId;rows=result.rows||[];render();$('messages').scrollTop=0;}}catch(e){if(token===loadId){historyScrollBlocked=true;toast(e.message);}}finally{if(token===loadId){busy=false;list();}}}
function pageControls(container){
 if(!api?.page||isDemo()||view==='drafts')return;
 const box=node('div','message-page-controls');
 if(serverPage?.failedFolders)box.append(node('p','muted',serverPage.failedFolders+' folder(s) not searched; refresh to retry.'));
 if(!serverPage&&query.trim())box.append(button('Search Server','search',()=>browseServer(0,true),'outline'));
 if(box.childElementCount)container.append(box);
 queueHistoryFill(container);
}
function messageListOptions(p){return {avatars:p.show_sender_avatars===true,preview:p.show_message_preview===true};}
function senderDisplay(m,emailOnly=false){const address=String(m.address||'').trim(),name=String(m.from||'').trim();return (emailOnly?address||name:name||address)||'Unknown Sender';}
function list(){closeMessageMenu();const {avatars,preview}=messageListOptions(prefs),container=$('messages'),scroll=container.scrollTop;container.tabIndex=-1;const focused=document.activeElement?.closest?.('[data-key]')?.dataset.key;const focusedToggle=document.activeElement?.classList.contains('thread-toggle');const old=new Map([...container.children].filter(b=>b.dataset.key).map(b=>[b.dataset.key,b]));const next=[];const items=listThreadRows();if(!items.length){container.replaceChildren();const more=automaticHistoryCursor()!==null;container.append(empty('inbox',busy||more&&historyFillBudget>0?'Loading mail…':more?'Scroll to Load More':historyScrollBlocked||serverPage?.failedFolders?'Could Not Load Mail':'Nothing Here',more?'Older messages are retrieved from the server.':query?'Try another search.':view==='drafts'?'Unsent messages you save appear here.':'Refresh this folder or choose another mailbox.'));pageControls(container);if(focused&&document.activeElement===document.body)container.focus({preventScroll:true});return;}for(const info of items){const {m,count,first,key,closed,depth=0,guideAncestors=[],guideContinues=false,guideChildren=false,guideLast=false,repeatSubject=false,unread=!!m.unread}=info;const fingerprint=JSON.stringify([count,first,closed,key,depth,guideAncestors,guideContinues,guideChildren,guideLast,repeatSubject,avatars,preview,prefs.sender_email_only,allAccounts(),allAccounts()?accounts.find(a=>a.id===m.accountId)?.label:null,info.visibleCount,threadEnabled(),bulkBusy,m.from,m.address,m.subject,m.date,m.preview,m.unread,unread,m.star,m.initials,m.draftId,!!m.attachments?.some(a=>!a.cid),bulkKeys.has(id(m)),selected&&id(selected)===id(m)]);const cached=old.get(id(m));if(cached&&cached._fingerprint===fingerprint){next.push(cached);continue;}const b=node('button','message'+(count>1?' threaded-message':'')+(unread?' unread':'')+((bulkKeys.has(id(m))||selected&&id(selected)===id(m))?' selected':''));b.type='button';b.dataset.key=id(m);if(selected&&id(selected)===id(m))b.setAttribute('aria-current','true');if(!m.draftId)b.setAttribute('aria-pressed',String(bulkKeys.has(id(m))||!!(selected&&id(selected)===id(m))));const sender=senderDisplay(m,prefs.sender_email_only===true);b.setAttribute('aria-label',`${sender}: ${m.subject}${unread?', unread':''}`);const content=node('div','message-content'),line=node('div','line');const senderLabel=directional('bdi','sender',sender);senderLabel.title=[...new Set([String(m.from||'').trim(),String(m.address||'').trim()].filter(Boolean))].join(' · ');line.append(senderLabel);if(unread)line.append(node('span','dot'));if(m.star){const marker=node('span','todo-marker');marker.title='In Todo';marker.append(icon('todo'));line.append(marker);}if(m.attachments?.some(a=>!a.cid)){const paper=node('span','attachment-marker');paper.title='Known attachment';paper.append(icon('paperclip'));line.append(paper);}line.append(dated('date',m.date));const subjectLine=node('div','subject-line'),hasToggle=threadEnabled()&&count>1&&first&&info.visibleCount>1;subjectLine.append(directional('div','subject',m.subject));if(hasToggle)subjectLine.classList.add('subject-with-toggle');if(count>1&&first){const badge=node('span','thread-count',String(count));badge.setAttribute('aria-label',count+' loaded messages in conversation');subjectLine.append(badge);}content.append(line,subjectLine);if(allAccounts()){const a=accounts.find(a=>a.id===m.accountId);const badge=directional('span','message-account-label',a?.label||'Account');badge.title=a?.email||'';subjectLine.append(badge);}if(preview)content.append(directional('div','preview',m.preview||m.address));b.classList.toggle('no-avatar',!avatars);b.classList.toggle('has-preview',preview);if(avatars)b.append(avatar(m));b.append(content);b._fingerprint=fingerprint;b.onclick=e=>{const m=rows.find(row=>id(row)===b.dataset.key);if(bulkBusy||!m)return;if(!m.draftId&&(e.metaKey||e.ctrlKey||e.shiftKey)){chooseBulk(m,e.shiftKey);}else{clearBulk();openFromList(m);}};b.oncontextmenu=e=>{e.preventDefault();showMessageMenu(b.dataset.key,e.clientX,e.clientY);};b.onkeydown=e=>{if(e.key==='ContextMenu'||(e.shiftKey&&e.key==='F10')){e.preventDefault();e.stopPropagation();const rect=b.getBoundingClientRect();showMessageMenu(b.dataset.key,rect.left+12,rect.top+12);return;}const m=rows.find(row=>id(row)===b.dataset.key);if(m&&!m.draftId&&!bulkBusy&&e.code==='Space'&&(e.metaKey||e.ctrlKey||e.shiftKey)){e.preventDefault();e.stopPropagation();chooseBulk(m,e.shiftKey);}};if(threadEnabled()){const visualDepth=Math.min(4,depth);const wrap=node('div','message-row'+(count>1?' thread-group'+(guideLast?' thread-end':''):'')+(depth>0?' thread-child':'')+(hasToggle?' thread-parent':'')+(avatars?' with-avatars':'')+(preview?' with-preview':''));wrap.style.setProperty('--thread-depth',String(visualDepth));wrap.dataset.key=id(m);wrap._fingerprint=fingerprint;wrap.setAttribute('role','group');if(hasToggle){const toggle=button((closed?'Expand':'Collapse')+' Conversation · '+count+' loaded messages',closed?'chevron':'down',()=>{if(bulkBusy)return;if(expandedThreads.has(key))expandedThreads.delete(key);else expandedThreads.add(key);listActions();list();[...container.children].find(r=>r.dataset.key===id(m))?.querySelector('.thread-toggle')?.focus({preventScroll:true});},'thread-toggle',true);toggle.setAttribute('aria-expanded',String(!closed));toggle.disabled=bulkBusy;wrap.append(toggle);}wrap.append(b);if(count>1){const guide=(level,kind)=>{const el=node('span','thread-guide '+kind);el.setAttribute('aria-hidden','true');el.style.setProperty('--guide-level',String(level));wrap.append(el);};for(const level of guideAncestors)guide(level,'through');if(visualDepth>0)guide(visualDepth-1,'incoming'+(guideContinues?' continues':''));if(guideChildren)guide(visualDepth,'outgoing'+(visualDepth===0&&first?' from-toggle':''));}next.push(wrap);}else next.push(b);}reconcileMessageRows(container,next);pageControls(container);container.scrollTop=scroll;if(focused){const target=[...container.children].find(b=>b.dataset.key===focused);if(document.activeElement===document.body)(target?.querySelector(focusedToggle?'.thread-toggle':'.message')||target?.querySelector('.message')||target||container)?.focus({preventScroll:true});}}
$('messages').addEventListener('scroll',()=>{void loadHistoryNearEnd();},{passive:true});
document.addEventListener('close',()=>queueHistoryFill($('messages')),true);
$('messages').addEventListener('pointerdown',()=>{historyFillBudget=12;},{passive:true});
$('messages').addEventListener('wheel',e=>{if(e.deltaY>0){historyFillBudget=12;void loadHistoryNearEnd(true);}},{passive:true});
function listActions(){const a=$('list-actions');closeBulkMenu();const selectable=selectableMessages();bulkKeys=pruneMessageKeys(bulkKeys,selectable,id);a.classList.toggle('selecting',bulkKeys.size>0);if(bulkKeys.size){a.replaceChildren(bulkToolbar());return;}if(view==='drafts'){a.replaceChildren(node('span','muted','On This Mac'));return;}const options=node('div','mail-filter');options.setAttribute('role','group');options.setAttribute('aria-label','Message Filter');for(const label of ['All','Unread']){const active=unreadOnly===(label==='Unread');const b=button(label,null,()=>{unreadOnly=label==='Unread';historyScrollBlocked=false;historyFillBudget=12;clearBulk();if(serverPage||busy||view==='starred'){load(false,true);return;}list();listActions();reader();},active?'active':'');b.setAttribute('aria-pressed',String(active));options.append(b);}a.replaceChildren(options);if(selectable.length)a.append(button('Select All Loaded',null,selectAllMessages,'select-all'));}

function panelWidths(width,sidebar,pane,preferredList){
 const rail=56,gap=10,padding=12,minReader=290,minList=210;
 const base=Math.max(0,width-rail-padding-gap*(sidebar?(pane?3:2):(pane?2:1)));
 const side=sidebar?180:0;
 const available=Math.max(0,base-side);
 const listMax=Math.max(minList,Math.min(available*.65,available-minReader));
 const list=Math.max(minList,Math.min(listMax,preferredList??Math.min(380,Math.round(width*.235))));
 return {side:Math.round(side),list:Math.round(list),listMax};
}
function bottomReader(){return prefs.reader_position==='bottom';}
function applyWidths(){
 const main=document.querySelector('main'),w=panelWidths(main.clientWidth,!!prefs.sidebar,!!prefs.pane,prefs.list_width),css=getComputedStyle(main);
 document.body.classList.toggle('reader-bottom',bottomReader());
 main.style.setProperty('--mail-list-width',w.list+'px');
 const available=main.clientHeight-parseFloat(css.paddingTop)-parseFloat(css.paddingBottom)-parseFloat(css.rowGap);
 main.style.setProperty('--mail-list-height',stackedListHeight(available,prefs.list_height).list+'px');
}
window.addEventListener('resize',applyWidths);
// Preference-driven layout changes must not depend on ResizeObserver delivery.
let locateMessageDivider=()=>{};
function setupResize(){const main=document.querySelector('main');for(const [target,key] of [['workspace','list_width']]){
 const handle=node('div','resize-handle');handle.dataset.target=target;handle.tabIndex=0;handle.setAttribute('role','separator');handle.setAttribute('aria-label','Resize Message List');main.append(handle);
 const locate=()=>{const t=$(target),rect=t.getBoundingClientRect(),p=main.getBoundingClientRect(),bottom=bottomReader();handle.hidden=t.hidden||!current()||$('reader').hidden||(!bottom&&innerWidth<=760);handle.classList.toggle('horizontal',bottom);handle.setAttribute('aria-orientation',bottom?'horizontal':'vertical');handle.style.left=(rect.left-p.left+(bottom?0:rect.width+1))+'px';handle.style.top=(rect.top-p.top+(bottom?rect.height+1:0))+'px';handle.style.width=(bottom?rect.width:8)+'px';handle.style.height=(bottom?8:rect.height)+'px';};
 locateMessageDivider=locate;
 new ResizeObserver(locate).observe($(target));new ResizeObserver(locate).observe(main);
 const prefKey=()=>bottomReader()?'list_height':key;
 let drag=null;
 const update=x=>{if(bottomReader()){const css=getComputedStyle(main),available=main.clientHeight-parseFloat(css.paddingTop)-parseFloat(css.paddingBottom)-parseFloat(css.rowGap);prefs.list_height=stackedListHeight(available,x).list;}else{const w=panelWidths(main.clientWidth,!!prefs.sidebar,!!prefs.pane,prefs.list_width);prefs[key]=Math.round(Math.max(210,Math.min(w.listMax,x)));}applyWidths();locate();};
 handle.onpointerdown=e=>{if(e.button!==0)return;const rect=$(target).getBoundingClientRect(),bottom=bottomReader();drag={pos:bottom?e.clientY:e.clientX,size:bottom?rect.height:rect.width,bottom,pref:prefKey()};handle.setPointerCapture(e.pointerId);e.preventDefault();};
 handle.onpointermove=e=>{if(drag&&drag.bottom===bottomReader())update(drag.size+(drag.bottom?e.clientY:e.clientX)-drag.pos);};
 handle.onpointerup=handle.onpointercancel=()=>{if(drag){const k=drag.pref;drag=null;setPref({[k]:prefs[k]});}};
 handle.ondblclick=()=>setPref({[prefKey()]:null});
 handle.onkeydown=e=>{const bottom=bottomReader(),negative=bottom?'ArrowUp':'ArrowLeft',positive=bottom?'ArrowDown':'ArrowRight';if(e.key===negative||e.key===positive){e.preventDefault();const rect=$(target).getBoundingClientRect();update((bottom?rect.height:rect.width)+(e.key===negative?-12:12));const k=prefKey();setPref({[k]:prefs[k]});}};locate();}}

setupResize();
const allowedImages=new Set();
function fileSize(n){return n>=1048576?(n/1048576).toFixed(1)+' MB':Math.max(1,Math.ceil(n/1024))+' KB';}
async function downloadAttachment(m,x,b){b.disabled=true;try{if(!await authoriseMailAccount(m.accountId))return;const file=await api.attachment(m,x.index);if(!vaultState.unlocked)return;if(await api.saveFile(file.name,file.data)&&vaultState.unlocked)toast('Attachment saved');}catch(e){toast(e.message||String(e));}finally{b.disabled=false;}}
function htmlMessage(m){const root=node('div','rich-mail'),permission=allowedImages.has(id(m));let hasImages=false,hasExternal=false,externalCount=0;const pending=[];const content=safeTree(m.html,{image:(url,alt)=>{
 if(!rasterData.test(url)&&!url.startsWith('cid:')){
  hasExternal=true;const holder=node('span','blocked-image',alt+' · external image blocked'),remote=mailLinkURL(url);
  // Per-image consent, never the embedded-image permission or an automatic render.
  if(++externalCount<=24&&remote?.startsWith('https://')&&api?.fetchRemoteImage&&!isDemo()){
   const host=new URL(remote).hostname;
   const load=button('Load External Image',null,async()=>{
    if(load.disabled||!holder.isConnected||!confirm('Load this image from '+host+'? The sender or image host may learn your IP address and that you opened the email.'))return;
    load.disabled=true;load.textContent='Loading…';
    try{const result=await api.fetchRemoteImage(remote);const src='data:'+result.mime+';base64,'+result.data;
     if(!rasterData.test(src)||!['image/png','image/jpeg'].includes(result.mime)||result.data.length>2_796_204)throw Error('Image refused');
     if(holder.isConnected)holder.replaceWith(imageNode(src,alt));
    }catch{if(holder.isConnected){load.textContent='Retry External Image';toast('External image unavailable or blocked by the security policy.');}}
    finally{load.disabled=false;}
   },'outline external-image-load');holder.append(load);
  }
  return holder;
 }
 hasImages=true;
 if(!permission)return node('span','blocked-image',alt+' · image blocked');
 if(rasterData.test(url))return imageNode(url,alt);
 if(url.startsWith('cid:')){let cid=url.slice(4);try{cid=decodeURIComponent(cid);}catch{}const part=m.attachments?.find(x=>x.cid===cid&&rasterMime.test(x.mime));if(!part)return node('span','blocked-image','Image unavailable');const holder=node('span','blocked-image','Loading image…');pending.push(async()=>{try{const f=await api.attachment(m,part.index);if(rasterMime.test(f.mime)&&holder.isConnected&&allowedImages.has(id(m)))holder.replaceWith(imageNode('data:'+f.mime+';base64,'+f.data,alt));}catch(e){holder.textContent='Image unavailable';}});return holder;}
 return node('span','blocked-image','Image unavailable');
 }});if(hasImages||hasExternal){const banner=node('div','image-permission');const text=hasImages?(permission?'Embedded images allowed for this message.':'Embedded images are blocked until you choose to show them.'):'External images are blocked by default. Loading one can reveal your IP address and that you opened this email.';banner.append(node('span','',text+(hasImages&&hasExternal?' External images require separate permission.':'')));if(hasImages)banner.append(button(permission?'Hide Images':'Show Images',null,()=>{if(permission)allowedImages.delete(id(m));else allowedImages.add(id(m));reader();},'outline'));root.append(banner);}for(const quote of [...content.querySelectorAll('blockquote')]){if(quote.parentElement?.closest('blockquote'))continue;const detail=quoteDetails(node('div'));quote.replaceWith(detail);detail.lastElementChild.replaceWith(quote);}content.classList.add('mail-html-content');root.append(content);if(permission)queueMicrotask(()=>pending.forEach(fn=>fn()));return root;}
function reader(){const r=$('reader');document.body.classList.toggle('has-selection',Boolean(selected&&!bulkKeys.size));r.hidden=!prefs.pane;r.replaceChildren();if(!prefs.pane)return;if(bulkKeys.size){const n=bulkMessages().length;r.append(empty('mail',n+(n===1?' Message Selected':' Messages Selected'),'Choose an action from the message list toolbar.'));return;}const tool=node('div','reader-tools'),left=node('div');if(selected){left.append(inTrash(selected)?button('Restore to Original Folder','restore',()=>mutate(selected,'restoreDeleted'),'',true):button('Archive','archive',()=>mutate(selected,'archive'),'',true),button(inTrash(selected)?'Delete Permanently':'Move to Trash','trash',()=>mutate(selected,inTrash(selected)?'permanentDelete':'trash'),'',true),todoAction(selected,()=>mutate(selected,selected.star?'unstar':'star')),button(selected.unread?'Mark as Read':'Mark as Unread',readActionIcon(selected.unread),()=>mutate(selected,selected.unread?'read':'unread'),'',true),button('Reply','reply',()=>compose(selected,'reply'),'',true),button('Reply All','replyAll',()=>compose(selected,'replyAll'),'',true),button('Forward','forward',()=>compose(selected,'forward'),'',true),button('Move to Folder','folder',()=>chooseMove(selected),'',true),button(conversation?.key===id(selected)?'Close Conversation':'Open in Conversation','conversation',()=>{if(conversation?.key===id(selected)){conversationDismissedKey=id(selected);conversation=null;reader();}else{conversationDismissedKey=null;startConversation(selected);}},'',true));}else left.append(node('span','muted','Reading Pane'));if(selected){const actions=[...left.children];left.replaceChildren();for(const items of [actions.slice(0,4),actions.slice(4,7),actions.slice(7)]){const group=node('div','reader-action-group');group.append(...items);left.append(group);}}tool.append(left);r.append(tool);if(!selected){r.append(empty('mail','No Message Selected','Choose an email from the list to read it here.'));return;}if(conversation&&conversation.key===id(selected)){r.append(conversationView(selected));return;}r.append(renderMessageCard(selected,true));}
function appendRecipientDetails(container,m){
 const fields=[['To',m.to],['Cc',m.cc],['Bcc',m.bcc]];const recipients=node('div','reader-recipients');
 for(const [label,raw] of fields){const addresses=Array.isArray(raw)?raw.filter(x=>typeof x==='string'&&x.trim()):[];if(!addresses.length)continue;
  const row=node('div','reader-recipient-row');row.append(node('span','recipient-label',label+':'));
  if(addresses.length>2){const details=node('details','recipient-details');details.append(directional('summary','',addresses.slice(0,2).join(', ')+' · '+(addresses.length-2)+' more'),directional('div','recipient-all',addresses.join(', ')));row.append(details);}
  else row.append(directional('div','recipient-all',addresses.join(', ')));recipients.append(row);
 }
 if(recipients.childElementCount)container.append(recipients);
}
function appearanceValues(p){return {interfaceFont:[12,13,14,15,16].includes(p.interface_font_size)?p.interface_font_size:13,readingFont:[12,13,14,15,16,18,20].includes(p.reading_font_size)?p.reading_font_size:14,density:p.compact?'compact':p.spacious?'spacious':'comfortable'};}
function applyAppearance(){const a=appearanceValues(prefs),style=document.documentElement.style;style.setProperty('--ui-font',a.interfaceFont+'px');style.setProperty('--reading-font',a.readingFont+'px');style.setProperty('--reading-zoom',String(a.readingFont/14));document.body.classList.toggle('compact',a.density==='compact');document.body.classList.toggle('spacious',a.density==='spacious');}
function renderMessageCard(m,showTitle=false){const b=node('div',showTitle?'reader-body':'conversation-body');const person=node('div','reader-person'),meta=node('div');meta.append(directional('bdi','',m.from),node('div','meta',m.address));if(allAccounts())meta.append(node('div','meta',accounts.find(a=>a.id===m.accountId)?.label||''));person.append(avatar(m),meta,dated('reader-date',m.date));b.append(person);appendRecipientDetails(b,m);if(showTitle)b.append(directional('h2','message-title',m.subject));if(m.html)b.append(htmlMessage(m));else b.append(messageText(m.body||(m.readError|| (m.mimeVersion?'(No readable text content)':'Loading message…'))));if(m.attachments?.length){const ah=node('div','attachment-heading');const all=button('Download All','download',async()=>{all.disabled=true;try{if(!await authoriseMailAccount(m.accountId))return;for(const x of m.attachments){if(!vaultState.unlocked)break;const file=await api.attachment(m,x.index);if(!vaultState.unlocked||!await api.saveFile(file.name,file.data))break;}}catch(e){toast(e.message||String(e));}finally{all.disabled=false;}},'outline');ah.append(node('h3','','Attachments'),all);b.append(ah);for(const x of m.attachments){const row=node('div','attachment-row'),label=node('div');label.append(node('strong','',x.name),node('small','muted',fileSize(x.size)));const dl=button('Download','download',()=>downloadAttachment(m,x,dl),'outline',true);row.append(icon('paperclip'),label,dl);if(rasterMime.test(x.mime)){const preview=button('Show Picture',null,async()=>{if(!confirm('Display this attached image?'))return;preview.disabled=true;try{if(!await authoriseMailAccount(m.accountId))return;const f=await api.attachment(m,x.index);if(vaultState.unlocked&&row.isConnected&&rasterMime.test(f.mime)){row.after(imageNode('data:'+f.mime+';base64,'+f.data,x.name));preview.hidden=true;}}catch(e){toast(e.message);}finally{preview.disabled=false;}},'outline');row.append(preview);}b.append(row);}}const actions=node('div','reply-buttons');actions.append(button('Reply','reply',()=>compose(m,'reply'),'outline'),button('Reply All','replyAll',()=>compose(m,'replyAll'),'outline'),button('Forward','forward',()=>compose(m,'forward'),'outline'));if(!showTitle)b.append(actions);return b;}
function render(){if(api&&!vaultState.unlocked)return;theme();applyAppearance();applyWidths();const connected=Boolean(current());document.body.classList.toggle('onboarding',!connected);document.body.classList.toggle('sidebar-collapsed',!prefs.sidebar);document.body.classList.toggle('reader-collapsed',!prefs.pane);rail();heading();const welcome=$('welcome');welcome.hidden=connected;welcome.replaceChildren();$('sidebar').hidden=!connected||!prefs.sidebar;$('workspace').hidden=!connected;if(!connected){$('reader').hidden=true;welcome.append(empty('mail','Welcome to Mailane','Connect your email to get started. Your inbox will appear here after your account is connected.',button('Connect Your Email','plus',()=>accountForm(),'primary')));locateMessageDivider();document.body.classList.remove('starting');return;}listActions();list();reader();locateMessageDivider();document.body.classList.remove('starting');if(allAccounts()){updateAllFooter();return;}$('foot').textContent=view==='drafts'?`${current()?.email||''} · Local drafts, not synced`:`${current()?.email||''} · Cached Messages`; }
async function switchAccount(a){if(api&&!vaultState.unlocked)return;const revision=++accountSwitchRevision;clearTimeout(allRefreshTimer);allFolders.clear();allCaches.clear();allReadErrors.clear();conversation=null;expandedThreads.clear();serverPage=null;clearBulk();++readId;accountId=(a===ALL_ACCOUNTS&&accounts.length>1)||accounts.some(x=>x.id===a)?a:(accounts[0]?.id||null);selected=null;folder='INBOX';view='inbox';query='';unreadOnly=false;rows=[];total=0;folderStats={};busy=false;folders=isDemo()?demoFolders:[{path:'INBOX',name:'Inbox'}];++loadId;render();if(!accountId)return;if(prefs.last_account!==accountId&&!isDemo())void setPref({last_account:accountId});if(allAccounts()){await load();return;}const target=accountId,active=()=>vaultState.unlocked&&accountId===target&&revision===accountSwitchRevision;const loading=load();if(!isDemo()){try{const cached=await api.cachedFolders(target);if(active()&&cached?.length){folders=cached;rail();}}catch{}if(active())api.folders(target).then(fs=>{if(active()){folders=fs.some(f=>f.path.toUpperCase()==='INBOX')?fs:[{path:'INBOX',name:'Inbox'},...fs];rail();}}).catch(()=>{});}await loading;}
async function load(force=false,interactive=false){if(!current())return;if(allAccounts())return loadAllAccounts(force,interactive);historyScrollBlocked=false;historyFillBudget=12;serverPage=null;const token=++loadId,a=accountId,f=folder;busy=true;if(force)$('messages').scrollTop=0;if(view==='drafts'){try{const drafts=await api.draftList(a);if(token!==loadId)return;rows=draftRows(drafts,a);total=rows.length;}catch(e){if(token===loadId)toast(e.message);}finally{if(token===loadId){busy=false;render();}}return;}if(view==='starred'&&!isDemo()){try{const cached=await api.starredCache(a);if(token!==loadId)return;rows=sortStarredRows(cached||[]);total=rows.length;folderStats={};render();}catch(e){if(token===loadId)toast(e.message);}finally{if(token===loadId)busy=false;}if(token===loadId&&view==='starred'&&(!query.trim()||force||interactive))await browseStarred(false,interactive);return;}if(isDemo()){rows=window.demoMessages.filter(m=>view==='starred'?m.star:m.folder===f);total=rows.length;folderStats={unread:rows.filter(m=>m.unread).length,newCount:0,newUids:[]};busy=false;render();return;}try{const cached=await api.cache(a,f);if(token!==loadId)return;updateCache(cached);busy=false;render();if(current()?.credentialStorage==='vault'&&!vaultState.unlocked){status('Vault Locked');if(interactive&&!$('modal').open)unlockMailVault();return;}if(!needsMailSync(cached,prefs,force))return;status('Syncing…');const fresh=await api.sync(a,f);await refreshSummaries();if(token!==loadId)return;updateCache(fresh);delete syncErrors[JSON.stringify([a,f])];status('Up to Date');refreshVisible();}catch(e){if(token===loadId){status(syncErrorState(e.message,navigator.onLine));if(e.message!=='Sync Already Running'){syncErrors[JSON.stringify([a,f])]=e.message;if(force)toast(e.message);}}}finally{if(token===loadId){busy=false;refreshVisible();}}}
// Coalesce background updates, including updates arriving while history is
// loading. Read the persisted cache after the foreground operation completes.
function scheduleMailboxCacheRefresh(){
 clearTimeout(allRefreshTimer);
 const revision=++mailRefreshRevision,a=accountId,f=folder,v=view,switchRevision=accountSwitchRevision;
 const active=()=>vaultState.unlocked&&!lockingView&&revision===mailRefreshRevision&&a===accountId&&f===folder&&v===view&&switchRevision===accountSwitchRevision;
 const defer=()=>busy||bulkBusy||pendingActions.size;
 allRefreshTimer=setTimeout(async()=>{
  if(!active())return;
  if(defer()){scheduleMailboxCacheRefresh();return;}
  const token=loadId;
  const current=()=>active()&&token===loadId&&!defer();
  try{
   if(allAccounts()){
    const parts=new Map(),errors=new Map();
    await forAccounts(accounts,async account=>{try{
     const part=await getAllPart(account.id,v,token);
     if(part)parts.set(account.id,part);
    }catch(e){errors.set(account.id,e.message);}});
    if(!current()){if(active())scheduleMailboxCacheRefresh();return;}
    for(const [id,part] of parts){allCaches.set(id,part);allReadErrors.delete(id);}
    for(const [id,error] of errors)allReadErrors.set(id,error);
    if(!parts.size){updateAllFooter();return;}
    const cache=aggregateCaches();
    // A changed UIDVALIDITY invalidates only the old server snapshot, not
    // the authoritative recent caches. Never keep stale UID identities.
    const reset=serverPage&&[...allCaches].some(([id,part])=>{
     const validity=serverPage.accounts?.[id]?.validity||rows.find(m=>m.accountId===id&&m.folder===part.folder)?.uidValidity;
     return validity&&part.uidValidity&&validity!==part.uidValidity;
    });
    applyBackgroundCache(cache,reset,true);updateAllFooter();
   }else{
    const cache=await api.cache(a,f);
    if(!current()){if(active())scheduleMailboxCacheRefresh();return;}
    if(!cache)return;
    const validity=serverPage?.validity||folderStats.uidValidity||rows[0]?.uidValidity;
    applyBackgroundCache(cache,serverPage&&validity&&cache.uidValidity&&validity!==cache.uidValidity,false);
   }
  }catch{/* Keep the loaded mailbox intact; the next sync will retry. */}
 },180);
}
function applyBackgroundCache(cache,reset,unified){
 const previous=selected,hadBulk=bulkKeys.size,container=$('messages'),atTop=container.scrollTop<=1;
 const previousMembers=conversation&&selected?conversationMembers(conversation,selected):null;
 if(reset){serverPage=null;historyScrollBlocked=false;historyFillBudget=12;}
 const incoming=cache.rows||[];
 const next=serverPage?mergeSyncedMail(rows,incoming,!!serverPage.query):incoming;
 const ordered=unified?orderedMail(next):[...next].sort((a,b)=>b.uid-a.uid);
 updateCache({...cache,rows:ordered});
 if(!selected)conversation=null;
 const nextMembers=conversation&&selected?conversationMembers(conversation,selected):null;
 const conversationChanged=previousMembers&&(!nextMembers||previousMembers.length!==nextMembers.length||previousMembers.some((m,i)=>id(m)!==id(nextMembers[i])||readerContentChanged(m,nextMembers[i])));
 const repaint=!!(conversationChanged||previous&&(!selected||readerContentChanged(previous,selected)));
 const paint=()=>{
  const pane=$('reader'),inner=pane.querySelector('.conversation-reader,.reader-body'),top=pane.scrollTop,innerTop=inner?.scrollTop;
  refreshVisible(false);
  if(repaint||hadBulk||bulkKeys.size){reader();if(selected&&previous&&id(selected)===id(previous)){pane.scrollTop=top;const next=pane.querySelector('.conversation-reader,.reader-body');if(next&&innerTop!==undefined)next.scrollTop=innerTop;}}
 };
 if(atTop){paint();container.scrollTop=0;}else preserveHistoryScroll(paint);
}
async function syncEvent(payload){
 if(syncDetails?.account===payload.accountId)refreshSyncDetailsRecovery();
 const k=JSON.stringify([payload.accountId,payload.folder]);syncStates[k]='Up to Date';delete syncErrors[k];
 // Schedule before the independent summary request so a slow count refresh
 // cannot suppress new mail. For Todo, preserve existing server-search behavior.
 if(view!=='drafts'&&(allAccounts()?includesAccount(payload.accountId)&&(view!=='starred'||!serverPage):payload.accountId===accountId&&payload.folder===folder&&view!=='starred'))scheduleMailboxCacheRefresh();
 await refreshSummaries();if(!vaultState.unlocked)return;
 rail();updateAccountCounts();updateSyncStatus();
}
async function notificationOpen(payload){if(!vaultState.unlocked||!payload?.accountId||$('modal').open)return;const switching=switchAccount(payload.accountId),revision=accountSwitchRevision;await switching;if(!vaultState.unlocked||revision!==accountSwitchRevision||accountId!==payload.accountId||view!=='inbox'||folder!=='INBOX'||$('modal').open)return;if(payload.uid){const m=rows.find(x=>x.uid===payload.uid&&x.uidValidity===payload.uidValidity);if(m)await openMessage(m);else toast('This Message Is No Longer Available in the Cache');}}
async function openMessage(m,keyboard=false){conversation=null;conversationDismissedKey=null;clearBulk();if(m.draftId){if(pendingSend?.draft.draftId===m.draftId){toast('Use Undo to edit this pending message.');return;}const token=++readId;try{const draft=await api.draftGet(m.accountId,m.draftId);if(vaultState.unlocked&&token===readId&&(accountId===m.accountId||accountId==='@all')&&view==='drafts'&&!$('modal').open)compose(draft.original||null,draft.mode,draft);}catch(e){if(vaultState.unlocked&&token===readId)toast(e.message);}return;}selected=m;selectionAnchor=id(m);navigationHistory={key:id(m),order:listThreadRows().map(x=>id(x.m))};heading();listActions();if(!prefs.pane)setPref({pane:true});const token=++readId;list();reader();if(isDemo()){if(prefs.auto_mark_read!==false)m.unread=false;folderStats.unread=rows.filter(x=>x.unread).length;updateFolderCount();list();reader();return;}if(keyboard){await new Promise(resolve=>setTimeout(resolve,120));if(token!==readId)return;}if(current()?.credentialStorage==='vault'&&!vaultState.unlocked){if(!m.mimeVersion||m.headerVersion!==2){m.readError='Unlock the Credential Vault to retrieve this message.';reader();if(await unlockMailVault()&&token===readId&&accountId===m.accountId&&(view==='starred'||folder===m.folder))await openMessage(m);}else reader();return;}try{delete m.readError;if((m.body===undefined||!m.mimeVersion||m.headerVersion!==2||(m.unread&&prefs.auto_mark_read!==false))&&!await authoriseMailAccount(m.accountId))return;if(token!==readId)return;if(m.body===undefined||!m.mimeVersion||m.headerVersion!==2){const data=await api.read(m);if(token!==readId)return;Object.assign(m,data);if(selected&&id(selected)===id(m))Object.assign(selected,data);reader();}if(token!==readId)return;if(m.unread&&prefs.auto_mark_read!==false){await api.action(m,'read');m.unread=false;if(token===readId&&selected&&id(selected)===id(m))selected.unread=false;}if(includesAccount(m.accountId)&&(allAccounts()||folder===m.folder||view==='starred')){const live=rows.find(x=>id(x)===id(m));if(live)Object.assign(live,m);}if(token===readId){if(m.unread===false){folderStats.newUids=(folderStats.newUids||[]).filter(u=>u!==m.uid);folderStats.newCount=folderStats.newUids.length;}await refreshSummaries();try{const c=await api.cache(m.accountId,m.folder);if(token===readId&&c&&view!=='starred'&&!allAccounts()){folderStats=c;}else if(token===readId&&allAccounts()){updateAllUnread(m.accountId,m.folder,c);}}catch{}if(token===readId){refreshVisible();if(!conversation)reader();}}}catch(e){m.readError=e.message;if(token===readId){reader();toast(e.message);}}}
function focusMessageRow(key,retry=true){
 const container=$('messages'),row=[...container.children].find(r=>r.dataset.key===key),target=row?.querySelector('.message')||row;
 if(target?.getClientRects().length){
  target.focus({preventScroll:true});row.scrollIntoView({block:'nearest'});
  if(document.activeElement===target)return;
 }
 // WebKit may refuse button focus, and auto-read may remove the opened
 // row synchronously. In either case hand keyboard focus to the list,
 // rather than leaving it on the previous filter, dialog or divider.
 container.focus({preventScroll:true});
 if(document.activeElement===container||!retry)return;
 // WKWebView can defer focusability until the next rendering opportunity
 // after a modal or DOM replacement. Retry once, only for the same active
 // selection and only if another control has not taken focus in the meantime.
 const previous=document.activeElement,readRevision=readId,loadRevision=loadId;
 requestAnimationFrame(()=>{
  if(!vaultState.unlocked||lockingView||document.hidden||readRevision!==readId||loadRevision!==loadId||document.activeElement!==previous||document.querySelector('dialog[open]'))return;
  if(selected&&id(selected)===key||bulkKeys.has(key))focusMessageRow(key,false);
 });
}
function openFromList(m,keyboard=false){
 const result=openMessage(m,keyboard);if(!m.draftId)focusMessageRow(id(m));return result;
}
function navigateMessages(e){
 if(!['ArrowUp','ArrowDown'].includes(e.key)||e.metaKey||e.ctrlKey||e.altKey||view==='drafts'||bulkBusy)return false;
 const target=e.target,container=$('messages'),inList=container.contains(target);
 if(target.closest?.('.thread-toggle,.message-page-controls')||(!inList&&target!==document.body&&target!==document.documentElement))return false;
 if(!inList&&!selected&&!bulkKeys.size)return false;
 const textSelection=window.getSelection();
 if(textSelection?.isCollapsed===false&&(!inList||container.contains(textSelection.anchorNode)||container.contains(textSelection.focusNode)))return false;
 if(document.querySelector('.account-menu:not([hidden]),.bulk-more-menu,.sync-details-popover,.message-context-menu'))return false;
 const keys=listThreadRows().map(x=>id(x.m)),currentKey=selected?id(selected):target.closest?.('[data-key]')?.dataset.key??selectionAnchor??keys.find(k=>bulkKeys.has(k))??null;
 const previous=navigationHistory?.key===currentKey?navigationHistory.order:[];
 const next=adjacentMessageKey(keys,currentKey,previous,e.key==='ArrowDown'?1:-1);
 const m=rows.find(x=>id(x)===next);
 document.documentElement.dataset.inputMode='arrow';
 if(m){if(e.shiftKey){if(!selectionAnchor)selectionAnchor=currentKey;chooseBulk(m,true);}else openFromList(m,true);}
 else if(e.key==='ArrowDown'){historyFillBudget=12;void loadHistoryNearEnd(true);}
 return true;
}
// Choose from the pre-action filtered order, even if a sync changed the cache meanwhile.
function openAfterRemoval(before,removed){const next=nextAfterRemoval(before,filtered().map(id),removed);const m=rows.find(x=>id(x)===next);if(m){const result=openMessage(m);[...$('messages').children].find(b=>b.dataset.key===next)?.scrollIntoView({block:'nearest'});return result;}selected=null;++readId;render();}
function inTrash(m){return isTrashMessage(m,allAccounts()?allFolders.get(m.accountId):folders);}
function demoMove(m,action,destination){if(action==='permanentDelete'){window.demoMessages=window.demoMessages.filter(x=>x!==m);}else m.folder=destination||({archive:'Archive',trash:'Trash',junk:'Junk',restoreDeleted:'INBOX'})[action];}
function confirmPermanent(count){return confirm('Permanently delete '+count+' '+(count===1?'email':'emails')+'? This cannot be undone.');}
function confirmRestore(count){return confirm('Restore '+count+' '+(count===1?'email':'emails')+' to the original folder? If the original folder is unknown, the email will be restored to its account’s Inbox.');}
async function mutate(m,action,destination){
 if(bulkBusy||!m)return;const oldKey=id(m);if(pendingActions.has(oldKey))return;
 if(action==='trash'&&inTrash(m))action='permanentDelete';
 if(action==='permanentDelete'&&(!inTrash(m)||!confirmPermanent(1)))return;
 if(action==='restoreDeleted'&&(!inTrash(m)||!confirmRestore(1)))return;
 const moving=['archive','trash','junk','move','permanentDelete','restoreDeleted'].includes(action),a=accountId,f=folder,v=view,before=filtered().map(id),wasOpen=selected&&id(selected)===oldKey,token=readId,originalQuery=query,originalUnread=unreadOnly;
 const stillHere=()=>accountId===a&&folder===f&&view===v;pendingActions.add(oldKey);let cacheSaved=true,receipt=null;
 try{if(m.accountId!=='demo'){if(!await authoriseMailAccount(m.accountId)){pendingActions.delete(oldKey);return;}const result=await api.action(m,action,destination);cacheSaved=result?.cacheSaved!==false;receipt=result?.undo;}}catch(e){toast(e.message||String(e));pendingActions.delete(oldKey);return;}
 try{
  if(m.accountId==='demo'&&moving)demoMove(m,action,destination);
  if(action==='trash')recordDeleted(receipt?[receipt]:[],1);else if(moving)invalidateDeleteUndo([m]);
  if(m.accountId!=='demo')await refreshSummaries();
  if(!stillHere())return;
  if(moving){const had=rows.some(x=>x===m||id(x)===oldKey);rows=rows.filter(x=>x!==m&&id(x)!==oldKey);if(had)total=Math.max(0,total-1);if(m.unread&&had&&typeof folderStats.unread==='number')folderStats.unread=Math.max(0,folderStats.unread-1);}
  else{for(const row of [m,...rows.filter(x=>id(x)===oldKey),...(selected&&id(selected)===oldKey?[selected]:[])]){if(action==='star'||action==='unstar')row.star=action==='star';if(action==='read'||action==='unread')row.unread=action==='unread';}}
  if(m.accountId!=='demo'&&cacheSaved&&!allAccounts()){try{const c=await api.cache(a,f);if(stillHere()&&c){folderStats=c;if(moving&&!serverPage&&view!=='starred'){rows=(c.rows||[]).filter(x=>id(x)!==oldKey);total=c.total??total;}}}catch{/* The server action succeeded; a cache error must not suggest retrying it. */}}
  if(!stillHere())return;
  // A background cache update may already have cleared the deleted message.
  // Never override a different message chosen by the user during the request.
  const unchanged=selected?(selected===m||id(selected)===oldKey)&&readId===token:(readId===token||readId===token+1);
  if(allAccounts()&&cacheSaved)await refreshAllCacheAfterAction(m.accountId,m.folder);
  if(!stillHere()||!vaultState.unlocked&&!isDemo())return;
  if(moving&&wasOpen&&unchanged&&!bulkKeys.size&&query===originalQuery&&unreadOnly===originalUnread){await openAfterRemoval(before,[oldKey]);}else{if(moving&&selected&&(selected===m||id(selected)===oldKey)){selected=null;++readId;}render();}if(action==='trash')deleteFeedback(mailActionFeedback(action,1,0,cacheSaved),1);else toast(mailActionFeedback(action,1,0,cacheSaved));
 }finally{pendingActions.delete(oldKey);}
}
let messageMenuKey=null;
function closeMessageMenu(restore=false){const menu=document.querySelector('.message-context-menu');if(!menu)return;menu.remove();const key=messageMenuKey;messageMenuKey=null;if(restore&&key)focusMessageRow(key);}
async function replyFromMenu(m,mode){
 const key=id(m);const opening=openFromList(m),token=readId;await opening;
 if(vaultState.unlocked&&readId===token&&selected&&id(selected)===key&&!$('modal').open)compose(selected,mode);
}
function showMessageMenu(key,x,y){
 closeMessageMenu();closeBulkMenu();if(bulkBusy||!vaultState.unlocked||$('modal').open)return;
 const m=rows.find(r=>id(r)===key);if(!m||m.draftId)return;
 const multi=bulkKeys.has(key)&&bulkKeys.size>0,account=accountId,mailFolder=folder,mailView=view;
 const menu=node('div','app-popover message-context-menu');messageMenuKey=key;menu.setAttribute('role','group');menu.setAttribute('aria-label','Message Actions');
 const action=(label,ic,fn)=>menu.append(button(label,ic,()=>{closeMessageMenu(true);if(!vaultState.unlocked||account!==accountId||mailFolder!==folder||mailView!==view||bulkBusy||$('modal').open)return;const live=rows.find(r=>id(r)===key);if(!live)return;if(multi&&!bulkKeys.has(key))return;fn(live);},'bulk-menu-item'+(label.startsWith('Delete Permanently')?' trash-destructive':'')));
 if(multi){const kind=trashSelectionKind(bulkMessages(),inTrash);for(const [label,ic,op] of [...(kind==='normal'?[['Archive Selected','archive','archive']]:[]),['Mark Selected as Read','mailCheck','read'],['Mark Selected as Unread','mail','unread'],['Add Selected to Todo','todo','star']])action(label,ic,()=>runBulk(op));action('Move Selected to Folder','folder',()=>chooseMove());if(kind==='trash'){menu.append(node('div','trash-menu-divider'));action('Restore to Original Folder','restore',()=>runBulk('restoreDeleted'));action('Delete Permanently','trash',()=>runBulk('permanentDelete'));}else if(kind==='normal')action('Trash Selected','trash',()=>runBulk('trash'));}
 else{
  action('Reply','reply',live=>replyFromMenu(live,'reply'));action('Reply All','replyAll',live=>replyFromMenu(live,'replyAll'));action('Forward','forward',live=>replyFromMenu(live,'forward'));
  action(m.unread?'Mark as Read':'Mark as Unread',readActionIcon(m.unread),live=>mutate(live,live.unread?'read':'unread'));action(m.star?'Remove from Todo':'Add to Todo','todo',live=>mutate(live,live.star?'unstar':'star'));
  action('Move to Folder','folder',live=>chooseMove(live));if(!inTrash(m))action('Archive','archive',live=>mutate(live,'archive'));action('Copy Sender Address','copy',async live=>{try{await navigator.clipboard.writeText(live.address||'');toast('Sender address copied');}catch{toast('Could not copy sender address');}});if(inTrash(m)){menu.append(node('div','trash-menu-divider'));action('Restore to Original Folder','restore',live=>mutate(live,'restoreDeleted'));action('Delete Permanently','trash',live=>mutate(live,'permanentDelete'));}else action('Move to Trash','trash',live=>mutate(live,'trash'));
 }
 document.body.append(menu);menu.style.left=Math.max(8,Math.min(x,innerWidth-menu.offsetWidth-8))+'px';menu.style.top=Math.max(8,Math.min(y,innerHeight-menu.offsetHeight-8))+'px';menu.querySelector('button')?.focus({preventScroll:true});
 menu.onkeydown=e=>{const buttons=[...menu.querySelectorAll('button')],i=buttons.indexOf(document.activeElement);if(e.key==='Escape'){e.preventDefault();e.stopPropagation();closeMessageMenu(true);}else if(['ArrowUp','ArrowDown','Home','End'].includes(e.key)){e.preventDefault();e.stopPropagation();buttons[e.key==='Home'?0:e.key==='End'?buttons.length-1:(i+(e.key==='ArrowDown'?1:buttons.length-1))%buttons.length]?.focus();}else if(e.key==='Tab'){e.preventDefault();e.stopPropagation();closeMessageMenu(true);}};
}
document.addEventListener('pointerdown',e=>{if(!e.target.closest('.message-context-menu'))closeMessageMenu();},true);
window.addEventListener('resize',()=>closeMessageMenu());
function closeBulkMenu(restore=false){const menu=document.querySelector('.bulk-more-menu');if(!menu)return;menu.remove();const trigger=document.querySelector('.bulk-more-trigger');trigger?.setAttribute('aria-expanded','false');if(restore)trigger?.focus({preventScroll:true});}
function showBulkMenu(anchor){if(document.querySelector('.bulk-more-menu')){closeBulkMenu(true);return;}const menu=node('div','app-popover bulk-more-menu');menu.setAttribute('role','group');menu.setAttribute('aria-label','More Message Actions');for(const [label,ic,action] of [['Mark as Unread','mail','unread'],['Add to Todo','todo','star'],['Remove from Todo','todo','unstar'],['Move to Junk','junk','junk']])menu.append(button(label,ic,()=>{closeBulkMenu();runBulk(action);},'bulk-menu-item'));menu.append(button('Move to Folder','folder',()=>{closeBulkMenu();chooseMove();},'bulk-menu-item'),button(bulkSelectionStatus().label,null,()=>{closeBulkMenu();toggleLoadedSelection();},'bulk-menu-item'));document.body.append(menu);anchor.setAttribute('aria-expanded','true');const r=anchor.getBoundingClientRect();menu.style.left=Math.max(8,Math.min(r.right-menu.offsetWidth,innerWidth-menu.offsetWidth-8))+'px';menu.style.top=Math.max(8,Math.min(r.bottom+5,innerHeight-menu.offsetHeight-8))+'px';menu.querySelector('button')?.focus({preventScroll:true});}
function bulkToolbar(){const bar=node('div','bulk-toolbar');bar.setAttribute('role','group');bar.setAttribute('aria-label','Selected Message Actions');const selection=bulkSelectionStatus(),visible=new Set(listThreadRows().map(x=>id(x.m))),hidden=bulkMessages().filter(m=>!visible.has(id(m))).length,label=selection.count+' Selected'+(hidden?' · '+hidden+' hidden':''),scope=selection.scope+(hidden?' · '+hidden+' in collapsed conversations':'');const count=node('span','bulk-count',label);count.title=scope;count.setAttribute('aria-label',scope);count.setAttribute('aria-live','polite');bar.append(count);const kind=trashSelectionKind(bulkMessages(),inTrash);for(const [label,ic,action] of [...(kind==='trash'?[['Restore to Original Folder','restore','restoreDeleted'],['Delete Permanently','trash','permanentDelete']]:kind==='normal'?[['Archive','archive','archive'],['Move to Trash','trash','trash']]:[]),['Mark as Read','mailCheck','read']]){const b=button(label,ic,()=>runBulk(action),'bulk-action',true);b.disabled=bulkBusy;bar.append(b);}const more=button('More Actions','more',e=>showBulkMenu(e.currentTarget),'bulk-action bulk-more-trigger',true);more.setAttribute('aria-expanded','false');more.disabled=bulkBusy;const clear=button('Clear Selection','close',deselectAllMessages,'bulk-action bulk-clear',true);clear.disabled=bulkBusy;bar.append(more,clear);return bar;}
document.addEventListener('click',e=>{if(!e.target.closest('.bulk-more-menu,.bulk-more-trigger'))closeBulkMenu();});window.addEventListener('resize',()=>closeBulkMenu());
document.addEventListener('keydown',e=>{if(e.key==='Escape'&&document.querySelector('.bulk-more-menu')){e.preventDefault();e.stopImmediatePropagation();closeBulkMenu(true);}},true);
function chooseMove(message=null){const items=message?[message]:bulkMessages(),ids=[...new Set(items.map(m=>m.accountId))];if(allAccounts()&&ids.length!==1){toast('Choose messages from one account to move to a custom folder.');return;}const targets=customFolders(allAccounts()?(allFolders.get(ids[0])||[]):folders).filter(f=>!f.specialUse&&f.path!==(message?.folder||folder));const c=modal('Move to Folder');if(!targets.length)c.append(node('p','notice','No other custom folder is available.'));for(const f of targets)c.append(button(f.name,'folder',()=>{$('modal').close();if(message)mutate(message,'move',f.path);else runBulk('move',f.path);},'outline'));}
async function runBulk(action,destination){
 if(bulkBusy)return;const items=bulkMessages();if(!items.length)return;if(items.some(m=>pendingActions.has(id(m)))){toast('A Selected Message Is Still Being Updated');return;}const kind=trashSelectionKind(items,inTrash);if(action==='trash'){if(kind==='mixed'){toast('Select Trash or non-Trash emails separately.');return;}if(kind==='trash')action='permanentDelete';}if(action==='permanentDelete'&&(kind!=='trash'||!confirmPermanent(items.length)))return;if(action==='restoreDeleted'&&(kind!=='trash'||!confirmRestore(items.length)))return;const a=accountId,f=folder,v=view,token=loadId,demo=isDemo(),before=filtered().map(id),keys=items.map(id),moving=['trash','archive','junk','move','permanentDelete','restoreDeleted'].includes(action);const stillHere=()=>a===accountId&&f===folder&&v===view&&token===loadId;
 bulkBusy=true;drawSelection();let next=null;
 try{if(!demo&&!vaultState.unlocked)return;const result=!demo&&api.bulkAction?await groupedBulkAction(items,action,destination):await applySelected(items,async m=>{if(!demo)await api.action(m,action,destination);else{if(action==='star'||action==='unstar')m.star=action==='star';if(action==='read'||action==='unread')m.unread=action==='unread';if(moving)demoMove(m,action,destination);}});const failed=items.map((m,i)=>result.failed.includes(m)?keys[i]:null).filter(Boolean),done=keys.filter(k=>!failed.includes(k));
 if(stillHere()){
  if(!moving){for(const m of rows.filter(m=>done.includes(id(m)))){if(action==='read'||action==='unread')m.unread=action==='unread';if(action==='star'||action==='unstar')m.star=action==='star';}}
  if(moving){const gone=rows.filter((m)=>done.includes(id(m))||items.some((item,i)=>item===m&&done.includes(keys[i])));rows=rows.filter(m=>!gone.includes(m));total=Math.max(0,total-gone.length);if(typeof folderStats.unread==='number')folderStats.unread=Math.max(0,folderStats.unread-gone.filter(m=>m.unread).length);}
  if(!demo){try{const cached=result.cacheSaved===false||allAccounts()?null:await api.cache(a,f);if(stillHere()&&cached){if(!serverPage&&view!=='starred')updateCache(cached);else if(view!=='starred')folderStats=cached;if(moving)rows=rows.filter(m=>!done.includes(id(m)));}}catch{/* Keep confirmed local removals; refresh can be retried independently. */}await refreshSummaries();if(allAccounts()&&result.cacheSaved!==false)for(const m of new Map(items.map(m=>[JSON.stringify([m.accountId,m.folder]),m])).values())await refreshAllCacheAfterAction(m.accountId,m.folder);}else{total=rows.length;folderStats.unread=rows.filter(m=>m.unread).length;}
  if(stillHere()){bulkKeys=pruneMessageKeys(new Set(failed),rows,id);selectionAnchor=null;refreshVisible();reader();if(moving&&!failed.length&&done.length)next=nextAfterRemoval(before,filtered().map(id),done);}
 }if(moving&&action!=='trash')invalidateDeleteUndo(items.filter((_,i)=>done.includes(keys[i])));if(action==='trash'){recordDeleted(result.undo,result.success);deleteFeedback(mailActionFeedback(action,result.success,failed.length,result.cacheSaved),result.success);}else toast(mailActionFeedback(action,result.success,failed.length,result.cacheSaved));
 }catch(e){toast(e.message||'Bulk Action Failed; Refresh Before Retrying');}finally{bulkBusy=false;if(stillHere()){drawSelection();if(next){const m=rows.find(x=>id(x)===next);if(m){await openMessage(m);[...$('messages').children].find(b=>b.dataset.key===next)?.scrollIntoView({block:'nearest'});}}}}
}


$('modal').addEventListener('close',()=>{if(!$('modal').open)closeDiagnostics();});
$('modal').addEventListener('cancel',e=>{if($('modal').getAttribute('aria-busy')==='true')e.preventDefault();});
function technicalInput(n,autocomplete='off'){n.setAttribute('autocorrect','off');n.setAttribute('autocapitalize','none');n.spellcheck=false;n.autocomplete=autocomplete;n.dir='ltr';return n;}
function setting(title,desc,control){const r=node('div','setting'),l=node('div');l.append(node('h3','',title),node('p','',desc));r.append(l,control);return r;}
const shortcutLabels={compose:'Compose',search:'Search Mail',refresh:'Refresh',settings:'Settings',lockVault:'Lock Vault',reply:'Reply',replyAll:'Reply All',forward:'Forward',archive:'Archive',trash:'Move to Trash',selectAll:'Select All',read:'Mark as Read',star:'Add to Todo',sidebar:'Hide Sidebar',pane:'Hide Reading Pane',send:'Send',save:'Save and Close',attach:'Attach Files',link:'Insert Link',bold:'Bold',italic:'Italic',underline:'Underline'};
function applyShortcutHints(){for(const b of document.querySelectorAll('button[aria-label]')){const l=b.getAttribute('aria-label');const d=shortcutDefs.find(d=>shortcutLabels[d[1]]===l||(d[1]==='read'&&l==='Mark as Unread')||(d[1]==='star'&&l==='Remove from Todo')||(d[1]==='sidebar'&&l==='Show Sidebar')||(d[1]==='pane'&&l==='Show Reading Pane'));if(d){const key=shortcutDisplay(shortcutValue(d,prefs));b.title=l+(key==='None'?'':' ('+key+')');}}}
const shortcutObserver=new MutationObserver(()=>applyShortcutHints());shortcutObserver.observe(document.body,{childList:true,subtree:true});
document.addEventListener('keydown',e=>{
 // Recording must get the keys first; the assigned lock shortcut works in every app context.
 if(e.defaultPrevented||e.isComposing||e.target.closest?.('.shortcut-record'))return;
 if(api&&vaultState.unlocked&&vaultLockMatch(e,prefs)){e.preventDefault();e.stopImmediatePropagation();if(!e.repeat)requestVaultLock().catch(error=>toast(error.message));return;}
 if(document.querySelector('.account-vault-dialog[open],.update-dialog[open]')||e.target.closest?.('.message-context-menu'))return;
 const modalOpen=$('modal').open, editor=$('modal').querySelector('.rich-editor'), composer=modalOpen&&!!editor;
 if(modalOpen&&!composer)return;if(composer&&($('modal').getAttribute('aria-busy')==='true'||!$('modal').querySelector('.editor-popover')?.hidden))return;
 const editing=e.target.isContentEditable||/INPUT|TEXTAREA|SELECT/.test(e.target.tagName);
 if(!composer&&(editing||e.target.closest?.('[contenteditable=true]')))return;if(!composer&&bulkBusy)return;if(!composer&&vaultState.unlocked&&shortcutCode(e)==='Meta+KeyZ'){e.preventDefault();e.stopImmediatePropagation();if(!e.repeat)undoLastDelete();return;}if(!composer&&e.key==='Escape'&&bulkKeys.size){e.preventDefault();deselectAllMessages();return;}
 if(!modalOpen&&navigateMessages(e)){e.preventDefault();e.stopImmediatePropagation();return;}
 const d=shortcutMatch(e,prefs,composer?'composer':'mail');
 if(!d){if(composer&&editor.contains(e.target)&&['Meta+KeyB','Meta+KeyI','Meta+KeyU','Ctrl+KeyB','Ctrl+KeyI','Ctrl+KeyU','Meta+KeyK','Ctrl+KeyK'].includes(shortcutCode(e))){e.preventDefault();e.stopImmediatePropagation();}return;}
 if(e.repeat)return;const key=d[1];let action;
 if(composer){if(['bold','italic','underline','link'].includes(key)&&editing&&!editor.contains(e.target))return;const label=shortcutLabels[key];const b=[...$('modal').querySelectorAll('button')].find(b=>(b.getAttribute('aria-label')||b.textContent)===label);if(b&&!b.disabled)action=()=>b.click();}
 else{action={compose:()=>compose(),search:()=>searchInput?.focus(),refresh:()=>load(true,true),settings:()=>settings(),sidebar:toggleSidebar,pane:togglePane,reply:()=>selected&&compose(selected,'reply'),replyAll:()=>selected&&compose(selected,'replyAll'),forward:()=>selected&&compose(selected,'forward'),archive:()=>bulkKeys.size?runBulk('archive'):selected&&mutate(selected,'archive'),trash:()=>bulkKeys.size?runBulk('trash'):selected&&mutate(selected,'trash'),selectAll:selectAllMessages,read:()=>bulkKeys.size?runBulk('read'):selected&&mutate(selected,selected.unread?'read':'unread'),star:()=>bulkKeys.size?runBulk('star'):selected&&mutate(selected,selected.star?'unstar':'star')}[key];}
 if(action){e.preventDefault();e.stopImmediatePropagation();action();}
},true);
let quitting=false,quitDialog=null,mailboxBooting=false,lockingView=false,lockRequest=null,lockStatusPending=false;
function requestVaultLock(){
 if(lockRequest)return lockRequest;
 if(!api||!vaultState.unlocked||lockingView)return Promise.resolve(false);
 lockRequest=(async()=>{const result=await api.vault('lock');if(result.unlocked)throw Error('Vault could not be locked');lockMailboxView();return true;})().finally(()=>{lockRequest=null;});
 return lockRequest;
}
// Native events are primary. Reconcile after focus/resume and periodically in case
// a suspended WebView missed a lock notification. No JS timer controls the vault.
async function reconcileVaultLock(){
 if(!api||!vaultState.unlocked||lockingView||lockStatusPending||(window.__mailaneSmokeActive&&!window.__mailaneMinimizedSmokeActive))return;
 lockStatusPending=true;
 try{const state=await api.vault('lockState');if(!state.unlocked)lockMailboxView();else if(!document.hidden){document.body.classList.remove('vault-resume-check');if(pendingUpdate)showDeferredUpdate();if(updateNotice)positionUpdateNotice();}}catch(e){console.error('Could not verify vault lock state',e.message);if(api.diagnostics)api.diagnostics('record','vaultReconcileFailed').catch(()=>{});}finally{lockStatusPending=false;}
}
function lockMailboxView(){
 if(lockingView)return;clearTimeout(historyFillTimer);historyFillTimer=null;cancelStartupUpdateTimer();dismissPendingUpdate();dismissUpdateNotice();closeMessageMenu();lockingView=true;vaultState={...vaultState,unlocked:false};
 // Invalidate all pending reader/list requests and hide the WebView immediately.
 ++loadId;++readId;++accountSwitchRevision;++summaryRevision;rows=[];selected=null;conversation=null;accounts=[];accountId=null;folders=[];summaries={};folderStats={};syncStates={};syncErrors={};query='';searchInput=null;navigationHistory=null;expandedThreads.clear();bulkKeys.clear();selectionAnchor=null;pendingActions.clear();clearTimeout(allRefreshTimer);allFolders.clear();allCaches.clear();allReadErrors.clear();undoDeletes=[];cancelPendingSend();clearUndoNotice('delete');allowedImages.clear();document.body.classList.add('starting');document.body.classList.remove('vault-resume-check');document.body.classList.add('vault-locking');
 document.querySelectorAll('dialog[open]').forEach(d=>d.close());
 document.querySelectorAll('.app-popover').forEach(p=>p.remove());
 for(const name of ['messages','reader','sidebar','rail-controls','title-leading','title-search','title-actions','modal-content','toast'])$(name)?.replaceChildren();
 // Reload destroys the old editor, pending promises, and all JS references to decrypted mail.
 if(!window.__mailaneSmokeActive)location.reload();
}
function showMailboxGate(){
 document.body.classList.add('starting');theme();const gate=$('vault-gate');gate.hidden=false;gate.replaceChildren();
 const card=node('div','vault-gate-card'),logo=icon('lock'),title=node('h1','',vaultState.exists?'Unlock Mailane':'Set Up Mailane'),form=node('form','vault-form'),error=node('p','error');error.setAttribute('role','alert');
 const create=!vaultState.exists;card.append(logo,title,node('p','notice',create?'Create a master password to protect your emails and credentials. Use at least 12 characters.':'Enter your master password to unlock Mailane.'),form,error);
 const password=technicalInput(field(form,'masterPassword','Master Password','','password'));password.required=true;password.maxLength=1024;password.autocomplete=create?'new-password':'current-password';if(create)password.minLength=12;
 const confirmPassword=create?technicalInput(field(form,'confirmPassword','Confirm Master Password','','password')):null;if(confirmPassword){confirmPassword.required=true;confirmPassword.maxLength=1024;confirmPassword.autocomplete='new-password';}
 const submit=node('button','primary',create?'Create Vault':'Unlock');submit.type='submit';form.append(submit);card.append(node('p','notice','Encrypted credentials. Keep your password safe.'));gate.append(card);
 const touch=!create&&vaultState.touchEnabled&&vaultState.touchAvailable?button('Unlock with Touch ID','fingerprint',()=>attempt('unlockTouch',{}),'vault-touch-inline',true):null;
 if(touch)password.parentElement.append(touch);
 let pending=false;
 const controls=[submit,password,confirmPassword,touch,...form.querySelectorAll('.password-visibility')].filter(Boolean);
 async function attempt(op,data){
  if(pending)return;pending=true;
  for(const n of [password,confirmPassword].filter(Boolean)){n.value='';if(n.type==='text')n.parentElement.querySelector('.password-visibility').click();}
  for(const n of controls)n.disabled=true;error.textContent='';
  try{vaultState=await api.vault(op,data);if(!vaultState.unlocked)throw Error('Mailbox is still locked');await enterMailbox();}
  catch(e){error.textContent=e.message;try{const status=await api.vault('status');if(status.exists!==vaultState.exists){vaultState=status;showMailboxGate();$('vault-gate').querySelector('.error').textContent=e.message;return;}}catch{}}
  finally{data.password='';pending=false;for(const n of controls)n.disabled=false;if(form.isConnected)password.focus();}
 }
 form.onsubmit=e=>{e.preventDefault();if(pending)return;if(create&&password.value!==confirmPassword.value){error.textContent='Passwords do not match.';return;}attempt(create?'create':'unlock',{password:password.value});};
 password.focus();
 if(api?.diagnostics)api.diagnostics('record','vaultUiGate').catch(()=>{});
}
function showMailboxStartupError(error){
 document.body.classList.add('starting');const gate=$('vault-gate');gate.hidden=false;
 const message=node('p','notice',error.message||'Unable to open Mailane');message.setAttribute('role','alert');
 gate.replaceChildren(message,button('Retry',null,()=>location.reload(),'outline'));
}
async function enterMailbox(){
 if(mailboxBooting)return;mailboxBooting=true;
 try{const s=await api.state();if(lockingView||!vaultState.unlocked)return;accounts=s.accounts;summaries=s.summaries||{};prefs={...prefs,...s.prefs};saveGateTheme(prefs.theme);theme();preferenceSaved={...prefs};const switching=switchAccount(prefs.last_account||accounts[0]?.id||null);$('vault-gate').hidden=true;$('vault-gate').replaceChildren();scheduleStartupUpdateCheck();await Promise.all([switching,revealStartupWindow()]);}
 catch(e){if(!lockingView){showMailboxStartupError(e);await revealStartupWindow();}}
 finally{mailboxBooting=false;}
}
async function requestQuit(confirm=(api&&!vaultState.unlocked?vaultState.confirmQuit:prefs.confirm_quit)!==false){
 if(quitting||quitDialog)return;
 const perform=async()=>{if(quitting)return;quitting=true;try{if(closeActiveComposer&&!await closeActiveComposer())return;if(pendingSend?.sending){toast('Wait for the current send to finish.');return;}cancelPendingSend();await api.quit();}catch(e){toast(e.message);}finally{quitting=false;}};
 if(!confirm){await perform();return;}
 const d=node('dialog','quit-dialog'),head=node('div','modal-head'),body=node('div','modal-body'),foot=node('div','modal-foot');head.append(node('h2','','Quit Mailane?'));body.append(node('p','notice','Are you sure you want to quit Mailane?'));d.setAttribute('aria-label','Quit Mailane?');const close=()=>{d.close();d.remove();quitDialog=null;};const cancel=button('Cancel',null,close,'outline'),quit=button('Quit Mailane',null,()=>{close();perform();},'primary');foot.append(cancel,quit);d.append(head,body,foot);document.body.append(d);quitDialog=d;d.oncancel=e=>{e.preventDefault();close();};d.showModal();cancel.focus();
}
(async()=>{
 try{
 if(window.__TAURI__?.event?.listen){const listen=window.__TAURI__.event.listen;
 await listen('mail-vault-changed',e=>{const wasUnlocked=vaultState.unlocked;vaultState={...vaultState,unlocked:!!e.payload.unlocked};if(wasUnlocked&&!vaultState.unlocked&&(!window.__mailaneSmokeActive||e.payload.automatic))lockMailboxView();});
 window.addEventListener('focus',reconcileVaultLock);document.addEventListener('visibilitychange',()=>{if(document.hidden){if(api&&vaultState.unlocked&&(!window.__mailaneSmokeActive||window.__mailaneMinimizedSmokeActive))document.body.classList.add('vault-resume-check');}else reconcileVaultLock();});setInterval(reconcileVaultLock,3000);
 await listen('mail-quit-requested',e=>requestQuit(e.payload!==false));
 await listen('mail-undo-delete',handleUndoDeleteMenu);
 await listen('mail-undo',handleUndoMenu);
 await listen('mail-check-updates',handleCheckUpdatesMenu);
 await listen('mail-sync-start',e=>{if(!vaultState.unlocked)return;const p=e.payload;syncStates[JSON.stringify([p.accountId,p.folder])]='Syncing…';updateSyncStatus();});
 await listen('mail-sync-updated',e=>{if(vaultState.unlocked)syncEvent(e.payload);});
 await listen('mail-delivery-changed',e=>{if(vaultState.unlocked&&syncDetails?.account===e.payload.accountId)refreshSyncDetailsRecovery();else if(vaultState.unlocked&&allAccounts()&&syncDetails)refreshSyncDetailsRecovery();});
 await listen('mail-sync-error',e=>{if(!vaultState.unlocked)return;const p=e.payload;syncStates[JSON.stringify([p.accountId,p.folder])]=syncErrorState(p.error,navigator.onLine);syncErrors[JSON.stringify([p.accountId,p.folder])]=p.error;updateSyncStatus();});
 await listen('mail-notification-open',e=>{if(vaultState.unlocked)notificationOpen(e.payload);});
 }
 if(api){vaultState=await api.vault('status');if(vaultState.unlocked)await enterMailbox();else showMailboxGate();await revealStartupWindow();}
 else {prefs={...prefs,...JSON.parse(localStorage.getItem('mailane-prefs')||'{}')};preferenceSaved={...prefs};await switchAccount(null);}
 }catch(e){showMailboxStartupError(e);await revealStartupWindow();}
 window.addEventListener('online',()=>{updateSyncStatus();if(prefs.auto_sync&&current()&&vaultState.unlocked)load(true);});window.addEventListener('offline',updateSyncStatus);
})();
(async()=>{const win=window.__TAURI__?.window?.getCurrentWindow?.();if(!win)return;try{await win.onCloseRequested(event=>{if(quitting)return;event.preventDefault();requestQuit();});}catch(e){console.error('Could not register quit handler',e);}})();

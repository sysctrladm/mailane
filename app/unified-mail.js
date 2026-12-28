'use strict';
function scopeSyncKeys(){
 if(!allAccounts())return [...new Set([JSON.stringify([accountId,'INBOX']),JSON.stringify([accountId,folder])])];
 return accounts.flatMap(a=>[...new Set(['INBOX',scopeFolder(view,allFolders.get(a.id)||[])].filter(Boolean))].map(f=>JSON.stringify([a.id,f])));
}
async function forAccounts(items,task){
 const pool=[...items],workers=Array.from({length:Math.min(3,pool.length)},async()=>{while(pool.length)await task(pool.shift());});
 await Promise.all(workers);
}
async function combinedDeliverySummary(){
 const results=await Promise.allSettled(accounts.map(a=>api.deliverySummary(a.id)));
 const total={accepted:0,uncertain:0,sending:0};
 for(const r of results)if(r.status==='fulfilled')for(const k of Object.keys(total))total[k]+=Number(r.value?.[k])||0;
 return total;
}
function chooseAccountAction(title,action){
 const c=modal(title,false);
 for(const a of accounts)c.append(button(a.label+' · '+a.email,'mail',()=>{$('modal').close();action(a.id);},'outline'));
 c.append(button('Cancel',null,()=>$('modal').close(),'outline'));
}
function unifiedCurrent(token,v){return vaultState.unlocked&&allAccounts()&&token===loadId&&view===v;}
function aggregateCaches(){
 const parts=[...allCaches.values()];
 return {rows:orderedMail(parts.flatMap(p=>p.rows||[])),total:parts.reduce((n,p)=>n+(p.total??p.rows?.length??0),0),unread:parts.reduce((n,p)=>n+(Number(p.unread)||0),0),syncedAt:parts.length===accounts.length&&parts.length&&parts.every(p=>p.syncedAt)?Math.min(...parts.map(p=>p.syncedAt)):null};
}
function paintAllCaches(){
 if(serverPage)return;
 const previous=selected,cache=aggregateCaches();updateCache(cache);
 refreshVisible();if(previous&&!conversation&&(!selected||readerContentChanged(previous,selected)))reader();
 updateAllFooter();
}
function updateAllFooter(){
 if(allAccounts())$('foot').textContent='All Accounts · '+(view==='drafts'?'Local drafts, not synced':allReadErrors.size?allReadErrors.size+' account(s) could not be fully loaded':'Cached Messages');
}
async function resolveAllFolder(a,v,token,force=false){
 if(v==='inbox')return 'INBOX';
 if(v==='drafts'||v==='starred')return null;
 let fs=allFolders.get(a);
 if(!fs)fs=await api.cachedFolders(a);
 if(force||!fs?.length){try{fs=await api.folders(a);}catch(e){if(!fs?.length)throw e;}}
 if(unifiedCurrent(token,v))allFolders.set(a,fs||[]);
 return scopeFolder(v,fs||[]);
}
async function getAllPart(a,v,token,force=false){
 if(v!=='drafts'&&!allFolders.has(a)){
  if(!unifiedCurrent(token,v))return null;
  try{const fs=await api.cachedFolders(a);if(unifiedCurrent(token,v))allFolders.set(a,fs||[]);}catch{}
 }
 if(!unifiedCurrent(token,v))return null;
 if(v==='drafts'){const drafts=await api.draftList(a);const rows=draftRows(drafts||[],a);return {rows,total:rows.length,unread:0};}
 if(v==='starred'){const rows=await api.starredCache(a)||[];return {rows,total:rows.length,unread:rows.filter(m=>m.unread).length};}
 const f=await resolveAllFolder(a,v,token,force);
 if(!unifiedCurrent(token,v)||!f)return null;
 const cached=await api.cache(a,f);
 return cached?{...cached,folder:f}:{rows:[],total:0,unread:0,folder:f};
}
async function loadAllAccounts(force=false,interactive=false){
 const token=++loadId,v=view,ids=accounts.map(a=>a.id);
 busy=true;serverPage=null;historyScrollBlocked=false;historyFillBudget=12;if(force)$('messages').scrollTop=0;allCaches.clear();allReadErrors.clear();render();
 try{
  await forAccounts(ids,async a=>{
   try{const part=await getAllPart(a,v,token,force);if(unifiedCurrent(token,v)&&part)allCaches.set(a,part);}
   catch(e){if(unifiedCurrent(token,v))allReadErrors.set(a,e.message||String(e));}
  });
  if(!unifiedCurrent(token,v))return;
  paintAllCaches();
  if(v==='drafts')return;
  if(v==='starred'){
   // Cached Todo is immediately usable. Server search is explicit, as with history.
   if(force||interactive||!query.trim()){busy=false;await browseAllAccounts(false,!!query.trim());}
   return;
  }
  await forAccounts(ids,async a=>{
   const part=allCaches.get(a);if(!unifiedCurrent(token,v)||!part?.folder||!needsMailSync(part,prefs,force))return;
   const k=JSON.stringify([a,part.folder]);syncStates[k]='Syncing…';updateSyncStatus();
   try{const fresh=await api.sync(a,part.folder);if(unifiedCurrent(token,v)){allCaches.set(a,{...fresh,folder:part.folder});allReadErrors.delete(a);syncStates[k]='Up to Date';delete syncErrors[k];paintAllCaches();}}
   catch(e){if(unifiedCurrent(token,v)){syncStates[k]=syncErrorState(e.message,navigator.onLine);if(e.message!=='Sync Already Running'){syncErrors[k]=e.message;allReadErrors.set(a,e.message);}}}
  });
  await refreshSummaries();
 }finally{if(unifiedCurrent(token,v)){busy=false;refreshVisible();updateAllFooter();}}
}
function scheduleAllCacheRefresh(){
 clearTimeout(allRefreshTimer);const token=loadId,v=view;
 allRefreshTimer=setTimeout(async()=>{
  if(!unifiedCurrent(token,v)||serverPage)return;
  if(busy||bulkBusy||pendingActions.size){scheduleAllCacheRefresh();return;}
  await forAccounts(accounts,async a=>{try{
   const part=await getAllPart(a.id,v,token);if(unifiedCurrent(token,v)&&part&&!serverPage){allCaches.set(a.id,part);allReadErrors.delete(a.id);}
  }catch(e){if(unifiedCurrent(token,v))allReadErrors.set(a.id,e.message);}});
  if(unifiedCurrent(token,v)&&!serverPage&&!bulkBusy&&!pendingActions.size)paintAllCaches();
 },180);
}
function updateAllUnread(a,f,c){
 const part=allCaches.get(a);
 if(c&&part?.folder===f){allCaches.set(a,{...c,folder:f});folderStats.unread=aggregateCaches().unread;}
}
async function refreshAllCacheAfterAction(a,f){
 try{const token=loadId,v=view;if(!allAccounts())return;const part=allCaches.get(a);if(v==='starred'||part?.folder===f){const next=await getAllPart(a,v,token);if(unifiedCurrent(token,v)&&next){allCaches.set(a,next);const aggregate=aggregateCaches();folderStats.unread=aggregate.unread;if(!serverPage)total=aggregate.total;}}}catch{/* Keep the confirmed local action visible. */}
}
async function browseAllAccounts(continuation,search,automatic=false){
 if(!allAccounts()||!api||busy||bulkBusy||view==='drafts')return;
 const v=view,q=query.trim(),unread=unreadOnly,token=++loadId;
 const previous=continuation?serverPage:null;
 const ids=accounts.map(a=>a.id);
 busy=true;
 try{
  const nextPages={},results=[];let failures=0;
  await forAccounts(ids,async a=>{
   if(!unifiedCurrent(token,v))return;
   const old=previous?.accounts?.[a];
   if(continuation&&!old?.next)return;
   try{
    if(v==='starred'){
     const r=await api.starredPage(a,old?.cursors??null,q,unread);
     if(old&&!historyCursorsAdvanced(old.cursors,r.cursors||[]))throw Error('Todo history cursor did not advance; refresh to retry.');
     nextPages[a]={cursors:r.cursors||[],next:r.cursors?.length||0};failures+=r.failedFolders||0;results.push(...(r.rows||[]));
    }else{
     const f=await resolveAllFolder(a,v,token);if(!f||!unifiedCurrent(token,v))return;
     const r=await api.page(a,f,old?.next||0,old?.validity||allCaches.get(a)?.uidValidity||'',q,unread?'unread':'all');
     if(old?.next&&Number(r.nextCursor)>=old.next)throw Error('Mail history cursor did not advance; refresh to retry.');
     nextPages[a]={next:r.nextCursor||0,validity:r.uidValidity};results.push(...(r.rows||[]));
    }
   }catch(e){failures++;if(unifiedCurrent(token,v))allReadErrors.set(a,e.message||String(e));}
  });
  if(!unifiedCurrent(token,v)||q!==query.trim()||unread!==unreadOnly)return;
  serverPage={query:q,accounts:nextPages,next:Object.values(nextPages).some(p=>p.next)?1:0,failedFolders:failures+(previous?.failedFolders||0),starred:v==='starred'};
  rows=orderedMail(continuation||automatic?mergeMessagePage(rows,results):results);
  if(v==='starred')total=rows.length;
  if(!continuation&&!automatic){clearBulk();selected=null;++readId;}
  if(continuation||automatic)preserveHistoryScroll(()=>{refreshVisible();reader();});else{refreshVisible();reader();$('messages').scrollTop=0;}
  if(failures)toast('Some accounts or folders could not be searched. Refresh to retry.');
 }finally{if(unifiedCurrent(token,v)){busy=false;list();updateFolderCount();updateAllFooter();}}
}
async function groupedBulkAction(items,action,destination){
 let success=0,cacheSaved=true;const failed=[],undo=[];
 for(const [a,group] of groupedMessages(items)){
  if(!vaultState.unlocked||!await authoriseMailAccount(a)){failed.push(...group);continue;}
  for(let start=0;start<group.length;start+=2000){
   const chunk=group.slice(start,start+2000);
   try{const r=await api.bulkAction(chunk,action,destination);const indexes=new Set(r.failed||[]);success+=chunk.length-indexes.size;failed.push(...chunk.filter((m,i)=>indexes.has(i)));cacheSaved=cacheSaved&&r.cacheSaved!==false;undo.push(...(r.undo||[]));}
   catch(e){failed.push(...chunk);cacheSaved=false;}
  }
 }
 return {success,failed,cacheSaved,undo};
}
// Store only server-confirmed move identities in memory. Vault lock clears the
// batch. Never infer destination UIDs from subject, sender or Message-ID.
function undoAccountIdentity(a){
 return a?JSON.stringify([a.id,a.email,a.username,a.imapHost,a.imapPort]):null;
}
function recordDeleted(receipts,success){
 if(!success||!vaultState.unlocked)return;
 clearUndoNotice('delete');
 undoDeletes=(receipts||[]).filter(r=>r?.message?.accountId&&r.destination&&r.originalValidity).map(r=>({...r,identity:undoAccountIdentity(accounts.find(a=>a.id===r.message.accountId))})).filter(r=>r.identity);
}
function invalidateDeleteUndo(items){
 const keys=new Set(items.map(id));
 const remaining=undoDeletes.filter(r=>!keys.has(id(r.message)));
 if(remaining.length===undoDeletes.length)return;
 undoDeletes=remaining;
 if(!remaining.length){clearUndoNotice('delete');return;}
 const label=undoNotices.get('delete')?.el.querySelector('.undo-notice-label');
 if(label)label.textContent=mailActionFeedback('trash',remaining.length);
}
function deleteFeedback(text,success){
 if(!vaultState.unlocked)return;
 clearUndoNotice('delete');
 if(!success||!undoDeletes.length){toast(text+(success?' · Undo unavailable for this server response.':''));return;}
 const count=undoDeletes.length;
 showUndoNotice('delete',text+(count<success?' · '+count+' can be restored':''),10,undoLastDelete,()=>{undoDeletes=[];});
}
async function undoLastDelete(){
 if(!vaultState.unlocked||$('modal').open||bulkBusy||pendingActions.size)return;
 const notice=undoNotices.get('delete');if(notice&&performance.now()>=notice.deadline){undoDeletes=[];clearUndoNotice('delete');}
 if(!undoDeletes.length){toast('No deletion to undo');return;}
 const receipts=undoDeletes;undoDeletes=[];clearUndoNotice('delete');bulkBusy=true;
 let success=0,failed=0;const changed=new Map();
 try{
  for(const receipt of receipts){
   const a=accounts.find(a=>a.id===receipt.message.accountId);
   if(!vaultState.unlocked||!a||undoAccountIdentity(a)!==receipt.identity){failed++;continue;}
   try{
    if(!await authoriseMailAccount(a.id)){failed++;continue;}
    await api.restoreTrash(receipt);success++;
    changed.set(JSON.stringify([a.id,receipt.destination]),[a.id,receipt.destination]);
    changed.set(JSON.stringify([a.id,receipt.message.folder]),[a.id,receipt.message.folder]);
   }catch{failed++;}
  }
  if(vaultState.unlocked){
   for(const [a,f] of changed.values()){if(!vaultState.unlocked)break;try{await api.sync(a,f);}catch{}}
   if(vaultState.unlocked){await refreshSummaries();await load();toast(success+' '+(success===1?'Email':'Emails')+' Restored'+(failed?' · '+failed+' not confirmed; check Trash before retrying':''));}
  }
 }finally{bulkBusy=false;if(vaultState.unlocked)refreshVisible();}
}
function handleUndoDeleteMenu(){
 if(!vaultState.unlocked||$('modal').open)return;
 const focused=document.activeElement;
 if(focused?.isContentEditable||/INPUT|TEXTAREA|SELECT/.test(focused?.tagName||'')||focused?.closest?.('[contenteditable=true]'))return;
 void undoLastDelete();
}

function handleUndoMenu(){
 const focused=document.activeElement;
 if(focused?.isContentEditable||/INPUT|TEXTAREA/.test(focused?.tagName||'')){
  if(!undoActiveComposer?.(focused))document.execCommand('undo');
  return;
 }
 handleUndoDeleteMenu();
}

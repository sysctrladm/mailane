'use strict';
function conversationCurrent(state){return conversation===state&&selected&&id(selected)===state.key&&includesAccount(state.accountId);}
function conversationMembers(state,anchor){
 const merged=new Map();for(const m of [...state.headers,...rows,...state.loaded.values()]){const k=id(m);if(!state.removed.has(k))merged.set(k,{...merged.get(k),...m});}
 // Current list flags are authoritative; retain freshly loaded MIME bodies.
 for(const row of rows){const value=merged.get(id(row));if(value){value.unread=row.unread;value.star=row.star;}}
 return relatedMessages(anchor,[...merged.values()]);
}
async function startConversation(anchor){
 const state={key:id(anchor),accountId:anchor.accountId,headers:[],loaded:new Map(),removed:new Set(),expanded:new Set([id(anchor)]),pending:new Set(),loading:true,searching:false,quotes:new Map(),scope:'Cached and loaded messages · other folders may contain more replies.'};
 conversation=state;reader();
 try{state.headers=isDemo()?window.demoMessages:(await api.conversationHeaders(anchor.accountId,relatedMessages(anchor,rows).flatMap(conversationIds))||[]);}
 catch(e){state.scope='Other cached folders could not be loaded.';}
 finally{state.loading=false;if(conversationCurrent(state))reader();}
}
async function searchConversationServer(state){
 if(!conversationCurrent(state)||state.searching||isDemo())return;
 const ids=[...new Set(conversationMembers(state,selected).flatMap(conversationIds))];
 if(!ids.length){state.scope='No usable Message-ID or reply headers were found.';reader();return;}
 state.searching=true;reader();
 try{if(!await authoriseMailAccount(state.accountId)||!conversationCurrent(state))return;const result=await api.conversationSearch(state.accountId,ids.slice(0,8));if(!conversationCurrent(state))return;state.headers=[...new Map([...state.headers,...(result.rows||[])].map(m=>[id(m),m])).values()];state.scope=`Cached and server results · ${result.foldersSearched||0} folders searched${result.failedFolders?` · ${result.failedFolders} failed`:''}${result.limited?' · Search limit reached':''}. Search may not find every reply.`;}
 catch(e){state.scope='Server search could not finish. Cached conversation is still available.';toast(e.message||String(e));}
 finally{state.searching=false;if(conversationCurrent(state))reader();}
}
async function expandConversationMessage(state,m){
 const key=id(m);if(!conversationCurrent(state))return;
 if(state.expanded.has(key)){state.expanded.delete(key);reader();return;}
 state.expanded.add(key);reader();
 if(key===state.key||state.pending.has(key)||(state.loaded.get(key)?.mimeVersion&&state.loaded.get(key)?.headerVersion===2)||(m.mimeVersion&&m.headerVersion===2)||isDemo())return;
 state.pending.add(key);reader();
 try{if(!await authoriseMailAccount(m.accountId)||!conversationCurrent(state))return;const data=await api.read(m);if(!conversationCurrent(state))return;const fresh={...m,...data};state.loaded.set(key,fresh);}
 catch(e){state.loaded.set(key,{...m,readError:e.message||String(e)});}
 finally{state.pending.delete(key);if(conversationCurrent(state))reader();}
}
async function conversationMessageAction(state,m,action){
 if(!conversationCurrent(state)||state.pending.has(id(m)))return;
 if(id(m)===state.key){await mutate(m,action);return;}
 const moving=['archive','trash','restoreDeleted','permanentDelete'].includes(action);
 if(action==='permanentDelete'&&(!inTrash(m)||!confirmPermanent(1)))return;
 if(action==='restoreDeleted'&&(!inTrash(m)||!confirmRestore(1)))return;
 if(action==='trash'&&inTrash(m))return;
 if((action==='archive'||action==='trash')&&!confirm((action==='archive'?'Archive':'Move to Trash')+' this message only?'))return;
 const key=id(m);state.pending.add(key);reader();let cacheSaved=true,receipt=null;
 try{if(!isDemo()){if(!await authoriseMailAccount(m.accountId)||!conversationCurrent(state))return;const result=await api.action(m,action);cacheSaved=result?.cacheSaved!==false;receipt=result?.undo;if(action==='trash')recordDeleted(receipt?[receipt]:[],1);else if(moving)invalidateDeleteUndo([m]);}if(!conversationCurrent(state))return;
  if(moving){if(isDemo())demoMove(m,action);state.removed.add(key);state.expanded.delete(key);state.loaded.delete(key);const had=rows.some(x=>id(x)===key);rows=rows.filter(x=>id(x)!==key);if(had){total=Math.max(0,total-1);if(m.unread&&typeof folderStats.unread==='number')folderStats.unread=Math.max(0,folderStats.unread-1);}}
  else{const patch=action==='star'||action==='unstar'?{star:action==='star'}:{unread:action==='unread'};Object.assign(m,patch);state.loaded.set(key,m);for(const row of rows.filter(x=>id(x)===key))Object.assign(row,patch);}
  await refreshSummaries();if(conversationCurrent(state)){list();updateFolderCount();}if(action==='trash')deleteFeedback(mailActionFeedback(action,1,0,cacheSaved),1);else toast(mailActionFeedback(action,1,0,cacheSaved));
 }catch(e){toast(e.message||String(e));}finally{state.pending.delete(key);if(conversationCurrent(state))reader();}
}
function conversationView(anchor){
 const state=conversation,root=node('section','conversation-reader');const previous=$('reader')._conversationScroll;if(previous?.key===state.key)root.scrollTop=previous.top;
 root.addEventListener('scroll',()=>{$('reader')._conversationScroll={key:state.key,top:root.scrollTop};},{passive:true});
 const members=conversationMembers(state,anchor),title=directional('h2','message-title conversation-title',anchor.subject),header=node('div','conversation-header');
 header.append(node('span','notice',members.length+' '+(members.length===1?'message':'messages')+' in conversation'),button('Collapse Others',null,()=>{state.expanded=new Set([state.key]);reader();},'outline'));
 if(!isDemo()&&conversationIds(anchor).length){const search=button(state.searching?'Searching…':'Find More Replies','search',()=>searchConversationServer(state),'outline');search.disabled=state.searching||state.loading;header.append(search);}
 root.append(title,header,node('p','conversation-scope',state.loading?'Looking for related cached messages…':state.scope));
 for(const m of members){const key=id(m),open=state.expanded.has(key),card=node('article','conversation-card'),heading=button('',null,()=>expandConversationMessage(state,m),'conversation-card-heading');heading.setAttribute('aria-expanded',String(open));heading.setAttribute('aria-label',(open?'Collapse':'Expand')+' message from '+m.from);const meta=node('span','conversation-meta');meta.append(directional('strong','',m.from||'Unknown Sender'),directional('span','muted',m.folder+' · '+date(m.date)+(m.unread?' · Unread':'')),directional('span','muted',m.subject||''));heading.replaceChildren(avatar(m),meta,icon(open?'down':'chevron'));card.append(heading);if(open){if(key===state.key||m.mimeVersion||m.body!==undefined||isDemo()){const body=renderMessageCard(m,false);for(const [i,d] of [...body.querySelectorAll('.quoted-content')].entries()){const quoteKey=JSON.stringify([key,i]);d.open=state.quotes.get(quoteKey)===true;d.addEventListener('toggle',()=>{if(d.isConnected)state.quotes.set(quoteKey,d.open);});}card.append(body);}else{const p=node('div','conversation-body');p.append(node('p','notice',state.pending.has(key)?'Loading message…':m.readError||'Message body not loaded.'));if(!state.pending.has(key))p.append(button('Load Message',null,()=>{state.expanded.delete(key);expandConversationMessage(state,m);},'outline'));card.append(p);}if(key!==state.key){const actions=node('div','conversation-actions');for(const [label,ic,op] of [[m.unread?'Mark as Read':'Mark as Unread',readActionIcon(m.unread),m.unread?'read':'unread'],[m.star?'Remove from Todo':'Add to Todo','todo',m.star?'unstar':'star'],...(inTrash(m)?[['Restore to Original Folder','restore','restoreDeleted'],['Delete Permanently','trash','permanentDelete']]:[['Archive This Message','archive','archive'],['Trash This Message','trash','trash']])]){const b=button(label,ic,()=>conversationMessageAction(state,m,op),'outline',true);if(ic==='todo'){b.classList.add('todo-action');b.classList.toggle('marked',!!m.star);b.setAttribute('aria-pressed',String(!!m.star));}b.disabled=state.pending.has(key);actions.append(b);}card.append(actions);}}root.append(card);}
 if(previous?.key===state.key)queueMicrotask(()=>{if(root.isConnected)root.scrollTop=previous.top;});return root;
}

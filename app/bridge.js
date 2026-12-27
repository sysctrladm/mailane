'use strict';
// The Tauri global is provided by the native WebKit host, not a downloaded script.
if (window.__TAURI__?.core?.invoke) {
  const call = async (op, data = {}) => {
    try { return await window.__TAURI__.core.invoke('mail_request', {op, data}); }
    catch (error) { throw new Error(typeof error === 'string' ? error : error?.message || 'Native request failed'); }
  };
  window.mailAPI = Object.freeze({
    draftSave: draft => call('draftSave',draft), draftList: accountId => call('draftList',{accountId}),
    draftGet: (accountId,draftId) => call('draftGet',{accountId,draftId}), draftDelete: (accountId,draftId) => call('draftDelete',{accountId,draftId}),
    vault: async (op,data={})=>{try{return await window.__TAURI__.core.invoke('vault_request',{op,data});}catch(e){throw new Error(typeof e==='string'?e:e?.message||'Vault operation failed');}},
    checkUpdates: automatic => window.__TAURI__.core.invoke('check_updates', {automatic}),
    startupReady: () => window.__TAURI__.core.invoke('startup_ready'),
    windowTheme: theme => window.__TAURI__.window.getCurrentWindow().setTheme(theme),
    quit: () => window.__TAURI__.core.invoke('quit_confirmed'),
    recipientSearch: query => call('recipientSearch',{query}), recipientClear: () => call('recipientClear'),
    state: () => call('state'), prefs: p => call('prefs', p), previewSound: tone => call('previewSound', {tone}),
    saveAccount: a => call('saveAccount', a), removeAccount: (id, clearCredentials=true) => call('removeAccount', {id,clearCredentials}),
    folderVisibility:(id,path,hidden)=>call("folderVisibility",{id,path,hidden}), createFolder:(id,name)=>call("createFolder",{id,name}), renameFolder:(id,path,name)=>call("renameFolder",{id,path,name}), deleteFolder:(id,path)=>call("deleteFolder",{id,path}), folders: id => call('folders', {id}), cachedFolders:id=>call('cachedFolders',{id}), syncSummary:()=>call('syncSummary'), ackNew:(id,folder)=>call('ackNew',{id,folder}), cache: (id, folder) => call('cache', {id, folder}),
    sync: (id, folder) => call('sync', {id, folder}), page:(id,folder,before,validity,query,filter)=>call('page',{id,folder,before,validity,query,filter}), bulkAction:(messages,action,destination)=>call('bulkAction',{messages:messages.map(m=>({accountId:m.accountId,folder:m.folder,uid:m.uid,uidValidity:m.uidValidity})),action,destination}), read: m => call('read', m),
    action: (m, action, destination) => call('action', {message:{accountId:m.accountId,folder:m.folder,uid:m.uid,uidValidity:m.uidValidity}, action, ...(destination===undefined?{}:{destination})}),
    restoreTrash: receipt => call('action', {message:receipt.message,action:'restoreTrash',destination:receipt.destination,originalValidity:receipt.originalValidity}),
    diagnostics: (op, event) => window.__TAURI__.core.invoke('diagnostics_request',{op,event:event||''}),
    signature: (id, signature, replies, enabled=true) => call('signature', {id, signature, replies, enabled}),
    deliverySummary: id => call('deliverySummary',{id}),
    deliveryRecovery: id => call('deliveryRecovery',{id}),
    retrySentCopy: (id,deliveryId) => call('retrySentCopy',{id,deliveryId}),
    dismissDelivery: (id,deliveryId) => call('dismissDelivery',{id,deliveryId,confirm:'DISCARD'}),
    conversationHeaders: (id,ids=[]) => call('conversationHeaders',{id,ids:[...new Set(ids)].slice(0,512)}),
    conversationSearch: (id,ids) => call('conversationSearch',{id,ids}),
    starredCache: id => call('starredCache',{id}),
    starredPage: (id,cursors,query,unread) => call('starredPage',{id,cursors,query,unread}),
    forwardAttachments: m => call('forwardAttachments',{message:{accountId:m.accountId,folder:m.folder,uid:m.uid,uidValidity:m.uidValidity}}),
    attachment: (message, index) => call('attachment', {message, index}),
    openLink: url => window.__TAURI__.core.invoke('open_mail_link', {url}),
    fetchRemoteImage: url => window.__TAURI__.core.invoke('fetch_remote_image', {url}),
    pickImage: () => window.__TAURI__.core.invoke('pick_inline_image'),
    saveFile: (name,data) => window.__TAURI__.core.invoke('save_attachment', {name,data}),
    send: (id, message) => call('send', {id, message})
  });
}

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
    state: () => call('state'), prefs: p => call('prefs', p),
    saveAccount: a => call('saveAccount', a), removeAccount: (id, clearCredentials=true) => call('removeAccount', {id,clearCredentials}),
    folders: id => call('folders', {id}), cache: (id, folder) => call('cache', {id, folder}),
    sync: (id, folder) => call('sync', {id, folder}), read: m => call('read', m),
    action: (m, action) => call('action', {message:m, action}),
    signature: (id, signature, replies, enabled=true) => call('signature', {id, signature, replies, enabled}),
    attachment: (message, index) => call('attachment', {message, index}),
    openLink: url => window.__TAURI__.core.invoke('open_mail_link', {url}),
    pickImage: () => window.__TAURI__.core.invoke('pick_inline_image'),
    saveFile: (name,data) => window.__TAURI__.core.invoke('save_attachment', {name,data}),
    send: (id, message) => call('send', {id, message})
  });
}

const {contextBridge,ipcRenderer}=require('electron');
const invoke=async(name,...args)=>{const r=await ipcRenderer.invoke(name,...args);if(!r.ok)throw Error(r.error);return r.value;};
contextBridge.exposeInMainWorld('mailAPI',Object.freeze({state:()=>invoke('state'),prefs:p=>invoke('prefs',p),saveAccount:a=>invoke('account:save',a),removeAccount:id=>invoke('account:remove',id),folders:id=>invoke('folders',id),cache:(id,f)=>invoke('cache',id,f),sync:(id,f)=>invoke('sync',id,f),read:m=>invoke('read',m),action:(m,a)=>invoke('action',m,a),send:(id,m)=>invoke('send',id,m)}));

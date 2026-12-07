const {app,BrowserWindow,ipcMain,safeStorage,Menu,dialog}=require('electron');
const path=require('node:path'),fs=require('node:fs/promises');
const {normalize,sameMailbox,key,checkRef}=require('./model.cjs');
const mail=require('./mail.cjs');
const smoke=process.argv.includes('--smoke-test');
if(smoke){const os=require('node:os');app.setPath('userData',require('node:fs').mkdtempSync(path.join(os.tmpdir(),'mailane-smoke-')));setTimeout(()=>{console.error('Smoke test timed out');app.exit(1);},30000).unref();}
async function smokeTest(){
 try{
  const result=await win.webContents.executeJavaScript(`(async()=>{
   const assert=(ok,msg)=>{if(!ok)throw Error(msg)};
   for(let i=0;i<100&&!document.querySelector('.message');i++)await new Promise(r=>setTimeout(r,100));
   assert(document.title==='Mailane','Wrong title');
   assert(document.querySelectorAll('.message').length===8,'Inbox did not load');
   const logo=document.querySelector('#rail img.logo');
   assert(logo,'Logo element missing');
   try{await logo.decode();}catch(e){throw Error('Logo decode failed: '+logo.src+' ('+e.message+')');}
   assert(logo.complete&&logo.naturalWidth>0&&logo.naturalHeight>0,'Logo did not decode');
   document.querySelector('.message').click();
   assert(document.querySelector('.reader-body h2'),'Reader did not open');
   document.querySelector('#heading-actions button[aria-label="Hide reading pane"]').click();
   assert(document.querySelector('#reader').hidden,'Pane did not hide');
   const state=await window.mailAPI.state();
   assert(state.prefs.pane===false,'Preference did not persist');
   assert(document.querySelector('#rail img.logo')===logo&&logo.isConnected,'Logo was recreated during render');
   assert(logo.complete&&logo.naturalWidth>0,'Logo was lost during render');
   return 'Mailane smoke test passed';
  })()`);
  console.log(result);app.exit(0);
 }catch(e){console.error(e);app.exit(1);}
}

let win, file, state={accounts:[],cache:{},prefs:{ai:false,pane:true,theme:'system'}}, queue=Promise.resolve();
const serial=fn=>{const p=queue.then(fn,fn);queue=p.catch(()=>{});return p;};
async function persist(){const tmp=file+'.tmp';await fs.writeFile(tmp,JSON.stringify(state),{mode:0o600});await fs.rename(tmp,file);}
const publicAccounts=()=>state.accounts.map(({secret,...a})=>a);
const account=id=>{const a=state.accounts.find(a=>a.id===id);if(!a)throw Error('Account not found.');return a;};
const password=a=>{if(!safeStorage.isEncryptionAvailable())throw Error('macOS secure storage is unavailable.');return safeStorage.decryptString(Buffer.from(a.secret,'base64'));};
const bucket=(id,folder)=>JSON.stringify([id,folder]);
function removeCache(id){for(const k of Object.keys(state.cache))if(JSON.parse(k)[0]===id)delete state.cache[k];}
function updateCached(m,patch,remove=false){const c=state.cache[bucket(m.accountId,m.folder)];if(!c)return;const i=c.rows.findIndex(x=>key(x)===key(m));if(i<0)return;if(remove){c.rows.splice(i,1);c.total=Math.max(0,c.total-1);}else Object.assign(c.rows[i],patch);}
function register(name,fn){ipcMain.handle(name,(e,...args)=>{if(!win||e.sender!==win.webContents||e.senderFrame!==win.webContents.mainFrame)throw Error('Invalid sender.');return serial(async()=>{try{return {ok:true,value:await fn(...args)};}catch(err){return {ok:false,error:String(err?.message||'Request failed').slice(0,500)};}});});}
function handlers(){
 register('state',()=>({accounts:publicAccounts(),prefs:state.prefs}));
 register('prefs',async p=>{for(const k of ['ai','pane'])if(typeof p[k]==='boolean')state.prefs[k]=p[k];if(['system','light','dark'].includes(p.theme))state.prefs.theme=p.theme;await persist();return state.prefs;});
 register('account:save',async input=>{const old=input.id?account(input.id):null,a=normalize(input,old);const p=typeof input.password==='string'&&input.password.length?input.password:old?password(old):'';if(!p)throw Error('Enter an app password.');if(!safeStorage.isEncryptionAvailable())throw Error('macOS secure storage is unavailable.');await mail.verify(a,p);a.secret=safeStorage.encryptString(p).toString('base64');if(old){state.accounts[state.accounts.indexOf(old)]=a;if(!sameMailbox(a,old))removeCache(a.id);}else state.accounts.push(a);await persist();return publicAccounts();});
 register('account:remove',async id=>{account(id);state.accounts=state.accounts.filter(a=>a.id!==id);removeCache(id);await persist();return publicAccounts();});
 register('folders',async id=>{const a=account(id);return mail.list(a,password(a));});
 register('cache', (id,folder)=>{account(id);return state.cache[bucket(id,folder)]||null;});
 register('sync',async(id,folder)=>{const a=account(id),k=bucket(id,folder),fresh=await mail.recent(a,password(a),folder),old=new Map((state.cache[k]?.rows||[]).map(m=>[key(m),m]));fresh.rows=fresh.rows.map(m=>({...old.get(key(m)),...m,preview:old.get(key(m))?.preview||''}));state.cache[k]=fresh;await persist();return fresh;});
 register('read',async m=>{checkRef(m);const a=account(m.accountId),data=await mail.read(a,password(a),m);updateCached(m,data);await persist();return data;});
 register('action',async(m,action)=>{checkRef(m);const a=account(m.accountId);await mail.mutate(a,password(a),m,action);updateCached(m,action==='star'||action==='unstar'?{star:action==='star'}:{unread:action==='unread'},['archive','trash'].includes(action));await persist();return true;});
 register('send',async(id,input)=>{const a=account(id);const r=await dialog.showMessageBox(win,{type:'question',buttons:['Cancel','Send'],defaultId:0,cancelId:0,message:'Send this email?',detail:`From: ${a.email}\nTo: ${String(input.to).slice(0,300)}\nSubject: ${String(input.subject).slice(0,200)}`});if(r.response!==1)return {cancelled:true};return mail.send(a,password(a),input);});
}
function create(){win=new BrowserWindow({width:1190,height:820,minWidth:640,minHeight:560,show:false,titleBarStyle:'hiddenInset',backgroundColor:'#f5f5f6',webPreferences:{preload:path.join(__dirname,'preload.cjs'),contextIsolation:true,sandbox:true,nodeIntegration:false,webSecurity:true}});win.webContents.setWindowOpenHandler(()=>({action:'deny'}));win.webContents.on('will-navigate',e=>e.preventDefault());win.webContents.session.setPermissionRequestHandler((_w,_p,cb)=>cb(false));win.webContents.session.webRequest.onBeforeRequest({urls:['http://*/*','https://*/*']},(_d,cb)=>cb({cancel:true}));win.once('ready-to-show',()=>win.show());win.on('closed',()=>{win=null;});if(smoke)win.webContents.once('did-finish-load',smokeTest);win.loadFile(path.join(__dirname,'index.html'));}
if(!app.requestSingleInstanceLock())app.quit();else{app.on('second-instance',()=>{if(win){if(win.isMinimized())win.restore();win.focus();}});app.whenReady().then(async()=>{file=path.join(app.getPath('userData'),'mail-state.json');await fs.mkdir(path.dirname(file),{recursive:true,mode:0o700});try{state=JSON.parse(await fs.readFile(file,'utf8'));}catch(e){if(e.code!=='ENOENT'){dialog.showErrorBox('Could not open mail data','Your local data could not be read. It has not been overwritten.');app.quit();return;}}handlers();Menu.setApplicationMenu(Menu.buildFromTemplate([{role:'appMenu'},{role:'editMenu'},{role:'viewMenu'},{role:'windowMenu'}]));create();app.on('activate',()=>{if(!win)create();});}).catch(e=>{dialog.showErrorBox('Startup error',String(e.message));app.quit();});}

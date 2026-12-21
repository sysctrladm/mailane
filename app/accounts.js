'use strict';
function removeAccountForm(a){
 if(pendingSend?.draft.accountId===a.id){toast('Finish or undo the pending send before removing this account.');return;}
 const c=modal('Remove Account',false),d=$('modal');
 c.append(node('p','notice',`Remove ${a.label} (${a.email}) from Mailane? Its local cache and drafts will be deleted. Mail on the server is not affected.`));
 const label=node('label','setting credential-cleanup'),desc=node('div'),check=node('input');check.type='checkbox';check.checked=true;check.setAttribute('aria-label','Clear Account Credentials');desc.append(node('h3','','Clear Stored Credentials'),node('p','','Delete Mailane’s stored credentials for this account only. Other accounts and apps are not affected.'));label.append(desc,check);c.append(label);
 const note=node('p','notice','');note.hidden=true;c.append(note);check.onchange=()=>{note.hidden=check.checked;note.textContent='Any saved password will remain in its Local Vault. It will not be reused automatically if the account is added again.';};
 const error=node('p','error');error.setAttribute('role','alert');c.append(error);
 const foot=node('div','account-footer modal-foot'),cancel=button('Cancel',null,settings,'outline'),remove=button('Remove Account',null,async()=>{remove.disabled=cancel.disabled=check.disabled=true;d.setAttribute('aria-busy','true');error.textContent='';try{if(check.checked&&a.credentialStorage==='vault'&&!await authoriseMailAccount(a.id)){remove.disabled=cancel.disabled=check.disabled=false;return;}const next=await api.removeAccount(a.id,check.checked);if(!vaultState.unlocked||!c.isConnected||!d.open)return;accounts=next;prefs.default_account=senderFor(accounts,null,null,prefs.default_account);if(accountId===a.id)await switchAccount(accounts[0]?.id);else render();if(vaultState.unlocked&&c.isConnected&&d.open){settings('Mail Accounts');toast('Account Removed');}}catch(e){error.textContent=e.message;remove.disabled=cancel.disabled=check.disabled=false;}finally{if(c.isConnected&&d.open)d.removeAttribute('aria-busy');}},'outline danger');foot.append(cancel,remove);$('modal-content').append(foot);
}
let passwordFieldId=0;
function field(form,name,label,value='',type='text'){
 const n=node(type==='textarea'?'textarea':'input');if(type!=='textarea')n.type=type;n.name=name;n.value=value;
 if(type!=='password'){const l=node('label','field',label);l.append(n);form.append(l);return n;}
 const group=node('div','field'),l=node('label','',label),wrap=node('div','vault-password-control');n.id='mailane-password-'+(++passwordFieldId);n.dataset.passwordField='true';l.htmlFor=n.id;
 const eye=button('Show Password','eye',()=>{if(n.disabled)return;const reveal=n.type==='password';n.type=reveal?'text':'password';eye.replaceChildren(icon(reveal?'eyeOff':'eye'));const title=reveal?'Hide Password':'Show Password';eye.title=title;eye.setAttribute('aria-label',title);eye.setAttribute('aria-pressed',String(reveal));},'password-visibility',true);
 eye.setAttribute('aria-pressed','false');wrap.append(n,eye);group.append(l,wrap);form.append(group);return n;
}
// The whole mailbox, not only network credentials, requires an unlocked vault.
async function unlockMailVault(){
 if(!api?.vault||isDemo())return true;
 if(lockingView)return false;
 // Only request the native lock bit; never replace the full UI state with a late status response.
 try{const state=await api.vault('lockState');if(lockingView)return false;if(!state.unlocked){lockMailboxView();return false;}return vaultState.unlocked;}catch(e){if(!lockingView)toast(e.message);return false;}
}
async function authoriseMailAccount(id){
 if(isDemo()||!api)return true;
 if(!accounts.some(a=>a.id===id))return false;
 return unlockMailVault();
}
function accountTestProgress(save,active){
 save.classList.toggle('is-testing',active);save.replaceChildren(...(active?[icon('spinner')]:[]),node('span','',active?'Testing…':'Test and Save'));save.setAttribute('aria-busy',String(active));
}
function accountForm(a){
 if(a&&pendingSend?.draft.accountId===a.id){toast('Finish or undo the pending send before editing this account.');return;}
 const c=modal(a?'Edit Account':'Add Mail Account',false),d=$('modal'),f=node('form','account-form');d.classList.add('account-dialog');f.id='mail-account-form';
 c.append(node('p','notice','Use your mail login password, or an app-specific password if your provider requires one (Gmail, iCloud or Yahoo). Microsoft OAuth is not supported yet. Both servers are tested before saving.'),f);
 const email=technicalInput(field(f,'email','Email Address',a?.email,'email'),'email');email.required=true;
 const names=node('div','two');f.append(names);field(names,'label','Account Nickname',a?.label).dir='auto';field(names,'displayName','Sender Display Name',a?.displayName).dir='auto';
 const user=technicalInput(field(f,'username','Login Username (Optional)',a?.username),'username');
 const pw=technicalInput(field(f,'password','Password','','password'),'current-password');pw.required=!a;if(a)pw.placeholder='Leave blank to keep current password';

 const grid=node('div','server-grid');f.append(grid);
 const ih=technicalInput(field(grid,'imapHost','IMAP Server (TLS)',a?.imapHost)),ip=field(grid,'imapPort','IMAP Port',a?.imapPort||993,'number'),sh=technicalInput(field(grid,'smtpHost','SMTP Server',a?.smtpHost)),sp=field(grid,'smtpPort','SMTP Port',a?.smtpPort||587,'number');
 for(const n of [ih,ip,sh,sp])n.required=true;for(const n of [ip,sp]){n.min='1';n.max='65535';n.step='1';}for(const n of [ih,sh])n.setAttribute('inputmode','url');
 const sec=node('label','setting tls-setting'),details=node('span','tls-details');details.append(node('strong','','SMTP Implicit TLS'),node('small','','Usually port 465; otherwise use STARTTLS (typically 587).'));const sc=node('input');sc.type='checkbox';sc.name='smtpSecure';sc.className='toggle';sc.checked=a?.smtpSecure||false;sc.setAttribute('aria-label','SMTP Implicit TLS');sec.append(details,sc);f.append(sec);
 const providers={'gmail.com':['imap.gmail.com','smtp.gmail.com',587],'googlemail.com':['imap.gmail.com','smtp.gmail.com',587],'icloud.com':['imap.mail.me.com','smtp.mail.me.com',587],'me.com':['imap.mail.me.com','smtp.mail.me.com',587],'mac.com':['imap.mail.me.com','smtp.mail.me.com',587],'yahoo.com':['imap.mail.yahoo.com','smtp.mail.yahoo.com',465],'fastmail.com':['imap.fastmail.com','smtp.fastmail.com',465]};
 email.addEventListener('change',()=>{const p=providers[email.value.toLowerCase().split('@')[1]];if(p){if(!ih.value)ih.value=p[0];if(!sh.value){sh.value=p[1];sp.value=p[2];sc.checked=p[2]===465;}}});
 const foot=node('div','account-footer'),feedback=node('div','connection-feedback'),err=node('div','error'),progress=node('div','connection-progress'),actions=node('div','modal-foot'),save=node('button','primary account-test-save','Test and Save'),cancel=button('Cancel',null,()=>{pw.value='';d.close();});
 err.setAttribute('role','alert');progress.setAttribute('role','status');progress.setAttribute('aria-live','polite');feedback.hidden=true;feedback.append(progress,err);save.type='submit';save.setAttribute('form',f.id);actions.append(cancel,save);foot.append(feedback,actions);$('modal-content').append(foot);email.focus({preventScroll:true});
 d.oncancel=e=>{if(d.getAttribute('aria-busy')==='true')e.preventDefault();else pw.value='';};
 f.onsubmit=async e=>{
  e.preventDefault();if(save.disabled)return;if(!api){feedback.hidden=false;err.textContent='Account connections require the packaged macOS app.';return;}
  const input=Object.fromEntries(new FormData(f));if(pw.type==='text')pw.parentElement.querySelector('.password-visibility').click();input.credentialStorage='vault';input.smtpSecure=sc.checked;if(a)input.id=a.id;
  const controls=[...f.elements,save,cancel];for(const control of controls)control.disabled=true;
  feedback.hidden=false;d.setAttribute('aria-busy','true');err.textContent='';let timer,result;const formCurrent=()=>f.isConnected&&d.open;
  try{if(!vaultState.unlocked)throw Error('Unlock Mailane first.');
  accountTestProgress(save,true);const start=Date.now();progress.textContent='Checking IMAP and SMTP… (up to 30 seconds)';
  timer=setInterval(()=>{const seconds=Math.floor((Date.now()-start)/1000);progress.textContent=seconds<30?`Checking IMAP and SMTP… ${seconds}s / 30s`:'Finishing account setup… Waiting for the mail servers.';},1000);
  const next=await api.saveAccount(input);if(!vaultState.unlocked||!formCurrent())return;accounts=next;prefs.default_account=senderFor(accounts,null,null,prefs.default_account);result=a?accounts.find(x=>x.id===a.id):accounts.at(-1);if(!result)throw Error('Account save returned no account.');}
  catch(e){err.textContent=e.message||'Could not verify account. Please try again.';}
  finally{input.password='';clearInterval(timer);progress.textContent='';feedback.hidden=!err.textContent;for(const control of controls)control.disabled=false;accountTestProgress(save,false);if(formCurrent()){d.removeAttribute('aria-busy');if(!result)save.focus({preventScroll:true});}else pw.value='';}
  if(result&&vaultState.unlocked&&formCurrent()){pw.value='';d.close();toast('Account Saved');await switchAccount(result.id);}
 };
}

function customFolders(fs){return fs.filter(f=>f.path?.toUpperCase()!=='INBOX'&&!['\\Sent','\\Drafts','\\Archive','\\Trash','\\Junk'].includes(f.specialUse));}
function hiddenFolder(f){return (prefs.hidden_folders?.[accountId]||[]).includes(f.path);}
function applyFolderSnapshot(account, next, renamedFrom=null, renamedTo=null){
 if(account!==accountId||!vaultState.unlocked||!Array.isArray(next))return false;
 folders=next;
 if(view==='custom'&&folder===renamedFrom&&renamedTo&&folders.some(f=>f.path===renamedTo))pickFolder(renamedTo,'custom');
 else if(view==='custom'&&!folders.some(f=>f.path===folder))pickFolder('INBOX');
 else rail();
 return true;
}
function showFolders(){if(allAccounts()){chooseAccountAction('Manage Folders',async id=>{await switchAccount(id);showFolders();});return;}const c=modal('Manage Folders',false),d=$('modal'),a=accountId,err=node('p','error'),listBox=node('div','managed-folders');
 const top=node('div','folder-manager-head');top.append(node('p','notice','Custom folders for '+(current()?.label||'this account')+'. Standard folders remain in the sidebar.'),button('Add Folder',null,()=>folderEditor(null),'primary'));c.append(top,err,listBox);
 const draw=()=>{listBox.replaceChildren();for(const f of customFolders(folders)){const actions=node('div','folder-manager-actions'),hide=button(hiddenFolder(f)?'Show':'Hide',null,async()=>{hide.disabled=true;try{const hidden=await api.folderVisibility(a,f.path,!hiddenFolder(f));if(a===accountId&&vaultState.unlocked&&listBox.isConnected){prefs.hidden_folders=hidden;rail();draw();}}catch(e){err.textContent=e.message;hide.disabled=false;}},'outline');actions.append(button('Open',null,()=>{d.close();pickFolder(f.path,'custom');},'outline'));if(!f.specialUse){actions.append(hide,button('Edit',null,()=>folderEditor(f),'outline'),button('Delete',null,()=>folderDelete(f),'outline danger'));}else actions.append(node('span','muted','Server Folder'));const r=setting(f.name, f.specialUse?'Managed by Provider':hiddenFolder(f)?'Hidden from Sidebar':'Visible in Sidebar',actions);r.classList.add('managed-folder');listBox.append(r);}if(!listBox.children.length)listBox.append(node('p','notice','No Custom Folders Yet'));};draw();
 const foot=node('div','account-footer modal-foot'),refresh=button('Refresh Folders',null,async()=>{refresh.disabled=true;err.textContent='';try{const fs=await api.folders(a);if(listBox.isConnected&&applyFolderSnapshot(a,fs))draw();}catch(e){err.textContent=e.message;}finally{refresh.disabled=false;}},'outline');foot.append(refresh,button('Done',null,()=>d.close(),'primary'));$('modal-content').append(foot);
}
function folderEditor(f){const a=accountId,c=modal(f?'Edit Folder':'Add Folder',false),d=$('modal'),form=node('form');c.append(form);const name=field(form,'name','Folder Name',f?.name||'');name.required=true;name.maxLength=120;name.dir='auto';const error=node('p','error');error.setAttribute('role','alert');form.append(error);const footer=node('div','account-footer modal-foot'),cancel=button('Cancel',null,showFolders,'outline'),save=button(f?'Save Changes':'Add Folder',null,()=>form.requestSubmit(),'primary');footer.append(cancel,save);$('modal-content').append(footer);form.onsubmit=async e=>{e.preventDefault();if(save.disabled)return;save.disabled=cancel.disabled=name.disabled=true;d.oncancel=e=>e.preventDefault();try{const result=f?await api.renameFolder(a,f.path,name.value):await api.createFolder(a,name.value);if(a===accountId&&vaultState.unlocked&&form.isConnected){prefs.hidden_folders=result.hiddenFolders;applyFolderSnapshot(a,result.folders,f?.path,result.path);showFolders();}}catch(e){error.textContent=e.message;}finally{save.disabled=cancel.disabled=name.disabled=false;d.oncancel=null;}};name.focus();}
function folderDelete(f){const a=accountId,c=modal('Delete Folder',false),d=$('modal'),error=node('p','error');c.append(node('p','notice','Delete “'+f.name+'” from the mail server? Only empty custom folders can be deleted. This cannot be undone.'),error);const footer=node('div','account-footer modal-foot'),cancel=button('Cancel',null,showFolders,'outline'),remove=button('Delete Folder',null,async()=>{remove.disabled=cancel.disabled=true;d.oncancel=e=>e.preventDefault();try{const result=await api.deleteFolder(a,f.path);if(a===accountId&&vaultState.unlocked&&error.isConnected){prefs.hidden_folders=result.hiddenFolders;applyFolderSnapshot(a,result.folders);showFolders();}}catch(e){error.textContent=e.message;}finally{remove.disabled=cancel.disabled=false;d.oncancel=null;}},'outline danger');footer.append(cancel,remove);$('modal-content').append(footer);}
function signatureForm(a){const c=modal('Signature',false),editor=richEditor(a.signature||''),d=$('modal');d.classList.add('compose-dialog');c.append(node('p','notice','Signature for '+a.label+' · '+a.email),editor.wrap);const check=node('input');check.type='checkbox';check.checked=!!a.signatureReplies;const label=node('label','setting','Include in Replies and Forwards');label.append(check);const enabled=node('input');enabled.type='checkbox';enabled.checked=a.signatureEnabled!==false;const enableLabel=node('label','setting','Enable Signature');enableLabel.append(enabled);c.prepend(enableLabel);c.append(label);const err=node('div','error'),foot=node('div','account-footer modal-foot'),save=button('Save Signature',null,async()=>{if(editor.pending())return;save.disabled=true;try{const next=await api.signature(a.id,editor.html(),check.checked,enabled.checked);if(!vaultState.unlocked||!c.isConnected||!d.open)return;accounts=next;settings('Mail Accounts');toast('Signature Saved');}catch(e){err.textContent=e.message;}finally{save.disabled=false;}},'primary');c.append(err);foot.append(button('Cancel',null,()=>{if(!editor.pending())settings();},'outline'),save);$('modal-content').append(foot);d.oncancel=e=>{e.preventDefault();if(!editor.dismissTransient())settings();};}

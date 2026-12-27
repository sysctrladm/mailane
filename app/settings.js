'use strict';
// The Settings shell has its own fixed size, independent of the current page.
function settingsScroller(parent){return parent.querySelector('.settings-section')||parent.querySelector('.modal-body');}
const settingsNavigation=[['General','settings'],['Mail Accounts','mail'],['Credential Vault','lock'],['Appearance','appearance'],['Keyboard Shortcuts','keyboard'],['Synchronisation','refresh'],['Notifications','bell'],['Diagnostics','activity'],['About','info']];
function settings(tab='General'){if(typeof tab!=='string')tab='General';const outer=modal('Settings',false),layout=node('div','settings-layout'),nav=node('nav','settings-nav'),c=node('section','settings-section');$('modal').classList.add('settings-dialog');outer.append(layout);layout.append(nav,c);for(const [name,ic] of settingsNavigation){const b=button(name,ic,()=>settings(name),'settings-tab'+(tab===name?' active':''));b.setAttribute('aria-current',tab===name?'page':'false');nav.append(b);}if(tab==='Keyboard Shortcuts'){shortcutSettings(c);settingsFooter();return;}$('modal').querySelector('.modal-head h2').tabIndex=-1;$('modal').querySelector('.modal-head h2').focus({preventScroll:true});if(tab==='General'){c.append(node('h3','','General'));const quit=node('input');quit.type='checkbox';quit.checked=prefs.confirm_quit!==false;quit.setAttribute('aria-label','Confirm Before Quitting');quit.onchange=async()=>{if(!await setPref({confirm_quit:quit.checked}))quit.checked=prefs.confirm_quit!==false;};c.append(setting('Confirm Before Quitting','Ask for confirmation before quitting Mailane.',quit));const delay=node('select');delay.setAttribute('aria-label','Send Delay');for(const n of SEND_DELAYS)delay.append(new Option(n?n+' seconds':'Off',String(n)));delay.value=String(sendDelay(prefs.send_delay));delay.onchange=async()=>{await setPref({send_delay:Number(delay.value)});delay.value=String(sendDelay(prefs.send_delay));};c.append(setting('Send Delay','Time to undo sending before Mailane contacts the mail server.',delay));recipientHistorySettings(c);updateSettings(c);}if(tab==='Mail Accounts')mailAccountSettings(c);if(tab==='Credential Vault')vaultSettings(c);if(tab==='Diagnostics')diagnosticsSettings(c);if(tab==='Appearance'){c.append(node('h3','','Appearance'));const pane=node('input');pane.type='checkbox';pane.checked=prefs.pane;pane.onchange=()=>setPref({pane:pane.checked});pane.setAttribute('aria-label','Show Reading Pane');c.append(setting('Reading Pane','Show or hide the reader.',pane));const position=node('select');position.append(new Option('Right','right'),new Option('Bottom','bottom'));position.value=prefs.reader_position==='bottom'?'bottom':'right';position.setAttribute('aria-label','Reading Pane Position');position.onchange=async()=>{if(!await setPref({reader_position:position.value}))position.value=prefs.reader_position==='bottom'?'bottom':'right';};c.append(setting('Reading Pane Position','Place the reader beside or below the message list.',position));const sidebar=node('input');sidebar.type='checkbox';sidebar.checked=prefs.sidebar;sidebar.onchange=()=>setPref({sidebar:sidebar.checked});sidebar.setAttribute('aria-label','Show Sidebar');c.append(setting('Folder Sidebar','Show or hide folder navigation.',sidebar));const th=node('select');for(const x of ['system','light','dark'])th.append(new Option(x[0].toUpperCase()+x.slice(1),x));th.value=prefs.theme;th.onchange=()=>setPref({theme:th.value});const density=node('select');density.append(new Option('Compact','compact'),new Option('Comfortable','comfortable'),new Option('Spacious','spacious'));density.setAttribute('aria-label','Message List Density');density.value=appearanceValues(prefs).density;density.onchange=async()=>{await setPref({compact:density.value==='compact',spacious:density.value==='spacious'});density.value=appearanceValues(prefs).density;};const uiFont=appearanceFontSelect('Interface Font Size','interface_font_size',[12,13,14,15,16],13),readingFont=appearanceFontSelect('Reading Font Size','reading_font_size',[12,13,14,15,16,18,20],14);const avatars=appearanceToggle('Show Sender Avatars','show_sender_avatars'),preview=appearanceToggle('Show Message Preview','show_message_preview');const senderMode=node('select');senderMode.append(new Option('Resolved Name','name'),new Option('Email Address','email'));senderMode.value=prefs.sender_email_only===true?'email':'name';senderMode.setAttribute('aria-label','Sender Display');senderMode.onchange=async()=>{await setPref({sender_email_only:senderMode.value==='email'});senderMode.value=prefs.sender_email_only===true?'email':'name';};const mark=node('input');mark.type='checkbox';mark.checked=prefs.auto_mark_read!==false;mark.setAttribute('aria-label','Automatically Mark as Read');mark.onchange=()=>setPref({auto_mark_read:mark.checked});c.append(setting('Automatically Mark as Read','Mark emails as read when opened.',mark));const group=node('select');group.append(new Option('Normal View','normal'),new Option('Conversation View','conversation'));group.value=prefs.group_conversations===true?'conversation':'normal';group.setAttribute('aria-label','Message List View');group.onchange=async()=>{conversation=null;expandedThreads.clear();if(!await setPref({group_conversations:group.value==='conversation'}))group.value=prefs.group_conversations===true?'conversation':'normal';};c.append(setting('Message List View','Display emails individually or group related replies.',group));c.append(setting('Theme','Follow macOS or choose your own.',th),setting('Interface Font Size','Adjust sidebar, message list and toolbar text.',uiFont),setting('Reading Font Size','Adjust the email body independently.',readingFont),setting('Sender Display','Choose how senders appear in the message list.',senderMode),setting('Show Sender Avatars','Display circular sender initials in the message list.',avatars),setting('Show Message Preview','Display a short preview beneath the subject.',preview),setting('Message Density','Choose how messages appear in the list.',density),setting('Reset Appearance','Restore font sizes, list density and message display options.',button('Reset Appearance',null,async()=>{await setPref({interface_font_size:13,reading_font_size:14,compact:true,spacious:false,show_sender_avatars:false,show_message_preview:false,sender_email_only:false});senderMode.value=prefs.sender_email_only===true?'email':'name';avatars.checked=prefs.show_sender_avatars===true;preview.checked=prefs.show_message_preview===true;uiFont.value=String(appearanceValues(prefs).interfaceFont);readingFont.value=String(appearanceValues(prefs).readingFont);density.value=appearanceValues(prefs).density;},'outline')),setting('Message List Size','Restore default pane proportions.',button('Reset Layout',null,()=>setPref({list_width:null,list_height:null}),'outline')));}if(tab==='Synchronisation'||tab==='Notifications')syncSettings(c,tab);if(tab==='About')aboutSettings(c);settingsFooter();}

function mailAccountSettings(c){
 c.classList.add('mail-account-settings');
 c.append(node('h3','','Mail Accounts'));
 const selected=senderFor(accounts,null,null,prefs.default_account);
 for(const a of accounts){
  const actions=node('div','account-buttons');
  actions.append(button('Signature',null,()=>signatureForm(a),'outline'),button('Edit',null,()=>accountForm(a),'outline'),button('Remove',null,()=>removeAccountForm(a),'outline danger'));
  const row=setting(a.label,a.email,actions);row.classList.add('mail-account-row');
  const badge=a.id===selected
   ?node('span','default-account-control default-account-label','Default')
   :button('Set as Default',null,async()=>{
      const controls=[...c.querySelectorAll('button.default-account-control')];
      controls.forEach(b=>b.disabled=true);
      const saved=await setPref({default_account:a.id});
      if(c.isConnected&&$('modal').open&&vaultState.unlocked){
       const scroll=c.scrollTop;settings('Mail Accounts');
       const section=$('modal').querySelector('.settings-section');section.scrollTop=scroll;
       if(saved)section.querySelector('.default-account-label')?.focus({preventScroll:true});
      }
    },'outline default-account-control');
  if(a.id===selected){badge.tabIndex=-1;badge.setAttribute('aria-label','Default Account');}
  else badge.setAttribute('aria-label','Set '+a.label+' as Default');
  row.firstElementChild.append(badge);c.append(row);
 }
 c.append(button('Add Account',null,()=>accountForm(),'primary add-account-setting'));
}
function recipientHistorySettings(c){
 c.append(node('h3','','Recipient Suggestions'));
 const enabled=node('input');enabled.type='checkbox';enabled.checked=prefs.recipient_suggestions!==false;enabled.setAttribute('aria-label','Automatic Suggestions');
 enabled.onchange=async()=>{enabled.disabled=true;await setPref({recipient_suggestions:enabled.checked});enabled.checked=prefs.recipient_suggestions!==false;enabled.disabled=false;};
 const clear=button('Clear History',null,async()=>{
  if(!confirm('Clear learned email addresses from all accounts? Mail messages will not be deleted.'))return;
  clear.disabled=true;try{if(!api?.recipientClear)throw Error('Recipient history requires the packaged app.');await api.recipientClear();if(vaultState.unlocked)toast('Recipient History Cleared');}catch(e){if(vaultState.unlocked)toast(e.message);}finally{clear.disabled=false;}
 },'outline danger');
 c.append(setting('Automatic Suggestions','Learn email addresses from sent and received mail on this Mac.',enabled),setting('Clear Recipient History','Remove learned addresses without deleting your emails.',clear));
}

function appearanceToggle(label,key){
 const field=node('input');field.type='checkbox';field.setAttribute('aria-label',label);field.checked=prefs[key]===true;field.onchange=async()=>{await setPref({[key]:field.checked});field.checked=prefs[key]===true;};return field;
}
function appearanceFontSelect(label,key,values,defaultValue){
 const select=node('select');select.setAttribute('aria-label',label);for(const n of values)select.append(new Option(n+' px'+(n===defaultValue?' (Default)':''),n));const refresh=()=>{select.value=String(values.includes(prefs[key])?prefs[key]:defaultValue);};refresh();select.onchange=async()=>{await setPref({[key]:Number(select.value)});refresh();};return select;
}
function aboutSettings(c){
 const header=node('div','about-header'),logo=node('img','about-logo');logo.src='logo.svg';logo.alt='';logo.width=64;logo.height=64;
 header.append(logo,node('h3','','Mailane'),node('p','about-version','Version 1.0.26'),node('p','notice','A lightweight email client for macOS.'));
 const details=node('dl','about-details');const detail=(label,value)=>{const row=node('div','about-detail'),dd=node('dd');dd.append(value);row.append(node('dt','',label),dd);details.append(row);};
 detail('Developer',node('span','','Mohammad Naeim'));
 const website=node('a','about-website','rootprompt.ir');website.href='https://rootprompt.ir/';website.addEventListener('click',async e=>{e.preventDefault();try{if(!api?.openLink)throw Error('Opening websites requires the packaged app.');await api.openLink('https://rootprompt.ir/');}catch(e){toast(e.message||String(e));}});
 detail('Website',website);
 c.append(header,details,node('p','notice about-privacy','No telemetry. Email credentials and the mailbox key are protected by your Local Vault.'),node('p','about-copyright','© 2026 RootPrompt'));
}
let notificationPreviewBusy=false;
function syncSettings(c,tab){c.append(node('h3','',tab));const toggle=(title,description,key)=>{const n=node('input');n.type='checkbox';n.checked=!!prefs[key];n.setAttribute('aria-label',title);n.onchange=()=>setPref({[key]:n.checked});c.append(setting(title,description,n));};if(tab==='Synchronisation'){toggle('Automatic Sync','Check inboxes and important folders while Mailane is running.','auto_sync');const limit=node('select');for(const n of [16,32,64,128,256])limit.append(new Option(n+' MiB',n));limit.value=String(prefs.cache_body_mib||64);limit.onchange=()=>setPref({cache_body_mib:Number(limit.value)});c.append(setting('Cached Message Bodies','Older cached message bodies are evicted when this limit is reached. Drafts are unaffected.',limit));const select=node('select');for(const n of [1,5,10,15,30])select.append(new Option(n===1?'Every Minute':`Every ${n} Minutes`,n));select.value=String(prefs.sync_minutes||1);select.onchange=()=>setPref({sync_minutes:Number(select.value)});c.append(setting('Check for New Mail','Polling interval for connected accounts.',select));toggle('Background Sync','Check mail when the window is not focused.','background_sync');}else{toggle('New Mail Notifications','Show macOS notifications when new unread mail arrives.','notifications');toggle('Play Notification Sound','Play the selected sound for new mail.','notification_sound');const tone=node('select');tone.setAttribute('aria-label','Notification Sound');const sounds=[['default','System Default'],['mailane','Mailane'],['soft-bell','Soft Bell'],['marimba','Marimba'],['new-mail','New Mail'],['message-pop','Message Pop'],['kalimba','Kalimba']];for(const [id,label] of sounds)tone.append(new Option(label,id));const chosenTone=()=>sounds.some(([id])=>id===prefs.notification_tone)?prefs.notification_tone:'default';tone.value=chosenTone();tone.onchange=async()=>{await setPref({notification_tone:tone.value});tone.value=chosenTone();};const play=button('Preview Sound','play',async()=>{if(notificationPreviewBusy)return;notificationPreviewBusy=true;play.disabled=true;try{if(!api?.previewSound)throw Error('Sound preview requires the packaged app.');await api.previewSound(tone.value);}catch(e){toast(e.message||String(e));}finally{notificationPreviewBusy=false;play.disabled=false;}},'notification-play',true);const soundControls=node('div','notification-sound-controls');soundControls.append(tone,play);c.append(setting('Notification Sound','System Default previews the macOS alert sound.',soundControls));toggle('Dock Badge','Show unread inbox count across accounts.','dock_badge');toggle('Message Preview','Include sender and subject in notifications.','notification_preview');toggle('Group Notifications','Combine new messages into a single notification.','group_notifications');c.append(node('h3','','Account Notifications'));for(const a of accounts){const n=node('input');n.type='checkbox';n.checked=!(prefs.muted_accounts||[]).includes(a.id);n.setAttribute('aria-label','Notifications for '+a.label);n.onchange=()=>setPref({muted_accounts:n.checked?(prefs.muted_accounts||[]).filter(id=>id!==a.id):[...new Set([...(prefs.muted_accounts||[]),a.id])]});c.append(setting(a.label,a.email,n));}}}
// Passwords remain in the form only until the native command takes ownership.
async function runVault(op,data={}){if(!api?.vault)throw Error('Credential Vault requires the packaged app.');if(op==='lock')return requestVaultLock();const result=await api.vault(op,data);if(result.cancelled||lockingView)return false;vaultState=result;if(result.accounts)accounts=result.accounts;rail();updateSyncStatus();return true;}
// A second top-layer dialog preserves the Settings shell, focus and scroll.
let vaultSettingsNeedsRefresh=false;
function refreshVaultSettings(){
 const c=document.querySelector('#modal.settings-dialog[open] .vault-settings');if(!c)return;
 if(document.querySelector('.settings-vault-dialog[open]')){vaultSettingsNeedsRefresh=true;return;}
 const scroller=c.closest('.settings-section'),scroll=scroller.scrollTop; c.replaceChildren();vaultSettings(c);scroller.scrollTop=scroll;vaultSettingsNeedsRefresh=false;
}
function vaultPrompt(title,op,fields,description,extra={}){
 if(document.querySelector('.account-vault-dialog[open]'))return;
 const parent=$('modal'),trigger=document.activeElement,scroller=settingsScroller(parent),scroll=scroller?.scrollTop??0;
 const d=node('dialog','account-vault-dialog settings-vault-dialog'),shell=node('div','account-vault-shell'),head=node('div','modal-head'),heading=node('h2','',title),c=node('div','modal-body'),f=node('form','vault-form'),error=node('p','error');
 heading.id='settings-vault-title';d.setAttribute('aria-labelledby',heading.id);head.append(heading);error.setAttribute('role','alert');
 c.append(node('p','notice',description),f,error);
 const inputs={};for(const [name,label,type,required] of fields){const input=technicalInput(field(f,name,label,'',type));input.required=required!==false;input.maxLength=1024;inputs[name]=input;}
 let pending=false,finished=false;const foot=node('div','modal-foot account-vault-footer'),cancel=button('Cancel',null,()=>finish(false),'outline'),submit=button(title,null,()=>f.requestSubmit(),'primary');
 const clear=()=>{for(const n of Object.values(inputs)){n.value='';if(n.dataset.passwordField&&n.type==='text')n.parentElement.querySelector('.password-visibility').click();}};
 function finish(changed){if(finished)return;finished=true;clear();if(d.open)d.close();d.remove();if(changed||vaultSettingsNeedsRefresh)refreshVaultSettings();if(parent.open&&scroller?.isConnected){scroller.scrollTop=scroll;const target=trigger?.isConnected?trigger:[...parent.querySelectorAll('button,input')].find(n=>n.getAttribute('aria-label')===trigger?.getAttribute('aria-label'))||parent.querySelector('.settings-tab.active');target?.focus({preventScroll:true});}}
 foot.append(cancel,submit);shell.append(head,c,foot);d.append(shell);document.body.append(d);
 d.addEventListener('cancel',e=>{e.preventDefault();e.stopPropagation();if(!pending)finish(false);});d.addEventListener('close',()=>{if(!pending)finish(false);});
 f.onsubmit=e=>{e.preventDefault();if(pending||finished)return;const data={...extra};for(const [key,n] of Object.entries(inputs))data[key]=n.value;
 if(data.confirmPassword!==undefined&&data.confirmPassword!==(data.newPassword??data.password)){error.textContent='Passwords do not match.';return;}
 delete data.confirmPassword;attempt(op,data);};
 async function attempt(operation,data={}){if(pending||finished)return;clear();pending=true;for(const n of [...Object.values(inputs),submit,cancel].filter(Boolean))n.disabled=true;d.setAttribute('aria-busy','true');error.textContent='';
 try{if(await runVault(operation,data)){finish(true);toast('Credential Vault Updated');}else finish(false);}
 catch(e){error.textContent=e.message||'Vault operation failed.';}
 finally{for(const k of Object.keys(data))data[k]='';pending=false;if(!finished){d.removeAttribute('aria-busy');for(const n of [...Object.values(inputs),submit,cancel].filter(Boolean))n.disabled=false;(Object.values(inputs)[0]||submit).focus({preventScroll:true});}}}
 try{d.showModal();(Object.values(inputs)[0]||submit).focus({preventScroll:true});}catch(e){finish(false);toast(e.message||'Unable to open vault dialog.');}
}
// An effective timeout of zero disables inactivity locking; the saved interval is separate.
function vaultIdleControls(c){
 const allowed=[5,15,30,60,240],enabled=node('input'),timeout=node('select');
 enabled.type='checkbox';enabled.setAttribute('role','switch');enabled.setAttribute('aria-label','Automatic Lock');
 timeout.setAttribute('aria-label','Lock After');
 for(const [value,label] of [[5,'5 Minutes'],[15,'15 Minutes'],[30,'30 Minutes'],[60,'1 Hour'],[240,'4 Hours']])timeout.append(new Option(label,value));
 const refresh=()=>{const active=prefs.vault_timeout===1?5:prefs.vault_timeout;enabled.checked=allowed.includes(active);timeout.value=String(enabled.checked?active:allowed.includes(prefs.vault_last_timeout)?prefs.vault_last_timeout:5);timeout.disabled=!enabled.checked;};
 let saving=false;
 const save=async(active)=>{if(saving)return;saving=true;const interval=Number(timeout.value);enabled.disabled=true;timeout.disabled=true;try{await setPref({vault_timeout:active?interval:0,vault_last_timeout:interval});}finally{saving=false;enabled.disabled=false;refresh();}};
 enabled.onchange=()=>save(enabled.checked);timeout.onchange=()=>save(true);refresh();
 c.append(setting('Automatic Lock','Based on inactivity in Mailane, even while using other apps.',enabled),setting('Lock After','Choose how long Mailane can remain inactive.',timeout));
}
function vaultSettings(c){
 c.append(node('h3','','Credential Vault'));c.classList.add('vault-settings');
 const actions=node('div','account-buttons'),error=node('p','error');error.setAttribute('role','alert');
 const quick=(op,title)=>{const b=button(title,null,async()=>{if(b.disabled)return;b.disabled=true;try{if(await runVault(op)&&op!=='lock')refreshVaultSettings();}catch(e){error.textContent=e.message;}finally{b.disabled=false;}},'outline');return b;};
 const prompt=(title,op,fields,desc,extra)=>button(title,null,()=>vaultPrompt(title,op,fields,desc,extra),'outline');
 const pw=[['password','Backup Master Password','password']];
 actions.append(quick('lock','Lock Vault'));
 const statusRow=setting('Vault Status','Encrypted credentials and mailbox key are stored in the Local Vault.',actions);
 const state=node('span','vault-status-text',vaultState.unlocked?'Unlocked':'Locked');state.setAttribute('role','status');statusRow.firstElementChild.querySelector('h3').append(state);c.append(statusRow,error);
 vaultIdleControls(c);
 const screen=node('input');screen.type='checkbox';screen.checked=prefs.vault_screen_lock!==false;screen.onchange=()=>setPref({vault_screen_lock:screen.checked});screen.setAttribute('aria-label','Lock When Mac Is Locked');c.append(setting('Lock When Mac Is Locked','Also lock on sleep or session switching.',screen));
 const touch=node('input');touch.type='checkbox';touch.checked=!!vaultState.touchEnabled;touch.disabled=!vaultState.touchAvailable&&!vaultState.touchEnabled;touch.setAttribute('aria-label','Unlock with Touch ID');
 touch.onchange=()=>{touch.checked=!!vaultState.touchEnabled;const enabled=touch.checked;vaultPrompt(enabled?'Disable Touch ID':'Enable Touch ID',enabled?'disableTouch':'enableTouch',[['password','Master Password','password']],enabled?'Enter your master password to remove biometric unlocking.':'Enter your master password, then authenticate with Touch ID. Your credentials remain in the Local Vault.');};
 c.append(setting('Unlock with Touch ID',vaultState.touchEnabled?'Enabled. Changing your master password disables Touch ID.':vaultState.touchAvailable?'Optional. Use your fingerprint to unlock Mailane.':'Unavailable on this Mac or app build.',touch));
 const change=prompt('Change Master Password','changePassword',[['password','Current Master Password','password'],['newPassword','New Master Password','password'],['confirmPassword','Confirm New Master Password','password']],'Choose a strong master password. The mailbox encryption key is preserved.');
 c.append(setting('Change Master Password','Choose a new strong password.',change),setting('Export Encrypted Credentials','Backup contains account credentials, not the mailbox encryption key or cached email.',quick('export','Export Vault')),setting('Restore Encrypted Credentials','Restore matching account credentials without changing the mailbox key or current password.',prompt('Restore Vault','import',pw,'Enter the backup master password and choose the encrypted credential backup. Recreate matching account settings first.')));
 if(vaultState.orphanCount>0)c.append(setting('Unused Vault Credentials',`${vaultState.orphanCount} credential entries have no matching account.`,prompt('Remove Unused Credentials','purgeOrphans',[['confirm','Type PURGE to Confirm','text']],'Only unused account credentials will be removed.',{})));
 c.append(node('p','notice','Locking closes the encrypted mailbox, clears displayed mail and cancels authenticated operations. Remember your master password; there is no password recovery. A credential-only export does not recover the mailbox.'));
}
function settingsFooter(){const foot=node('div','account-footer modal-foot settings-footer');foot.append(button('Done',null,()=>$('modal').close(),'primary'));$('modal-content').append(foot);}

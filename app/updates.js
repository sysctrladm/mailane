'use strict';
const MAILANE_VERSION='1.0.38';
const STARTUP_UPDATE_RETRY_DELAYS=[10000,30000];
let startupUpdateTask=null,startupUpdateDone=false,startupUpdateAttempts=0,startupRetryTimer=null;
let manualUpdateBusy=false,pendingUpdate=null,updateTimer=null,updatePresentationFailures=0;
const UPDATE_NOTICE_KEY='mailane-update-notice',UPDATE_NOTICE_INTERVAL=24*60*60*1000;
let previousUpdateNotice=null,updateNotice=null,updateNoticeObserver=null;
function updateNoticeDue(version,now=Date.now()){
 let previous=previousUpdateNotice;
 if(!previous)try{previous=JSON.parse(localStorage.getItem(UPDATE_NOTICE_KEY)||'null');}catch{}
 return previous?.version!==version||!Number.isFinite(previous.shownAt)||now<previous.shownAt||now-previous.shownAt>=UPDATE_NOTICE_INTERVAL;
}
function rememberUpdateNotice(version,now=Date.now()){
 previousUpdateNotice={version,shownAt:now};
 // Only public release metadata, never vault or account information.
 try{localStorage.setItem(UPDATE_NOTICE_KEY,JSON.stringify(previousUpdateNotice));}catch{}
}
// Position against the active panel, not the outer WebView. Keep the card
// outside the panels' DOM so normal mailbox rendering cannot discard it.
function updateNoticeBounds(rect,border,viewportWidth,viewportHeight){
 // Retain the previous size budget, including on narrow panels; move only the position.
 const sizeInset=16,edgeInset=10;
 const left=Math.max(0,rect.left+border.left),top=Math.max(0,rect.top+border.top);
 const right=Math.min(viewportWidth,rect.right-border.right),bottom=Math.min(viewportHeight,rect.bottom-border.bottom);
 const width=Math.min(310,right-left-2*sizeInset),height=bottom-top-2*sizeInset;
 if(width<180||height<100)return null;
 return {right:viewportWidth-right+edgeInset,bottom:viewportHeight-bottom+edgeInset,width,height};
}
function updateNoticePanels(){return ['reader','workspace','welcome'].map(id=>document.getElementById(id)).filter(Boolean);}
function positionUpdateNotice(){
 if(!updateNotice)return false;
 for(const panel of updateNoticePanels()){
  const css=getComputedStyle(panel);
  if(panel.hidden||css.display==='none'||css.visibility==='hidden')continue;
  const border=Object.fromEntries(['left','top','right','bottom'].map(side=>[side,parseFloat(css.getPropertyValue('border-'+side+'-width'))||0]));
  const bounds=updateNoticeBounds(panel.getBoundingClientRect(),border,window.innerWidth,window.innerHeight);
  if(!bounds)continue;
  Object.assign(updateNotice.style,{right:bounds.right+'px',bottom:bounds.bottom+'px',width:bounds.width+'px',maxHeight:bounds.height+'px'});
  updateNotice.hidden=false;return true;
 }
 updateNotice.hidden=true;return false;
}
function dismissUpdateNotice(){
 updateNoticeObserver?.disconnect();updateNoticeObserver=null;
 if(updateNotice){window.removeEventListener('resize',positionUpdateNotice);updateNotice.remove();updateNotice=null;}
}
function showUpdateNotice(release){
 if(!updateSessionReady())return false;
 const card=node('aside','update-notification'),header=node('div','update-notification-head'),actions=node('div','update-notification-actions');
 card.setAttribute('aria-label','Update Available');
 header.append(icon('download'),node('strong','','Update Available'),button('Dismiss Update Notification','close',dismissUpdateNotice,'update-notification-close',true));
 const description=node('p','update-notification-description','Mailane '+release.version+' is now available.');
 description.setAttribute('role','status');
 const status=node('p','error update-notification-error');status.setAttribute('role','alert');
 const notes=button('Release Notes',null,async()=>{
  if(!updateSessionReady()||updateNotice!==card)return;
  try{await api.openLink(release.releaseUrl);}catch{if(updateNotice===card)status.textContent='Could not open release notes.';}
 },'text-button');
 const download=button('Download',null,async()=>{
  if(!updateSessionReady()||updateNotice!==card||download.disabled)return;
  download.disabled=true;status.textContent='';
  try{await api.openLink(release.downloadUrl);if(updateNotice===card)dismissUpdateNotice();}
  catch{if(updateNotice===card){download.disabled=false;status.textContent='Could not open the download.';}}
 },'primary');
 actions.append(notes,download);card.append(header,description,actions,status);
 dismissUpdateNotice();card.hidden=true;document.body.append(card);updateNotice=card;
 if(!positionUpdateNotice()){dismissUpdateNotice();return false;}
 window.addEventListener('resize',positionUpdateNotice);
 if(typeof ResizeObserver!=='undefined'){
  updateNoticeObserver=new ResizeObserver(positionUpdateNotice);
  for(const panel of updateNoticePanels())updateNoticeObserver.observe(panel);
 }
 return true;
}
function updateSessionReady(){return !!api&&vaultState.unlocked&&!lockingView;}
function dismissPendingUpdate(){
 clearTimeout(updateTimer);updateTimer=null;pendingUpdate=null;updatePresentationFailures=0;
}
function showDeferredUpdate(){
 clearTimeout(updateTimer);updateTimer=null;
 if(!pendingUpdate||!updateSessionReady()||prefs.auto_update_check===false||prefs.skipped_update_version===pendingUpdate.version||!updateNoticeDue(pendingUpdate.version)){dismissPendingUpdate();return;}
 if(manualUpdateBusy||document.hidden||document.body.classList.contains('vault-resume-check')||document.querySelector('dialog[open],#undo-notices:not(:empty),#toast:not(:empty)')){
  updateTimer=setTimeout(showDeferredUpdate,1000);return;
 }
 const release=pendingUpdate;
 try{
  if(showUpdateNotice(release)!==false){rememberUpdateNotice(release.version);dismissPendingUpdate();api.diagnostics?.('record','updateNotificationShown')?.catch(()=>{});return;}
 }catch{
  api.diagnostics?.('record','updatePresentationFailed')?.catch(()=>{});
  if(++updatePresentationFailures>=3){dismissPendingUpdate();return;}
 }
 updateTimer=setTimeout(showDeferredUpdate,1000);
}
function cancelStartupUpdateTimer(){
 clearTimeout(startupRetryTimer);startupRetryTimer=null;
}
function canCheckStartupUpdate(){
 return updateSessionReady()&&!!api.checkUpdates&&prefs.auto_update_check!==false&&!startupUpdateDone&&!startupUpdateTask&&!manualUpdateBusy&&startupUpdateAttempts<=STARTUP_UPDATE_RETRY_DELAYS.length;
}
function scheduleStartupUpdateCheck(delay=1500){
 if(!canCheckStartupUpdate()||startupRetryTimer!==null)return;
 startupRetryTimer=setTimeout(()=>{startupRetryTimer=null;startUpdateCheck();},delay);
}
function retryStartupUpdate(){
 if(startupUpdateAttempts<=STARTUP_UPDATE_RETRY_DELAYS.length)
  scheduleStartupUpdateCheck(startupUpdateAttempts?STARTUP_UPDATE_RETRY_DELAYS[startupUpdateAttempts-1]:1500);
}
function startUpdateCheck(){
 if(!canCheckStartupUpdate())return;
 cancelStartupUpdateTimer();startupUpdateAttempts++;
 startupUpdateTask=(async()=>{
  try{
   const release=await api.checkUpdates(true);
   startupUpdateDone=true;
   if(!release||!updateSessionReady()||manualUpdateBusy||prefs.auto_update_check===false||prefs.skipped_update_version===release.version)return;
   pendingUpdate=release;showDeferredUpdate();
  }catch{/* Retry transient failures silently; the native checker logs the outcome. */}
 })().finally(()=>{startupUpdateTask=null;retryStartupUpdate();});
}
async function manualUpdateCheck(control,status,dialog=null){
 if(!updateSessionReady()||!api.checkUpdates)return;
 if(manualUpdateBusy){status.textContent='An update check is already running.';return;}
 manualUpdateBusy=true;cancelStartupUpdateTimer();dismissPendingUpdate();dismissUpdateNotice();if(control)control.disabled=true;status.textContent='Checking for updates…';
 const active=()=>updateSessionReady()&&status.isConnected&&(dialog?dialog.open:$('modal').open);
 try{
  // Let an automatic request finish first; a manual check never honors Skip Version.
  if(startupUpdateTask)await startupUpdateTask;
  if(!updateSessionReady())return;
  const release=await api.checkUpdates(false);
  startupUpdateDone=true;
  if(!active())return;
  status.textContent=release?'Update available: '+release.version:"You're using the latest version.";
  if(release&&(dialog||!document.hidden&&!document.body.classList.contains('vault-resume-check'))){if(dialog)dialog.close();showUpdateDialog(release);}
 }catch(e){if(active())status.textContent=e?.message||String(e)||'Could not check for updates.';}
 finally{manualUpdateBusy=false;if(control)control.disabled=false;retryStartupUpdate();}
}
function handleCheckUpdatesMenu(){
 if(!api||!api.checkUpdates||lockingView)return;
 const existing=document.querySelector('.update-dialog[open]');
 if(existing||(manualUpdateBusy&&$('modal').open))return;
 const d=node('dialog','update-dialog'),head=node('div','modal-head'),body=node('div','modal-body'),foot=node('div','modal-foot');
 const status=node('p','notice');status.setAttribute('role','status');d.setAttribute('aria-label','Check for Updates');
 const close=()=>{if(d.open)d.close();};
 d.addEventListener('close',()=>d.remove(),{once:true});d.oncancel=e=>{e.preventDefault();close();};
 head.append(node('h2','','Check for Updates'));body.append(status);
 const done=button('Close',null,close,'outline');foot.append(done);d.append(head,body,foot);
 document.body.append(d);d.showModal();done.focus();
 if(!updateSessionReady()){status.textContent='Unlock Mailane to check for updates.';return;}
 return manualUpdateCheck(null,status,d);
}
function updateSettings(c){
 c.append(node('h3','','Updates'));
 const auto=node('input');auto.type='checkbox';auto.checked=prefs.auto_update_check!==false;auto.setAttribute('aria-label','Automatically Check for Updates');
 auto.onchange=async()=>{
  auto.disabled=true;
  await setPref({auto_update_check:auto.checked});
  auto.checked=prefs.auto_update_check!==false;auto.disabled=false;
  if(!auto.checked){cancelStartupUpdateTimer();dismissPendingUpdate();dismissUpdateNotice();}
 };
 const status=node('p','notice update-status');status.setAttribute('role','status');
 const check=button('Check for Updates',null,()=>manualUpdateCheck(check,status),'outline');
 const versionRow=setting('Current Version','Mailane '+MAILANE_VERSION,check);
 versionRow.classList.add('update-version-setting');
 versionRow.firstElementChild.append(status);
 c.append(setting('Automatically Check for Updates','Check for new versions when Mailane starts.',auto),versionRow);
}
function showUpdateDialog(release){
 if(!updateSessionReady()||document.querySelector('.update-dialog[open]'))return false;
 const d=node('dialog','update-dialog'),head=node('div','modal-head'),body=node('div','modal-body'),foot=node('div','modal-foot'),status=node('p','error');
 d.setAttribute('aria-label','Update Available');status.setAttribute('role','alert');
 const close=()=>{if(d.open)d.close();};
 d.addEventListener('close',()=>d.remove(),{once:true});d.oncancel=e=>{e.preventDefault();close();};
 head.append(node('h2','','Update Available'));
 body.append(node('p','update-version','Mailane '+release.version+' is now available.'),node('p','notice',"You're currently using version "+MAILANE_VERSION+'.'));
 const notes=node('div','update-notes'),notesTitle=node('h3','',"What's New");
 // Published Markdown is untrusted display text, never HTML. The current
 // release pipeline generates a changelog link rather than prose notes.
 notes.append(notesTitle);
 if(release.notes&&!/^\s*\*\*Full Changelog\*\*:/i.test(release.notes))notes.append(node('p','update-note-text',release.notes));
 const link=button('View Release Notes',null,async()=>{try{await api.openLink(release.releaseUrl);}catch{status.textContent='Could not open release notes.';}},'text-button');
 notes.append(link);body.append(notes,status);
 const later=button('Later',null,close,'outline');
 const skip=button('Skip Version',null,async()=>{
  skip.disabled=true;
  if(await setPref({skipped_update_version:release.version})){close();return;}
  if(d.open){skip.disabled=false;status.textContent='Could not save the skipped version.';}
 },'outline');
 const download=button('Download',null,async()=>{
  download.disabled=true;
  try{await api.openLink(release.downloadUrl);close();}
  catch{if(d.open){download.disabled=false;status.textContent='Could not open the download.';}}
 },'primary');
 foot.append(later,skip,download);d.append(head,body,foot);document.body.append(d);
 try{d.showModal();}catch(error){d.remove();throw error;}
 later.focus();return true;
}

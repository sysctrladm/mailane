'use strict';
// Only a fixed event identifier is sent to the native recorder. Never include
// Error.message, stacks, DOM content, URLs, addresses, account IDs or payloads.
window.addEventListener('error',()=>window.mailAPI?.diagnostics?.('record','frontend_error').catch(()=>{}));
window.addEventListener('unhandledrejection',()=>window.mailAPI?.diagnostics?.('record','frontend_error').catch(()=>{}));
function diagnosticComponent(event){
 if (/^(vault|keychain)/.test(event)) return 'Security';
 if (/^(send|sent_copy|deliverySummary|deliveryRecovery|retrySentCopy|dismissDelivery)$/.test(event)) return 'SMTP';
 if (/^(sync|background_sync|ackNew|notification)/.test(event)) return 'Sync';
 if (/^(saveAccount|removeAccount)$/.test(event)) return 'Authentication';
 if (/^(folders|page|starredPage|read|action|bulkAction|bulk_action|forwardAttachments|createFolder|renameFolder|deleteFolder|attachment)$/.test(event)) return 'IMAP';
 if (/^(sqlite|cache|cachedFolders|starredCache|draft|signature|folderVisibility)/.test(event)) return 'Database';
 if (/^(editor_error|frontend_error|file_picker|save_file)$/.test(event)) return 'UI';
 return 'Application';
}
function diagnosticLines(raw,query='',level='',component=''){
 const q=query.trim().toLowerCase();return raw.split('\n').filter(l=>l.trim()).map(l=>{
  const match=l.match(/^(\d+)\s+(\S+)\s+(.*)$/);if(!match)return {level:'',text:l};const timestamp=new Date(Number(match[1])*1000);const [event,kind]=match[3].split(/\s+/);return {level:match[2],component:diagnosticComponent(event),kind,text:(Number.isFinite(+timestamp)?timestamp.toISOString():match[1])+' '+match[2]+' '+match[3]};
 }).filter(l=>(!level||l.level===level)&&(!component||l.component===component||(component==='Network'&&['timeout','tls','connection'].includes(l.kind))||(component==='Authentication'&&l.kind==='authentication'))&&l.text.toLowerCase().includes(q));
}
// One in-flight read, with a fresh snapshot after preference changes or clearing.
// Invalidation prevents a late response from repainting a replaced/closed view.
function createDiagnosticPoller({read,apply,active,enabled,delay=2000,schedule=setTimeout,cancel=clearTimeout}){
 let stopped=false,paused=false,busy=false,pending=false,timer=null,generation=0;
 const clear=()=>{if(timer!==null){cancel(timer);timer=null;}};
 const live=()=>!stopped&&active();
 const stop=()=>{stopped=true;pending=false;generation++;clear();};
 const queue=()=>{clear();if(live()&&!paused&&enabled())timer=schedule(()=>{timer=null;refresh();},delay);};
 async function refresh(){
  clear();if(!live()||paused)return;
  if(busy){pending=true;generation++;return;}
  busy=true;const version=++generation;let result=null;
  try{result=await read();}catch{/* Show a stable inline error and retry on the next tick. */}
  finally{busy=false;}
  if(!live()||paused)return;
  if(version===generation)apply(result);
  if(pending){pending=false;return refresh();}queue();
 }
 const pause=()=>{paused=true;generation++;pending=false;clear();};
 const resume=()=>{if(stopped)return;paused=false;return refresh();};
 return {refresh,pause,resume,stop};
}
let stopDiagnostics=()=>{};
function closeDiagnostics(){stopDiagnostics();stopDiagnostics=()=>{};}
function diagnosticSize(bytes){return bytes>=1048576?(bytes/1048576).toFixed(1)+' MB':(bytes/1024).toFixed(bytes?1:0)+' KB';}
async function diagnosticInvoke(op){try{if(!api?.diagnostics)throw Error('Diagnostics Requires the Native App');return await api.diagnostics(op);}catch(e){toast(e.message||String(e));return null;}}
function diagnosticsSettings(c){
 closeDiagnostics();c.classList.add('diagnostics-section');c.append(node('h3','','Diagnostics'));
 const toggle=node('input');toggle.type='checkbox';toggle.checked=!!prefs.debug_logging;toggle.setAttribute('aria-label','Enable Debug Logging');c.append(setting('Enable Debug Logging','Record detailed operation results and timings. Errors and warnings are always recorded.',toggle));
 const level=node('select');level.setAttribute('aria-label','Log Level');for(const [label,value] of [['Errors & Warnings','error'],['Standard','info'],['Detailed Debug','debug'],['Trace','trace']])level.append(new Option(label,value));level.value=prefs.log_level||'debug';level.disabled=!prefs.debug_logging;c.append(setting('Log Level','Choose the level of detail.',level));
 const days=node('select');days.setAttribute('aria-label','Keep Logs For');for(const d of [1,3,7,14,30])days.append(new Option(d+' '+(d===1?'Day':'Days'),d));days.value=String(prefs.log_days||7);c.append(setting('Keep Logs For','Automatically expire logs.',days));
 const overview=node('div','diagnostic-log-overview'),description=node('p','diagnostic-setting-status'),folderActions=node('div','diagnostic-folder-actions');
 folderActions.append(button('View Logs',null,()=>openDiagnosticViewer(refresh),'outline'),button('Open Logs Folder',null,()=>diagnosticInvoke('open'),'outline diagnostic-folder'));
 overview.append(node('h3','','Application Logs'),description,folderActions);c.append(overview);
 const storage=node('div','diagnostic-storage'),amount=node('span','','— / 50 MB');storage.append(node('span','','Log Storage'),amount);c.append(storage);
 const clear=button('Clear Logs',null,async()=>{if(!confirm('Clear All Application Logs?'))return;clear.disabled=true;try{if(await diagnosticInvoke('clear'))await refresh();}finally{clear.disabled=false;}},'outline danger');
 const actions=node('div','diagnostic-settings-actions');actions.append(clear,button('Export Report',null,async()=>{if(await diagnosticInvoke('export'))toast('Debug Report Exported');},'outline'));c.append(actions,node('p','notice','Logs contain structured operation results only, not email content, credentials, addresses or raw server traffic. Review before sharing.'));
 let alive=true, timer=null;const refresh=async()=>{try{const r=await api?.diagnostics?.('stats');if(alive&&c.isConnected)amount.textContent=typeof r?.bytes==='number'?diagnosticSize(r.bytes)+' / 50 MB':'Unavailable / 50 MB';}catch{if(alive&&c.isConnected)amount.textContent='Unavailable / 50 MB';}};
 const update=()=>{description.textContent=prefs.debug_logging?'Debug Logging Enabled':'Debug Logging Disabled · Errors & Warnings Only';toggle.checked=!!prefs.debug_logging;level.disabled=!prefs.debug_logging;level.value=prefs.log_level||'debug';days.value=String(prefs.log_days||7);};
 const change=async patch=>{toggle.disabled=level.disabled=days.disabled=true;try{await setPref(patch);}finally{toggle.disabled=days.disabled=false;update();await refresh();}};
 toggle.onchange=()=>change({debug_logging:toggle.checked});level.onchange=()=>change({log_level:level.value});days.onchange=()=>change({log_days:Number(days.value)});update();refresh();timer=setInterval(refresh,5000);
 stopDiagnostics=()=>{alive=false;clearInterval(timer);const d=document.getElementById('application-logs');if(d?.open)d.close();d?.remove();};
}
function openDiagnosticViewer(onClose=()=>{}){
 if(document.getElementById('application-logs'))return;
 const dialog=node('dialog','application-logs');dialog.id='application-logs';dialog.setAttribute('aria-labelledby','application-logs-title');
 const header=node('div','diagnostic-view-header'),heading=node('h2','','Application Logs');heading.id='application-logs-title';const state=node('span','diagnostic-live');const pause=button('Pause',null,()=>{paused=!paused;if(paused)poller.pause();else if(!older)poller.resume();draw();},'outline');header.append(heading,state,pause);
 const search=node('input');search.type='search';search.placeholder='Search Logs…';search.setAttribute('aria-label','Search Logs');search.spellcheck=false;const searchWrap=node('label','diagnostic-search');searchWrap.append(icon('search'),search);
 const controls=node('div','diagnostic-filters'),tabs=node('div','diagnostic-levels');tabs.setAttribute('role','group');tabs.setAttribute('aria-label','Filter Logs by Level');let selected='';for(const [label,value] of [['All',''],['Errors','ERROR'],['Warnings','WARN'],['Info','INFO'],['Debug','DEBUG'],['Trace','TRACE']]){const b=button(label,null,()=>{selected=value;draw();},'diagnostic-level');b.dataset.level=value;tabs.append(b);}
 const component=node('select');component.setAttribute('aria-label','Filter Logs by Component');for(const name of ['All Components','IMAP','SMTP','Authentication','Sync','Database','Network','Security','UI','Application'])component.append(new Option(name,name==='All Components'?'':name));controls.append(tabs,component);
 const log=node('div','diagnostic-log');log.setAttribute('aria-label','Diagnostic Log Entries');log.tabIndex=0;
 const summary=node('span','diagnostic-count');summary.setAttribute('aria-live','polite');const status=node('p','diagnostic-help');status.setAttribute('role','status');status.hidden=true;
 const auto=node('input');auto.type='checkbox';auto.checked=true;auto.setAttribute('aria-label','Auto-Scroll');const autoLabel=node('label','diagnostic-auto');autoLabel.append(auto,document.createTextNode('Auto-Scroll'));auto.onchange=()=>{if(auto.checked)log.scrollTop=log.scrollHeight;};
 let raw='',loaded=false,failed=false,visible=[],nextCursor=null,older=false,loadingPage=false,paused=false,previousText=null;
 const copy=button('Copy Logs',null,async()=>{try{await navigator.clipboard.writeText(visible.map(l=>l.text).join('\n'));toast('Logs Copied');}catch{toast('Could Not Copy Logs');}},'outline');
 const draw=()=>{
  const all=diagnosticLines(raw);visible=diagnosticLines(raw,search.value,selected,component.value);copy.disabled=!visible.length;
  for(const b of tabs.children)b.setAttribute('aria-pressed',String(b.dataset.level===selected));
  state.textContent=older?'History':paused?'Paused':prefs.debug_logging?'Live · Debug Enabled':'Live · Errors & Warnings';state.classList.toggle('is-paused',paused||older);pause.textContent=paused?'Resume':'Pause';pause.setAttribute('aria-label',pause.textContent);pause.disabled=older||loadingPage;
  summary.textContent=loaded?`${visible.length} of ${all.length} Events · ${older?'History':'Latest 2,000'}`:'Loading…';olderButton.disabled=!nextCursor||loadingPage;latestButton.hidden=!older;
  status.hidden=!failed;status.textContent=failed?(loaded?'Unable to Refresh Logs. Showing the Last Available Entries.':'Unable to Load Logs.'):'';
  const key=visible.length?visible.map(l=>l.text).join('\n'):'empty:'+(!loaded?(failed?'Unable to Load Logs':'Loading Logs…'):raw.trim()?'No Matching Logs':'No Logs Recorded');
  if(key===previousText)return;previousText=key;const oldTop=log.scrollTop;
  if(!visible.length){const empty=node('div','diagnostic-empty');empty.append(node('strong','',key.slice(6)));log.replaceChildren(empty);return;}
  const entries=node('pre','diagnostic-entries');for(const l of visible){const line=node('span','diagnostic-entry',l.text);line.dataset.severity=l.level;entries.append(line,document.createTextNode('\n'));}log.replaceChildren(entries);log.scrollTop=auto.checked&&!older?log.scrollHeight:oldTop;
 };
 search.oninput=draw;component.onchange=draw;
 const acceptPage=r=>{const ok=r&&typeof r.text==='string';if(ok){raw=r.text;nextCursor=r.next||null;loaded=true;}failed=!ok;draw();};
 const poller=createDiagnosticPoller({read:()=>api?.diagnostics?.('page'),active:()=>dialog.isConnected&&dialog.open,enabled:()=>!older,apply:acceptPage});
 const olderButton=button('Older Logs',null,async()=>{if(!nextCursor||loadingPage)return;loadingPage=true;poller.pause();draw();try{const r=await api.diagnostics('page',JSON.stringify(nextCursor));if(!dialog.open)return;older=true;acceptPage(r);log.scrollTop=0;}catch(e){toast(e.message);if(!older&&!paused)poller.resume();}finally{loadingPage=false;if(dialog.open)draw();}},'outline');
 const latestButton=button('Latest Logs',null,()=>{older=false;paused=false;nextCursor=null;poller.resume();draw();},'outline');latestButton.hidden=true;
 const meta=node('div','diagnostic-meta');meta.append(summary,autoLabel);const footer=node('div','diagnostic-log-tools');const paging=node('div','diagnostic-paging');paging.append(olderButton,latestButton);const actions=node('div','diagnostic-view-actions');actions.append(button('Export Logs',null,async()=>{if(await diagnosticInvoke('export'))toast('Debug Report Exported');},'outline'),copy,button('Close',null,()=>dialog.close(),'outline'));footer.append(paging,actions);
 dialog.append(header,searchWrap,controls,log,status,meta,footer);document.body.append(dialog);dialog.addEventListener('close',()=>{poller.stop();dialog.remove();onClose();},{once:true});dialog.showModal();draw();poller.refresh();
}

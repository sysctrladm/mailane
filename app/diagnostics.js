'use strict';
// Only a fixed event identifier is sent to the native recorder. Never include
// Error.message, stacks, DOM content, URLs, addresses, account IDs or payloads.
window.addEventListener('error',()=>window.mailAPI?.diagnostics?.('record','frontend_error').catch(()=>{}));
window.addEventListener('unhandledrejection',()=>window.mailAPI?.diagnostics?.('record','frontend_error').catch(()=>{}));
function diagnosticLines(raw,query='',level=''){
 const q=query.trim().toLowerCase();return raw.split('\n').filter(l=>l.trim()).map(l=>{
  const match=l.match(/^(\d+)\s+(\S+)\s+(.*)$/);if(!match)return {level:'',text:l};const timestamp=new Date(Number(match[1])*1000);return {level:match[2],text:(Number.isFinite(+timestamp)?timestamp.toISOString():match[1])+' '+match[2]+' '+match[3]};
 }).filter(l=>(!level||l.level===level)&&l.text.toLowerCase().includes(q));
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
function diagnosticsSettings(c){
 closeDiagnostics();c.classList.add('diagnostics-section');c.append(node('h3','','Diagnostics'));
 const toggle=node('input');toggle.type='checkbox';toggle.checked=!!prefs.debug_logging;toggle.setAttribute('aria-label','Enable Debug Logging');c.append(setting('Enable Debug Logging','Record local, privacy-safe operation results and timings.',toggle));
 const level=node('select');level.setAttribute('aria-label','Log Level');for(const [label,value] of [['Errors Only','error'],['Standard','info'],['Detailed Debug','debug']])level.append(new Option(label,value));level.value=prefs.log_level||'debug';level.disabled=!prefs.debug_logging;level.onchange=()=>setPref({log_level:level.value});c.append(setting('Log Level','Choose the level of detail.',level));
 const days=node('select');days.setAttribute('aria-label','Keep Logs For');for(const d of [1,3,7,14])days.append(new Option(d+' '+(d===1?'Day':'Days'),d));days.value=String(prefs.log_days||7);days.onchange=async()=>{await setPref({log_days:Number(days.value)});days.value=String(prefs.log_days||7);if(!older)poller.refresh();};c.append(setting('Keep Logs For','Automatically expire logs. Total limit: 25 MB.',days));
 const search=node('input');search.type='search';search.placeholder='Search Logs';search.setAttribute('aria-label','Search Logs');const searchWrap=node('label','diagnostic-search');searchWrap.append(icon('search'),search);
 const filter=node('select');filter.setAttribute('aria-label','Filter Logs by Level');for(const [label,value] of [['All Logs',''],['Errors','ERROR'],['Warnings','WARN'],['Information','INFO'],['Debug','DEBUG']])filter.append(new Option(label,value));
 const controls=node('div','diagnostic-filters');controls.append(searchWrap,filter);const log=node('div','diagnostic-log');log.setAttribute('aria-label','Diagnostic Log Entries');log.tabIndex=0;const summary=node('span','diagnostic-count');summary.setAttribute('aria-live','polite');const status=node('p','diagnostic-help');status.setAttribute('role','status');status.hidden=true;let raw='',loaded=false,failed=false,visible=[],nextCursor=null,older=false,loadingPage=false;
 const copy=button('Copy Logs','copy',async()=>{try{await navigator.clipboard.writeText(visible.map(l=>l.text).join('\n'));toast('Logs Copied');}catch{toast('Could Not Copy Logs');}},'outline');
 const draw=()=>{
  const oldTop=log.scrollTop,follow=log.scrollHeight-log.clientHeight-oldTop<=4;
  visible=diagnosticLines(raw,search.value,filter.value);copy.disabled=!visible.length;
  const count=loaded?visible.length+(visible.length===1?' Entry':' Entries')+(older?' · History':' · Latest'):'';olderButton.disabled=!nextCursor||loadingPage;latestButton.hidden=!older;if(summary.textContent!==count)summary.textContent=count;
  status.hidden=!failed;status.textContent=failed?(loaded?'Unable to Refresh Logs. Showing the Last Available Entries.':'Unable to Load Logs.')+(prefs.debug_logging?' Retrying Automatically.':' Reopen Diagnostics to Retry.'):'';
  if(!visible.length){const title=!loaded?(failed?'Unable to Load Logs':'Loading Logs…'):raw.trim()?'No Matching Logs':'No Logs Yet';const desc=!loaded?'':raw.trim()?'Try a different search or filter.':prefs.debug_logging?'Reproduce the issue. New entries appear automatically.':'Enable Debug Logging to capture an issue.';const state=node('div','diagnostic-empty');state.append(icon('draft'),node('strong','',title),node('span','',desc));log.replaceChildren(state);return;}
  const text=visible.map(l=>l.text).join('\n');let entries=log.querySelector('.diagnostic-entries');if(!entries){entries=node('pre','diagnostic-entries');log.replaceChildren(entries);}if(entries.textContent!==text){entries.textContent=text;log.scrollTop=follow?log.scrollHeight:oldTop;}
 };
 search.oninput=draw;filter.onchange=draw;
 const invoke=async(op)=>{try{if(!api?.diagnostics)throw Error('Diagnostics Requires the Native App');return await api.diagnostics(op);}catch(e){toast(e.message||String(e));return null;}};
 const acceptPage=result=>{const ok=result&&typeof result.text==='string';if(ok){raw=result.text;nextCursor=result.next||null;loaded=true;}failed=!ok;draw();};
 const poller=createDiagnosticPoller({read:()=>api?.diagnostics?.('page'),active:()=>c.isConnected&&$('modal').open,enabled:()=>!!prefs.debug_logging&&!older,apply:acceptPage});
 const olderButton=button('Older Logs',null,async()=>{if(!nextCursor||loadingPage)return;loadingPage=true;poller.pause();olderButton.disabled=true;try{const result=await api.diagnostics('page',JSON.stringify(nextCursor));if(!c.isConnected||!$('modal').open)return;older=true;acceptPage(result);log.scrollTop=0;}catch(e){toast(e.message);if(!older)poller.resume();}finally{loadingPage=false;olderButton.disabled=!nextCursor;}},'outline');
 const latestButton=button('Latest Logs',null,()=>{older=false;nextCursor=null;latestButton.hidden=true;poller.resume();},'outline');latestButton.hidden=true;
 stopDiagnostics=poller.stop;
 toggle.onchange=async()=>{poller.pause();toggle.disabled=clearButton.disabled=days.disabled=true;await setPref({debug_logging:toggle.checked});if(!c.isConnected||!$('modal').open)return;toggle.checked=!!prefs.debug_logging;level.disabled=!prefs.debug_logging;toggle.disabled=clearButton.disabled=days.disabled=false;draw();if(!older)poller.resume();};
 const actions=node('div','diagnostic-actions');const clearButton=button('Clear Logs','trash',async()=>{if(!confirm('Clear All Diagnostic Logs?'))return;clearButton.disabled=toggle.disabled=days.disabled=true;poller.pause();try{if(await invoke('clear')){raw='';loaded=true;failed=false;older=false;nextCursor=null;draw();}}finally{clearButton.disabled=toggle.disabled=days.disabled=false;poller.resume();}},'outline danger');actions.append(button('Open Logs Folder','folder',()=>invoke('open'),'outline'),button('Export Debug Report','download',async()=>{if(await invoke('export'))toast('Debug Report Exported');},'primary'),clearButton);
 const exportButton=actions.querySelector('[aria-label="Export Debug Report"]');exportButton.lastChild.textContent='Export Report';
 const header=node('div','diagnostic-view-header');header.append(node('h3','','Log Viewer'),summary);const footer=node('div','diagnostic-log-tools');const paging=node('div','diagnostic-paging');paging.append(olderButton,latestButton);footer.append(copy,paging,actions);const viewer=node('section','diagnostic-viewer');viewer.append(header,controls,log,status,footer,node('p','diagnostic-help','Search for an event such as sync, action, send or an error category. The viewer shows up to 2,000 entries per page. Search filters the current page; exported reports include all retained logs.'));
 c.append(viewer,node('p','notice','Only structured operation results and timing data are recorded. No messages, passwords, addresses, raw server traffic or request payloads are included. Review the report before sharing.'));draw();poller.refresh();
}

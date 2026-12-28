'use strict';
// Local browser preview only. This file lives outside the packaged app directory.
const $=id=>document.getElementById(id);
const vaultState={unlocked:true},prefs={auto_update_check:true,skipped_update_version:''};
const lockingView=false;
const fakeRelease={version:'99.0.0',notes:'Preview only — no published release.',releaseUrl:'preview:notes',downloadUrl:'preview:download'};
const api={openLink:async url=>{$('preview-status').textContent=url===fakeRelease.downloadUrl?'Simulated download requested. No file downloaded.':'Simulated release notes opened. No website opened.';}};
function node(tag,cls='',txt){const n=document.createElement(tag);if(cls)n.className=cls;if(txt!==undefined)n.textContent=txt;return n;}
function icon(name){const n=document.createElementNS('http://www.w3.org/2000/svg','svg');n.setAttribute('viewBox','0 0 24 24');n.setAttribute('aria-hidden','true');const p=document.createElementNS(n.namespaceURI,'path');p.setAttribute('d',name==='download'?'M12 3v12m-5-5 5 5 5-5M4 16v5h16v-5':'M6 6l12 12 M18 6 6 18');n.append(p);return n;}
function button(label,ic,fn,cls='',only=false){const b=node('button',cls);b.type='button';if(only){b.classList.add('icon-only');b.title=label;}b.setAttribute('aria-label',label);if(ic)b.append(icon(ic));if(!only)b.append(document.createTextNode(label));b.addEventListener('click',fn);return b;}
async function setPref(value){Object.assign(prefs,value);return true;}
function simulate(reset=false){
 if(reset){dismissUpdateNotice();dismissPendingUpdate();previousUpdateNotice=null;try{localStorage.removeItem(UPDATE_NOTICE_KEY);}catch{}}
 $('preview-status').textContent=updateNoticeDue(fakeRelease.version)?'Simulated update available.':'Same release already shown within 24 hours.';
 pendingUpdate=fakeRelease;showDeferredUpdate();
}
$('preview-light').onclick=()=>document.documentElement.dataset.theme='light';
$('preview-dark').onclick=()=>document.documentElement.dataset.theme='dark';
$('preview-reset').onclick=()=>simulate(true);
$('preview-repeat').onclick=()=>simulate();
$('preview-manual').onclick=()=>{dismissUpdateNotice();showUpdateDialog(fakeRelease);};
simulate(true);

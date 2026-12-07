'use strict';
(async()=>{
  const invoke=window.__TAURI__?.core?.invoke;
  if(!invoke || !(await invoke('smoke_mode')))return;
  const assert=(ok,msg)=>{if(!ok)throw Error(msg);};
  const wait=ms=>new Promise(r=>setTimeout(r,ms));
  try {
    for(let i=0;i<100 && !document.querySelector('.message');i++)await wait(100);
    assert(document.title==='Mailane','Wrong title');
    assert(document.querySelectorAll('.message').length===8,'Sample inbox did not load');
    const logo=document.querySelector('#rail img.logo');
    assert(logo,'Missing logo'); await logo.decode();
    assert(logo.naturalWidth>0,'Logo failed to decode');
    document.querySelector('.message').click();
    assert(document.querySelector('.reader-body h2'),'Reading pane failed');
    document.querySelector('#heading-actions button[aria-label="Hide reading pane"]').click();
    assert(document.querySelector('#reader').hidden,'Pane failed to hide');
    // setPref is asynchronous; wait for the IPC write to reach SQLite.
    let saved=false;
    for(let i=0;i<30;i++){if((await window.mailAPI.state()).prefs.pane===false){saved=true;break;}await wait(100);}
    assert(saved,'Preference was not saved');
    assert(document.querySelector('#rail img.logo')===logo && logo.naturalWidth>0,'Logo changed');
    await invoke('smoke_finish',{error:null});
  } catch(e) {await invoke('smoke_finish',{error:String(e.message||e)});}
})();

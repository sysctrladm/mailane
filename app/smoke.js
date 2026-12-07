'use strict';
(async()=>{
 const invoke=window.__TAURI__?.core?.invoke;
 if(!invoke || !(await invoke('smoke_mode')))return;
 const assert=(ok,msg)=>{if(!ok)throw Error(msg);};
 const wait=ms=>new Promise(r=>setTimeout(r,ms));
 const click=sel=>{const el=document.querySelector(sel);assert(el,'Missing '+sel);el.click();};
 try{
  for(let i=0;i<100&&document.body.classList.contains('starting');i++)await wait(100);
  assert(document.title==='Mailane','Wrong title');
  assert(!document.querySelector('#welcome').hidden,'First launch did not open onboarding');
  assert(document.querySelectorAll('.message').length===0,'Unexpected sample messages');
  const logo=document.querySelector('#rail img.logo');await logo.decode();assert(logo.naturalWidth>0,'Logo failed to decode');
  click('#welcome button');assert(document.querySelector('input[name="email"]'),'Account form not opened');
  for(const name of ['imapHost','smtpHost','username','email','password']){const input=document.querySelector(`input[name="${name}"]`);assert(input.getAttribute('autocorrect')==='off'&&input.getAttribute('autocapitalize')==='none'&&!input.spellcheck,'Technical input correction enabled: '+name);}
  assert(document.querySelector('button[form="mail-account-form"]').textContent==='Test and Save','Wrong save label');
  assert(document.querySelector('input[name="password"]').parentElement.textContent==='Password','Wrong password label');
  assert(getComputedStyle(document.querySelector('#modal')).overflowY==='hidden','Modal shell scrolls');
  assert(getComputedStyle(document.querySelector('input[name="smtpSecure"]')).appearance==='none','TLS switch is not styled');
  document.querySelector('#modal').close();
  // In-memory fixtures are enabled only in the native --smoke-test run; no real mail or Keychain access.
  window.__mailaneSmoke=true;
  await new Promise((resolve,reject)=>{const script=document.createElement('script');script.src='demo.js';script.onload=resolve;script.onerror=reject;document.head.append(script);});
  accounts=[{id:'demo',label:'Work',email:'work@example.invalid'},{id:'other',label:'Personal',email:'personal@example.invalid'}];
  await switchAccount('demo');
  assert(document.querySelectorAll('.message').length===8,'Connected list failed');
  assert(!document.querySelector('#sidebar').hidden,'Sidebar missing');
  const left=document.querySelector('#workspace').getBoundingClientRect(),right=document.querySelector('#reader').getBoundingClientRect();
  assert(Math.abs(left.top-right.top)<1&&Math.abs(left.bottom-right.bottom)<1,'Panel alignment failed');
  click('.account-trigger');assert(!document.querySelector('.account-menu').hidden,'Account menu failed');assert(document.querySelectorAll('.account-option').length===2,'Account switch options missing');click('.account-menu .account-add');assert(document.querySelector('input[name="email"]'),'Add account missing');document.querySelector('#modal').close();
  click('.sidebar-toggle');assert(document.querySelector('#sidebar').hidden,'Sidebar failed to hide');click('.sidebar-toggle');assert(!document.querySelector('#sidebar').hidden,'Sidebar failed to show');
  click('.message');assert(document.querySelector('.reader-body h2'),'Reading pane failed');
  // RTL fixtures run only during smoke tests, never in production mailboxes.
  const rtlText='سلام دنیا\nEnglish 123\nשלום עולם\nمرحبا بالعالم';
  selected={...selected,subject:'سلام دنیا',from:'علی رضایی',body:rtlText};list();reader();
  const rtlBody=document.querySelector('.reader-body .bodytext');
  assert(rtlBody.textContent===rtlText&&getComputedStyle(rtlBody).unicodeBidi==='plaintext','RTL reading lost text or paragraph direction');
  assert(getComputedStyle(document.querySelector('.message-title')).direction==='rtl','RTL subject failed');
  assert(getComputedStyle(document.querySelector('main')).direction==='ltr','RTL mail changed navigation');
  click('.reader-tools button[aria-label="Reply"]');
  const editor=document.querySelector('textarea[name="body"]'),direction=document.querySelector('#writing-direction');
  editor.value=rtlText;editor.dispatchEvent(new Event('input',{bubbles:true}));
  assert(editor.dir==='auto'&&getComputedStyle(editor).direction==='rtl','Automatic RTL composing failed');
  direction.value='ltr';direction.dispatchEvent(new Event('change'));assert(getComputedStyle(editor).direction==='ltr','Manual LTR failed');
  direction.value='rtl';direction.dispatchEvent(new Event('change'));assert(getComputedStyle(editor).direction==='rtl','Manual RTL failed');
  assert(new FormData(editor.form).get('body')===rtlText,'Direction choice changed outgoing text');
  document.querySelector('#modal').close();
  click('#heading-actions button[aria-label="Hide reading pane"]');assert(document.querySelector('#reader').hidden,'Pane failed to hide');
  let saved=false;for(let i=0;i<40;i++){const p=(await window.mailAPI.state()).prefs;if(p.pane===false&&p.sidebar===true){saved=true;break;}await wait(100);}assert(saved,'Preferences were not saved');
  assert(document.querySelector('#rail img.logo')===logo&&logo.naturalWidth>0,'Logo changed');
  await invoke('smoke_finish',{error:null});
 }catch(e){await invoke('smoke_finish',{error:String(e.message||e)});}
})();

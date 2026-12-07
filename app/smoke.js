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
  accounts=[{id:'demo',label:'Work',email:'work@example.invalid',signature:'<p>Work signature</p>',signatureReplies:true},{id:'other',label:'Personal',email:'personal@example.invalid'}];
  await switchAccount('demo');
  assert(document.querySelectorAll('.message').length===8,'Connected list failed');
  assert(!document.querySelector('#sidebar').hidden,'Sidebar missing');
  const left=document.querySelector('#workspace').getBoundingClientRect(),right=document.querySelector('#reader').getBoundingClientRect();
  assert(Math.abs(left.top-right.top)<1&&Math.abs(left.bottom-right.bottom)<1,'Panel alignment failed');
  assert(right.width>left.width,'Default reader should be wider than list');
  assert(document.querySelectorAll('.mail-filter button').length===2,'Message filters missing');
  const sidebarHandle=document.querySelector('.resize-handle[data-target=sidebar]'),sideBefore=document.querySelector('#sidebar').getBoundingClientRect().width;sidebarHandle.dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowRight'}));assert(document.querySelector('#sidebar').getBoundingClientRect().width>sideBefore,'Sidebar resizing failed');await setPref({sidebar_width:null});
  settings();click('.account-buttons button[aria-label="Remove"]');assert(document.querySelector('.credential-cleanup input').checked,'Keychain cleanup not selected by default');click('.modal-foot button[aria-label="Cancel"]');document.querySelector('#modal').close();
  click('.account-trigger');assert(!document.querySelector('.account-menu').hidden,'Account menu failed');assert(document.querySelectorAll('.account-option').length===2,'Account switch options missing');click('.account-menu .account-add');assert(document.querySelector('input[name="email"]'),'Add account missing');document.querySelector('#modal').close();
  click('.sidebar-toggle');assert(document.querySelector('#sidebar').hidden,'Sidebar failed to hide');click('.sidebar-toggle');assert(!document.querySelector('#sidebar').hidden,'Sidebar failed to show');
  click('.message');assert(document.querySelector('.reader-body h2'),'Reading pane failed');assert(!document.querySelector('.reader-tools button[aria-label="Hide Reading Pane"]'),'Redundant reader toggle remains');
  // RTL fixtures run only during smoke tests, never in production mailboxes.
  const rtlText='سلام دنیا\nEnglish 123\nשלום עולם\nمرحبا بالعالم';
  selected={...selected,subject:'سلام دنیا',from:'علی رضایی',body:rtlText};list();reader();
  const rtlBody=document.querySelector('.reader-body .bodytext');
  assert(rtlBody.textContent===rtlText&&getComputedStyle(rtlBody).unicodeBidi==='plaintext','RTL reading lost text or paragraph direction');
  assert(getComputedStyle(document.querySelector('.message-title')).direction==='rtl','RTL subject failed');
  assert(getComputedStyle(document.querySelector('main')).direction==='ltr','RTL mail changed navigation');
  click('.reader-tools button[aria-label="Reply"]');
  const editor=document.querySelector('.rich-editor');editor.textContent=rtlText;editor.dispatchEvent(new Event('input',{bubbles:true}));
  assert(editor.dir==='auto'&&getComputedStyle(editor).direction==='rtl','Automatic RTL composing failed');
  assert(!document.querySelector('#writing-direction'),'Direction selector remains');
  assert(!document.querySelector('.modal-head button'),'Redundant close button');
  assert(document.querySelector('input[name="bcc"]').parentElement.hidden,'Bcc visible by default');
  click('.recipient-controls button[aria-label="Bcc"]');assert(!document.querySelector('input[name="bcc"]').parentElement.hidden,'Bcc toggle failed');
  assert(document.querySelector('.format-bar'),'Formatting toolbar missing');
  assert(document.querySelector('input[type=file][multiple]'),'Attachment picker missing');
  assert(editor.textContent===rtlText,'Editor lost Unicode text');
  assert(document.querySelector('.signature-content').textContent==='Work signature','Signature missing');
  const bcc=document.querySelector('input[name=bcc]');bcc.value='blind@example.invalid';click('.recipient-controls button[aria-label="Bcc"]');assert(!bcc.parentElement.hidden,'Bcc recipients silently hidden');
  const sender=document.querySelector('.compose-form select');sender.value='other';sender.dispatchEvent(new Event('change'));assert(document.querySelector('.signature-preview').hidden,'Previous account signature remained');
  assert(editor.textContent===rtlText,'Changing account changed message');
  // Draft save, re-open and discard are exercised against the native SQLite store.
  click('.draft-footer button[aria-label="Save and Close"]');
  for(let i=0;i<60&&document.querySelector('#modal').open;i++)await wait(100);
  assert(!document.querySelector('#modal').open,'Save and Close did not close');
  const drafts=await window.mailAPI.draftList('other');assert(drafts.length===1,'Draft was not stored for selected account');
  const savedDraft=await window.mailAPI.draftGet('other',drafts[0].draftId);assert(savedDraft.bcc==='blind@example.invalid'&&savedDraft.html.includes('سلام'),'Draft lost private recipients or RTL text');
  compose(savedDraft.original,savedDraft.mode,savedDraft);assert(document.querySelector('input[name=bcc]').value==='blind@example.invalid','Bcc was not restored');
  assert(document.querySelector('.rich-editor').textContent===rtlText,'Draft did not restore editor');
  // Discard confirmation is bypassed only inside this isolated smoke fixture.
  const oldConfirm=window.confirm;window.confirm=()=>true;click('.draft-footer button[aria-label="Discard"]');window.confirm=oldConfirm;
  for(let i=0;i<60&&document.querySelector('#modal').open;i++)await wait(100);
  assert(!document.querySelector('#modal').open&&(await window.mailAPI.draftList('other')).length===0,'Discard did not remove draft');
  selected={...selected,html:'<p>Safe</p><img src="https://images.example.invalid/blocked.png" onerror="throw new Error(1)"><script>throw new Error(2)</script>'};reader();
  assert(!document.querySelector('.rich-mail img')&&!document.querySelector('.rich-mail script'),'Remote or active HTML was inserted before consent');
  assert(document.querySelector('button[aria-label="Show Images"]'),'Image permission missing');
  await setPref({compact:true});assert(getComputedStyle(document.querySelector('.message .preview')).display==='none','Compact layout failed');
  const handle=document.querySelector('.resize-handle[data-target=workspace]');handle.dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowRight'}));assert(prefs.list_width>0,'Pane resizing failed');
  click('#heading-actions button[aria-label="Hide reading pane"]');assert(document.querySelector('#reader').hidden,'Pane failed to hide');
  let saved=false;for(let i=0;i<40;i++){const p=(await window.mailAPI.state()).prefs;if(p.pane===false&&p.sidebar===true){saved=true;break;}await wait(100);}assert(saved,'Preferences were not saved');
  assert(document.querySelector('#rail img.logo')===logo&&logo.naturalWidth>0,'Logo changed');
  await invoke('smoke_finish',{error:null});
 }catch(e){await invoke('smoke_finish',{error:String(e.message||e)});}
})();

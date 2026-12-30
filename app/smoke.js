'use strict';
(async()=>{
 const invoke=window.__TAURI__?.core?.invoke;
 if(!invoke || !(await invoke('smoke_mode')))return;
 window.__mailaneSmokeActive=true;
 const assert=(ok,msg)=>{if(!ok)throw Error(msg);};
 const wait=ms=>new Promise(r=>setTimeout(r,ms));
 // Synthetic clicks can dispatch while WebKit is still transitioning a
 // closed modal out of its top layer. Do not test input against an inert
 // page: wait for a paint and for the actual row to be hit-testable.
 const focusDetails=()=>{
  const active=document.activeElement,box=$('messages');
  return JSON.stringify({active:active?.tagName,id:active?.id,classes:String(active?.className||''),hasFocus:document.hasFocus(),hidden:document.hidden,body:document.body.className,dialogs:[...document.querySelectorAll('dialog')].map(d=>({className:d.className,open:d.open})),listVisibility:getComputedStyle(box).visibility,listTabIndex:box.tabIndex});
 };
 const waitForMailboxInput=async()=>{
  await wait(0);
  document.querySelector('#messages .message')?.scrollIntoView({block:'nearest'});
  for(let i=0;i<100;i++){
   const row=document.querySelector('#messages .message'),r=row?.getBoundingClientRect();
   const hit=r&&document.elementFromPoint(r.left+r.width/2,r.top+r.height/2);
   if(document.hasFocus()&&!document.hidden&&!document.querySelector('dialog[open]')&&hit&&row.contains(hit))return;
   await wait(50);
  }
  throw Error('Mailbox was not ready for input: '+focusDetails());
 };
 const waitForMessageFocus=async(predicate,message)=>{
  for(let i=0;i<20&&!predicate();i++)await wait(25);
  assert(predicate(),message+' '+focusDetails());
 };

 const formatControl=label=>{const selector='button[aria-label="'+label+'"]';let el=document.querySelector('.format-bar '+selector);if(!el){const overflow=document.querySelector('.format-overflow');if(overflow?.hidden)document.querySelector('.format-bar button[aria-label="More Formatting"]').click();el=overflow?.querySelector(selector);}return el;};
 // Test the actual shared toolbar dimensions across all supported captions.
 const assertStableDropdowns=()=>{
  const labels=[['Paragraph Style',['Paragraph','Heading 1','Heading 2','Heading 3','Quote','Mixed']],['Font Family',['Default','Vazirmatn','Helvetica','Georgia','Tahoma','Monospace','Mixed']],['Font Size',['12','14','16','18','20','24','28','Mixed']]];
  const visible=[...document.querySelectorAll('.format-bar button')].filter(b=>b.getClientRects().length);
  const geometry=()=>visible.map(b=>{const r=b.getBoundingClientRect();return [r.x,r.y,r.width,r.height];});
  const initial=geometry();
  for(const [label,captions] of labels){
   const b=document.querySelector('.format-bar button[aria-label="'+label+'"]'),value=b?.querySelector('span');assert(value&&b.getBoundingClientRect().width>0,'Missing visible dropdown: '+label);
   const original=value.textContent;
   try{for(const caption of captions){value.textContent=caption;const current=geometry();assert(current.every((r,i)=>r.every((v,j)=>Math.abs(v-initial[i][j])<1)),'Formatting toolbar shifted: '+label+' / '+caption);assert(value.scrollWidth<=value.clientWidth+1,'Formatting caption clipped: '+label+' / '+caption);}}
   finally{value.textContent=original;}
  }
 };
 const click=sel=>{const match=sel.match(/^\.format-bar button\[aria-label="([^"]+)"\]$/);const el=match?formatControl(match[1]):document.querySelector(sel);assert(el,'Missing '+sel);el.click();};
 let stage='first launch';
 try{
  const smokePassword='local smoke test password';
  for(let i=0;i<100&&!document.querySelector('#vault-gate form');i++)await wait(100);
  assert((await api.vault('status')).exists===false,'Unexpected existing vault');
  let blocked=false;try{await api.state();}catch{blocked=true;}assert(blocked,'Mailbox state available before unlock');
  const gateForm=document.querySelector('#vault-gate form');assert(gateForm,'Master password setup missing');
  assert(gateForm.querySelectorAll('.password-visibility').length===2&&!gateForm.querySelector('.vault-touch-inline'),'Fresh password setup controls incorrect');
  const gateLock=document.querySelector('.vault-gate-card > svg.icon-lock');assert(gateLock&&gateLock.querySelector('path').getTotalLength()>0,'Minimal vault gate icon missing');
  const eye=gateForm.querySelector('.password-visibility');eye.click();assert(gateForm.elements.masterPassword.type==='text'&&gateForm.elements.confirmPassword.type==='password','Password visibility must be independent');eye.click();assert(gateForm.elements.masterPassword.type==='password','Password was not hidden again');
  gateForm.elements.masterPassword.value=smokePassword;gateForm.elements.confirmPassword.value=smokePassword;gateForm.requestSubmit();
  for(let i=0;i<100&&document.body.classList.contains('starting');i++)await wait(100);
  assert(!document.body.classList.contains('starting'),'Vault setup did not unlock mailbox');
  assert(document.title==='Mailane','Wrong title');
  assert((await window.mailAPI.state()).prefs.group_conversations===true,'Fresh install must use Conversation View');
  assert(!document.querySelector('#welcome').hidden,'First launch did not open onboarding');
  assert(document.querySelectorAll('.message').length===0,'Unexpected sample messages');
  const logo=document.querySelector('#rail img.logo');await logo.decode();assert(logo.naturalWidth>0,'Logo failed to decode');
  click('#welcome button');assert(document.querySelector('input[name="email"]'),'Account form not opened');
  for(const name of ['imapHost','smtpHost','username','email','password']){const input=document.querySelector(`input[name="${name}"]`);assert(input.getAttribute('autocorrect')==='off'&&input.getAttribute('autocapitalize')==='none'&&!input.spellcheck,'Technical input correction enabled: '+name);}
  assert(document.querySelector('button[form="mail-account-form"]').textContent==='Test and Save','Wrong save label');
  assert(document.querySelector('input[name="password"]').labels[0]?.textContent==='Password','Wrong password label');
  const passwordInput=document.querySelector('input[name="password"]');passwordInput.focus();assert(getComputedStyle(passwordInput).outlineStyle==='none'&&getComputedStyle(passwordInput).borderTopWidth==='0px'&&getComputedStyle(passwordInput.parentElement).borderTopWidth==='1px'&&getComputedStyle(passwordInput).boxShadow==='none','Password field has multiple focus borders');
  assert(getComputedStyle(document.querySelector('#modal')).overflowY==='hidden','Modal shell scrolls');
  assert(getComputedStyle(document.querySelector('input[name="smtpSecure"]')).appearance==='none','TLS switch is not styled');
  assert(!document.querySelector('.account-storage-setting'),'Legacy storage selector remains');
  click('#modal .modal-foot [aria-label="Cancel"]');
  stage='theme-aware dropdown menus';
  settings('General');await wait(50);
  const delayField=document.querySelector('select[aria-label="Send Delay"]'),originalDelay=delayField.value,originalSelectTheme=document.documentElement.dataset.theme;
  const dropdownGeometry=()=>{const r=delayField.getBoundingClientRect();return [r.width,r.height];};
  const baseGeometry=dropdownGeometry();
  for(const scheme of ['light','dark']){
   document.documentElement.dataset.theme=scheme;
   if(scheme==='light')assert(getComputedStyle(delayField).backgroundColor==='rgb(255, 255, 255)','Light dropdown field is not white');
   delayField.dispatchEvent(new PointerEvent('pointerdown',{button:0,bubbles:true,cancelable:true}));
   const menu=document.querySelector('.mail-select-menu'),chosen=menu?.querySelector('[aria-selected=true]');
   assert(menu&&chosen&&chosen.textContent===delayField.options[delayField.selectedIndex].label&&!menu.querySelector('svg,input'),'Tick-free selected option missing');
   const highlight=node('div');highlight.style.backgroundColor='var(--selected)';document.body.append(highlight);
   assert(getComputedStyle(chosen).backgroundColor===getComputedStyle(highlight).backgroundColor,'Selected option does not use theme highlight');highlight.remove();
   const mr=menu.getBoundingClientRect();assert(mr.width>0&&mr.height>0&&mr.left>=0&&mr.right<=innerWidth+1&&mr.top>=0&&mr.bottom<=innerHeight+1,'Dropdown menu outside window');
   menu.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true,cancelable:true}));
   assert(!document.querySelector('.mail-select-menu')&&delayField.value===originalDelay,'Escape changed the selected value');
   assert(dropdownGeometry().every((n,i)=>Math.abs(n-baseGeometry[i])<1),'Dropdown field dimensions changed');
  }
  document.documentElement.dataset.theme=originalSelectTheme;
  delayField.dispatchEvent(new PointerEvent('pointerdown',{button:0,bubbles:true,cancelable:true}));
  const different=[...document.querySelectorAll('.mail-select-menu [role=option]')].find(el=>el.getAttribute('aria-selected')==='false');
  assert(different,'No alternate delay option');different.click();await preferenceTail;
  assert(delayField.value!==originalDelay&&String((await api.state()).prefs.send_delay)===delayField.value&&!document.querySelector('.mail-select-menu'),'Dropdown selection did not persist');
  await setPref({send_delay:Number(originalDelay)});$('modal').close();
  stage='stable settings shell';
  settings('About');const initialSettingsRect=document.querySelector('#modal').getBoundingClientRect();
  for(const [name] of settingsNavigation){settings(name);const r=document.querySelector('#modal').getBoundingClientRect();assert(Math.abs(r.width-initialSettingsRect.width)<1&&Math.abs(r.height-initialSettingsRect.height)<1,'Settings size changed between tabs: '+name);}
  assert(getComputedStyle(document.querySelector('.settings-section')).overflowY==='auto','Settings content must scroll independently');assert(!document.querySelector('.settings-resize'),'Settings resize grip remains');
  document.querySelector('#modal').close();
  stage='credential vault';
  assert((await api.vault('status')).unlocked,'Vault not unlocked');
  settings('Credential Vault');assert(document.querySelectorAll('.settings-tab svg').length===9,'Settings navigation icons missing');assert(document.querySelector('[aria-label="Lock Vault"]'),'Lock Vault missing');
  const settingsBody=document.querySelector('#modal .modal-body');const settingsSection=document.querySelector('.vault-settings');
  click('#modal [aria-label="Change Master Password"]');const overlay=document.querySelector('.settings-vault-dialog[open]');assert(overlay&&document.querySelector('#modal').open,'Vault overlay missing');assert(!getComputedStyle(overlay.querySelector('input[type=password]')).fontFamily.includes('Vazirmatn'),'Password field inherits Persian font');click('.settings-vault-dialog [aria-label="Cancel"]');assert(!document.querySelector('.settings-vault-dialog')&&document.querySelector('#modal .modal-body')===settingsBody&&document.querySelector('.vault-settings')===settingsSection,'Settings replaced');document.querySelector('#modal').close();
  assert(!(await api.vault('lock')).unlocked,'Vault did not lock');blocked=false;try{await api.state();}catch{blocked=true;}assert(blocked,'Locked mailbox leaked state');
  blocked=false;try{await api.vault('unlock',{password:'incorrect password'});}catch{blocked=true;}assert(blocked,'Wrong password unlocked vault');
  vaultState=await api.vault('unlock',{password:smokePassword});assert(vaultState.unlocked,'Password unlock failed');
  settings();assert(document.querySelector('.settings-tab.active').textContent==='General','Settings default is not General');assert(document.querySelector('[aria-label="Confirm Before Quitting"]'),'Quit preference missing');
  stage='update settings and notification';
  const autoUpdate=document.querySelector('[aria-label="Automatically Check for Updates"]');
  assert(autoUpdate?.checked,'Automatic update preference missing or disabled by default');
  click('[aria-label="Check for Updates"]');
  for(let i=0;i<50&&document.querySelector('[aria-label="Check for Updates"]').disabled;i++)await wait(100);
  assert(document.querySelector('.update-status').textContent==="You're using the latest version.",'Manual update check status missing');
  const updateStatus=document.querySelector('.update-status'),versionDescription=updateStatus.previousElementSibling,versionHeading=versionDescription.previousElementSibling;
  assert(updateStatus.closest('.update-version-setting')&&Math.abs(versionDescription.getBoundingClientRect().top-versionHeading.getBoundingClientRect().bottom-6)<1&&Math.abs(updateStatus.getBoundingClientRect().top-versionDescription.getBoundingClientRect().bottom-6)<1,'Version text and status must have equal 6px gaps');
  // A synthetic release exercises the actual automatic notification in this isolated profile.
  pendingUpdate={version:'99.0.0',notes:'<img src=x>',releaseUrl:'https://github.com/sysctrladm/mailane/releases/tag/v99.0.0',downloadUrl:'https://github.com/sysctrladm/mailane/releases/download/v99.0.0/Mailane-Universal.dmg'};
  showDeferredUpdate();
  assert(!document.querySelector('.update-notification')&&pendingUpdate,'Automatic update must defer while Settings is open');
  document.querySelector('#modal').close();
  for(let i=0;i<100&&!document.querySelector('.update-notification');i++)await wait(100);
  const updateCard=document.querySelector('.update-notification');
  assert(updateCard&&updateCard.textContent.includes('99.0.0')&&!updateCard.querySelector('img')&&!document.querySelector('.update-dialog[open]'),'Expected a non-modal automatic update notification');
  const cardRect=updateCard.getBoundingClientRect();
  const panel=document.querySelector('#welcome'),panelRect=panel.getBoundingClientRect(),panelStyle=getComputedStyle(panel);
  assert(Math.abs(cardRect.width-310)<1&&Math.abs(panelRect.right-cardRect.right-parseFloat(panelStyle.borderRightWidth)-10)<1&&Math.abs(panelRect.bottom-cardRect.bottom-parseFloat(panelStyle.borderBottomWidth)-10)<1,'Incorrect notification dimensions or panel placement');
  assert(!updateCard.contains(document.activeElement),'Automatic update stole keyboard focus');
  const themeBeforeUpdate=document.documentElement.dataset.theme;
  for(const scheme of ['light','dark']){
   document.documentElement.dataset.theme=scheme;
   const probe=node('div');probe.style.backgroundColor='var(--card)';document.body.append(probe);const expectedColor=getComputedStyle(probe).backgroundColor;probe.remove();
   assert(getComputedStyle(updateCard).backgroundColor===expectedColor,'Notification does not follow theme');
  }
  document.documentElement.dataset.theme=themeBeforeUpdate;
  click('.update-notification [aria-label="Dismiss Update Notification"]');
  assert(!document.querySelector('.update-notification')&&!pendingUpdate,'Dismiss did not close notification');
  assert(!updateNoticeDue('99.0.0')&&updateNoticeDue('99.0.1'),'Automatic notification cooldown failed');
  await handleCheckUpdatesMenu();
  assert(document.querySelector('.update-dialog[open]')?.textContent.includes("You're using the latest version."),'Native menu update check result missing');
  click('.update-dialog [aria-label="Close"]');
  assert(showUpdateDialog({version:'99.0.0',notes:'<img src=x>',releaseUrl:'https://github.com/sysctrladm/mailane/releases/tag/v99.0.0',downloadUrl:'https://github.com/sysctrladm/mailane/releases/download/v99.0.0/Mailane-Universal.dmg'}),'Manual update dialog failed to open');
  const manualCard=document.querySelector('.update-dialog[open]'),manualRect=manualCard.getBoundingClientRect();
  assert(Math.abs(manualRect.width-440)<1&&Math.abs(manualRect.height-180)<1&&getComputedStyle(manualCard).borderRadius==='10px','Manual update dialog dimensions incorrect');
  const manualButtons=[...manualCard.querySelectorAll('.modal-foot button')];
  assert(manualButtons.map(b=>b.textContent).join('|')==='Release Notes|Close|Download'&&manualButtons.every(b=>Math.abs(b.getBoundingClientRect().height-30)<1&&b.getBoundingClientRect().bottom<=manualRect.bottom-16&&b.getBoundingClientRect().top>=manualRect.top),'Manual update actions must fit inside the dialog');
  assert(manualCard.textContent.includes('Current version: '+MAILANE_VERSION)&&!manualCard.querySelector('img'),'Manual update version or notes handling incorrect');
  for(const scheme of ['light','dark']){
   document.documentElement.dataset.theme=scheme;
   const probe=node('div');probe.style.backgroundColor='var(--card)';document.body.append(probe);const expectedColor=getComputedStyle(probe).backgroundColor;probe.remove();
   assert(getComputedStyle(manualCard).backgroundColor===expectedColor,'Manual update dialog does not follow theme');
  }
  document.documentElement.dataset.theme=themeBeforeUpdate;click('.update-dialog [aria-label="Close"]');
  await requestQuit();assert(document.querySelector('.quit-dialog[open]'),'Quit confirmation missing');click('.quit-dialog [aria-label="Cancel"]');assert(!document.querySelector('.quit-dialog'),'Quit dialog did not cancel');
  // In-memory fixtures are enabled only in the native --smoke-test run; no real mail access.
  stage='connected mailbox and settings';
  window.__mailaneSmoke=true;
  await new Promise((resolve,reject)=>{const script=document.createElement('script');script.src='demo.js';script.onload=resolve;script.onerror=reject;document.head.append(script);});
  accounts=[{id:'demo',label:'Work',email:'work@example.invalid',signature:'<p>Work signature</p>',signatureReplies:true},{id:'other',label:'Personal',email:'personal@example.invalid'}];
  await switchAccount('demo');
  assert(document.querySelectorAll('.message').length===8,'Connected list failed');
  const moreFoldersIcon=document.querySelector('#sidebar .more-folders svg.icon-more');
  assert(moreFoldersIcon&&parseFloat(getComputedStyle(moreFoldersIcon).strokeWidth)>=3,'Manage Folders dots are too faint');
  assert(!document.querySelector('#sidebar').hidden,'Sidebar missing');assert(!document.querySelector('#sidebar [aria-label="Credential Vault"],#sidebar [aria-label="Unlock Vault"]'),'Vault shortcut should not be in mailbox sidebar');
  const left=document.querySelector('#workspace').getBoundingClientRect(),right=document.querySelector('#reader').getBoundingClientRect();
  assert(Math.abs(left.top-right.top)<1&&Math.abs(left.bottom-right.bottom)<1,'Panel alignment failed');
  assert(right.width>left.width,'Default reader should be wider than list');
  stage='appearance defaults and saved settings';
  const defaults=(await api.state()).prefs;
  assert(defaults.interface_font_size===13&&defaults.reading_font_size===14&&defaults.compact&&!defaults.spacious,'Appearance defaults incorrect');
  assert(defaults.show_sender_avatars===false&&defaults.show_message_preview===false&&defaults.sender_email_only===false,'Message display defaults incorrect');
  assert(!document.querySelector('#messages .avatar,#messages .preview'),'Default message list must hide avatars and previews');
  settings('Appearance');
  for(const [label,value] of [['Interface Font Size','16'],['Reading Font Size','18'],['Message List Density','spacious']]){const field=document.querySelector(`select[aria-label="${label}"]`);assert(field,'Appearance control missing: '+label);field.value=value;field.dispatchEvent(new Event('change'));await preferenceTail;}
  for(const label of ['Show Sender Avatars','Show Message Preview']){const field=document.querySelector(`input[aria-label="${label}"]`);assert(field&&!field.checked,'Missing or incorrectly enabled message display option: '+label);field.checked=true;field.dispatchEvent(new Event('change'));await preferenceTail;}
  const senderMode=document.querySelector('[aria-label="Sender Display"]');assert(senderMode?.value==='name','Resolved Name must be the default');senderMode.value='email';senderMode.dispatchEvent(new Event('change'));await preferenceTail;
  assert((await api.state()).prefs.sender_email_only===true,'Sender address mode did not persist');
  assert(document.querySelector('#messages .sender').textContent===rows[0].address,'Sender address mode did not update the list');
  const savedAppearance=(await api.state()).prefs;
  assert(savedAppearance.show_sender_avatars&&savedAppearance.show_message_preview,'Message display options did not persist');
  assert(document.querySelector('#messages .avatar')&&document.querySelector('#messages .preview'),'Message display options did not update list');
  assert(savedAppearance.interface_font_size===16&&savedAppearance.reading_font_size===18&&!savedAppearance.compact&&savedAppearance.spacious,'Appearance preferences did not persist');
  assert(getComputedStyle(document.querySelector('.message .sender')).fontSize==='16px','Interface font did not update');
  click('#modal [aria-label="Reset Appearance"]');await preferenceTail;
  const resetAppearance=(await api.state()).prefs;
  assert(resetAppearance.interface_font_size===13&&resetAppearance.reading_font_size===14&&resetAppearance.compact&&!resetAppearance.spacious,'Appearance reset failed');
  assert(resetAppearance.show_sender_avatars===false&&resetAppearance.show_message_preview===false&&resetAppearance.sender_email_only===false,'Message display reset failed');
  assert(!document.querySelector('#messages .avatar,#messages .preview'),'Reset did not hide avatars and previews');$('modal').close();
  stage='mail filters';
  const filterLabels=()=>[...document.querySelectorAll('.mail-filter button')].map(b=>b.textContent).join(',');
  assert(filterLabels()==='All,Unread','Expected only All and Unread filters');
  const allCount=rows.length,unreadCount=rows.filter(m=>m.unread).length;
  const readRow=document.querySelector('#messages .message:not(.unread)'),unreadRow=document.querySelector('#messages .message.unread');
  assert(readRow&&unreadRow,'Read/unread style fixtures missing');
  const readStyleWeight=(row,selector)=>Number(getComputedStyle(row.querySelector(selector)).fontWeight);
  assert(readStyleWeight(readRow,'.sender')===400&&readStyleWeight(readRow,'.subject')===400&&!readRow.querySelector('.dot'),'Read row style incorrect');
  assert(readStyleWeight(unreadRow,'.sender')===700&&readStyleWeight(unreadRow,'.subject')===600&&unreadRow.querySelector('.dot'),'Unread row style incorrect');
  click('.mail-filter [aria-label="Unread"]');assert(document.querySelectorAll('.message').length===unreadCount,'Unread filter returned incorrect messages');
  click('.mail-filter [aria-label="All"]');assert(document.querySelectorAll('.message').length===allCount,'All filter did not restore loaded messages');
  assert(!document.querySelector('.mail-filter button[title]'),'Redundant filter tooltip remains');
  stage='keyboard navigation and reading pane layout';
  await waitForMailboxInput();
  const originalReadFlags=rows.map(m=>m.unread);
  const arrow=(key,target=document.activeElement,repeat=false)=>target.dispatchEvent(new KeyboardEvent('keydown',{key,code:key,bubbles:true,cancelable:true,repeat}));
  document.querySelectorAll('.message')[0].click();assert(selected?.uid===rows[0].uid,'Mouse selection failed');
  await waitForMessageFocus(()=>$('messages').contains(document.activeElement),'Mouse selection did not transfer keyboard focus to the message list');
  arrow('ArrowDown');assert(selected?.uid===rows[1].uid,'Down arrow did not open next message (focus: '+document.activeElement?.tagName+'; selected UID: '+selected?.uid+'; expected: '+rows[1].uid+')');
  await waitForMessageFocus(()=>$('messages').contains(document.activeElement),'Down arrow lost message-list focus');
  arrow('ArrowDown',document.activeElement,true);assert(selected?.uid===rows[2].uid,'Held arrow did not advance');
  await waitForMessageFocus(()=>$('messages').contains(document.activeElement),'Held arrow lost message-list focus');
  arrow('ArrowUp');assert(selected?.uid===rows[1].uid,'Up arrow did not open previous message');
  await waitForMessageFocus(()=>$('messages').contains(document.activeElement),'Up arrow lost message-list focus');
  arrow('ArrowUp');await waitForMessageFocus(()=>$('messages').contains(document.activeElement),'First message lost focus');arrow('ArrowUp');assert(selected?.uid===rows[0].uid,'Up arrow wrapped at first message');
  const input=document.querySelector('.global-search input');input.focus();heading();assert(document.activeElement===input&&document.querySelector('#title-search input')===input,'Search focus lost during heading refresh');assert(getComputedStyle(input).outlineStyle==='none','Search input shows a second focus outline');const searchBox=getComputedStyle(input.closest('.global-search'));assert(searchBox.outlineStyle==='none'&&searchBox.borderTopWidth==='1px'&&searchBox.borderTopColor!==getComputedStyle($('workspace')).borderTopColor,'Search focus border incorrect');assert(!input.hasAttribute('title'),'Search tooltip remains');arrow('ArrowDown',input);assert(selected?.uid===rows[0].uid,'Arrow navigation stole search input keys');
  const bottomSave=setPref({reader_position:'bottom',list_height:null});
  assert(document.querySelector('.resize-handle[data-target=workspace]').getAttribute('aria-orientation')==='horizontal','Divider orientation did not update synchronously');
  await bottomSave;await wait(50);
  const above=$('workspace').getBoundingClientRect(),below=$('reader').getBoundingClientRect(),side=$('sidebar').getBoundingClientRect();
  assert(Math.abs(above.left-below.left)<1&&Math.abs(above.width-below.width)<1&&above.bottom<below.top,'Bottom reading pane not aligned');
  assert(Math.abs(side.width-180)<1&&Math.abs(side.height-(below.bottom-above.top))<1,'Bottom layout changed fixed sidebar');
  assert(selected?.uid===rows[0].uid,'Switching reader position lost selection');
  const divider=document.querySelector('.resize-handle[data-target=workspace]');assert(divider.getAttribute('aria-orientation')==='horizontal','Wrong divider orientation');
  divider.focus();arrow('ArrowDown',divider);await wait(100);assert($('workspace').getBoundingClientRect().height>above.height,'Horizontal divider did not resize');
  assert(selected?.uid===rows[0].uid,'Resize arrow moved message selection');
  assert((await api.state()).prefs.reader_position==='bottom','Reading pane preference not persisted');
  const rightSave=setPref({reader_position:'right',list_height:null});
  assert(divider.getAttribute('aria-orientation')==='vertical'&&!divider.classList.contains('horizontal'),'Right divider orientation did not update synchronously');
  await rightSave;
  settings('Appearance');const panePosition=document.querySelector('select[aria-label="Reading Pane Position"]');assert(panePosition?.value==='right','Reading pane selector missing');assert([...panePosition.options].map(o=>o.textContent).join(',')==='Right,Bottom','Reading pane position labels incorrect');$('modal').close();
  rows.forEach((m,i)=>m.unread=i<3);selected=null;unreadOnly=true;render();
  await waitForMailboxInput();
  divider.focus(); // WebKit need not focus a button on click.
  document.querySelectorAll('.message')[0].click();await waitForMessageFocus(()=>document.activeElement===$('messages'),'Unread row removal did not return focus to list');arrow('ArrowDown');assert(selected?.uid===rows[1].uid,'Unread navigation skipped after row removal');await waitForMessageFocus(()=>document.activeElement===$('messages'),'Unread arrow lost list focus');
  arrow('ArrowDown');assert(selected?.uid===rows[2].uid,'Unread navigation did not advance');
  await waitForMessageFocus(()=>document.activeElement===$('messages'),'Final unread row removal lost list focus');arrow('ArrowDown');assert(selected?.uid===rows[2].uid,'Empty unread list changed selection');
  rows.forEach((m,i)=>m.unread=originalReadFlags[i]);selected=null;unreadOnly=false;folderStats.unread=rows.filter(m=>m.unread).length;render();
  stage='unified selection and reset dimensions';
  const originalTheme=prefs.theme;
  for(const [mode,expected] of [['light','rgb(226, 226, 230)'],['dark','rgb(60, 60, 64)']]){
   await setPref({theme:mode,reader_position:'right',list_width:320,list_height:230});
   assert(getComputedStyle(document.documentElement).getPropertyValue('--structure').trim()===(mode==='dark'?'#303030':'#d7d7dc'),'Wrong structural accent');
   await waitForMailboxInput();
   document.querySelectorAll('.message')[0].click();
   await waitForMessageFocus(()=>$('messages').contains(document.activeElement),'Message selection did not focus the list');
   const message=document.querySelector('.message.selected'),folderButton=document.querySelector('.folder-button.active'),filter=document.querySelector('.mail-filter button.active');
   assert([folderButton,filter].every(el=>el&&getComputedStyle(el).backgroundColor===expected),'Navigation selection colors differ in '+mode);
   assert(getComputedStyle(message).backgroundColor===(mode==='dark'?'rgb(38, 59, 83)':'rgb(224, 237, 252)'),'Message row selection color incorrect');
   assert(getComputedStyle(message,'::after').borderTopWidth==='1px'&&getComputedStyle(message).boxShadow==='none','Message selection border incorrect');
   const pointer=new Event('pointerdown',{bubbles:true});message.dispatchEvent(pointer);message.focus();assert(getComputedStyle(message).outlineStyle==='none','Pointer focus shows a row outline');
   message.dispatchEvent(new KeyboardEvent('keydown',{key:'Tab',bubbles:true}));assert(getComputedStyle(message).outlineStyle==='none'&&getComputedStyle(message.querySelector('.sender')).textDecorationLine==='none'&&getComputedStyle(message,'::after').borderTopColor===(mode==='dark'?'rgb(114, 169, 233)':'rgb(36, 121, 211)'),'Tab row focus border missing or sender underlined');
   arrow('ArrowDown');const active=document.activeElement;assert(active.classList.contains('message')&&getComputedStyle(active).outlineStyle==='none'&&getComputedStyle(active.querySelector('.sender')).textDecorationLine==='none','Arrow navigation adds a focus border or underline');
   const handle=document.querySelector('.resize-handle[data-target=workspace]');assert(getComputedStyle(handle,'::after').content!== 'none','Divider grip missing');
   settings('Appearance');assert(getComputedStyle(document.querySelector('.settings-tab.active')).backgroundColor===expected,'Settings selection color differs');
   const select=document.querySelector('select[aria-label="Reading Pane Position"]');select.focus();assert(getComputedStyle(select).outlineStyle==='none'&&getComputedStyle(select).borderTopWidth==='1px'&&getComputedStyle(select).boxShadow==='none','Dropdown has multiple focus borders');
   const reset=[...document.querySelectorAll('.setting')].filter(el=>el.querySelector('h3')?.textContent==='Message List Size');assert(reset.length===1&&reset[0].querySelector('button'),'Single size reset missing');
   reset[0].querySelector('button').click();
   let p;for(let i=0;i<30;i++){p=(await api.state()).prefs;if(p.list_width==null&&p.list_height==null)break;await wait(100);}
   assert(p.list_width==null&&p.list_height==null&&p.reader_position==='right','Reset did not persist both dimensions or changed layout');$('modal').close();
   settings('Diagnostics');const logs=document.querySelector('button.diagnostic-folder.outline');assert(logs&&logs.textContent==='Open Logs Folder'&&!logs.querySelector('svg,.diagnostic-chevron')&&getComputedStyle(logs).borderTopWidth==='1px','Open Logs Folder button styling incorrect');
   const logGroup=logs.closest('.diagnostic-folder-actions');assert(logGroup&&logGroup.children.length===2&&logGroup.firstElementChild.textContent==='View Logs'&&logGroup.closest('.diagnostic-log-overview'),'Log actions are not grouped');$('modal').close();
   settings('About');const site=document.querySelector('a.about-website');assert(site&&site.textContent==='rootprompt.ir'&&site.getAttribute('href')==='https://rootprompt.ir/'&&getComputedStyle(site).textDecorationLine==='none','About website styling incorrect');assert(document.querySelector('.about-details').textContent.includes('Mohammad Naeim')&&document.querySelector('.about-copyright').textContent==='© 2026 RootPrompt','About credit missing');const aboutLogo=document.querySelector('.about-logo');await aboutLogo.decode();assert(aboutLogo.naturalWidth>0,'About logo did not load');$('modal').close();
   settings('Keyboard Shortcuts');assert([...document.querySelectorAll('.shortcut-reset')].length>0&&[...document.querySelectorAll('.shortcut-reset')].every(b=>b.querySelector('svg')&&!b.textContent.trim()&&b.title==='Reset Shortcut'&&b.getAttribute('aria-label').startsWith('Reset Shortcut: ')),'Shortcut reset icons missing');$('modal').close();
   // Section dividers must be consistent across every Settings page and theme.
   for(const [tab] of settingsNavigation){
    settings(tab);
    const section=document.querySelector('.settings-section');
    const visibleBorder=(el,side)=>{const style=getComputedStyle(el),color=style['border'+side+'Color'];return parseFloat(style['border'+side+'Width'])>0&&style['border'+side+'Style']!=='none'&&color!=='transparent'&&color!=='rgba(0, 0, 0, 0)';};
    assert([...section.querySelectorAll('.setting,.shortcut-row,.diagnostic-storage,.about-detail')].every(el=>!visibleBorder(el,'Bottom')),'Unexpected Settings row divider: '+mode+' '+tab);
    const boundaries=[...section.querySelectorAll(':scope > h3:not(:first-child),.shortcut-group,.diagnostic-log-overview,.about-details')];
    assert(boundaries.every(el=>visibleBorder(el,'Top')),'Missing Settings section divider: '+mode+' '+tab);
    const bottomOfContent=el=>Math.max(...[...el.children].map(child=>child.getBoundingClientRect().bottom));
    const topOfContent=el=>Math.min(...[...el.children].map(child=>child.getBoundingClientRect().top));
    for(const boundary of boundaries){
     const previous=boundary.previousElementSibling||boundary.parentElement.previousElementSibling;
     const rect=boundary.getBoundingClientRect(),lineWidth=parseFloat(getComputedStyle(boundary).borderTopWidth);
     const above=rect.top-bottomOfContent(previous);
     const below=boundary.matches('.about-details')?topOfContent(boundary.firstElementChild)-rect.top-lineWidth:parseFloat(getComputedStyle(boundary).paddingTop);
     assert(Math.abs(above-10)<1&&Math.abs(below-10)<1,'Unbalanced divider spacing: '+mode+' '+tab+' '+above+'/'+below);
     if(boundary.matches('.about-details')){
      const bottomLineWidth=parseFloat(getComputedStyle(boundary).borderBottomWidth);
      assert(Math.abs(rect.bottom-bottomLineWidth-bottomOfContent(boundary.lastElementChild)-10)<1&&Math.abs(boundary.nextElementSibling.getBoundingClientRect().top-rect.bottom-10)<1,'Unbalanced About footer divider');
     }
    }
    if(tab==='General')assert(boundaries.length===2,'General section divider count incorrect');
    if(tab==='Notifications')assert(boundaries.length===1,'Notification section divider count incorrect');
    assert(visibleBorder(document.querySelector('.settings-footer'),'Top'),'Settings footer divider missing');
    $('modal').close();
   }
  }
  await setPref({theme:originalTheme});selected=null;render();
  stage='connected mailbox and settings';
  assert(!document.querySelector('.account-trigger .account-unread,.account-trigger .all-account-count'),'Toolbar count still present');assert(document.querySelector('.sync-status svg'),'Sync status icon missing');assert(Math.abs(document.querySelector('.rail-settings').getBoundingClientRect().bottom-document.querySelector('.sync-status').getBoundingClientRect().bottom)<1,'Navigation footer alignment differs');assert(document.querySelector('#count').textContent.includes('Unread'),'Folder unread count missing');
  stage='compact synchronization popup';
  const syncKey=JSON.stringify([accountId,folder]),priorSync=syncStates[syncKey],priorSynced=folderStats.syncedAt;
  try{
   syncStates[syncKey]='Up to Date';folderStats.syncedAt=Math.floor(Date.now()/1000);updateSyncStatus();click('.sync-status');
   const popup=document.querySelector('.sync-details-popover'),refresh=popup.querySelector('.sync-refresh');
   assert(refresh.title==='Refresh Now'&&refresh.getAttribute('aria-label')==='Refresh Now'&&refresh.textContent===''&&Math.abs(refresh.getBoundingClientRect().width-28)<=1&&Math.abs(refresh.getBoundingClientRect().height-28)<=1,'Sync refresh icon is oversized or unlabeled');
   assert(popup.querySelector('.sync-last').textContent.startsWith('Last synced: Today,')&&popup.querySelector('.sync-recovery').hidden,'Normal status popup is not compact');
   syncStates[syncKey]='Syncing…';updateSyncStatus();assert(refresh.disabled&&!popup.querySelector('.sync-detail-progress').hidden,'Busy popup did not disable refresh');
   rail();assert(popup.isConnected&&document.querySelector('.sync-status').getAttribute('aria-expanded')==='true','Popup closed during navigation repaint');
   syncStates[syncKey]='Up to Date';updateSyncStatus();assert(!refresh.disabled&&popup.querySelector('.sync-detail-progress').hidden,'Refresh did not recover after sync');
  }finally{if(priorSync===undefined)delete syncStates[syncKey];else syncStates[syncKey]=priorSync;if(priorSynced===undefined)delete folderStats.syncedAt;else folderStats.syncedAt=priorSynced;closeSyncDetails();updateSyncStatus();}
  assert(!document.querySelector('.resize-handle[data-target=sidebar]'),'Folder sidebar must not have a resize handle');
  const sideBefore=document.querySelector('#sidebar').getBoundingClientRect().width;
  assert(Math.abs(sideBefore-180)<1,'Folder sidebar width must be fixed at 180 CSS pixels');
  const listHandle=document.querySelector('.resize-handle[data-target=workspace]');assert(listHandle,'Message list resize handle missing');
  listHandle.dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowRight'}));
  assert(Math.abs(document.querySelector('#sidebar').getBoundingClientRect().width-sideBefore)<1,'Resizing the list changed the sidebar');await setPref({list_width:null});
  stage='account action colors and signature dropdown widths';
  settings('Mail Accounts');
  const addAccountButton=document.querySelector('.add-account-setting'),editAccountButton=document.querySelector('.account-buttons [aria-label="Edit"]'),previousTheme=document.documentElement.dataset.theme;
  const addRect=addAccountButton.getBoundingClientRect();
  try{for(const mode of ['light','dark']){document.documentElement.dataset.theme=mode;const a=getComputedStyle(addAccountButton),b=getComputedStyle(editAccountButton);assert((addAccountButton.matches(':hover')!==editAccountButton.matches(':hover')||a.backgroundColor===b.backgroundColor)&&a.color===b.color&&a.boxShadow.includes(b.borderTopColor),'Add Account colors mismatch: '+mode);const r=addAccountButton.getBoundingClientRect();assert(Math.abs(r.width-addRect.width)<1&&Math.abs(r.height-addRect.height)<1,'Add Account geometry changed with theme');}}
  finally{document.documentElement.dataset.theme=previousTheme;}
  click('.account-buttons button[aria-label="Signature"]');await wait(100);assertStableDropdowns();click('.modal-foot button[aria-label="Cancel"]');
  settings('Mail Accounts');click('.account-buttons button[aria-label="Remove"]');assert(document.querySelector('.credential-cleanup input').checked,'Credential cleanup not selected by default');click('.modal-foot button[aria-label="Cancel"]');
  stage='custom shortcut recording';click('.settings-tab[aria-label="Keyboard Shortcuts"]');assert(!document.querySelector('.shortcut-search'),'Shortcut search still present');const first=document.querySelector('.shortcut-key'),firstRow=first.closest('.shortcut-row'),normalHeight=firstRow.getBoundingClientRect().height,normalKey=first.getBoundingClientRect(),normalReset=firstRow.querySelector('.shortcut-reset').getBoundingClientRect();first.click();let record=document.querySelector('.shortcut-record');const recordingRow=record.closest('.shortcut-row'),captureRect=record.getBoundingClientRect(),clearRect=recordingRow.querySelector('.shortcut-clear').getBoundingClientRect(),cancelRect=recordingRow.querySelector('.shortcut-cancel').getBoundingClientRect();assert(Math.abs(recordingRow.getBoundingClientRect().height-normalHeight)<1&&Math.abs(captureRect.x-normalKey.x)<1&&Math.abs(captureRect.width-normalKey.width)<1&&Math.abs(cancelRect.x-normalReset.x)<1&&Math.abs(clearRect.y-captureRect.y)<1&&Math.abs(cancelRect.y-captureRect.y)<1,'Shortcut recording shifted the row layout');record.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',code:'Escape',bubbles:true,cancelable:true}));assert(!document.querySelector('.shortcut-record'),'Escape did not cancel recording');document.querySelector('.shortcut-key').click();record=document.querySelector('.shortcut-record');record.dispatchEvent(new KeyboardEvent('keydown',{key:'n',code:'KeyN',metaKey:true,shiftKey:true,bubbles:true,cancelable:true}));for(let i=0;i<30&&document.querySelector('.shortcut-record');i++)await wait(100);assert((await window.mailAPI.state()).prefs.shortcuts.compose==='Meta+Shift+KeyN','Shortcut did not persist');await setPref({shortcuts:{}});document.querySelector('#modal').close();
  stage='account selector layout';
  const selectorAccount=current(),originalAccountLabel=selectorAccount.label;
  try{
   for(const label of ['Mohammad Naeim - Fanap','An exceptionally long account name '.repeat(8)]){
    selectorAccount.label=label;heading();
    const trigger=document.querySelector('.account-trigger'),text=trigger.querySelector('.account-trigger-label'),arrow=trigger.querySelector('svg'),tr=trigger.getBoundingClientRect(),tx=text.getBoundingClientRect(),ar=arrow.getBoundingClientRect(),search=document.querySelector('.global-search').getBoundingClientRect();
    assert(text.textContent===label&&trigger.title===label&&trigger.getAttribute('aria-label').includes(label),'Full account name missing');
    assert(tr.width<=241&&tx.left>=tr.left&&tx.right<=ar.left&&ar.right<=tr.right&&ar.width>=14&&tr.left>=search.right,'Account selector clipped or overlapped search');
    assert(getComputedStyle(text).textOverflow==='ellipsis'&&getComputedStyle(text).whiteSpace==='nowrap','Account truncation missing');
    if(label.length>100)assert(text.scrollWidth>text.clientWidth,'Long account label did not truncate');
   }
  }finally{selectorAccount.label=originalAccountLabel;heading();}
  click('.account-trigger');assert(!document.querySelector('.account-menu').hidden,'Account menu failed');assert(document.querySelectorAll('.account-option').length===3&&document.querySelector('.account-option[data-account-id="@all"]'),'All Accounts and individual account switch options missing');assert(document.querySelectorAll('.account-option.current-account[aria-current="true"]').length===1&&document.querySelector('.account-active-label')?.textContent==='Active','Active account styling missing');assert(!document.querySelector('.account-option>svg'),'Unexpected account tick icon');click('.account-menu .account-add');assert(document.querySelector('input[name="email"]'),'Add Account missing');document.querySelector('#modal').close();
  click('.sidebar-toggle');assert(document.querySelector('#sidebar').hidden,'Sidebar failed to hide');click('.sidebar-toggle');assert(!document.querySelector('#sidebar').hidden,'Sidebar failed to show');
  stage='multi-selection and delete safety';
  const initialUnread=rows.filter(m=>m.unread).length;
  selected=null;clearBulk();++readId;render();
  assert(!document.querySelector('#messages .message-check,#messages .message-leading'),'Checkbox slot remains');
  const gesture=(index,modifiers)=>document.querySelectorAll('.message')[index].dispatchEvent(new MouseEvent('click',{...modifiers,bubbles:true}));
  gesture(0,{metaKey:true});gesture(2,{shiftKey:true});
  assert(document.querySelectorAll('.message.selected[aria-pressed=true]').length===3&&document.querySelector('.bulk-count').textContent==='3 Selected','Selected rows or counter missing');
  document.activeElement.dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowUp',code:'ArrowUp',shiftKey:true,bubbles:true,cancelable:true}));
  assert(bulkKeys.size===2,'Shift+Up did not shrink the anchored range');
  document.activeElement.dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowDown',code:'ArrowDown',shiftKey:true,bubbles:true,cancelable:true}));
  assert(bulkKeys.size===3,'Shift+Down did not extend the range');
  gesture(1,{metaKey:true});assert(bulkKeys.size===2,'Cmd click did not deselect row');
  gesture(1,{metaKey:true});assert(bulkKeys.size===3,'Cmd click did not add row');
  assert(bulkKeys.size===3&&rows.filter(m=>m.unread).length===initialUnread,'Range selection changed read state');
  assert(document.querySelectorAll('.bulk-toolbar').length===1&&!document.querySelector('#reader .bulk-toolbar'),'Duplicate selection toolbar');
  const bar=document.querySelector('.bulk-toolbar').getBoundingClientRect(),header=document.querySelector('.listhead').getBoundingClientRect();assert(bar.bottom<=header.bottom+1&&bar.right<=header.right+1,'Selection toolbar clipped');
  assert(document.querySelector('.bulk-toolbar [aria-label="Mark as Read"] path')?.getAttribute('d')===paths.mailCheck,'Bulk mark-read icon incorrect');
  click('.bulk-more-trigger');assert(document.querySelector('.bulk-more-menu [aria-label="Mark as Unread"] path')?.getAttribute('d')===paths.mail,'Bulk mark-unread icon incorrect');assert(document.querySelector('.bulk-more-menu button[aria-label="Move to Folder"]'),'More menu incomplete');document.querySelector('.bulk-more-menu button').dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true,cancelable:true}));assert(!document.querySelector('.bulk-more-menu')&&bulkKeys.size===3,'More menu escape cleared selection');
  const searchField=document.querySelector('.global-search input');searchField.dispatchEvent(new KeyboardEvent('keydown',{key:'Backspace',code:'Backspace',bubbles:true,cancelable:true}));assert(bulkKeys.size===3&&rows.length===8,'Delete in search changed selection');
  document.body.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',code:'Escape',bubbles:true,cancelable:true}));assert(bulkKeys.size===0,'Escape did not clear selection');
  stage='select and deselect all loaded';
  click('.select-all');assert(bulkKeys.size===rows.length,'Select All Loaded did not include all loaded messages');
  click('.bulk-more-trigger');assert(!document.querySelector('.bulk-more-menu [aria-label="Select All Loaded"]'),'Select All Loaded still present when complete');
  click('.bulk-more-menu [aria-label="Deselect All"]');assert(bulkKeys.size===0&&document.querySelector('.select-all'),'Deselect All failed to restore filter toolbar');
  document.body.dispatchEvent(new KeyboardEvent('keydown',{key:'a',code:'KeyA',metaKey:true,bubbles:true,cancelable:true}));assert(bulkKeys.size===rows.length,'Cmd+A did not select all loaded');
  document.body.dispatchEvent(new KeyboardEvent('keydown',{key:'a',code:'KeyA',metaKey:true,bubbles:true,cancelable:true}));assert(bulkKeys.size===rows.length,'Cmd+A must remain select, not toggle');
  document.body.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',code:'Escape',bubbles:true,cancelable:true}));assert(bulkKeys.size===0,'Escape failed after Cmd+A');
  stage='delete opens next';await openMessage(rows[0]);const nextUid=rows[1].uid,removed=rows[0];await mutate(removed,'trash');assert(selected?.uid===nextUid&&rows.length===7,'Delete did not open next visible message');removed.folder='INBOX';await load();
  stage='Trash context and inverse undo notices';
  removed.folder='Trash';pickFolder('Trash','trash');await load();
  showMessageMenu(id(removed),300,200);
  assert(document.querySelector('.message-context-menu [aria-label="Restore to Original Folder"]'),'Trash restore missing');
  assert(document.querySelector('.message-context-menu [aria-label="Delete Permanently"]'),'Permanent delete missing');
  assert(!document.querySelector('.message-context-menu [aria-label="Move to Trash"]'),'Trash still offers Move to Trash');
  closeMessageMenu();removed.folder='INBOX';pickFolder('INBOX','inbox');await load();
  showUndoNotice('send','Sending message',10,()=>{});showUndoNotice('delete','Message moved to Trash',10,()=>{});
  const oldTheme=document.documentElement.dataset.theme;
  for(const [mode,color] of [['light','rgb(41, 41, 43)'],['dark','rgb(238, 238, 239)']]){
   document.documentElement.dataset.theme=mode;
   const notices=[...document.querySelectorAll('.undo-notice')];
   assert(notices.length===2&&notices.every(n=>getComputedStyle(n).backgroundColor===color&&getComputedStyle(n.querySelector('.undo-time-track')).height==='3px'),'Undo notices do not share inverse colors and time bar');
  }
  document.documentElement.dataset.theme=oldTheme;clearUndoNotice('send');clearUndoNotice('delete');
  stage='conversation grouping and reading';
  const originalRows=rows,originalStats=folderStats,originalTotal=total;
  try{
   const first={...rows[0],messageId:'<reply@example.invalid>',references:'<root@example.invalid>',inReplyTo:'<root@example.invalid>',unread:true,subject:'RE: سلام',to:['one@example.invalid','two@example.invalid','three@example.invalid'],cc:['copy@example.invalid'],body:'Latest reply\n> Earlier text',mimeVersion:1,headerVersion:2};
   const second={...rows[1],messageId:'<root@example.invalid>',references:'',inReplyTo:'',unread:false,subject:'سلام',body:'Original text',mimeVersion:1,headerVersion:2};
   const unrelated={...rows[2],messageId:'<unrelated@example.invalid>',references:'',inReplyTo:'',subject:'سلام'};
   const forwardA={...second,messageId:'<forward-a@example.invalid>',references:'<shared@example.invalid>',inReplyTo:'<shared@example.invalid>',subject:'FW: سلام'};
   const forwardB={...unrelated,messageId:'<forward-b@example.invalid>',references:'<shared@example.invalid>',inReplyTo:'<shared@example.invalid>',subject:'FW: سلام'};
   const replyA={...first,messageId:'<reply-a@example.invalid>',references:'<shared@example.invalid> <forward-a@example.invalid>',inReplyTo:'<forward-a@example.invalid>'};
   const replyB={...first,uid:4294967294,messageId:'<reply-b@example.invalid>',references:'<shared@example.invalid> <forward-b@example.invalid>',inReplyTo:'<forward-b@example.invalid>'};
   rows=[replyB,replyA,forwardB,forwardA];total=rows.length;await setPref({group_conversations:true});list();
   assert(document.querySelectorAll('.thread-toggle').length===2&&document.querySelectorAll('.message').length===2&&[...document.querySelectorAll('.thread-count')].every(b=>b.textContent==='2'),'Independent forwarded conversations must have separate two-message threads');
   click('.thread-toggle');assert(document.querySelectorAll('.message').length===3,'Expanding one forwarded conversation expanded another');
   expandedThreads.clear();rows=[first,unrelated,second];total=rows.length;list();
   assert(document.querySelectorAll('.thread-toggle').length===1,'Related messages were not grouped, or unrelated mail joined');
   assert(document.querySelectorAll('.message').length===2,'Conversation should initially be collapsed');
   const threadRow=()=>[...document.querySelectorAll('.message')].find(m=>m.dataset.key===id(second));
   const replyRow=()=>[...document.querySelectorAll('.message')].find(m=>m.dataset.key===id(first));
   assert(threadRow()?.classList.contains('unread')&&threadRow().querySelector('.dot')&&second.unread===false,'Collapsed thread must show hidden unread reply without changing the root flag');
   first.unread=false;list();assert(!threadRow().classList.contains('unread')&&!threadRow().querySelector('.dot'),'Collapsed thread did not refresh when last unread reply became read');
   first.unread=true;list();assert(threadRow().classList.contains('unread')&&threadRow().querySelector('.dot'),'Collapsed thread did not refresh when reply became unread');
   assert(document.querySelector('.message-row > .thread-toggle + .message'),'Conversation control must remain a sibling button');
   for(const avatars of [false,true])for(const preview of [false,true]){await setPref({show_sender_avatars:avatars,show_message_preview:preview});const toggle=document.querySelector('.thread-toggle'),row=toggle.parentElement,subject=row.querySelector('.subject'),sender=row.querySelector('.sender');const t=toggle.getBoundingClientRect(),sub=subject.getBoundingClientRect(),name=sender.getBoundingClientRect();assert(t.right<=sub.left+1&&Math.abs((t.top+t.bottom-sub.top-sub.bottom)/2)<3&&t.top>name.top,'Conversation arrow must align before the subject');}
   await setPref({show_sender_avatars:false,show_message_preview:false});
   click('.thread-toggle');assert(document.querySelectorAll('.message').length===3,'Conversation expansion failed');assert(!threadRow().classList.contains('unread')&&!threadRow().querySelector('.dot')&&replyRow().classList.contains('unread')&&replyRow().querySelector('.dot'),'Expanded rows must show individual unread flags');assert(document.querySelector('.thread-child')?.dataset.key===id(first),'Reply not nested below actual parent');const branch=document.querySelector('.thread-child .thread-guide.incoming');assert(branch&&!branch.classList.contains('continues')&&branch.getAttribute('aria-hidden')==='true','Final reply guide must terminate and remain decorative');assert(getComputedStyle(branch,'::after').borderTopStyle==='solid'&&getComputedStyle(branch,'::before').borderInlineStartStyle==='dashed'&&getComputedStyle(branch).pointerEvents==='none','Reply junction must have a dashed guide and remain non-interactive');assert(!document.querySelector('.thread-arm'),'Horizontal thread arms remain');assert(document.querySelector('.thread-toggle').parentElement.querySelector('.thread-guide.outgoing'),'Expanded parent guide missing');
   click('.thread-toggle');assert(document.querySelectorAll('.message').length===2,'Conversation collapse failed');
   click('.select-all');assert(bulkKeys.size===3&&document.querySelector('.bulk-count').textContent==='3 Selected · 1 hidden','Collapsed conversation selection omitted loaded replies or hidden count');
   click('.thread-toggle');assert(bulkKeys.size===3&&document.querySelectorAll('.message.selected').length===3,'Expanding changed selection');
   click('.thread-toggle');assert(bulkKeys.size===3&&document.querySelectorAll('.message').length===2,'Collapsing changed selection');
   click('.bulk-more-trigger');click('.bulk-more-menu [aria-label="Deselect All"]');assert(bulkKeys.size===0&&document.querySelectorAll('.message').length===2,'Conversation deselection did not restore collapsed state');
   first.unread=false;list();await openMessage(first);assert(document.querySelector('.reader-body'),'Selecting a reply must open one message');const recipientDetails=document.querySelector('.reader-recipients .recipient-details');assert(recipientDetails&&!recipientDetails.open&&document.querySelector('.reader-recipients').textContent.includes('copy@example.invalid'),'Recipient details missing');recipientDetails.open=true;assert(recipientDetails.textContent.includes('three@example.invalid'),'Expanded recipient missing');click('.reader-tools button[aria-label="Open in Conversation"]');await wait(50);assert(document.querySelectorAll('.conversation-card').length===2,'Conversation included unrelated mail or lost a reply');
   assert(document.querySelector('.quoted-content')&&!document.querySelector('.quoted-content').open,'Quoted text was not folded');
   const closed=document.querySelector('.conversation-card-heading[aria-expanded="false"]');assert(closed,'Earlier reply should initially be collapsed');closed.click();assert(document.querySelectorAll('.conversation-card-heading[aria-expanded="true"]').length===2,'Earlier reply did not expand');
   assert(document.querySelector('.reader-tools [aria-label="Close Conversation"] path')?.getAttribute('d')===paths.conversation,'Conversation icon incorrect');
   click('.reader-tools button[aria-label="Close Conversation"]');assert(document.querySelector('.reader-body'),'Single message view was not restored');
   assert(document.querySelector('.reader-tools [aria-label="Open in Conversation"] path')?.getAttribute('d')===paths.conversation,'Open conversation icon incorrect');
   const readButton=document.querySelector('.reader-tools [aria-label="Mark as Read"],.reader-tools [aria-label="Mark as Unread"]');assert(readButton?.querySelector('path')?.getAttribute('d')===paths[readActionIcon(selected.unread)],'Reader read action icon incorrect');
   settings('Appearance');const viewSelect=document.querySelector('[aria-label="Message List View"]');assert(viewSelect?.value==='conversation','Message list view selector missing');viewSelect.value='normal';viewSelect.dispatchEvent(new Event('change'));for(let i=0;i<30&&(await window.mailAPI.state()).prefs.group_conversations;i++)await wait(100);assert(!document.querySelector('.thread-toggle'),'Thread preference did not disable grouping');document.querySelector('#modal').close();
   assert((await window.mailAPI.state()).prefs.group_conversations===false,'Thread preference did not persist');await setPref({group_conversations:false});
  }finally{rows=originalRows;folderStats=originalStats;total=originalTotal;conversation=null;selected=null;expandedThreads.clear();render();}
  stage='diagnostics';settings('Diagnostics');
  assert(!document.querySelector('.diagnostic-log'),'Log viewer should not be embedded in Settings');
  assert(!document.querySelector('.settings-tab[aria-label="Optional Assistance"]'),'Optional Assistance still visible');
  const logging=document.querySelector('[aria-label="Enable Debug Logging"]');if(!logging.checked)logging.click();for(let i=0;i<100&&logging.disabled;i++)await wait(50);assert(logging.checked&&!logging.disabled,'Logging could not be enabled');
  click('[aria-label="View Logs"]');const logDialog=document.querySelector('#application-logs');assert(logDialog.open&&document.querySelector('#modal').open,'Separate log viewer did not open');
  const logSearch=logDialog.querySelector('[aria-label="Search Logs"]');logSearch.value='editor_error';logSearch.dispatchEvent(new Event('input'));
  await window.mailAPI.diagnostics('clear');await window.mailAPI.diagnostics('record','editor_error');for(let i=0;i<120&&!logDialog.querySelector('.diagnostic-entries')?.textContent.includes('editor_error');i++)await wait(50);assert(logDialog.querySelector('.diagnostic-entries')?.textContent.includes('editor_error')&&logSearch.value==='editor_error','Live logs did not refresh or search was lost');
  const filterComponent=logDialog.querySelector('[aria-label="Filter Logs by Component"]');filterComponent.value='SMTP';filterComponent.dispatchEvent(new Event('change'));assert(logDialog.querySelector('.diagnostic-empty')?.textContent==='No Matching Logs','Component filter failed');filterComponent.value='UI';filterComponent.dispatchEvent(new Event('change'));
  logDialog.querySelector('[aria-label="Pause"]').click();const snapshot=logDialog.querySelector('.diagnostic-entries').textContent;await window.mailAPI.diagnostics('record','editor_error');await wait(2300);assert(logDialog.querySelector('.diagnostic-entries').textContent===snapshot,'Paused viewer updated');logDialog.querySelector('[aria-label="Resume"]').click();for(let i=0;i<100&&logDialog.querySelector('.diagnostic-entries')?.textContent===snapshot;i++)await wait(50);assert(logDialog.querySelector('.diagnostic-entries').textContent!==snapshot,'Resume did not refresh');
  const logs=await window.mailAPI.diagnostics('read');assert(logs.includes('editor_error')&&!logs.includes('example.invalid'),'Diagnostics missing or contains private data');assert((await window.mailAPI.diagnostics('stats')).bytes>0,'Log storage unavailable');
  logDialog.querySelector('[aria-label="Close"]').click();await wait(100);assert(!document.querySelector('#application-logs')&&document.querySelector('#modal').open,'Closing log viewer closed Settings');
  logging.click();for(let i=0;i<100&&logging.disabled;i++)await wait(50);assert(!logging.checked,'Logging could not be disabled');await window.mailAPI.diagnostics('clear');await window.mailAPI.diagnostics('record','editor_error');assert((await window.mailAPI.diagnostics('read')).includes('ERROR editor_error'),'Essential logs lost with debug disabled');await window.mailAPI.diagnostics('clear');document.querySelector('#modal').close();
  click('.message');assert(document.querySelector('.reader-body h2'),'Reading Pane failed');assert(!document.querySelector('.reader-tools button[aria-label="Hide Reading Pane"]'),'Redundant reader toggle remains');
  // RTL fixtures run only during smoke tests, never in production mailboxes.
  const rtlText='سلام دنیا\nEnglish 123\nשלום עולם\nمرحبا بالعالم';
  selected={...selected,subject:'سلام دنیا',from:'علی رضایی',body:rtlText};list();reader();
  const rtlBody=document.querySelector('.reader-body .bodytext');
  assert(rtlBody.textContent===rtlText&&getComputedStyle(rtlBody).unicodeBidi==='plaintext','RTL reading lost text or paragraph direction');
  assert(getComputedStyle(document.querySelector('.message-title')).direction==='rtl','RTL subject failed');
  assert(getComputedStyle(document.querySelector('main')).direction==='ltr','RTL mail changed navigation');
  stage='open editor after previous dialog closes';
  click('.reader-tools button[aria-label="Reply"]');
  const editor=document.querySelector('.rich-editor'),engine=editor.mailaneEditor;
  assert(engine&&!engine.isDestroyed,'Tiptap editor not mounted');
  // Deliberately deliver a stale close event from a previous dialog. The new
  // composer must stay alive even after WebKit processes queued close events.
  document.querySelector('#modal').dispatchEvent(new Event('close'));
  await wait(100);
  assert(document.querySelector('#modal').open&&!engine.isDestroyed&&!!engine.schema,'Stale close event destroyed active editor');
  stage='mixed-direction editor and font';
  engine.commands.setContent(rtlText.split('\n').map(t=>`<p dir="auto">${t}</p>`).join(''));
  const plain=()=>engine.getText({blockSeparator:'\n'});
  const direction=[...editor.querySelectorAll('p')].map(p=>getComputedStyle(p).direction);
  assert(direction.join(',')==='rtl,ltr,rtl,rtl','Mixed paragraph direction failed: '+direction);
  const fonts=await document.fonts.load('14px Vazirmatn','سلام');assert(fonts.length>0&&fonts.every(f=>f.status==='loaded'),'Persian font failed to load');
  assert(plain()===rtlText,'Editor changed Unicode text');
  stage='indentation and alignment';
  // Execute commands through the visible toolbar, not browser editing APIs.
  engine.commands.setTextSelection(1);
  click('.format-bar button[aria-label="Indent"]');assert(editor.querySelector('p').style.marginInlineStart==='24px','Paragraph indent failed');
  assert(plain()===rtlText,'Indent inserted or removed text');
  click('.format-bar button[aria-label="Outdent"]');assert(!editor.querySelector('p').style.marginInlineStart,'Outdent failed');
  click('.format-bar button[aria-label="Center"]');assert(editor.querySelector('p').style.textAlign==='center','Alignment failed');
  click('.format-bar button[aria-label="Automatic Alignment"]');assert(!editor.querySelector('p').style.textAlign,'Automatic alignment reset failed');
  stage='continuous composer border';
  const frame=editor.closest('.rich-wrap'),host=editor.closest('.editor-host');assert(getComputedStyle(frame).overflow==='hidden'&&getComputedStyle(host).borderBottomLeftRadius!=='0px'&&getComputedStyle(host).borderBottomRightRadius!=='0px','Composer editor is not clipped to the rounded frame');
  stage='anchored formatting menus and palettes';
  for(const label of ['Paragraph Style','Font Family','Font Size','Text Color','Highlight']){const trigger=formatControl(label);assert(trigger,'Missing '+label);trigger.click();const p=document.querySelector('.editor-popover');const a=trigger.getBoundingClientRect(),b=p.getBoundingClientRect();assert(!p.hidden&&Math.abs(b.top-a.bottom)<=1,'Popover has a gap: '+label);assert(p.scrollWidth<=p.clientWidth+1,'Popover horizontal overflow: '+label);if(label==='Text Color'||label==='Highlight')assert([...p.querySelectorAll('.palette-choice')].every(c=>!c.textContent),'Hex text visible in palette');trigger.click();}
  stage='stable composer dropdown widths';assertStableDropdowns();
  stage='current formatting values';
  engine.commands.setTextSelection(1);engine.commands.setHeading({level:2});assert(document.querySelector('[aria-label="Paragraph Style"] span').textContent==='Heading 2','Paragraph label is stale');engine.commands.setParagraph();
  engine.commands.setTextSelection({from:1,to:5});engine.commands.setFontSize('18px');engine.commands.setFontFamily('Georgia, serif');assert(document.querySelector('[aria-label="Font Size"] span').textContent==='18'&&document.querySelector('[aria-label="Font Family"] span').textContent==='Georgia','Font labels are stale');engine.commands.unsetFontSize();engine.commands.unsetFontFamily();
  stage='bold selection';
  engine.commands.setTextSelection({from:1,to:5});click('.format-bar button[aria-label="Bold"]');assert(editor.querySelector('strong'),'Bold selection lost');
  click('.format-bar button[aria-label="Bold"]');
  engine.commands.setTextSelection(engine.state.doc.content.size-1);
  const checkPopover=()=>{const p=document.querySelector('.editor-popover'),anchor=document.querySelector('.format-bar button[aria-expanded=true]:not([aria-label="More Formatting"]),.format-overflow button[aria-expanded=true]').getBoundingClientRect(),r=p.getBoundingClientRect(),body=document.querySelector('#modal').getBoundingClientRect();assert(p.parentElement.id==='modal'&&p.classList.contains('app-popover')&&Math.abs(r.top-anchor.bottom)<=1&&r.bottom<=body.bottom+2&&r.height>20,'Popover detached from button or leaves modal');};
  stage='link popover escape';click('.format-bar button[aria-label="Insert Link"]');assert(!document.querySelector('.editor-popover').hidden&&getComputedStyle(document.querySelector('.editor-popover')).position==='absolute','Link popover not anchored');checkPopover();document.querySelector('[aria-label="Link URL"]').dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true,cancelable:true}));assert(document.querySelector('.editor-popover').hidden&&document.querySelector('#modal').open,'Escape closed composer or failed to dismiss popover');
  stage='link insertion';
  click('.format-bar button[aria-label="Insert Link"]');const link=document.querySelector('[aria-label="Link URL"]');link.value='https://example.invalid';document.querySelector('[aria-label="Link Text"]').value='Example';click('.editor-popover button[aria-label="Apply Link"]');
  assert(editor.querySelector('a[href="https://example.invalid"]')?.textContent==='Example','Link insertion failed');
  stage='emoji insertion';
  click('.format-bar button[aria-label="Insert Emoji"]');checkPopover();assert(document.querySelectorAll('.emoji-category').length===7,'Emoji Categories Missing');assert(getComputedStyle(document.querySelector('.emoji-grid')).gridTemplateColumns.split(' ').length===7,'Emoji Grid Misaligned');const emojiSearch=document.querySelector('[aria-label="Search Emoji"]');emojiSearch.value='thumbs up';emojiSearch.dispatchEvent(new Event('input'));click('.emoji-grid button[aria-label="thumbs up approval"]');assert(plain().includes('👍'),'Emoji insertion failed');
  stage='font popover';click('.format-bar button[aria-label="Font Size"]');checkPopover();assert(document.querySelector('.popover-choice[aria-pressed=true]'),'Font size selection missing');document.querySelector('.popover-choice').dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true,cancelable:true}));assert(document.querySelector('.editor-popover').hidden,'Font popover escape failed');
  stage='image picker cancellation';
  click('.format-bar button[aria-label="Insert Picture"]');document.querySelector('#modal').dispatchEvent(new Event('cancel',{cancelable:true}));await wait(600);
  assert(document.querySelector('#modal').open&&plain().includes('👍'),'Cancelling image picker closed or changed composer');
  engine.commands.setContent(rtlText.split('\n').map(t=>`<p dir="auto">${t}</p>`).join(''));
  engine.commands.setTextSelection(1);click('.format-bar button[aria-label="Indent"]');click('.format-bar button[aria-label="Align Right"]');
  assert(plain()===rtlText,'Formatting changed message text');
  stage='HTML sanitization and export';
  const safe=safeTree('<p style="margin-inline-start:24px;text-align:center;background-color:rgb(245,240,100);font-size:18px" onclick="alert(1)">سلام Debian</p><p>English 123</p><img src="https://example.invalid/tracker"><script>alert(1)</script>',{outgoing:true,image:(src,alt)=>rasterData.test(src)?imageNode(src,alt):null});
  assert(!safe.querySelector('img,script,[onclick]')&&safe.firstChild.style.marginInlineStart==='24px'&&safe.firstChild.style.textAlign==='center'&&safe.firstChild.style.backgroundColor&&safe.firstChild.style.fontSize==='18px','HTML sanitizer lost formatting or allowed active content');
  const exported=outgoingContent(safe.innerHTML,'',[]),template=document.createElement('template');template.innerHTML=exported.html;const exportedParagraphs=template.content.querySelectorAll('p');
  assert(exportedParagraphs[0].dir==='rtl'&&exportedParagraphs[1].dir==='ltr'&&exportedParagraphs[0].style.marginRight==='24px'&&exportedParagraphs[0].style.textAlign==='center'&&exported.body==='سلام Debian\nEnglish 123\n','Outgoing HTML/plain-text direction or formatting lost');
  assert(!document.querySelector('#writing-direction'),'Direction selector remains');
  assert(!document.querySelector('.modal-head button'),'Redundant close button');
  assert(document.querySelector('input[name="bcc"]').parentElement.hidden,'Bcc visible by default');
  click('.recipient-controls button[aria-label="Bcc"]');assert(!document.querySelector('input[name="bcc"]').parentElement.hidden,'Bcc toggle failed');
  assert(document.querySelector('.format-bar'),'Formatting toolbar missing');
  assert(document.querySelector('input[type=file][multiple]'),'Attachment picker missing');
  assert(plain()===rtlText,'Editor lost Unicode text');
  assert(document.querySelector('.signature-content').textContent==='Work signature','Signature missing');
  const bcc=document.querySelector('input[name=bcc]');bcc.value='blind@example.invalid';click('.recipient-controls button[aria-label="Bcc"]');assert(!bcc.parentElement.hidden,'Bcc recipients silently hidden');
  const sender=document.querySelector('.compose-form select');sender.value='other';sender.dispatchEvent(new Event('change'));assert(document.querySelector('.signature-preview').hidden,'Previous account signature remained');
  assert(plain()===rtlText,'Changing account changed message');
  stage='draft save and reopen';
  // Draft save, re-open and discard are exercised against the native SQLite store.
  click('.draft-footer button[aria-label="Save and Close"]');
  for(let i=0;i<60&&document.querySelector('#modal').open;i++)await wait(100);
  assert(!document.querySelector('#modal').open,'Save and Close did not close');
  const drafts=await window.mailAPI.draftList('other');assert(drafts.length===1,'Draft was not stored for selected account');
  const savedDraft=await window.mailAPI.draftGet('other',drafts[0].draftId);assert(savedDraft.bcc==='blind@example.invalid'&&savedDraft.html.includes('سلام'),'Draft lost private recipients or RTL text');
  compose(savedDraft.original,savedDraft.mode,savedDraft);assert(document.querySelector('input[name=bcc]').value==='blind@example.invalid','Bcc was not restored');
  const restored=document.querySelector('.rich-editor');assert(restored.mailaneEditor.getText({blockSeparator:'\n'})===rtlText,'Draft did not restore editor');assert(restored.querySelector('p').style.marginInlineStart==='24px'&&restored.querySelector('p').style.textAlign==='right','Draft lost indentation or alignment');
  stage='draft discard';
  // Discard confirmation is bypassed only inside this isolated smoke fixture.
  const oldConfirm=window.confirm;window.confirm=()=>true;click('.draft-footer button[aria-label="Discard"]');window.confirm=oldConfirm;
  for(let i=0;i<60&&document.querySelector('#modal').open;i++)await wait(100);
  assert(!document.querySelector('#modal').open&&(await window.mailAPI.draftList('other')).length===0,'Discard did not remove draft');
  stage='safe HTML report and usability controls';
  const originalReaderMessage=selected;
  const reportHTML='<table width="100%" cellpadding="2" cellspacing="0" style="border-collapse:collapse"><tr><td bgcolor="#00aa55" colspan="2" style="padding:3px;line-height:1.2;border:1px solid #aaa">Report</td></tr><tr><td width="40%">Start time</td><td>10:00 AM</td></tr></table><div style="position:fixed;background-image:url(https://example.invalid/track);width:999999px" onclick="throw 1">Safe</div>';
  selected={...selected,from:'notice@example.invalid',address:'notice@example.invalid',html:reportHTML};reader();
  const report=document.querySelector('.mail-html-content table'),reportCell=report?.querySelector('td');
  assert(report?.getAttribute('width')==='100%'&&report.getAttribute('cellpadding')==='2'&&report.getAttribute('cellspacing')==='0','Safe HTML table dimensions lost');
  assert(reportCell?.getAttribute('bgcolor')==='#00aa55'&&reportCell.style.paddingTop==='3px'&&reportCell.style.borderTopStyle==='solid','Safe table formatting lost');
  assert(Math.abs(report.getBoundingClientRect().width-document.querySelector('.mail-html-content').getBoundingClientRect().width)<3,'Percentage table width was not preserved');
  const unsafeBox=document.querySelector('.mail-html-content > div');assert(unsafeBox&&!unsafeBox.style.position&&!unsafeBox.style.backgroundImage&&!unsafeBox.style.width&&!unsafeBox.hasAttribute('onclick'),'Unsafe HTML style survived');
  assert(document.querySelector('.reader-person .meta')?.textContent==='notice@example.invalid','Original sender presentation not restored');
  assert(!document.querySelector('.reader-body .reply-buttons'),'Duplicate reader actions');
  assert(await setPref({notification_tone:'marimba'}),'Unable to save usability preferences');
  assert(document.querySelector('.reader-tools [aria-label="Reply"]').classList.contains('icon-only'),'Icon toolbar not restored');
  assert((await api.state()).prefs.notification_tone==='marimba','Notification tone not persisted');
  assert(await setPref({notification_tone:'default'}),'Unable to restore preferences');
  selected=originalReaderMessage;reader();
  const contextRow=document.querySelector('#messages .message');contextRow.dispatchEvent(new MouseEvent('contextmenu',{bubbles:true,clientX:120,clientY:120}));
  assert(document.querySelector('.message-context-menu [aria-label="Copy Sender Address"]'),'Message context menu missing');
  document.activeElement.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}));assert(!document.querySelector('.message-context-menu'),'Context menu did not dismiss');
  assert(!document.querySelector('.quick-filter,.reader-direction,.select-all.icon-only'),'Removed controls still visible');
  assert(document.querySelector('.select-all')?.textContent==='Select All Loaded','Original selection control not restored');
  $('messages').focus({preventScroll:true});assert(document.activeElement===$('messages')&&getComputedStyle($('messages')).outlineStyle==='none','Message list focus outline remains');
  stage='notification settings and preview controls';
  settings('Notifications');assert(document.querySelector('.notification-sound-controls select')&&document.querySelector('.notification-play'),'Notification preview controls missing');
  const soundPlay=document.querySelector('.notification-play');assert(soundPlay.querySelector('path')?.getAttribute('d')==='M8 5l12 7-12 7z','Sound preview icon invalid');soundPlay.click();assert(soundPlay.disabled,'Sound preview did not start');for(let i=0;i<50&&soundPlay.disabled;i++)await wait(50);assert(!soundPlay.disabled,'Sound preview did not finish');
  const toneSelect=document.querySelector('.notification-sound-controls select');assert(toneSelect.value==='default'&&toneSelect.options.length===7,'Sound options/default incorrect');
  for(const option of toneSelect.options){
   stage='notification resource preview: '+option.value;
   assert(await api.previewSound(option.value),'Allowed sound preview request failed: '+option.value);
  }
  stage='notification preview rejects invalid sound IDs';
  let rejectedSound=false;try{await api.previewSound('../../invalid');}catch{rejectedSound=true;}assert(rejectedSound,'Invalid sound preview accepted');$('modal').close();
  stage='Todo counter';
  const tag=rows.find(m=>!m.star),beforeTodo=window.demoMessages.filter(m=>m.star).length;
  await mutate(tag,'star');assert(Number(document.querySelector('#sidebar [data-todo-counter] .folder-count')?.textContent)===beforeTodo+1,'Todo count did not increase');
  await mutate(tag,'unstar');assert(Number(document.querySelector('#sidebar [data-todo-counter] .folder-count')?.textContent||0)===beforeTodo,'Todo count did not decrease');
  stage='image privacy and preferences';
  selected={...selected,html:'<p>Safe</p><img src="https://images.example.invalid/blocked.png" onerror="throw new Error(1)"><script>throw new Error(2)</script>'};reader();
  assert(!document.querySelector('.rich-mail img')&&!document.querySelector('.rich-mail script'),'Remote or active HTML was inserted before consent');
  assert(!document.querySelector('button[aria-label="Show Images"]'),'External images must not have a permission bypass');
  selected={...selected,html:selected.html+'<img alt="Embedded" src="data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7">'};reader();
  click('.rich-mail button[aria-label="Show Images"]');assert(document.querySelectorAll('.rich-mail img').length===1&&document.querySelector('.rich-mail img').src.startsWith('data:image/'),'Only embedded images may load after consent');
  assert(document.querySelector('.rich-mail .blocked-image').textContent.includes('external image blocked'),'External image was not blocked after consent');
  click('.rich-mail button[aria-label="Hide Images"]');assert(!document.querySelector('.rich-mail img'),'Embedded image permission was not revoked');
  stage='message preview and density preferences';
  // Density controls spacing; the independent preview preference controls content.
  for(const [density,compact,spacious] of [['compact',true,false],['comfortable',false,false],['spacious',false,true]]){
   for(const show of [false,true]){
    assert(await setPref({compact,spacious,show_message_preview:show}),'Unable to save '+density+' preview preference');
    assert(document.body.classList.contains('compact')===compact&&document.body.classList.contains('spacious')===spacious,'Wrong density class: '+density);
    const message=document.querySelector('#messages .message');assert(message,'Message fixture missing: '+density);
    const preview=message.querySelector('.preview');
    if(show){assert(preview,'Enabled preview missing: '+density);assert(getComputedStyle(preview).display!=='none'&&preview.getBoundingClientRect().height>0,'Enabled preview hidden: '+density);}
    else assert(!preview,'Disabled preview rendered: '+density);
    const savedPrefs=(await api.state()).prefs;
    assert(savedPrefs.compact===compact&&savedPrefs.spacious===spacious&&savedPrefs.show_message_preview===show,'Preview or density preference not persisted: '+density);
   }
  }
  assert(await setPref({compact:true,spacious:false,show_message_preview:false}),'Unable to restore default appearance');
  const handle=document.querySelector('.resize-handle[data-target=workspace]');handle.dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowRight'}));assert(prefs.list_width>0,'Pane resizing failed');
  click('#heading-actions button[aria-label="Hide Reading Pane"]');assert(document.querySelector('#reader').hidden,'Pane failed to hide');
  let saved=false;for(let i=0;i<40;i++){const p=(await window.mailAPI.state()).prefs;if(p.pane===false&&p.sidebar===true){saved=true;break;}await wait(100);}assert(saved,'Preferences were not saved');
  assert(document.querySelector('#rail img.logo')===logo&&logo.naturalWidth>0,'Logo changed');
  stage='vault rail and modal shortcut';
  const lockIcon=document.querySelector('#rail .rail-lock'),settingsIcon=document.querySelector('#rail .rail-settings');
  assert(lockIcon&&settingsIcon&&lockIcon.getBoundingClientRect().height>0,'Rail lock icon missing or hidden');
  assert(lockIcon.querySelector('svg.icon-lock path')?.getAttribute('d')===gateLock.querySelector('path').getAttribute('d'),'Rail and gate lock icons differ');
  assert(lockIcon.nextElementSibling?.classList.contains('rail-lock-divider')&&lockIcon.nextElementSibling.nextElementSibling===settingsIcon,'Lock icon must sit directly above Settings');
  assert(lockIcon.getBoundingClientRect().bottom<settingsIcon.getBoundingClientRect().top&&lockIcon.title.includes('⌘ ⇧ L'),'Rail lock position or tooltip incorrect');
  settings('Credential Vault');const policy=document.querySelector('#modal select[aria-label="Automatic Lock"]');
  assert(policy,'Automatic Lock dropdown missing');
  assert([...policy.options].map(option=>option.value).join(',')==='1,5,15,30,60,240,screen,restart','Unexpected automatic lock options');
  assert(policy.value==='restart','New profile does not default to On App Restart');
  assert(!document.querySelector('#modal [aria-label="Lock After"],#modal [aria-label="Lock When Mac Is Locked"]'),'Separate lock controls still present');
  for(const value of ['1','15','screen','restart']){
   policy.value=value;policy.dispatchEvent(new Event('change'));await preferenceTail;await wait(100);
   const saved=(await api.state()).prefs;assert(saved.vault_timeout===(Number(value)||0)&&saved.vault_screen_lock===(value==='screen'),'Incorrect saved automatic lock policy: '+value);
  }
  settings('Credential Vault');const reopenedPolicy=document.querySelector('#modal select[aria-label="Automatic Lock"]');
  assert(reopenedPolicy.value==='restart','Reopened settings lost restart-only policy');
  await setPref({theme:'dark'});assert(readGateTheme()==='dark','Saved dark appearance not cached for the unlock screen');
  settings('Keyboard Shortcuts');const lockRow=[...document.querySelectorAll('.shortcut-row')].find(row=>row.firstElementChild?.textContent==='Lock Vault');assert(lockRow?.querySelector('.shortcut-key'),'Lock Vault not in ordinary shortcut editor');
  lockRow.querySelector('.shortcut-key').click();const lockRecord=document.querySelector('.shortcut-record');lockRecord.dispatchEvent(new KeyboardEvent('keydown',{key:'B',code:'KeyB',metaKey:true,shiftKey:true,bubbles:true,cancelable:true}));await preferenceTail;
  assert((await api.state()).prefs.shortcuts.lockVault==='Meta+Shift+KeyB','Custom vault lock shortcut was not persisted');assert(document.querySelector('#rail .rail-lock').title.includes('⌘ ⇧ B'),'Vault lock tooltip did not update');
  settings('Credential Vault');click('#modal [aria-label="Change Master Password"]');
  const focused=document.querySelector('.settings-vault-dialog[open] input[type=password]');assert(focused,'Vault overlay input missing');
  focused.dispatchEvent(new KeyboardEvent('keydown',{key:'L',code:'KeyL',metaKey:true,shiftKey:true,bubbles:true,cancelable:true}));assert(vaultState.unlocked,'Old default unexpectedly locked the vault');
  focused.dispatchEvent(new KeyboardEvent('keydown',{key:'B',code:'KeyB',metaKey:true,shiftKey:true,bubbles:true,cancelable:true}));
  for(let i=0;i<60&&(!lockingView||lockRequest);i++)await wait(100);
  assert(lockingView&&!document.querySelector('dialog[open]')&&document.body.classList.contains('starting'),'Lock shortcut failed to close protected dialogs');
  assert(!(await api.vault('lockState')).unlocked,'Shortcut did not lock backend');
  blocked=false;try{await api.state();}catch{blocked=true;}assert(blocked,'Mailbox state available after shortcut lock');
  // Smoke mode suppresses WebView reload; simulate the clean reload boundary here.
  prefs.theme=readGateTheme();showMailboxGate();assert(document.documentElement.dataset.theme==='dark','Locked screen did not restore dark appearance');
  const lockedCard=document.querySelector('#vault-gate .vault-gate-card'),lockedNotices=[...lockedCard.querySelectorAll(':scope > .notice')];
  assert(lockedNotices.map(n=>n.textContent).join('|')==='Enter your master password to unlock Mailane.|Encrypted credentials. Keep your password safe.','Compact unlock text incorrect');
  for(const n of lockedNotices){const range=document.createRange();range.selectNodeContents(n);assert(range.getClientRects().length===1,'Unlock text wraps at normal width');}
  const lockedError=lockedCard.querySelector('.error');assert(getComputedStyle(lockedError).position==='absolute'&&lockedError.getBoundingClientRect().height<=1,'Empty error reserves unlock card space');
  lockedError.textContent='Test error';assert(getComputedStyle(lockedError).position!=='absolute'&&lockedError.getBoundingClientRect().height>1,'Unlock error is hidden');lockedError.textContent='';
  lockingView=false;document.body.classList.remove('vault-locking');vaultState=await api.vault('unlock',{password:smokePassword});await enterMailbox();
  assert(vaultState.unlocked,'Unable to reopen after shortcut lock');click('#rail .rail-lock');
  for(let i=0;i<60&&(!lockingView||lockRequest);i++)await wait(100);
  assert(lockingView&&!(await api.vault('lockState')).unlocked,'Rail lock did not lock backend');
  stage='automatic vault lock monitor';
  lockingView=false;document.body.classList.remove('vault-locking');vaultState=await api.vault('unlock',{password:smokePassword});await enterMailbox();
  settings('Credential Vault');assert(document.querySelector('#modal').open,'Settings not open for idle test');
  assert(await setPref({vault_timeout:1,vault_screen_lock:false}),'Could not save one-minute timeout');
  assert((await api.state()).prefs.vault_timeout===1,'One-minute timeout not persisted');
  // Simulate application inactivity only; use the actual 60-second monotonic session clock.
  const started=performance.now();await invoke('smoke_idle',{seconds:59});
  await wait(3000);assert(!lockingView&&vaultState.unlocked,'Fresh session locked before timeout');
  // Keep the idle sample below the threshold even after the session is old enough.
  while(performance.now()-started<61000&&!lockingView)await wait(100);
  assert(!lockingView&&vaultState.unlocked,'Monitor locked below the idle threshold');
  await invoke('smoke_idle',{seconds:60});
  // Do not call any backend command here: only the autonomous monitor can lock.
  for(let i=0;i<100&&!lockingView;i++)await wait(100);
  assert(lockingView&&!document.querySelector('dialog[open]'),'Automatic lock event did not close Settings');
  assert(!(await api.vault('lockState')).unlocked,'Automatic lock did not close the backend');
  blocked=false;try{await api.state();}catch{blocked=true;}assert(blocked,'Mailbox state available after automatic lock');
  for(const settingsOpen of [false,true]){
   stage=settingsOpen?'automatic lock minimized with Settings open':'automatic lock minimized main window';
   lockingView=false;document.body.classList.remove('vault-locking','vault-resume-check');vaultState=await api.vault('unlock',{password:smokePassword});await enterMailbox();
   await invoke('smoke_idle',{seconds:0});
   assert(await setPref({vault_timeout:1,vault_screen_lock:false}),'Could not save minimized test preferences');
   if(settingsOpen)settings('Credential Vault');assert(document.querySelector('#modal').open===settingsOpen,'Unexpected minimized test dialog state');
   // Reconciliation is suppressed until the native command independently verifies that storage is locked.
   await invoke('smoke_minimized_lock');
   window.__mailaneMinimizedSmokeActive=true;
   try{await reconcileVaultLock();for(let i=0;i<60&&!lockingView;i++)await wait(100);}finally{window.__mailaneMinimizedSmokeActive=false;}
   assert(lockingView&&!document.querySelector('dialog[open]'),'Minimized lock did not clear the restored interface');
   assert(!(await api.vault('lockState')).unlocked,'Restored window unexpectedly has an unlocked vault');
   blocked=false;try{await api.state();}catch{blocked=true;}assert(blocked,'Mailbox state available after minimized automatic lock');
  }
  await invoke('smoke_finish',{error:null});
 }catch(e){await invoke('smoke_finish',{error:stage+': '+String(e.message||e)+(e.stack?'\n'+e.stack:'')});}
})();

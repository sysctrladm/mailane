'use strict';
const vaultLockShortcut='Meta+Shift+KeyL';
const shortcutDefs=[
 ['general','compose','Compose','Meta+KeyN'],['general','search','Search Mail','Meta+KeyK'],['general','refresh','Refresh Mail','Meta+KeyR'],['general','settings','Settings','Meta+Comma'],['general','lockVault','Lock Vault',vaultLockShortcut],
 ['message','reply','Reply','Meta+Shift+KeyR'],['message','replyAll','Reply All','Meta+Alt+KeyR'],['message','forward','Forward','Meta+Shift+KeyF'],['message','archive','Archive','Meta+KeyE'],['message','trash','Move to Trash','Backspace'],['message','selectAll','Select All Displayed Emails','Meta+KeyA'],['message','read','Mark as Read / Unread','Meta+Shift+KeyU'],['message','star','Add to / Remove from Todo','Meta+Shift+KeyT'],
 ['appearance','sidebar','Toggle Folder Sidebar','Meta+Shift+KeyS'],['appearance','pane','Toggle Reading Pane','Meta+Alt+KeyP'],
 ['composer','send','Send Message','Meta+Enter'],['composer','save','Save and Close','Meta+KeyS'],['composer','attach','Attach Files','Meta+Shift+KeyA'],['composer','link','Insert Link','Meta+KeyK'],['composer','bold','Bold','Meta+KeyB'],['composer','italic','Italic','Meta+KeyI'],['composer','underline','Underline','Meta+KeyU']];
const shortcutContext=d=>d[0]==='composer'?'composer':'mail';
const lockShortcutDef=shortcutDefs.find(d=>d[1]==='lockVault');
const hasCustomShortcut=(d,p)=>p.custom_shortcuts!==false&&Object.hasOwn(p.shortcuts||{},d[1]);
const rawShortcut=(d,p)=>hasCustomShortcut(d,p)?p.shortcuts[d[1]]:d[3];
function shortcutValue(d,p){
 const key=rawShortcut(d,p);
 // New defaults must not take over a user's pre-existing custom assignment.
 if(d[1]==='star'&&!hasCustomShortcut(d,p)&&p.custom_shortcuts!==false&&shortcutDefs.some(other=>other!==d&&(shortcutContext(other)===shortcutContext(d)||other===lockShortcutDef)&&hasCustomShortcut(other,p)&&rawShortcut(other,p)===key))return '';
 if(d===lockShortcutDef&&key&&shortcutDefs.some(other=>other!==d&&shortcutValue(other,p)===key))return '';
 return key;
}
function vaultLockMatch(e,p){const key=shortcutValue(lockShortcutDef,p);return !!key&&shortcutCode(e)===key;}
function shortcutCode(e){if(e.isComposing||e.key==='Process'||e.key==='Dead'||!e.code||/^(Meta|Control|Alt|Shift)(Left|Right)$/.test(e.code))return '';return [e.metaKey?'Meta':'',e.ctrlKey?'Ctrl':'',e.altKey?'Alt':'',e.shiftKey?'Shift':'',e.code].filter(Boolean).join('+');}
function shortcutValid(k,id){if(!k)return true;if(['Backspace','Delete'].includes(k))return !id||id==='trash';if(k==='Meta+KeyA')return !id||id==='selectAll';const p=k.split('+'),key=p.pop();if(!p.some(x=>x==='Meta'||x==='Ctrl')||!p.every(x=>['Meta','Ctrl','Alt','Shift'].includes(x)))return false;if(!/^(Key[A-Z]|Digit[0-9]|F(?:[1-9]|1[0-2])|Comma|Period|Slash|Backspace|Delete|Enter|Arrow(?:Up|Down|Left|Right))$/.test(key))return false;if(/^(?:Meta\+(?:Key[QWHMCVXZAF]|Tab|Space)|Meta\+Shift\+KeyZ|Ctrl\+Key[ACVXZ]|Meta\+Alt\+Escape)$/.test(k))return false;return true;}
function shortcutConflict(id,key,p){const d=shortcutDefs.find(x=>x[1]===id);return key&&d&&shortcutDefs.find(x=>x[1]!==id&&(x===lockShortcutDef||d===lockShortcutDef||shortcutContext(x)===shortcutContext(d))&&(shortcutValue(x,p)===key||(['Backspace','Delete'].includes(key)&&shortcutValue(x,p)==='Backspace')));}
function shortcutDisplay(key){if(!key)return 'None';return key.split('+').map(x=>({Meta:'⌘',Ctrl:'⌃',Alt:'⌥',Shift:'⇧',Enter:'↵',Backspace:'⌫',Delete:'⌦',Comma:',',Period:'.',Slash:'/',ArrowUp:'↑',ArrowDown:'↓',ArrowLeft:'←',ArrowRight:'→'}[x]||x.replace(/^(Key|Digit)/,''))).join(' ');}
function shortcutMatch(e,p,context){const code=shortcutCode(e);return code&&shortcutDefs.find(d=>d!==lockShortcutDef&&shortcutContext(d)===context&&(shortcutValue(d,p)===code||(d[1]==='trash'&&shortcutValue(d,p)==='Backspace'&&code==='Delete')));}
if(typeof module!=='undefined')module.exports={vaultLockShortcut,vaultLockMatch,shortcutDefs,shortcutValue,shortcutCode,shortcutValid,shortcutConflict,shortcutDisplay,shortcutMatch};

'use strict';
const vaultLockShortcut='Meta+Shift+KeyL';
const shortcutDefs=[
 ['general','compose','Compose','Meta+KeyN'],['general','search','Search Mail','Meta+KeyK'],['general','refresh','Refresh Mail','Meta+KeyR'],['general','settings','Settings','Meta+Comma'],
 ['message','reply','Reply','Meta+Shift+KeyR'],['message','replyAll','Reply All','Meta+Alt+KeyR'],['message','forward','Forward','Meta+Shift+KeyF'],['message','archive','Archive','Meta+KeyE'],['message','trash','Move to Trash','Backspace'],['message','selectAll','Select All Displayed Emails','Meta+KeyA'],['message','read','Mark as Read / Unread','Meta+Shift+KeyU'],['message','star','Add to / Remove from Todo','Meta+Shift+KeyT'],
 ['appearance','sidebar','Toggle Folder Sidebar','Meta+Shift+KeyS'],['appearance','pane','Toggle Reading Pane','Meta+Alt+KeyP'],
 ['composer','send','Send Message','Meta+Enter'],['composer','save','Save and Close','Meta+KeyS'],['composer','attach','Attach Files','Meta+Shift+KeyA'],['composer','link','Insert Link','Meta+KeyK'],['composer','bold','Bold','Meta+KeyB'],['composer','italic','Italic','Meta+KeyI'],['composer','underline','Underline','Meta+KeyU']];
const shortcutContext=d=>d[0]==='composer'?'composer':'mail';
function shortcutValue(d,p){
 const custom=p.custom_shortcuts!==false&&Object.hasOwn(p.shortcuts||{},d[1]);
 const key=custom?p.shortcuts[d[1]]:d[3];
 // The newly introduced Todo default must not steal an existing custom binding.
 if(d[1]==='star'&&(key===vaultLockShortcut||(!custom&&key===d[3]))){
  const occupied=p.custom_shortcuts!==false&&shortcutDefs.some(other=>other!==d&&shortcutContext(other)===shortcutContext(d)&&p.shortcuts?.[other[1]]===d[3]);
  return occupied?'':d[3];
 }
 if(key!==vaultLockShortcut)return key;
 return ''; // The security shortcut always wins, including over old custom bindings.
}
function vaultLockMatch(e){return shortcutCode(e)===vaultLockShortcut;}
function shortcutCode(e){if(e.isComposing||e.key==='Process'||e.key==='Dead'||!e.code||/^(Meta|Control|Alt|Shift)(Left|Right)$/.test(e.code))return '';return [e.metaKey?'Meta':'',e.ctrlKey?'Ctrl':'',e.altKey?'Alt':'',e.shiftKey?'Shift':'',e.code].filter(Boolean).join('+');}
function shortcutValid(k,id){if(!k)return true;if(k===vaultLockShortcut)return false;if(['Backspace','Delete'].includes(k))return !id||id==='trash';if(k==='Meta+KeyA')return !id||id==='selectAll';const p=k.split('+'),key=p.pop();if(!p.some(x=>x==='Meta'||x==='Ctrl')||!p.every(x=>['Meta','Ctrl','Alt','Shift'].includes(x)))return false;if(!/^(Key[A-Z]|Digit[0-9]|F(?:[1-9]|1[0-2])|Comma|Period|Slash|Backspace|Delete|Enter|Arrow(?:Up|Down|Left|Right))$/.test(key))return false;if(/^(?:Meta\+(?:Key[QWHMCVXZAF]|Tab|Space)|Meta\+Shift\+KeyZ|Ctrl\+Key[ACVXZ]|Meta\+Alt\+Escape)$/.test(k))return false;return true;}
function shortcutConflict(id,key,p){const d=shortcutDefs.find(x=>x[1]===id);return key&&d&&shortcutDefs.find(x=>x[1]!==id&&shortcutContext(x)===shortcutContext(d)&&(shortcutValue(x,p)===key||(['Backspace','Delete'].includes(key)&&shortcutValue(x,p)==='Backspace')));}
function shortcutDisplay(key){if(!key)return 'None';return key.split('+').map(x=>({Meta:'⌘',Ctrl:'⌃',Alt:'⌥',Shift:'⇧',Enter:'↵',Backspace:'⌫',Delete:'⌦',Comma:',',Period:'.',Slash:'/',ArrowUp:'↑',ArrowDown:'↓',ArrowLeft:'←',ArrowRight:'→'}[x]||x.replace(/^(Key|Digit)/,''))).join(' ');}
function shortcutMatch(e,p,context){const code=shortcutCode(e);return code&&shortcutDefs.find(d=>shortcutContext(d)===context&&(shortcutValue(d,p)===code||(d[1]==='trash'&&shortcutValue(d,p)==='Backspace'&&code==='Delete')));}
if(typeof module!=='undefined')module.exports={vaultLockShortcut,vaultLockMatch,shortcutDefs,shortcutValue,shortcutCode,shortcutValid,shortcutConflict,shortcutDisplay,shortcutMatch};

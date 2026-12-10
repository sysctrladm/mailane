'use strict';
function shortcutSettings(c){
 const instruction='Click a shortcut, then press a new key combination. Esc cancels recording.',feedback=node('p','notice shortcut-feedback',instruction);feedback.setAttribute('role','status');feedback.title=instruction;c.append(node('h3','','Keyboard Shortcuts'),feedback);
 function message(text=instruction){feedback.textContent=feedback.title=text;}
 const enabled=node('input');enabled.type='checkbox';enabled.checked=prefs.custom_shortcuts!==false;enabled.onchange=async()=>{await setPref({custom_shortcuts:enabled.checked});settings('Keyboard Shortcuts');};c.append(setting('Enable Custom Shortcuts','Turn off to use the default assignments.',enabled));
 const list=node('div','shortcut-list');c.append(list);
 let saving=false;
 function focusKey(id){list.querySelector(`[data-shortcut-id="${id}"] .shortcut-key`)?.focus({preventScroll:true});}
 const persist=async(id,key)=>{if(saving)return;saving=true;try{await setPref({shortcuts:{...prefs.shortcuts,[id]:key}});}finally{saving=false;draw();focusKey(id);}};
 function draw(){message();list.replaceChildren();for(const group of ['general','message','appearance','composer']){const defs=shortcutDefs.filter(d=>d[0]===group);if(!defs.length)continue;list.append(node('h3','shortcut-group',({general:'General',message:'Message Actions',appearance:'Appearance',composer:'Composer'})[group]));for(const d of defs){const row=node('div','shortcut-row'),label=node('span','',d[2]),key=button(shortcutDisplay(shortcutValue(d,prefs)),null,()=>record(d),'outline shortcut-key'),reset=button('Reset Shortcut','refresh',()=>{if(saving)return;if(shortcutConflict(d[1],d[3],prefs)){message('Default shortcut conflicts with another assignment.');return;}persist(d[1],d[3]);},'outline shortcut-reset',true);reset.setAttribute('aria-label','Reset Shortcut: '+d[2]);reset.title='Reset Shortcut: '+d[2];row.dataset.shortcutId=d[1];label.title=d[2];key.disabled=reset.disabled=prefs.custom_shortcuts===false;row.append(label,key,reset);list.append(row);}}}
 function record(d){
  if(saving||prefs.custom_shortcuts===false)return;
  if(list.querySelector('.shortcut-record'))draw();message();
  const row=list.querySelector(`[data-shortcut-id="${d[1]}"]`);if(!row)return;
  const capture=node('input','shortcut-record');capture.readOnly=true;capture.placeholder='Press Keys…';capture.setAttribute('aria-label','Record '+d[2]);
  const stop=()=>{if(saving)return;draw();focusKey(d[1]);};
  const clear=button('Clear Shortcut: '+d[2],'shortcutClear',()=>persist(d[1],''),'outline shortcut-action shortcut-clear',true),cancel=button('Cancel Recording: '+d[2],'close',stop,'outline shortcut-action shortcut-cancel',true);
  row.replaceChildren(row.firstElementChild,capture,clear,cancel);capture.focus({preventScroll:true});
  const invalid=text=>{capture.setAttribute('aria-invalid','true');message(text);};
  capture.onkeydown=e=>{e.preventDefault();e.stopImmediatePropagation();if(saving)return;if(e.key==='Escape'){stop();return;}const k=shortcutCode(e);if(!k)return;capture.removeAttribute('aria-invalid');message();if(!shortcutValid(k,d[1])){invalid('Choose a supported shortcut that is not reserved.');return;}const conflict=shortcutConflict(d[1],k,prefs);if(conflict){invalid('Already assigned to '+conflict[2]+'.');return;}persist(d[1],k);};
 }
 draw();c.append(button('Reset All to Defaults',null,async()=>{if(saving)return;saving=true;try{await setPref({shortcuts:{}});}finally{saving=false;draw();}},'outline'));
}

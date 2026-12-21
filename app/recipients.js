'use strict';
// Find the comma-separated mailbox under the caret, respecting quoted names.
function recipientSegments(value){
 const parts=[];let start=0,quoted=false,angle=false,escaped=false;
 for(let i=0;i<value.length;i++){
  const ch=value[i];
  if(escaped){escaped=false;continue;}
  if(quoted&&ch==='\\'){escaped=true;continue;}
  if(ch==='"'){quoted=!quoted;continue;}
  if(!quoted){if(ch==='<')angle=true;else if(ch==='>')angle=false;else if(ch===','&&!angle){parts.push({start,end:i,text:value.slice(start,i)});start=i+1;}}
 }
 parts.push({start,end:value.length,text:value.slice(start)});return parts;
}
function recipientSegment(value,caret){
 return recipientSegments(value).find(p=>caret<=p.end)||{start:0,end:value.length,text:value};
}
function recipientAddress(value){
 return (value.match(/<([^<>]+)>\s*$/)?.[1]||value).trim().toLowerCase();
}
function recipientReplacement(value,part,email){
 const prefix=value.slice(0,part.start),suffix=value.slice(part.end);
 const leading=part.start?' ':'';
 const added=leading+email;
 return {value:prefix+added+suffix,caret:prefix.length+added.length};
}
let recipientPopupSequence=0;
function recipientAutocomplete(input,form){
 const field=input.closest('.field'),menu=node('div','recipient-suggestions');
 menu.id='recipient-suggestions-'+(++recipientPopupSequence);menu.hidden=true;menu.setAttribute('role','listbox');
 field.classList.add('recipient-field');field.append(menu);
 input.setAttribute('role','combobox');input.setAttribute('aria-autocomplete','list');input.setAttribute('aria-controls',menu.id);input.setAttribute('aria-expanded','false');
 let timer,revision=0,matches=[],active=-1,part=null;
 function close(){
  const visible=!menu.hidden;clearTimeout(timer);revision++;menu.hidden=true;menu.replaceChildren();matches=[];active=-1;part=null;
  input.setAttribute('aria-expanded','false');input.removeAttribute('aria-activedescendant');return visible;
 }
 function select(index){
  if(!part||!matches[index])return;
  const replacement=recipientReplacement(input.value,part,matches[index].email);
  close();input.value=replacement.value;input.focus();input.setSelectionRange(replacement.caret,replacement.caret);
  input.dispatchEvent(new Event('input',{bubbles:true}));close();
 }
 function highlight(index){
  active=index;[...menu.children].forEach((el,i)=>el.setAttribute('aria-selected',String(i===active)));
  if(menu.children[active]){input.setAttribute('aria-activedescendant',menu.children[active].id);menu.children[active].scrollIntoView({block:'nearest'});}
 }
 function schedule(){
  close();if(!api?.recipientSearch||prefs.recipient_suggestions===false||!vaultState.unlocked||document.activeElement!==input)return;
  const value=input.value,caret=input.selectionStart??value.length,p=recipientSegment(value,caret),q=p.text.trim();
  if(q.length<2||q.length>254||/[<>]/.test(q))return;
  const token=revision;
  timer=setTimeout(async()=>{
   try{
    const found=await api.recipientSearch(q);
    if(token!==revision||!input.isConnected||!vaultState.unlocked||document.activeElement!==input||input.value!==value||input.selectionStart!==caret)return;
    const used=new Set();
    for(const name of ['to','cc','bcc']){
     const other=form.elements[name];if(!other)continue;
     for(const segment of recipientSegments(other.value))if(other!==input||segment.start!==p.start)used.add(recipientAddress(segment.text));
    }
    matches=(Array.isArray(found)?found:[]).filter(c=>typeof c.email==='string'&&!used.has(c.email.toLowerCase())).slice(0,8);
    if(!matches.length)return;
    part=p;
    for(const [i,contact] of matches.entries()){
     const option=node('div','recipient-suggestion');option.id=menu.id+'-'+i;option.setAttribute('role','option');option.setAttribute('aria-selected','false');
     if(contact.name&&contact.name.toLowerCase()!==contact.email.toLowerCase())option.append(node('strong','',contact.name));
     option.append(node('span','',contact.email));option.addEventListener('pointerdown',e=>e.preventDefault());option.addEventListener('click',()=>select(i));menu.append(option);
    }
    menu.hidden=false;input.setAttribute('aria-expanded','true');highlight(0);
   }catch{if(token===revision)close();}
  },150);
 }
 input.addEventListener('input',schedule);input.addEventListener('focus',schedule);input.addEventListener('click',schedule);input.addEventListener('blur',close);
 input.addEventListener('keydown',e=>{
  if(menu.hidden)return;
  if(!['ArrowDown','ArrowUp','Enter','Escape'].includes(e.key))return;
  e.preventDefault();e.stopPropagation();
  if(e.key==='Escape')close();else if(e.key==='Enter')select(active);
  else highlight((active+(e.key==='ArrowDown'?1:-1)+matches.length)%matches.length);
 });
 return close;
}
if(typeof module!=='undefined')module.exports={recipientSegments,recipientSegment,recipientAddress,recipientReplacement};

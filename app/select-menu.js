'use strict';
// Keep the real select as the source of truth (value, disabled state, form
// submission, labels and change handlers). macOS native option menus cannot
// be styled to remove their tick, so display a theme-aware listbox on input.
function installSelectMenus(doc,win){
 let session=null,serial=0;
 const eligible=el=>el?.tagName==='SELECT'&&!el.multiple&&el.size<=1&&!el.matches(':disabled');
 const enabled=option=>!option.disabled&&!(option.parentElement?.tagName==='OPTGROUP'&&option.parentElement.disabled);
 const consume=e=>{e.preventDefault();e.stopImmediatePropagation();};
 const close=(restore=false)=>{
  const s=session;if(!s)return;
  session=null;s.observer?.disconnect();
  s.select.removeAttribute('aria-expanded');s.select.removeAttribute('aria-controls');
  if(typeof s.popup.hidePopover==='function'&&s.popup.hasAttribute('popover')&&s.popup.matches(':popover-open'))s.popup.hidePopover();
  s.popup.remove();
  if(restore&&s.select.isConnected&&!s.select.matches(':disabled')&&(!s.dialog||s.dialog.open))s.select.focus({preventScroll:true});
 };
 function place(){
  const s=session;if(!s)return;
  if(!s.select.isConnected||s.select.matches(':disabled')||s.dialog&&!s.dialog.open||!s.select.getClientRects().length){close();return;}
  const r=s.select.getBoundingClientRect(),margin=8,gap=4;
  const below=win.innerHeight-r.bottom-margin-gap,above=r.top-margin-gap;
  const maxWidth=Math.max(0,win.innerWidth-2*margin);
  s.popup.style.minWidth=Math.min(r.width,maxWidth)+'px';s.popup.style.maxWidth=maxWidth+'px';
  s.popup.style.maxHeight='300px';
  const natural=s.popup.getBoundingClientRect().height;
  const useAbove=natural>below&&above>below;
  s.popup.style.maxHeight=Math.max(0,Math.min(300,useAbove?above:below))+'px';
  const p=s.popup.getBoundingClientRect();
  s.popup.style.left=Math.max(margin,Math.min(r.left,win.innerWidth-margin-p.width))+'px';
  s.popup.style.top=(useAbove?Math.max(margin,r.top-gap-p.height):r.bottom+gap)+'px';
 }
 function activate(index,scroll=true){
  const s=session;if(!s||!s.items[index]||s.items[index].getAttribute('aria-disabled')==='true')return;
  s.active=index;s.items.forEach((item,i)=>item.classList.toggle('mail-select-active',i===index));
  s.popup.setAttribute('aria-activedescendant',s.items[index].id);
  if(scroll){const r=s.items[index].getBoundingClientRect(),p=s.popup.getBoundingClientRect();if(r.top<p.top)s.popup.scrollTop+=r.top-p.top;else if(r.bottom>p.bottom)s.popup.scrollTop+=r.bottom-p.bottom;}
 }
 function commit(index){
  const s=session;if(!s)return;
  const option=s.select.options[index];
  if(!option||!enabled(option)||s.select.matches(':disabled'))return;
  const changed=s.select.selectedIndex!==index;
  s.select.selectedIndex=index;close(true);
  if(changed){
   s.select.dispatchEvent(new win.Event('input',{bubbles:true}));
   s.select.dispatchEvent(new win.Event('change',{bubbles:true}));
  }
 }
 function open(select){
  if(!eligible(select))return;
  close();
  const options=Array.from(select.options);if(!options.length)return;
  const popup=doc.createElement('div'),id='mail-select-menu-'+(++serial),dialog=select.closest('dialog[open]');
  popup.className='mail-select-menu';popup.id=id;popup.tabIndex=-1;
  popup.setAttribute('role','listbox');popup.setAttribute('aria-label',select.getAttribute('aria-label')||select.labels?.[0]?.textContent||select.closest('.setting')?.querySelector('h3')?.textContent||'Options');
  popup.style.fontSize=win.getComputedStyle(select).fontSize;
  if(typeof popup.showPopover==='function')popup.setAttribute('popover','manual');
  const items=options.map((option,index)=>{
   const item=doc.createElement('div');
   item.id=id+'-'+index;item.className='mail-select-option';item.setAttribute('role','option');item.textContent=option.label;
   item.setAttribute('aria-selected',String(index===select.selectedIndex));
   if(!enabled(option))item.setAttribute('aria-disabled','true');
   item.addEventListener('pointermove',()=>activate(index,false));
   item.addEventListener('click',e=>{consume(e);commit(index);});
   popup.append(item);return item;
  });
  session={select,popup,dialog,items,active:-1,search:'',searchAt:0};
  (dialog||doc.body).append(popup);
  if(typeof popup.showPopover==='function'){
   try{popup.showPopover();}catch{popup.removeAttribute('popover');}
  }
  select.setAttribute('aria-expanded','true');select.setAttribute('aria-controls',id);
  place();
  if(!session)return;
  const initial=options[select.selectedIndex]&&enabled(options[select.selectedIndex])?select.selectedIndex:options.findIndex(enabled);
  if(initial>=0)activate(initial);
  popup.focus({preventScroll:true});
  if(win.MutationObserver){
   session.observer=new win.MutationObserver(()=>{
    if(session?.select===select&&(!select.isConnected||select.matches(':disabled')||dialog&&!dialog.open||!popup.isConnected||options.length!==select.options.length||options.some((o,i)=>o!==select.options[i])))close();
   });
   session.observer.observe(doc.body,{subtree:true,childList:true,attributes:true,attributeFilter:['open','disabled','hidden']});
  }
 }
 function key(e){
  const select=eligible(e.target)?e.target:null;
  if(session&&e.target!==session.select&&!session.popup.contains(e.target)){close();return;}
  if(!session){
   if(!select||e.metaKey||e.ctrlKey||e.isComposing||(e.altKey&&e.key!=='ArrowDown'))return;
   if(!['ArrowDown','ArrowUp','Home','End','Enter',' ','F4'].includes(e.key)&&e.key.length!==1)return;
   consume(e);open(select);
   if(!session)return;
   // Normal opening keys retain the current value; Home/End and typing
   // also move the active option without committing a preference.
   if(['ArrowDown','ArrowUp','Enter',' ','F4'].includes(e.key))return;
  }
  const s=session;
  if(e.key==='Tab'){close(true);return;}
  if(e.key==='Escape'){consume(e);close(true);return;}
  if(e.metaKey||e.ctrlKey||e.altKey||e.isComposing)return;
  const options=Array.from(s.select.options),available=options.map((o,i)=>enabled(o)?i:-1).filter(i=>i>=0);
  if(e.key==='Enter'||e.key===' '){consume(e);if(s.active>=0)commit(s.active);return;}
  if(['ArrowDown','ArrowUp','Home','End','PageDown','PageUp'].includes(e.key)){
   consume(e);if(!available.length)return;
   const pos=available.indexOf(s.active),step=e.key==='ArrowUp'?-1:e.key==='PageUp'?-5:e.key==='PageDown'?5:1;
   const next=e.key==='Home'?0:e.key==='End'?available.length-1:Math.max(0,Math.min(available.length-1,pos+step));
   activate(available[next]);return;
  }
  if(e.key.length===1){
   consume(e);const now=Date.now(),letter=e.key.toLocaleLowerCase();
   s.search=now-s.searchAt>700?letter:s.search+letter;s.searchAt=now;
   const start=available.indexOf(s.active);
   const ordered=[...available.slice(start+1),...available.slice(0,start+1)];
   let found=ordered.find(i=>options[i].label.toLocaleLowerCase().startsWith(s.search));
   if(found===undefined){s.search=letter;found=ordered.find(i=>options[i].label.toLocaleLowerCase().startsWith(letter));}
   if(found!==undefined)activate(found);
  }
 }
 // Suppress the native macOS menu before its mousedown default action.
 doc.addEventListener('pointerdown',e=>{
  if(eligible(e.target)&&e.button===0){consume(e);if(session?.select===e.target)close(true);else open(e.target);return;}
  if(session&&!session.popup.contains(e.target))close();
 },true);
 doc.addEventListener('mousedown',e=>{if(eligible(e.target)&&e.button===0)consume(e);},true);
 doc.addEventListener('click',e=>{if(!eligible(e.target))return;consume(e);if(e.detail===0&&!session)open(e.target);},true);
 doc.addEventListener('keydown',key,true);
 doc.addEventListener('change',e=>{if(session?.select===e.target)close();},true);
 doc.addEventListener('focusin',e=>{if(session&&e.target!==session.select&&!session.popup.contains(e.target))close();},true);
 doc.addEventListener('scroll',e=>{if(session&&!session.popup.contains(e.target))place();},true);
 doc.addEventListener('close',e=>{if(session?.dialog===e.target)close();},true);
 doc.addEventListener('visibilitychange',()=>{if(doc.hidden)close();});
 win.addEventListener('resize',place);win.addEventListener('blur',()=>close());
 return {open,close};
}
if(typeof module!=='undefined')module.exports={installSelectMenus};
else installSelectMenus(document,window);

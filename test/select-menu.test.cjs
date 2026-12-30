'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs');
const {installSelectMenus}=require('../app/select-menu.js');
function fixture(){
 const handlers={},winHandlers={},changes=[],doc={hidden:false,addEventListener(n,f){(handlers[n]??=[]).push(f);}};
 class El{
  constructor(tag){this.tagName=tag.toUpperCase();this.attrs=new Map();this.items=[];this.style={};this.isConnected=true;this.scrollTop=0;this.handlers={};this.classList={toggle:(k,on)=>{this[k]=on;}};}
  setAttribute(k,v){this.attrs.set(k,v);}getAttribute(k){return this.attrs.get(k)??null;}hasAttribute(k){return this.attrs.has(k);}removeAttribute(k){this.attrs.delete(k);}
  matches(s){return s===':disabled'&&this.disabled===true;}
  contains(x){return x===this||this.items.some(i=>i.contains(x));}
  append(x){this.items.push(x);x.parentElement=this;}
  remove(){this.isConnected=false;if(this.parentElement)this.parentElement.items=this.parentElement.items.filter(x=>x!==this);}
  closest(s){return s==='dialog[open]'?this.dialog||null:null;}
  getClientRects(){return this.isConnected?[this.getBoundingClientRect()]:[];}
  getBoundingClientRect(){return this.rect||{top:0,bottom:120,left:0,right:120,width:120,height:120};}
  addEventListener(n,f){this.handlers[n]=f;}
  focus(){doc.activeElement=this;emit('focusin',this);}
  dispatchEvent(e){changes.push(e.type);emit(e.type,this);}
 }
 function emit(type,target,extra={}){
  const e={target,key:'',button:0,detail:1,preventDefault(){this.prevented=true;},stopImmediatePropagation(){this.stopped=true;},...extra};
  for(const f of handlers[type]||[]){f(e);if(e.stopped)break;}return e;
 }
 doc.body=new El('body');doc.createElement=tag=>new El(tag);
 let observer;
 const win={innerHeight:500,innerWidth:600,getComputedStyle:()=>({fontSize:'13px'}),Event:class{constructor(type){this.type=type;}},
  addEventListener(n,f){winHandlers[n]=f;},MutationObserver:class{constructor(f){observer=f;}observe(){}disconnect(){}}};
 const dialog=new El('dialog');dialog.open=true;doc.body.append(dialog);
 const makeSelect=()=>{
  const s=new El('select');s.size=0;s.multiple=false;s.selectedIndex=1;s.dialog=dialog;s.rect={left:400,right:500,top:420,bottom:454,width:100,height:34};
  s.options=[{label:'Off'},{label:'10 seconds'},{label:'15 seconds'},{label:'30 seconds',disabled:true}];
  s.setAttribute('aria-label','Send Delay');dialog.append(s);return s;
 };
 const select=makeSelect(),menu=installSelectMenus(doc,win);
 const popup=()=>dialog.items.find(x=>x.className==='mail-select-menu');
 const key=(k,target=popup())=>emit('keydown',target,{key:k});
 return {doc,select,dialog,menu,win,emit,key,popup,changes,makeSelect,mutation:()=>observer?.(),outside:()=>new El('div')};
}
test('pointer opens a tick-free listbox in its dialog and leaves native field value and dimensions unchanged',()=>{
 const f=fixture(),e=f.emit('pointerdown',f.select);
 assert.equal(e.prevented,true);assert.equal(e.stopped,true);assert.equal(f.select.selectedIndex,1);
 const p=f.popup();assert.equal(p.getAttribute('role'),'listbox');assert.equal(p.getAttribute('aria-label'),'Send Delay');
 assert.equal(p.items.length,4);assert.equal(p.items[1].getAttribute('aria-selected'),'true');
 assert.equal(p.items[1].textContent,'10 seconds');assert.equal(p.items[1].items.length,0);
 assert.equal(p.items[3].getAttribute('aria-disabled'),'true');assert.equal(f.select.getAttribute('aria-expanded'),'true');
 assert.equal(p.style.minWidth,'100px');assert.ok(Number.parseFloat(p.style.top)<f.select.rect.top);
 assert.equal(f.emit('mousedown',f.select).prevented,true);
});
test('mouse selection commits once, emits normal input/change, and cancels when selected again',()=>{
 const f=fixture();f.menu.open(f.select);let p=f.popup();
 p.items[2].handlers.click({preventDefault(){},stopImmediatePropagation(){}});
 assert.equal(f.select.selectedIndex,2);assert.deepEqual(f.changes,['input','change']);assert.equal(f.popup(),undefined);assert.equal(f.doc.activeElement,f.select);
 f.menu.open(f.select);p=f.popup();p.items[2].handlers.click({preventDefault(){},stopImmediatePropagation(){}});assert.deepEqual(f.changes,['input','change']);
});
test('keyboard navigation skips disabled options and Escape cancels, Enter commits',()=>{
 const f=fixture();f.key('ArrowDown',f.select);assert.ok(f.popup());
 f.key('End');assert.equal(f.popup().getAttribute('aria-activedescendant'),f.popup().items[2].id);assert.equal(f.select.selectedIndex,1);
 f.key('Escape');assert.equal(f.select.selectedIndex,1);assert.equal(f.popup(),undefined);assert.deepEqual(f.changes,[]);
 f.key(' ',f.select);f.key('Home');f.key('Enter');assert.equal(f.select.selectedIndex,0);assert.deepEqual(f.changes,['input','change']);
});
test('typeahead and tab preserve accessibility and outside/disabled/closed anchors dismiss without changing values',()=>{
 const f=fixture();f.key('1',f.select);assert.ok(f.popup());f.key('Tab');assert.equal(f.popup(),undefined);assert.equal(f.select.selectedIndex,1);
 f.menu.open(f.select);f.emit('pointerdown',f.outside());assert.equal(f.popup(),undefined);
 f.menu.open(f.select);f.dialog.open=false;f.emit('close',f.dialog);assert.equal(f.popup(),undefined);
 f.dialog.open=true;f.menu.open(f.select);f.select.disabled=true;f.mutation();assert.equal(f.popup(),undefined);
 f.emit('pointerdown',f.select);assert.equal(f.popup(),undefined);assert.deepEqual(f.changes,[]);
});
test('delegation supports newly created fields but does not change multi-select controls',()=>{
 const f=fixture(),newField=f.makeSelect();f.emit('pointerdown',newField);assert.ok(f.popup());f.menu.close();
 newField.multiple=true;assert.equal(f.emit('pointerdown',newField).prevented,undefined);assert.equal(f.popup(),undefined);
});
test('light theme changes only the field fill; dropdown script is installed before global shortcut handlers',()=>{
 const css=fs.readFileSync('app/style.css','utf8'),html=fs.readFileSync('app/index.html','utf8');
 assert.match(css,/html:not\(\[data-theme=dark\]\) select:not\(\[multiple\]\)\{background-color:#fff\}/);
 assert.match(css,/\.mail-select-option\[aria-selected=true\]\{background:var\(--selected\);color:var\(--ink\)\}/);
 assert.ok(html.indexOf('src="select-menu.js"')<html.indexOf('src="ui.js"'));
});

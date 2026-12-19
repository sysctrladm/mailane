'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const ui=fs.readFileSync('app/ui.js','utf8');

test('render synchronizes divider orientation, geometry and visibility without observer delivery',()=>{
 const elements=new Map();
 const node=()=>{const classes=new Set();return {hidden:false,dataset:{},style:{},attrs:{},classList:{toggle(k,v){v?classes.add(k):classes.delete(k);},contains:k=>classes.has(k),remove:k=>classes.delete(k)},setAttribute(k,v){this.attrs[k]=v;},append(){},replaceChildren(){}};};
 const $=id=>{if(!elements.has(id))elements.set(id,node());return elements.get(id);};
 const main=node(),body=node(),prefs={reader_position:'right',sidebar:true,pane:true};
 main.getBoundingClientRect=()=>({left:10,top:20});
 $('workspace').getBoundingClientRect=()=>prefs.reader_position==='bottom'?{left:70,top:40,width:800,height:240}:{left:70,top:40,width:280,height:600};
 let handle,connected=true;
 main.append=h=>{handle=h;};
 const ctx=vm.createContext({$,node,document:{body,querySelector:()=>main},prefs,innerWidth:1190,allAccounts:()=>false,current:()=>connected?{email:'test@example.invalid'}:null,ResizeObserver:class{observe(){}},api:null,theme(){},applyAppearance(){},applyWidths(){},rail(){},heading(){},listActions(){},list(){},reader(){ $('reader').hidden=!prefs.pane; },view:'inbox',empty(){},button(){}});
 vm.runInContext(ui.slice(ui.indexOf('function bottomReader()'),ui.indexOf('function applyWidths()'))+ui.slice(ui.indexOf('let locateMessageDivider='),ui.indexOf('const allowedImages='))+ui.match(/^function render\(\)\{.*$/m)[0]+';render();',ctx);
 assert.equal(handle.attrs['aria-orientation'],'vertical');assert.equal(handle.style.left,'341px');assert.equal(handle.style.height,'600px');assert.equal(handle.hidden,false);
 prefs.reader_position='bottom';vm.runInContext('render()',ctx);
 assert.equal(handle.attrs['aria-orientation'],'horizontal');assert.equal(handle.classList.contains('horizontal'),true);assert.equal(handle.style.left,'60px');assert.equal(handle.style.top,'261px');assert.equal(handle.style.width,'800px');assert.equal(handle.style.height,'8px');
 prefs.reader_position='right';vm.runInContext('render()',ctx);assert.equal(handle.attrs['aria-orientation'],'vertical');assert.equal(handle.classList.contains('horizontal'),false);
 prefs.pane=false;vm.runInContext('render()',ctx);assert.equal(handle.hidden,true);
 prefs.pane=true;vm.runInContext('render()',ctx);assert.equal(handle.hidden,false);
 connected=false;vm.runInContext('render()',ctx);assert.equal(handle.hidden,true);
});

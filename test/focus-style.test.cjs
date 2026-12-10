'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs');
const css=fs.readFileSync('app/style.css','utf8');
test('bordered inputs and composite fields use a single focus border',()=>{
 assert.match(css,/input:focus,select:focus,textarea:focus,\.diagnostic-log:focus-visible\{border-color:var\(--focus-ring\);outline:none;box-shadow:none\}/);
 assert.match(css,/\.to-field \.recipient-row:focus-within\{border-color:var\(--focus-ring\)\}/);
 assert.match(css,/\.diagnostic-search:focus-within\{border-color:var\(--focus-ring\)\}/);
 assert.match(css,/\.rich-wrap:has\(\.rich-editor:focus\)\{border-color:var\(--focus-ring\)\}/);
 assert.doesNotMatch(css,/[^{}]*:focus[^{}]*\{[^{}]*outline-offset:-/);
 assert.doesNotMatch(css,/[^{}]*:focus[^{}]*\{[^{}]*box-shadow:inset/);
});
test('diagnostics folder action is a text-only standard button',()=>{
 const js=fs.readFileSync('app/diagnostics.js','utf8');
 assert.match(js,/button\('Open Logs Folder',null,\(\)=>diagnosticInvoke\('open'\),'outline diagnostic-folder'\)/);
 assert.doesNotMatch(js,/diagnostic-chevron/);
});
test('individual shortcut resets are accessible icon buttons; global reset stays labeled',()=>{
 const js=fs.readFileSync('app/settings-shortcuts.js','utf8');
 assert.match(js,/reset=button\('Reset Shortcut','refresh'/);
 assert.match(js,/'outline shortcut-reset',true\);reset.setAttribute\('aria-label','Reset Shortcut: '\+d\[2\]\)/);
 assert.match(js,/button\('Reset All to Defaults',null/);
});

test('rendered shortcut reset buttons satisfy the native smoke-test contract',()=>{
 const vm=require('node:vm'),shortcuts=require('../app/shortcuts.js');
 const ui=fs.readFileSync('app/ui.js','utf8'),editor=fs.readFileSync('app/settings-shortcuts.js','utf8');
 function element(tag){
  const attrs=new Map();
  return {tag,children:[],dataset:{},className:'',title:'',textContent:'',
   classList:{add(){}},setAttribute(k,v){attrs.set(k,v);},getAttribute(k){return attrs.get(k);},
   append(...children){this.children.push(...children);},replaceChildren(...children){this.children=children;},addEventListener(){}};
 }
 const document={createElement:element,createElementNS:(_,tag)=>element(tag),createTextNode:text=>({textContent:text})};
 const root=element('section'),context=vm.createContext({...shortcuts,document,prefs:{},root,paths:{refresh:'M1 1'},setting:()=>element('div')});
 for(const name of ['node','icon','button']){
  const line=ui.split('\n').find(x=>x.startsWith('function '+name+'('));assert.ok(line,name);vm.runInContext(line,context);
 }
 vm.runInContext(editor+'\nshortcutSettings(root);',context);
 const walk=n=>[n,...(n.children||[]).flatMap(walk)];
 const resets=walk(root).filter(n=>n.className?.split(' ').includes('shortcut-reset'));
 assert.equal(resets.length,shortcuts.shortcutDefs.length);
 for(const [i,b] of resets.entries()){
  assert.equal(b.title,'Reset Shortcut');
  assert.equal(b.getAttribute('aria-label'),'Reset Shortcut: '+shortcuts.shortcutDefs[i][2]);
  assert.equal(b.children.length,1);assert.equal(b.children[0].tag,'svg');assert.equal(b.textContent,'');
 }
});

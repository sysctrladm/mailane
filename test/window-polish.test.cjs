'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs');
const read=p=>fs.readFileSync(p,'utf8');
test('labeled settings and folder management action buttons are text only',()=>{
 for(const [file,labels] of [['settings',['Signature','Edit','Remove','Add Account']],['accounts',['Remove Account','Open','Edit','Delete','Refresh Folders','Add Folder','Delete Folder']],['diagnostics',['Open Logs Folder','Clear Logs','Export Report']]]){
  const js=read(`app/${file}.js`);
  for(const label of labels){assert.match(js,new RegExp(`button\\('${label}',null`));assert.doesNotMatch(js,new RegExp(`button\\('${label}','`));}
 }
 assert.doesNotMatch(read('app/accounts.js'),/Unlock With Touch ID/);
});
test('structure uses one accent; selection is stronger and focus remains visible',()=>{
 const css=read('app/style.css');
 function lum(hex){const rgb=hex.match(/../g).map(x=>parseInt(x,16)/255).map(x=>x<=.04045?x/12.92:((x+.055)/1.055)**2.4);return .2126*rgb[0]+.7152*rgb[1]+.0722*rgb[2];}
 const contrast=(a,b)=>(Math.max(lum(a),lum(b))+.05)/(Math.min(lum(a),lum(b))+.05);
 const themes=[...css.matchAll(/(?:html\[data-theme=dark\]|:root)\{[^{}]*--structure:[^{}]*\}/g)].map(m=>m[0]);
 assert.equal(themes.length,2);
 for(const [i,theme] of themes.entries()){
  const token=name=>theme.match(new RegExp(`--${name}:#([0-9a-f]{6})`))[1];
  const pane=i?'252528':'ffffff';
  assert.match(theme,/--line:var\(--structure\);--pane-border:var\(--structure\)/);
  assert.equal(token('structure'),i?'303030':'d7d7dc');
  assert.equal(token('selected'),i?'3c3c40':'e2e2e6');
  assert.ok(contrast(token('keyboard-ring'),token('selected'))>=3);
  assert.ok(contrast(token('focus-ring'),pane)>=3);
 }
 assert.doesNotMatch(read('app/ui.js'),/searchInput\.title=/);
 assert.match(read('app/ui.js'),/Search Cached Messages; Enter to Search Server/);
});
test('mouse and arrow selection have no focus box; Tab focus stays distinct',()=>{
 const css=read('app/style.css'),ui=read('app/ui.js');
 assert.match(css,/\.message:focus,\.message:focus-visible\{outline:none;box-shadow:none\}/);
 assert.match(css,/html\[data-input-mode=keyboard\] \.message:focus \.sender\{text-decoration:none/);
 assert.match(css,/\.message:focus-visible:not\(\.selected\)::after\{[^}]*border:1px solid var\(--keyboard-ring\)/);
 assert.match(css,/html\[data-input-mode=arrow\] \.message:focus \.sender\{text-decoration:none\}/);
 assert.match(ui,/dataset.inputMode='arrow';\s*if\(m\)\{if\(e.shiftKey\).*chooseBulk\(m,true\);\}else openFromList\(m,true\);\}/);
 assert.match(ui,/addEventListener\('pointerdown',\(\)=>\{document.documentElement.dataset.inputMode='pointer'/);
 assert.match(ui,/addEventListener\('keydown',\(\)=>\{document.documentElement.dataset.inputMode='keyboard'/);
});

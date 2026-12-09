'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs');
const read=p=>fs.readFileSync(p,'utf8');
test('labeled settings and folder management action buttons are text only',()=>{
 for(const [file,labels] of [['settings',['Signature','Edit','Remove','Add Account']],['accounts',['Remove Account','Open','Edit','Delete','Refresh Folders','Add Folder','Delete Folder']],['diagnostics',['Clear Logs','Export Report']]]){
  const js=read(`app/${file}.js`);
  for(const label of labels){assert.match(js,new RegExp(`button\\('${label}',null`));assert.doesNotMatch(js,new RegExp(`button\\('${label}','`));}
 }
 assert.match(read('app/accounts.js'),/button\('Unlock With Touch ID','fingerprint'/);
});
test('dark pane boundaries and interactive grips have improved contrast',()=>{
 const css=read('app/style.css');
 function lum(hex){const rgb=hex.match(/../g).map(x=>parseInt(x,16)/255).map(x=>x<=.04045?x/12.92:((x+.055)/1.055)**2.4);return .2126*rgb[0]+.7152*rgb[1]+.0722*rgb[2];}
 const theme=css.match(/html\[data-theme=dark\]\{--bg:#19191b;--selected:#303034;[^}]+\}/)[0];
 const pane=css.match(/html\[data-theme=dark\] #workspace\{--card:#([0-9a-f]{6})\}/)[1];
 const token=name=>theme.match(new RegExp(`--${name}:#([0-9a-f]{6})`))[1];
 const contrast=(a,b)=>(Math.max(lum(a),lum(b))+.05)/(Math.min(lum(a),lum(b))+.05);
 assert.ok(contrast(token('pane-border'),pane)>=3); // panel boundary
 assert.ok(contrast(token('divider-grip'),pane)>=3); // interactive divider
 assert.ok(contrast(token('muted'),pane)>=4.5);
});

'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs');
const read=p=>fs.readFileSync(p,'utf8');
const css=read('app/style.css'),rich=read('app/rich.js');
test('Add Account retains primary geometry and only overrides its palette',()=>{
 assert.match(read('app/settings.js'),/button\('Add Account',null,\(\)=>accountForm\(\),'primary add-account-setting'\)/);
 assert.match(css,/#modal \.mail-account-settings \.add-account-setting\{background:var\(--card\);color:var\(--ink\);box-shadow:inset 0 0 0 1px var\(--add-account-border,var\(--line\)\)\}/);
 assert.match(css,/#modal \.mail-account-settings \.add-account-setting:hover\{background:var\(--hover\);color:var\(--ink\)\}/);
 assert.match(css,/#modal \.mail-account-settings \.add-account-setting:focus-visible\{--add-account-border:var\(--keyboard-ring\)\}/);
});
test('all three dropdowns have stable nonshrinking widths in both toolbar locations',()=>{
 const selector='#modal :is(.format-bar,.format-overflow) .format-dropdown';
 assert.ok(css.includes(selector+'{flex:none;min-width:0;white-space:nowrap}'));
 for(const [label,width] of [['Paragraph Style',104],['Font Family',108],['Font Size',72]]){
  assert.ok(css.includes(selector+'[aria-label="'+label+'"]{width:'+width+'px}'));
  assert.ok(rich.includes("select(type,'"+label+"',"));
 }
 assert.ok(css.includes(selector+' span{min-width:0;white-space:nowrap}'));
 assert.match(read('app/accounts.js'),/signatureForm\(a\)\{[^\n]*richEditor\(a.signature/);
 assert.match(read('app/composer.js'),/richEditor\(draft\?\.html/);
});

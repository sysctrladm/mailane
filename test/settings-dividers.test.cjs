'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs');
const css=fs.readFileSync('app/style.css','utf8');
test('settings rows keep their heights without visible separators, scoped to Settings',()=>{
 assert.match(css,/#modal\.settings-dialog \.settings-section \.setting,\s*#modal\.settings-dialog \.settings-section \.shortcut-row\{border-bottom-color:transparent\}/);
 assert.match(css,/\.setting\{[^}]*padding:13px 0;border-bottom:1px solid var\(--line\)/);
 assert.match(css,/\.shortcut-row\{[^}]*border-bottom:1px solid var\(--line\)/);
});
test('section headings and keyboard groups have a theme-aware divider only at the boundary',()=>{
 assert.match(css,/#modal\.settings-dialog \.settings-section>h3:not\(:first-child\)\{[^}]*border-top:1px solid var\(--line\)/);
 assert.match(css,/#modal\.settings-dialog \.shortcut-list>\.shortcut-group\{[^}]*border-top:1px solid var\(--line\)/);
});
test('diagnostic logs and About details retain group boundaries, not row borders',()=>{
 assert.match(css,/\.diagnostic-log-overview\{[^}]*border-top:1px solid var\(--line\)\}/);
 for(const cls of ['diagnostic-storage','about-detail'])assert.doesNotMatch(css.match(new RegExp('\\.'+cls+'\\{([^}]*)\\}'))[1],/border/);
 assert.match(css,/\.about-details\{[^}]*border-top:1px solid var\(--line\);border-bottom:1px solid var\(--line\)/);
});

'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs');
const css=fs.readFileSync('app/style.css','utf8');
test('settings rows have no visible separators, scoped to Settings',()=>{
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
test('divider gaps share one spacing token, including the first keyboard group and last row in each group',()=>{
 assert.match(css,/#modal\.settings-dialog \.settings-section\{--settings-divider-gap:10px;--settings-row-half-gap:5px\}/);
 assert.match(css,/\.settings-section>h3:not\(:first-child\)\{margin-top:0;padding-top:var\(--settings-divider-gap\)/);
 assert.match(css,/\.shortcut-list>\.shortcut-group\{margin-top:0;padding-top:var\(--settings-divider-gap\)/);
 assert.match(css,/#modal\.settings-dialog \.settings-section>\.shortcut-list\{padding-top:0\}/);
 assert.match(css,/\.setting:has\(\+ h3,\+ \.shortcut-list,\+ \.diagnostic-log-overview\),\s*#modal\.settings-dialog \.shortcut-list>\.shortcut-row:has\(\+ \.shortcut-group\)\{padding-bottom:calc\(var\(--settings-divider-gap\) - 1px\)\}/);
 for(const [selector,property] of [['diagnostic-log-overview','padding-top'],['about-header','padding-bottom'],['about-privacy','margin-top']])assert.ok(css.includes('#modal.settings-dialog .'+selector+'{'+property+':var(--settings-divider-gap)}'));
 assert.ok(css.includes('.about-details>.about-detail:first-child{padding-top:var(--settings-divider-gap)}'));
 assert.ok(css.includes('.about-details>.about-detail:last-child{padding-bottom:var(--settings-divider-gap)}'));
});

test('settings spacing is compact without resizing buttons or adding another update status row',()=>{
 assert.match(css,/#modal\.settings-dialog \.settings-section \.setting\{padding-block:var\(--settings-row-half-gap\) calc\(var\(--settings-row-half-gap\) - 1px\)\}/);
 assert.match(css,/#modal\.settings-dialog \.settings-section \.setting p\{margin-top:4px\}/);
 assert.match(css,/\.update-version-setting>div:first-child\{min-width:0;flex:1 1 160px;display:grid;gap:6px\}/);
 assert.match(css,/\.update-version-setting>div:first-child>h3,\s*#modal\.settings-dialog \.settings-section \.update-version-setting>div:first-child>p\{margin:0\}/);
 assert.match(css,/\.update-version-setting \.update-status\{overflow-wrap:anywhere;color:var\(--soft\);line-height:1\.5\}/);
 assert.match(css,/\.update-status:empty\{display:none\}/);
 const updates=fs.readFileSync('app/updates.js','utf8');
 assert.match(updates,/versionRow\.firstElementChild\.append\(status\);/);
 assert.match(updates,/c\.append\(setting\('Automatically Check for Updates',[^;]+versionRow\);/);
});

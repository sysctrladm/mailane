'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const ui=fs.readFileSync('app/ui.js','utf8'),css=fs.readFileSync('app/style.css','utf8');
const clamp=vm.runInNewContext(ui.slice(ui.indexOf('function clampSettingsSize('),ui.indexOf('function readSettingsSize('))+';clampSettingsSize');
const plain=o=>JSON.parse(JSON.stringify(o));
test('Settings defaults and user sizes are independent of page content',()=>{assert.deepEqual(plain(clamp(null,1190,820)),{width:900,height:650});assert.deepEqual(plain(clamp({width:1000,height:720},1190,820)),{width:1000,height:720});});
test('Settings size is constrained to available viewport and minimums',()=>{assert.deepEqual(plain(clamp({width:150,height:200},1190,820)),{width:760,height:520});assert.deepEqual(plain(clamp({width:1000,height:720},640,560)),{width:608,height:528});assert.deepEqual(plain(clamp({width:NaN,height:'bad'},1190,820)),{width:900,height:650});});
test('Settings uses independent content scroller and retains compact overlay',()=>{assert.match(css,/#modal\.settings-dialog \.modal-body\{flex:1 1 0;min-height:0;overflow:hidden/);assert.match(css,/#modal\.settings-dialog \.settings-section\{[^}]*overflow-y:auto/);assert.match(ui,/scroller=settingsScroller\(parent\)/);assert.match(ui,/c\.closest\('\.settings-section'\)/);assert.match(ui,/localStorage\.setItem\(settingsSizeKey,JSON\.stringify\(size\)\)/);});

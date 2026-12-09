'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs');
const ui=['ui','dialogs','accounts','settings','settings-shortcuts','composer'].map(n=>fs.readFileSync('app/'+n+'.js','utf8')).join('\n'),css=fs.readFileSync('app/style.css','utf8');
test('Settings has fixed default dimensions constrained by the viewport',()=>{assert.match(css,/#modal\.settings-dialog\{width:900px;height:650px;max-width:calc\(100vw - 32px\);max-height:calc\(100vh - 32px\)/);assert.match(css,/#modal\.settings-dialog\{resize:none\}/);});
test('manual resizing and persisted custom dimensions are removed',()=>{assert.doesNotMatch(ui,/settingsSizeKey|settingsPreferredSize|setupSettingsResize|applySettingsSize|Resize Settings/);assert.doesNotMatch(css,/settings-resize|--settings-width|--settings-height/);});
test('Settings uses independent content scroller and retains compact overlay',()=>{assert.match(css,/#modal\.settings-dialog \.modal-body\{flex:1 1 0;min-height:0;overflow:hidden/);assert.match(css,/#modal\.settings-dialog \.settings-section\{[^}]*overflow-y:auto/);assert.match(ui,/scroller=settingsScroller\(parent\)/);assert.match(ui,/c\.closest\('\.settings-section'\)/);});

test('Search uses a single accessible outer focus border',()=>{assert.match(css,/\.global-search input:focus,\.global-search input:focus-visible\{outline:none;box-shadow:none\}/);assert.match(css,/\.global-search:focus-within\{border-color:var\(--focus-ring\);outline:none;box-shadow:none\}/);});
test('Reading pane options use short labels without changing stored values',()=>{assert.match(ui,/new Option\('Right','right'\),new Option\('Bottom','bottom'\)/);});

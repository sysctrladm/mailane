'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const ui=fs.readFileSync('app/ui.js','utf8');
const css=fs.readFileSync('app/style.css','utf8');
const settings=fs.readFileSync('app/settings.js','utf8');
const panelWidths=vm.runInNewContext(ui.slice(ui.indexOf('function panelWidths('),ui.indexOf('function applyWidths('))+';panelWidths');

test('folder sidebar width stays fixed when window, reader and message list sizes change',()=>{
 for(const width of [640,760,761,900,1190,1800]){
  for(const pane of [true,false]){
   for(const listWidth of [null,210,320,900]){
    assert.equal(panelWidths(width,true,pane,listWidth).side,190);
    assert.equal(panelWidths(width,false,pane,listWidth).side,0);
   }
  }
 }
 assert.doesNotMatch(css,/--mail-sidebar-width/);
 assert.match(css,/grid-template-columns:48px 190px minmax\(0,1fr\)/);
 assert.match(css,/grid-template-columns:56px 190px minmax\(0,var\(--mail-list-width,280px\)\)/);
});
test('only the message-list divider is interactive and resettable',()=>{
 const resize=ui.slice(ui.indexOf('function setupResize('),ui.indexOf('\nsetupResize();'));
 assert.match(resize,/\[\['workspace','list_width'\]\]/);
 assert.doesNotMatch(resize,/sidebar_width|Resize Folder Sidebar/);
 assert.doesNotMatch(ui,/prefs\.sidebar_width/);
 assert.match(settings,/setting\('Message List Width'/);
 assert.doesNotMatch(settings,/sidebar_width/);
});

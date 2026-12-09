'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs');
const css=fs.readFileSync('app/style.css','utf8'),settings=fs.readFileSync('app/settings.js','utf8');
test('one neutral selection token per theme; selected rows have no stripe',()=>{
 assert.equal([...css.matchAll(/--selected:(#[a-f0-9]+)/g)].map(m=>m[1]).join(','),'#e2e2e6,#3c3c40');
 assert.match(css,/\.message\.selected,\.message\.selected:hover,\.message-row:has\(\.message\.selected\)\{background:var\(--selected\);box-shadow:none\}/);
 assert.match(css,/\.folder-button\.active,\.rail-button\.active,\.settings-tab\.active,[^{}]+\{background:var\(--selected\);color:var\(--ink\)\}/);
 assert.match(css,/\.message:focus-visible,[^{}]+\{outline:1px solid var\(--keyboard-ring\)/);
});
test('single settings reset persists both dimensions in one preference update',()=>{
 assert.equal((settings.match(/setting\('Message List Size'/g)||[]).length,1);
 assert.match(settings,/setting\('Message List Size','Restore the default width and height\.',button\('Reset',null,\(\)=>setPref\(\{list_width:null,list_height:null\}\),'outline'\)\)/);
 assert.doesNotMatch(settings,/setting\('Message List (Width|Height)'/);
});
test('pane dividers retain an always-visible grip in both orientations and keyboard focus',()=>{
 assert.match(css,/\.resize-handle::after\{[^}]*background:var\(--divider-grip\)/);
 assert.match(css,/\.resize-handle\.horizontal::after\{[^}]*width:44px;height:3px/);
 assert.match(css,/\.resize-handle:focus-visible::after\{outline:1px solid var\(--focus-ring\)/);
});
test('held candidates also enforce strict lint and audit without enabling publication',()=>{
 const workflow=fs.readFileSync('.github/workflows/macos.yml','utf8');
 const gate=workflow.slice(workflow.indexOf('      - name: Enforce lint and security gates on release candidates'),workflow.indexOf('      - run: npm run check'));
 assert.match(gate,/npm audit --audit-level=high/);assert.match(gate,/cargo fmt[^\n]+--check/);assert.match(gate,/cargo clippy[^\n]+-- -D warnings/);assert.doesNotMatch(gate,/if:|\|\|/);
});

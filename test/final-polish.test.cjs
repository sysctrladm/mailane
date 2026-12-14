'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs');
const css=fs.readFileSync('app/style.css','utf8'),settings=fs.readFileSync('app/settings.js','utf8');
test('navigation retains neutral selection and mail rows have a blue highlight without a stripe',()=>{
 assert.equal([...css.matchAll(/--selected:(#[a-f0-9]+)/g)].map(m=>m[1]).join(','),'#e2e2e6,#3c3c40');
 assert.match(css,/\.message\.selected,\.message\.selected:hover,\.message-row:has\(\.message\.selected\)\{background:var\(--selected\);box-shadow:none\}/);
 assert.match(css,/\.folder-button\.active,\.rail-button\.active,\.settings-tab\.active,[^{}]+\{background:var\(--selected\);color:var\(--ink\)\}/);
 assert.match(css,/#messages \.message.selected,#messages \.message.selected:hover\{background:var\(--message-selected\);border-radius:5px\}/);
 assert.match(css,/--message-selected:#d7e8fb/);assert.match(css,/--message-selected:#263f5d/);
 assert.match(css,/\.message:focus,\.message:focus-visible\{outline:none;box-shadow:none\}/);
});
test('single settings reset persists both dimensions in one preference update',()=>{
 assert.equal((settings.match(/setting\('Message List Size'/g)||[]).length,1);
 assert.match(settings,/setting\('Message List Size','Restore default pane proportions\.',button\('Reset Layout',null,\(\)=>setPref\(\{list_width:null,list_height:null\}\),'outline'\)\)/);
 assert.doesNotMatch(settings,/setting\('Message List (Width|Height)'/);
});
test('pane dividers retain an always-visible grip in both orientations and keyboard focus',()=>{
 assert.match(css,/\.resize-handle::after\{[^}]*background:var\(--divider-grip\)/);
 assert.match(css,/\.resize-handle\.horizontal::after\{[^}]*width:44px;height:3px/);
 assert.match(css,/\.resize-handle:focus-visible::after\{background:var\(--keyboard-ring\)/);
});
test('held candidates also enforce strict lint and audit without enabling publication',()=>{
 const workflow=fs.readFileSync('.github/workflows/macos.yml','utf8');
 const audit=workflow.slice(workflow.indexOf('      - name: Audit locked JavaScript dependencies'),workflow.indexOf('      - name: Check Rust formatting (required)'));
 const fmt=workflow.slice(workflow.indexOf('      - name: Check Rust formatting (required)'),workflow.indexOf('      - name: Upload formatting correction if needed'));
 const lint=workflow.slice(workflow.indexOf('      - name: Enforce strict Rust lint gate'),workflow.indexOf('      - run: npm run check'));
 assert.match(audit,/npm audit --audit-level=high/);assert.match(fmt,/cargo fmt[^\n]+--check/);assert.match(fmt,/exit 1/);assert.match(lint,/cargo clippy[^\n]+-- -D warnings/);assert.doesNotMatch(audit+fmt+lint,/\|\||continue-on-error/);assert.match(workflow,/test "\$RESULTS" = 'success success success success success success success'/);assert.match(workflow,/git diff --exit-code HEAD -- src-tauri\/src src-tauri\/Cargo.lock package-lock.json/);
});

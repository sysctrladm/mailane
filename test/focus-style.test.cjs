'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs');
const css=fs.readFileSync('app/style.css','utf8');
test('bordered inputs and composite fields use a single focus border',()=>{
 assert.match(css,/input:focus,select:focus,textarea:focus,\.diagnostic-log:focus-visible\{border-color:var\(--focus-ring\);outline:none;box-shadow:none\}/);
 assert.match(css,/\.to-field \.recipient-row:focus-within\{border-color:var\(--focus-ring\)\}/);
 assert.match(css,/\.diagnostic-search:focus-within\{border-color:var\(--focus-ring\)\}/);
 assert.match(css,/\.rich-wrap:has\(\.rich-editor:focus\)\{border-color:var\(--focus-ring\)\}/);
 assert.doesNotMatch(css,/[^{}]*:focus[^{}]*\{[^{}]*outline-offset:-/);
 assert.doesNotMatch(css,/[^{}]*:focus[^{}]*\{[^{}]*box-shadow:inset/);
});
test('diagnostics folder action is a text-only standard button',()=>{
 const js=fs.readFileSync('app/diagnostics.js','utf8');
 assert.match(js,/button\('Open Logs Folder',null,\(\)=>diagnosticInvoke\('open'\),'outline diagnostic-folder'\)/);
 assert.doesNotMatch(js,/diagnostic-chevron/);
});
test('individual shortcut resets are accessible icon buttons; global reset stays labeled',()=>{
 const js=fs.readFileSync('app/settings-shortcuts.js','utf8');
 assert.match(js,/reset=button\('Reset Shortcut','refresh'/);
 assert.match(js,/'outline shortcut-reset',true\);reset.setAttribute\('aria-label','Reset Shortcut: '\+d\[2\]\)/);
 assert.match(js,/button\('Reset All to Defaults',null/);
});

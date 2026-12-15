'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs');
const ui=['ui','dialogs','accounts','settings','settings-shortcuts','composer'].map(n=>fs.readFileSync('app/'+n+'.js','utf8')).join('\n'),css=fs.readFileSync('app/style.css','utf8');
test('startup gate supports password and explicitly enabled biometric unlock',()=>{assert.match(ui,/if\(vaultState.unlocked\)await enterMailbox\(\);else showMailboxGate\(\)/);assert.match(ui,/attempt\(create\?'create':'unlock',\{password:password.value\}\)/);assert.match(ui,/!create&&vaultState.touchEnabled&&vaultState.touchAvailable/);assert.match(ui,/attempt\('unlockTouch',\{\}\)/);assert.match(ui,/if\(touch\)password.parentElement.append\(touch\)/);assert.match(ui,/n.value=''/);assert.match(css,/\.vault-touch-inline::before\{[^}]*width:1px/);});
 test('password controls are inside one border and keep independent visibility state',()=>{assert.match(ui,/l.htmlFor=n.id/);assert.match(ui,/n.type=reveal\?'text':'password'/);assert.match(ui,/eye.setAttribute\('aria-pressed',String\(reveal\)\)/);assert.match(ui,/wrap.append\(n,eye\)/);assert.match(css,/\.vault-form \.field\{margin:0/);assert.match(css,/\.vault-gate-card \.vault-form\{gap:16px\}/);assert.match(css,/\.vault-password-control:focus-within\{border-color:var\(--focus-ring\)\}/);assert.match(css,/input\[data-password-field\]:focus\{[^}]*border:0[^}]*outline:none/);});
 test('General is the default even when settings is called with an event',()=>{assert.match(ui,/function settings\(tab='General'\)\{if\(typeof tab!=='string'\)tab='General'/);});
test('locked mailbox clears rendered state and reloads the WebView',()=>{const lock=ui.slice(ui.indexOf('function lockMailboxView('),ui.indexOf('function showMailboxGate('));assert.match(lock,/rows=\[\];selected=null;conversation=null;accounts=\[\]/);assert.match(lock,/location.reload\(\)/);assert.match(lock,/classList.add\('starting'\)/);});
test('navigation footer controls have the same height and bottom inset',()=>{assert.match(ui,/button\('Settings','settings',settings,'rail-button rail-settings',true\)/);assert.match(css,/#rail,#sidebar\{padding-bottom:6px\}/);assert.match(css,/#rail \.rail-settings,#sidebar \.sync-status\{height:32px;min-height:32px;flex:0 0 32px;align-items:center\}/);});

test('compact gate has short copy and a layout-neutral empty alert',()=>{
 const gate=ui.slice(ui.indexOf('function showMailboxGate()'),ui.indexOf('function showMailboxStartupError('));
 assert.ok(gate.includes('Enter your master password to unlock Mailane.'));
 assert.ok(gate.includes('Encrypted credentials. Keep your password safe.'));
 assert.match(gate,/error.setAttribute\('role','alert'\)/);
 assert.match(css,/\.vault-gate-card \.error:empty\{position:absolute;width:1px;height:1px;min-height:0;overflow:hidden;clip-path:inset\(50%\)\}/);
 assert.match(gate,/Use at least 12 characters/);
});

 test('inline password actions remain transparent with independent keyboard focus',()=>{
 assert.match(css,/\.vault-password-control button\.icon-only:hover,\.vault-password-control button\.icon-only:focus-visible\{background:transparent;color:var\(--ink\)\}/);
 assert.match(css,/\.vault-password-control button\.icon-only:focus-visible\{outline:1px solid var\(--keyboard-ring\);outline-offset:0\}/);
 });
 test('minimal lock is shared by the unlock gate and rail',()=>{
 assert.ok(ui.includes("lock:'M7 10V7a5 5 0 0 1 10 0v3 M5 10H19Q20 10 20 11V21H4V11Q4 10 5 10Z'"));
 assert.match(ui,/if\(name==='lock'\)n.setAttribute\('class','icon-lock'\)/);
 assert.match(ui,/logo=icon\('lock'\)/);
 assert.match(css,/svg\.icon-lock\{stroke-width:1.45/);
 assert.match(css,/#rail \.rail-lock svg\{width:20px;height:20px\}/);
 });

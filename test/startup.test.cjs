'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const read=p=>fs.readFileSync(p,'utf8');
const html=read('app/index.html'),early=read('app/startup.js'),ui=read('app/ui.js'),native=read('src-tauri/src/main.rs'),css=read('app/style.css');
test('first document theme is set before CSS and before the mailbox scripts',()=>{
 assert.ok(html.indexOf('src="startup.js"')<html.indexOf('href="style.css"'));
 assert.ok(html.indexOf('href="style.css"')<html.indexOf('src="ui.js"'));
 for(const [saved,systemDark,expected] of [['dark',false,'dark'],['light',true,'light'],['system',true,'dark'],['system',false,'light'],['invalid',true,'dark'],[null,false,'light'],[Error('Disabled'),true,'dark']]){
  const document={documentElement:{dataset:{}}};
  vm.runInNewContext(early,{document,localStorage:{getItem(k){assert.equal(k,'mailane-gate-theme');if(saved instanceof Error)throw saved;return saved;}},matchMedia:()=>({matches:systemDark}),window:{setTimeout(){}}});
  assert.equal(document.documentElement.dataset.theme,expected);
 }
});
test('startup fallback retains locked display and does not replace a prepared gate',()=>{
 for(const [starting,hidden,expected] of [[true,true,true],[true,false,false],[false,true,false]]){
  let timeout,rendered=false;
  const makeNode=()=>({setAttribute(){},addEventListener(){}});
  const gate={hidden,replaceChildren(message,retry){rendered=true;assert.equal(message.textContent,'Unable to open Mailane.');assert.equal(retry.textContent,'Retry');}};
  const document={documentElement:{dataset:{}},body:{classList:{contains:()=>starting}},getElementById:()=>gate,createElement:makeNode};
  vm.runInNewContext(early,{document,localStorage:{getItem:()=>null},matchMedia:()=>({matches:false}),window:{setTimeout(fn){timeout=fn;}}});
  timeout();assert.equal(rendered,expected);
  if(expected)assert.equal(gate.hidden,false);
 }
});
test('startup readiness waits for native theme and tolerates failed show',async()=>{
 const fn=ui.slice(ui.indexOf('async function revealStartupWindow()'),ui.indexOf('let preferenceTail='));
 let resolveTheme;const calls=[],nativeThemeTail=new Promise(r=>resolveTheme=r);
 const context=vm.createContext({api:{startupReady:async()=>calls.push('show')},nativeThemeTail,console});
 vm.runInContext(fn,context);
 const pending=context.revealStartupWindow();await Promise.resolve();assert.deepEqual(calls,[]);
 resolveTheme();await pending;assert.deepEqual(calls,['show']);
 context.api.startupReady=async()=>{throw Error('failed');};context.console={error:()=>calls.push('error')};
 await context.revealStartupWindow();assert.deepEqual(calls,['show','error']);
});
test('native initial reveal is one-shot and follows existing geometry restoration',()=>{
 const config=JSON.parse(read('src-tauri/tauri.conf.json'));
 assert.equal(config.app.windows.find(w=>w.label==='main').visible,false);
 const setup=native.slice(native.indexOf('.setup(move |app|'),native.indexOf('.on_window_event'));
 assert.ok(setup.indexOf('geometry.restore(&window)')<setup.indexOf('reveal_startup_window(&startup_handle)'));
 assert.match(setup,/app.manage\(StartupWindow::default\(\)\)/);
 assert.match(setup,/Duration::from_secs\(10\)/);
 const reveal=native.slice(native.indexOf('fn reveal_startup_window'),native.indexOf('fn quit_confirmed'));
 assert.match(reveal,/if state\.0\.swap\(true, Ordering::AcqRel\) \{\s*return Ok\(\(\)\)/);
 assert.match(reveal,/window\.show\(\)/);assert.match(reveal,/window\.show\(\)[\s\S]*window\.set_focus\(\)/);assert.doesNotMatch(reveal,/unminimize|vault reload.*unlock|backend|.store.lock/);
 assert.match(native,/generate_handler!\[[\s\S]*startup_ready,/);
});
test('vault gate and error paths are prepared before revealing, and initial render is not animated',()=>{
 assert.match(ui,/vaultState=await api.vault\('status'\);if\(vaultState.unlocked\)await enterMailbox\(\);else showMailboxGate\(\);await revealStartupWindow\(\)/);
 assert.match(ui,/showMailboxStartupError\(e\);await revealStartupWindow\(\)/);
 const render=ui.match(/^function render\(\).*$/m)[0];
 assert.match(render,/if\(api&&!vaultState.unlocked\)return/);
 assert.match(render,/applyAppearance\(\);applyWidths\(\)/);
 assert.match(render,/locateMessageDivider\(\);document.body.classList.remove\('starting'\)/);
 assert.match(css,/body.starting[^{}]*\{animation:none!important;transition:none!important\}/);
 assert.match(css,/body.vault-resume-check > :not\(#vault-gate\)\{visibility:hidden!important\}/);
});
test('startup bridge invokes only the one-shot native command',async()=>{
 const calls=[],window={__TAURI__:{core:{invoke:async(...args)=>calls.push(args)}}};
 vm.runInNewContext(read('app/bridge.js'),{window});
 await window.mailAPI.startupReady();assert.deepEqual(calls,[['startup_ready']]);
});

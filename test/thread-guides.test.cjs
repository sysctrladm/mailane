'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs');
const css=fs.readFileSync('app/style.css','utf8'),ui=fs.readFileSync('app/ui.js','utf8');
test('conversation decorations are non-interactive and use dashed guides with circular junctions',()=>{
 assert.match(css,/\.thread-guide\{[^}]*pointer-events:none/);
 assert.match(css,/\.thread-guide\.incoming::after\{[^}]*border:1px solid currentColor;[^}]*border-radius:50%/);
 assert.match(css,/\.thread-guide\.incoming::before\{[^}]*inset-block-end:50%/);
 assert.match(css,/\.thread-guide\.incoming\.continues::before\{inset-block-end:0/);
 assert.doesNotMatch(css,/thread-gutter[^{}]*\{[^}]*dotted/);
 assert.match(ui,/el\.setAttribute\('aria-hidden','true'\)/);
 assert.match(ui,/fingerprint=JSON\.stringify\(\[count,first,closed,key,depth,guideAncestors,guideContinues,guideChildren,guideLast,repeatSubject/);
});
test('thread avatar slot stays fixed and subjects stay visible for repeated replies',()=>{
 assert.match(css,/#messages \.message \.avatar\{width:28px;height:28px/);
 assert.doesNotMatch(css,/\.message-row\.thread-repeat-subject/);
 assert.match(css,/\.thread-guide\.incoming::before\{[^}]*border-inline-start:1px dashed currentColor/);
 assert.match(css,/\.message-row\.thread-group\.thread-end\{border-bottom-color:transparent\}/);
 assert.match(ui,/b\.setAttribute\('aria-label',`\$\{sender\}: \$\{m\.subject\}/);
});

const vm=require('node:vm'),settings=fs.readFileSync('app/settings.js','utf8'),rust=fs.readFileSync('src-tauri/src/main.rs','utf8');
test('message avatars and previews are independent opt-in preferences, including legacy defaults',()=>{
 const ctx=vm.createContext({});vm.runInContext(ui.slice(ui.indexOf('function messageListOptions('),ui.indexOf('function list(){')),ctx);
 const options=p=>JSON.parse(JSON.stringify(ctx.messageListOptions(p)));
 assert.deepEqual(options({}),{avatars:false,preview:false});
 assert.deepEqual(options({show_sender_avatars:true}),{avatars:true,preview:false});
 assert.deepEqual(options({show_message_preview:true}),{avatars:false,preview:true});
 assert.deepEqual(options({show_sender_avatars:'true',show_message_preview:1}),{avatars:false,preview:false});
 assert.match(rust,/#\[serde\(default\)\]\s+show_sender_avatars: bool/);
 assert.match(rust,/show_sender_avatars: false,\s+show_message_preview: false/);
 assert.match(settings,/appearanceToggle\('Show Sender Avatars','show_sender_avatars'\)/);
 assert.match(settings,/appearanceToggle\('Show Message Preview','show_message_preview'\)/);
});
test('row reconciliation includes both display choices and repeated subjects survive hidden previews',()=>{
 assert.match(ui,/repeatSubject,avatars,preview,prefs.sender_email_only,allAccounts\(\),allAccounts\(\)\?accounts\.find[^,]+,info.visibleCount/);
 assert.doesNotMatch(ui,/thread-repeat-subject/);
 assert.match(ui,/if\(preview\)content.append\(directional\('div','preview'/);
 assert.match(ui,/if\(avatars\)b.append\(avatar\(m\)\)/);
 assert.doesNotMatch(ui,/message-check|message-leading/);
});
test('subject arrow remains separately keyboard accessible without a leading gutter',()=>{
 assert.match(ui,/if\(hasToggle\)subjectLine.classList.add\('subject-with-toggle'\)/);
 assert.match(ui,/wrap.append\(toggle\);\}wrap.append\(b\)/);
 assert.doesNotMatch(ui,/node\('span','thread-gutter'\)/);
 assert.match(css,/\.subject-with-toggle\{padding-inline-start:20px\}/);
 assert.match(css,/\.thread-toggle\{position:absolute;z-index:2/);
 assert.doesNotMatch(css,/message-check|message-leading/);
});

test('native preview smoke checks exercise both settings in every density without computing style on absent nodes',async()=>{
 const smoke=fs.readFileSync('app/smoke.js','utf8');
 const start=smoke.indexOf("  stage='message preview and density preferences';"),end=smoke.indexOf('  const handle=',start);
 assert.ok(start>=0&&end>start);
 const block=smoke.slice(start,end);
 async function exercise(bug){
  let prefs={},calls=[],styleCalls=0;
  const visible={getBoundingClientRect:()=>({height:15})};
  const ctx=vm.createContext({stage:'',assert:(ok,msg)=>assert.ok(ok,msg),
   setPref:async p=>{prefs={...p};calls.push({...p});return true;},
   document:{body:{classList:{contains:k=>!!prefs[k]}},querySelector:()=>({querySelector:()=>prefs.show_message_preview&&!bug?visible:null})},
   getComputedStyle:el=>{assert.equal(el,visible);styleCalls++;return {display:'block'};},api:{state:async()=>({prefs})}});
  await vm.runInContext('(async()=>{'+block+'})()',ctx);
  return {calls,styleCalls};
 }
 const {calls,styleCalls}=await exercise(false);
 assert.deepEqual(calls.map(p=>[p.compact,p.spacious,p.show_message_preview]),[[true,false,false],[true,false,true],[false,false,false],[false,false,true],[false,true,false],[false,true,true],[true,false,false]]);
 assert.equal(styleCalls,3);
 await assert.rejects(exercise(true),/Enabled preview missing: compact/);
});

test('sender display is a persisted opt-in address mode with safe fallbacks',()=>{
 const ctx=vm.createContext({});vm.runInContext(ui.slice(ui.indexOf('function senderDisplay('),ui.indexOf('function list(){')),ctx);
 const m={from:'Sender Name',address:'sender@example.invalid'};
 assert.equal(ctx.senderDisplay(m),'Sender Name');assert.equal(ctx.senderDisplay(m,true),m.address);
 assert.equal(ctx.senderDisplay({address:m.address}),m.address);assert.equal(ctx.senderDisplay({from:m.from},true),m.from);
 assert.equal(ctx.senderDisplay({}),'Unknown Sender');
 assert.match(rust,/#\[serde\(default\)\]\s+sender_email_only: bool/);
 assert.match(rust,/sender_email_only: false/);
 assert.match(settings,/new Option\('Resolved Name','name'\),new Option\('Email Address','email'\)/);
 assert.match(settings,/show_sender_avatars:false,show_message_preview:false,sender_email_only:false/);
});
test('sound preview has valid path coordinates and a labeled integrated control',()=>{
 assert.match(ui,/play:'M8 5l12 7-12 7z'/);
 assert.match(settings,/button\('Preview Sound','play'/);
 assert.match(css,/\.notification-sound-controls \.notification-play\{[^}]*border-inline-start:1px solid var\(--line\)/);
});

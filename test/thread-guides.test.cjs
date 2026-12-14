'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs');
const css=fs.readFileSync('app/style.css','utf8'),ui=fs.readFileSync('app/ui.js','utf8');
test('conversation decorations are non-interactive and use solid hollow junctions',()=>{
 assert.match(css,/\.thread-guide\{[^}]*pointer-events:none/);
 assert.match(css,/\.thread-guide\.incoming::after\{[^}]*border:1px solid currentColor;[^}]*border-radius:50%/);
 assert.match(css,/\.thread-guide\.incoming::before\{[^}]*inset-block-end:50%/);
 assert.match(css,/\.thread-guide\.incoming\.continues::before\{inset-block-end:0/);
 assert.doesNotMatch(css,/thread-gutter[^{}]*\{[^}]*dotted/);
 assert.match(ui,/el\.setAttribute\('aria-hidden','true'\)/);
 assert.match(ui,/fingerprint=JSON\.stringify\(\[count,first,closed,key,depth,guideAncestors,guideContinues,guideChildren,guideLast,repeatSubject/);
});
test('thread avatar slot stays fixed and subject hiding is scoped to repeated replies',()=>{
 assert.match(css,/\.message-row\.thread-group \.message-leading\{width:28px;height:28px/);
 assert.match(css,/\.message-row\.thread-repeat-subject \.subject-line\{display:none\}/);
 assert.match(css,/\.message-row\.thread-repeat-subject \.preview\{display:block/);
 assert.match(css,/\.message-row\.thread-group\.thread-end\{border-bottom-color:var\(--line\)\}/);
 assert.match(ui,/b\.setAttribute\('aria-label',`\$\{m\.from\}: \$\{m\.subject\}/);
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
 assert.match(ui,/repeatSubject,avatars,preview,info.visibleCount/);
 assert.match(ui,/repeatSubject&&preview\?' thread-repeat-subject'/);
 assert.match(ui,/if\(preview\)content.append\(directional\('div','preview'/);
 assert.match(ui,/if\(avatars\)\{leading.append\(avatar\(m\),check\);b.append\(leading\);\}else\{leading.append\(check\);line.append\(leading\);\}/);
});
test('subject arrow remains separately keyboard accessible without a leading gutter',()=>{
 assert.match(ui,/if\(hasToggle\)subjectLine.classList.add\('subject-with-toggle'\)/);
 assert.match(ui,/wrap.append\(toggle\);\}wrap.append\(b\)/);
 assert.doesNotMatch(ui,/node\('span','thread-gutter'\)/);
 assert.match(css,/\.subject-with-toggle\{padding-inline-start:20px\}/);
 assert.match(css,/\.thread-toggle\{position:absolute;z-index:2/);
 assert.match(css,/\.message.no-avatar \.line \.message-leading\{width:17px;height:17px/);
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

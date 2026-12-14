'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const ui=fs.readFileSync('app/ui.js','utf8'),rich=fs.readFileSync('app/rich.js','utf8'),css=fs.readFileSync('app/style.css','utf8');
const run=(s,a,b)=>{const ctx=vm.createContext({});vm.runInContext(s.slice(s.indexOf(a),s.indexOf(b)),ctx);return ctx;};
test('safe HTML geometry rejects resource and unbounded lengths',()=>{
 const c=run(rich,'function safeMailLength(','function preserveMailLayout(');
 for(const v of ['100%','640','12px','2em','0','24pt'])assert.equal(c.safeMailLength(v),true,v);
 for(const v of ['url(https://example.invalid)','calc(100% - 1px)','999999px','101%','-1px','1vh','expression(foo)',''])assert.equal(c.safeMailLength(v),false,v);
 assert.equal(c.safeMailLength('100em',12,false),false);
 assert.doesNotMatch(css,/\.rich-mail td,\.rich-mail th\{border:/);
 assert.match(rich,/if\(!options.outgoing\)preserveMailLayout/);
});
test('today uses local time and original sender presentation is restored',()=>{
 const c=run(ui,'function date(','function clearBulk(');
 const d=new Date(2026,11,14,10,0),yesterday=new Date(2026,11,13,10,0);
 assert.equal(c.date(d,d),d.toLocaleTimeString(undefined,{hour:'numeric',minute:'2-digit'}));
 assert.equal(c.date(yesterday,d),yesterday.toLocaleDateString(undefined,{month:'short',day:'numeric'}));
 assert.doesNotMatch(ui,/senderIdentity|quickFilter|readingDirection|show_toolbar_labels/);
 assert.match(ui,/meta.append\(directional\('bdi','',m.from\),node\('div','meta',m.address\)\)/);
 assert.match(css,/#messages:focus,#messages:focus-visible\{outline:none;box-shadow:none\}/);
});
test('release test hold is explicit and notification choices are bounded',()=>{
 const rust=fs.readFileSync('src-tauri/src/main.rs','utf8'),sync=fs.readFileSync('src-tauri/src/sync.rs','utf8');
 assert.match(rust,/NOTIFICATION_TONES\.contains\(&tone\)/);
 assert.match(sync,/if p.notification_sound \{\s*let tone = p.notification_tone.as_str\(\);\s*n = n.sound\(if crate::NOTIFICATION_TONES.contains\(&tone\)/);
 // Release hold itself may be removed only after the user approves the test.
 assert.match(fs.readFileSync('.github/workflows/macos.yml','utf8'),/if \[\[ -f build\/RELEASE-HOLD \]\]; then echo "release_ready=false"/);
});

test('sound preview only accepts fixed system sounds and is isolated from preference writes',()=>{
 const rust=fs.readFileSync('src-tauri/src/main.rs','utf8'),sync=fs.readFileSync('src-tauri/src/sync.rs','utf8'),bridge=fs.readFileSync('app/bridge.js','utf8');
 assert.match(rust,/if op == "previewSound" \{[\s\S]*?NOTIFICATION_TONES.contains\(&tone\)/);
 assert.match(sync,/Command::new\("\/usr\/bin\/afplay"\)\s*\.arg\(path\)/);
 assert.match(bridge,/previewSound: tone => call\('previewSound', \{tone\}\)/);
});

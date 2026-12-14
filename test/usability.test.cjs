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
test('sender identity never duplicates email addresses and today uses local time',()=>{
 const c=run(ui,'function date(','function clearBulk(');const result=m=>JSON.parse(JSON.stringify(c.senderIdentity(m)));
 assert.deepEqual(result({from:'Notice VM Account',address:'notice@example.invalid'}),{name:'Notice VM Account',address:'notice@example.invalid'});
 assert.deepEqual(result({from:'Notice@EXAMPLE.invalid',address:'notice@example.invalid'}),{name:'Notice@EXAMPLE.invalid',address:''});
 assert.deepEqual(result({address:'notice@example.invalid'}),{name:'notice@example.invalid',address:''});
 const d=new Date(2026,11,14,10,0),yesterday=new Date(2026,11,13,10,0);
 assert.equal(c.date(d,d),d.toLocaleTimeString(undefined,{hour:'numeric',minute:'2-digit'}));
 assert.equal(c.date(yesterday,d),yesterday.toLocaleDateString(undefined,{month:'short',day:'numeric'}));
 assert.equal(c.matchesQuickFilter({attachments:[{cid:'inline'}]},'attachments'),false);
 assert.equal(c.matchesQuickFilter({attachments:[{name:'report.pdf'}]},'attachments'),true);
 assert.equal(c.matchesQuickFilter({star:true},'todo'),true);
 assert.equal(c.matchesQuickFilter({},'todo'),false);
});
test('release test hold is explicit and notification choices are bounded',()=>{
 const rust=fs.readFileSync('src-tauri/src/main.rs','utf8'),sync=fs.readFileSync('src-tauri/src/sync.rs','utf8');
 assert.match(rust,/NOTIFICATION_TONES\.contains\(&tone\)/);
 assert.match(sync,/if p.notification_sound \{\s*let tone = p.notification_tone.as_str\(\);\s*n = n.sound\(if crate::NOTIFICATION_TONES.contains\(&tone\)/);
 // Release hold itself may be removed only after the user approves the test.
 assert.match(fs.readFileSync('.github/workflows/macos.yml','utf8'),/if \[\[ -f build\/RELEASE-HOLD \]\]; then echo "release_ready=false"/);
});

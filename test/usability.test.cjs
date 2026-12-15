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
test('release hold guard is retained and notification choices are bounded',()=>{
 const rust=fs.readFileSync('src-tauri/src/main.rs','utf8'),sync=fs.readFileSync('src-tauri/src/sync.rs','utf8');
 assert.match(rust,/NOTIFICATION_TONES\.contains\(&tone\)/);
 assert.match(sync,/if p.notification_sound && index == 0 \{\s*n = n.sound\(notification_file\(&p.notification_tone\).unwrap_or\("default"\)\)/);
 // Keep the release hold mechanism available for future test builds.
 assert.match(fs.readFileSync('.github/workflows/macos.yml','utf8'),/if \[\[ -f build\/RELEASE-HOLD \]\]; then echo "release_ready=false"/);
});

test('sound preview is bounded to fixed bundled sounds and native alert',()=>{
 const rust=fs.readFileSync('src-tauri/src/main.rs','utf8'),sync=fs.readFileSync('src-tauri/src/sync.rs','utf8'),bridge=fs.readFileSync('app/bridge.js','utf8');
 assert.match(rust,/if op == "previewSound" \{[\s\S]*?NOTIFICATION_TONES.contains\(&tone\)/);
 assert.match(sync,/Command::new\("\/usr\/bin\/afplay"\)\s*\.arg\(path\)/);
 assert.match(sync,/let path = notification_resource_path\(file\)\?;/);
 assert.doesNotMatch(sync,/\.resource_dir\(\)/);
 const native=fs.readFileSync('src-tauri/src/vault_native.m','utf8');
 assert.match(native,/\[\[NSBundle mainBundle\] URLForResource:name withExtension:nil\]/);
 assert.match(native,/url\.isFileURL && \[url getFileSystemRepresentation:buffer maxLength:capacity\]/);
 assert.match(sync,/if !path\.is_file\(\) \{[\s\S]*?if smoke \{/);
 assert.match(fs.readFileSync('app/smoke.js','utf8'),/stage='notification resource preview: '\+option\.value;\s*assert\(await api\.previewSound\(option\.value\)/);
 assert.match(sync,/mailane_preview_system_alert\(\)/);
 assert.match(sync,/PREVIEW_SOUND\s*\.try_lock\(\)/);
 assert.match(sync,/child.kill\(\)/);
 assert.match(rust,/deserialize_with = "deserialize_notification_tone"/);
 assert.match(rust,/fn default_notification_tone\(\) -> String \{\s*"default".into\(\)/);
 assert.match(fs.readFileSync('src-tauri/src/vault_native.m','utf8'),/void mailane_preview_system_alert\(void\)[\s\S]*?NSBeep\(\)/);
 assert.match(bridge,/previewSound: tone => call\('previewSound', \{tone\}\)/);
});

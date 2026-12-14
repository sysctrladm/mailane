'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');const os=require('node:os');const path=require('node:path');const {spawnSync}=require('node:child_process');const {createHash}=require('node:crypto');
const script=path.resolve('build/publish-release.sh');
function fixture(t){
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'mailane-release-'));t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 const work=path.join(dir,'work'),remote=path.join(dir,'remote.git'),bin=path.join(dir,'bin');fs.mkdirSync(work);fs.mkdirSync(bin);
 const run=(cmd,args,cwd=work,env=process.env)=>spawnSync(cmd,args,{cwd,env,encoding:'utf8'});
 const git=(...args)=>{const r=run('git',args);assert.equal(r.status,0,r.stderr);return r.stdout.trim();};
 git('init','-q','--initial-branch=main');git('config','user.email','ci@example.invalid');git('config','user.name','CI');git('commit','--allow-empty','-qm','Initial');const sha=git('rev-parse','HEAD');
 git('init','--bare','-q',remote);git('remote','add','origin',remote);git('push','-q','origin','main');
 fs.writeFileSync(path.join(work,'RELEASE-NOTES.md'),'# Mailane v0.4.1\nTest release.\n');const release=path.join(work,'release');fs.mkdirSync(release);const dmg='Mailane-0.4.1-universal.dmg',bytes='test dmg bytes';fs.writeFileSync(path.join(release,dmg),bytes);fs.writeFileSync(path.join(release,'SHA256SUMS.txt'),createHash('sha256').update(bytes).digest('hex')+'  '+dmg+'\n');
 const callLog=path.join(dir,'calls');fs.writeFileSync(path.join(bin,'gh'),'#!/bin/bash\nset -eu\nif [[ "$1" == api ]]; then [[ "${API_FAIL:-0}" != 1 ]] || exit 1; printf "%s\\n" "${RELEASES:-}"; else printf "%s\\n" "$*" >> "$CALL_LOG"; fi\n',{mode:0o700});
 // macOS ships shasum rather than GNU sha256sum.
 fs.writeFileSync(path.join(bin,'sha256sum'),'#!/bin/bash\nexec shasum -a 256 "$@"\n',{mode:0o700});
 const publish=(overrides={})=>run('bash',[script],work,{...process.env,PATH:bin+path.delimiter+process.env.PATH,VERSION:'0.4.1',GITHUB_SHA:sha,GITHUB_REF:'refs/heads/main',GITHUB_REPOSITORY:'example/mailane',CALL_LOG:callLog,...overrides});
 const called=()=>fs.existsSync(callLog)?fs.readFileSync(callLog,'utf8'):'';
 return {git,sha,publish,called,release,dmg,work,tag:()=>git('ls-remote','origin','refs/tags/v0.4.1')};
}
test('successful release tags the tested commit and uploads only the DMG after checksum verification',t=>{const f=fixture(t),r=f.publish();assert.equal(r.status,0,r.stderr);assert.equal(f.tag(),f.sha+'\trefs/tags/v0.4.1');assert.match(f.called(),/release create v0\.4\.1 release\/Mailane-Universal\.dmg --repo.*--verify-tag.*--notes \*\*Full Changelog\*\*: https:\/\/github\.com\/example\/mailane\/commits\/v0\.4\.1/);assert.doesNotMatch(f.called(),/SHA256SUMS/);});
test('published versions are never overwritten',t=>{const f=fixture(t),r=f.publish({RELEASES:'v0.4.1\tfalse'});assert.equal(r.status,0,r.stderr);assert.match(r.stdout,/already published/);assert.equal(f.called(),'');assert.equal(f.tag(),'');});
test('a conflicting unpublished tag stops release',t=>{const f=fixture(t);f.git('commit','--allow-empty','-qm','Other');const other=f.git('rev-parse','HEAD');f.git('push','origin',other+':refs/tags/v0.4.1');f.git('checkout','--detach',f.sha);const r=f.publish();assert.notEqual(r.status,0);assert.match(r.stdout,/different commit/);assert.equal(f.called(),'');assert.equal(f.tag(),other+'\trefs/tags/v0.4.1');});
test('an existing matching annotated tag can be published',t=>{const f=fixture(t);f.git('tag','-a','v0.4.1','-m','Release');f.git('push','origin','v0.4.1');const r=f.publish();assert.equal(r.status,0,r.stderr);assert.match(f.called(),/release create/);});
test('stale main builds never publish',t=>{const f=fixture(t);f.git('commit','--allow-empty','-qm','New main');f.git('push','origin','main');f.git('checkout','--detach',f.sha);const r=f.publish();assert.equal(r.status,0,r.stderr);assert.match(r.stdout,/outdated release/);assert.equal(f.called(),'');assert.equal(f.tag(),'');});
test('checksum failure prevents publishing',t=>{const f=fixture(t);fs.appendFileSync(path.join(f.release,f.dmg),'modified');assert.notEqual(f.publish().status,0);assert.equal(f.called(),'');assert.equal(f.tag(),'');});
test('draft release and API error fail closed',t=>{const f=fixture(t);assert.notEqual(f.publish({RELEASES:'v0.4.1\ttrue'}).status,0);assert.notEqual(f.publish({API_FAIL:'1'}).status,0);assert.equal(f.called(),'');assert.equal(f.tag(),'');});

test('release hold independently prevents publishing and tagging',t=>{const f=fixture(t);fs.mkdirSync(path.join(f.work,'build'));fs.writeFileSync(path.join(f.work,'build','RELEASE-HOLD'),'Pending migration');const r=f.publish();assert.notEqual(r.status,0);assert.match(r.stdout,/blocked by build\/RELEASE-HOLD/);assert.equal(f.called(),'');assert.equal(f.tag(),'');});

test('missing or wrong-version public release notes prevent tagging and publishing',t=>{const f=fixture(t),notes=path.join(f.work,'RELEASE-NOTES.md');fs.writeFileSync(notes,'# Mailane v0.0.0\n');assert.notEqual(f.publish().status,0);assert.equal(f.tag(),'');fs.unlinkSync(notes);assert.notEqual(f.publish().status,0);assert.equal(f.called(),'');assert.equal(f.tag(),'');});

test('release metadata, public documentation and approved fingerprint dimensions agree',()=>{
 const pkg=JSON.parse(fs.readFileSync('package.json','utf8')),lock=JSON.parse(fs.readFileSync('package-lock.json','utf8'));
 const conf=JSON.parse(fs.readFileSync('src-tauri/tauri.conf.json','utf8'));
 const manifest=fs.readFileSync('src-tauri/Cargo.toml','utf8'),cargoLock=fs.readFileSync('src-tauri/Cargo.lock','utf8');
 const version=pkg.version;
 assert.equal(lock.version,version);assert.equal(lock.packages[''].version,version);assert.equal(conf.version,version);
 assert.equal(manifest.match(/^version = "([^"]+)"$/m)?.[1],version);
 assert.equal(cargoLock.match(/^name = "mailane"\nversion = "([^"]+)"$/m)?.[1],version);
 assert.equal(fs.readFileSync('RELEASE-NOTES.md','utf8').split('\n')[0],'# Mailane v'+version);
 assert.ok(fs.readFileSync('README.md','utf8').includes('alt="Version '+version+'"'));
 assert.ok(fs.readFileSync('app/settings.js','utf8').includes("'Version "+version+"'"));
 const css=fs.readFileSync('app/style.css','utf8');
 assert.match(css,/\.vault-touch-inline svg\{width:20px;height:20px;flex:none;stroke-width:1\.0\}/);
 assert.match(css,/\.vault-touch-inline\.icon-only\{[^}]*flex-basis:36px;width:36px/);
});

test('new bundle identity retains the original encrypted profile directory',()=>{
 const config=JSON.parse(fs.readFileSync('src-tauri/tauri.conf.json','utf8'));
 assert.equal(config.identifier,'ir.rootprompt.mailane');
 const main=fs.readFileSync('src-tauri/src/main.rs','utf8');
 assert.match(main,/let support = app\.path\(\)\.data_dir\(\)\?;\s*support\.join\("com\.mailane\.desktop"\)\.join\("v3"\)/);
 assert.doesNotMatch(main,/app\.path\(\)\.app_data_dir\(\)/);
 const workflow=fs.readFileSync('.github/workflows/macos.yml','utf8');
 assert.equal((workflow.match(/Print CFBundleIdentifier[^\n]*ir\.rootprompt\.mailane/g)||[]).length,2);
});
test('minimal release links to the highest earlier published stable release and uploads identical bytes',t=>{
 const f=fixture(t),r=f.publish({RELEASES:'v0.5.0\tfalse\tfalse\nv0.4.0\tfalse\tfalse\nv0.3.9\tfalse\tfalse\nv0.4.0-rc.1\tfalse\ttrue\nv0.4.0-draft\ttrue\tfalse'});assert.equal(r.status,0,r.stderr);assert.match(f.called(),/compare\/v0\.4\.0\.\.\.v0\.4\.1/);assert.deepEqual(fs.readFileSync(path.join(f.release,'Mailane-Universal.dmg')),fs.readFileSync(path.join(f.release,f.dmg)));assert.doesNotMatch(f.called(),/SHA256SUMS|notes-file/);
});

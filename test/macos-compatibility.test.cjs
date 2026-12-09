'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const read=p=>fs.readFileSync(p,'utf8');
test('macOS 15 deployment target is consistent across the native application, workflow and documentation',()=>{
 assert.equal(JSON.parse(read('src-tauri/tauri.conf.json')).bundle.macOS.minimumSystemVersion,'15.0');
 assert.match(read('src-tauri/build.rs'),/-mmacosx-version-min=15\.0/);
 assert.match(read('.github/workflows/macos.yml'),/MACOSX_DEPLOYMENT_TARGET: "15\.0"/);
 assert.match(read('.github/workflows/encryption-probe.yml'),/MACOSX_DEPLOYMENT_TARGET: '15\.0'/);
 assert.match(read('README.md'),/macOS 15 Sequoia or later/);
 assert.match(read('RELEASE-NOTES.md'),/minimum operating system is macOS 15 Sequoia/);
});
test('public release requires smoke tests of the same universal DMG on both architectures and macOS versions',()=>{
 const workflow=read('.github/workflows/macos.yml');
 const native=workflow.split('  native-test:\n')[1].split('  release:\n')[0];
 for(const [runner,arch,major] of [['macos-15','arm64','15'],['macos-15-intel','x86_64','15'],['macos-26','arm64','26'],['macos-26-intel','x86_64','26']]){
  assert.ok(native.includes(`runner: ${runner}\n            arch: ${arch}\n            major: '${major}'`));
 }
 assert.match(native,/fail-fast: false/);assert.match(native,/runs-on: \$\{\{ matrix.runner \}\}/);
 assert.match(native,/name: Mailane-v\$\{\{ needs.build.outputs.version \}\}-universal/);
 assert.match(native,/test "\$\(uname -m\)" = "\$EXPECTED_ARCH"/);
 assert.match(native,/--smoke-test/);
 assert.match(workflow,/needs: \[build, native-test, dependency-audit\]/);
 assert.match(workflow,/Print LSMinimumSystemVersion/);
 assert.match(workflow,/otool -arch "\$ARCH" -l "\$BIN"/);
});

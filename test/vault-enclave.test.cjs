'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs');
const source=p=>fs.readFileSync(p,'utf8');
test('biometric bridge uses hardware private key and actual cryptographic wrapping, not authentication-only bypass',()=>{const swift=source('src-tauri/src/vault_enclave.swift'),rust=source('src-tauri/src/vault.rs').replace(/\s+/g,'');assert.match(swift,/SecureEnclave\.P256\.KeyAgreement\.PrivateKey/);assert.match(swift,/\.privateKeyUsage, \.biometryCurrentSet/);assert.match(swift,/sharedSecretFromKeyAgreement/);assert.match(swift,/AES\.GCM\.open/);assert.match(swift,/AES\.GCM\.seal/);assert.match(swift,/hkdfDerivedSymmetricKey/);assert.doesNotMatch(swift,/SecItem(Add|CopyMatching)/);assert.match(rust,/native::retrieve\(&f.id,&record\)/);assert.match(rust,/disable_touch\(&mutself,password:&str\)/);assert.match(rust,/f\.biometric=None/);});
test('password typography excludes Persian font and settings navigation uses consistent icons',()=>{const css=source('app/style.css'),ui=['ui','dialogs','accounts','settings','settings-shortcuts','composer'].map(n=>source('app/'+n+'.js')).join('\n');assert.match(css,/\.field input\[dir\]:not\(\[type="password"\]\)/);assert.match(css,/input\[type="password"\]\{font-family:-apple-system/);assert.match(ui,/\['Credential Vault','lock'\]/);assert.match(ui,/for\(const \[name,ic\] of settingsNavigation\)/);});
test('both architecture-specific Swift builds are configured with macOS 12 deployment target',()=>{const build=source('src-tauri/build.rs').replace(/\s+/g,'');assert.match(build,/"aarch64"=>"arm64","x86_64"=>"x86_64"/);assert.match(build,/apple-macosx12\.0/);assert.match(build,/"-emit-library","-static"/);assert.match(build,/vault_enclave\.swift/);});
test('enrollment wraps with the public key and verifies using one biometric private-key operation',()=>{
 const swift=source('src-tauri/src/vault_enclave.swift'),rust=source('src-tauri/src/vault.rs').replace(/\s+/g,'');
 const wrap=swift.slice(swift.indexOf('public func wrap('),swift.indexOf('public func unwrap(')),unwrap=swift.slice(swift.indexOf('public func unwrap('));
 assert.match(wrap,/peer\.sharedSecretFromKeyAgreement\(with: enclave\.publicKey\)/);
 assert.doesNotMatch(wrap,/enclave\.sharedSecretFromKeyAgreement|evaluatePolicy\(/);
 assert.match(unwrap,/enclave\.sharedSecretFromKeyAgreement\(with: peer\)/);
 assert.match(swift,/touchIDAuthenticationAllowableReuseDuration = 0/);
 assert.match(rust,/letchecked=native::retrieve\(&f.id,&record\)\?;if&\*checked!=&\*o.key/);
 assert.match(rust,/letchecked=native::retrieve\(&next.id,&record\)\?;if&\*checked!=&\*opened.key/);
});

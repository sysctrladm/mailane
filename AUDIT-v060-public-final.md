# Mailane v0.6.0 — consolidated public-release candidate review

## Baseline and scope

Reconstructed the latest accepted development tree using the previous standalone patches, including Local Vault/Todo and lockfile resolver. The supplied resolver CI log identifies commit `124c568ff8a10b6ebd97f190562b69f3923f1e2e`; its native build and dependency audit were deliberately skipped. This patch does not change manifests or lockfiles. Commit the CI-generated Cargo.lock separately. This is a source review and candidate, not an independent security certification or proof of native compilation.

## Changes

- Protect file-dialog completion and credential import/export with the unlocked-session generation, and reject export targets within the live profile. Private temporary attachment output is renamed on success. A pending local file write may briefly delay locking while the store mutex is held. Exports and attachments intentionally saved outside the encrypted profile are not automatically encrypted.
- Verify the active vault identity and secrets before password rewrapping. Prevent password changes from accepting a substituted vault. Preserve the existing database key.
- Remove obsolete partial-vault network cancellation distinctions; cancel all registered sessions on lock. Serialize folder-list updates with folder mutations, reconcile confirmed folder changes and reject stale account responses. Concurrent folder operations may need to be retried after the current operation finishes; an accepted server mutation cannot be undone by cancellation.
- Persist ordinary preferences without copying the entire cached mailbox. Serialize frontend writes and preserve newer settings if older writes fail. Cache only the nonsensitive quit-confirmation boolean outside encrypted storage for locked startup; the encrypted preference is authoritative after unlock. Cache write errors do not replace the encrypted preference.
- Improve startup error presentation in the WebView, reduce repeated live message-list indexing, and remove an unnecessary window permission. Native initialization failures before the WebView are not all covered by the recovery screen.
- Replace obsolete manual acceptance instructions. Include public README backup guidance and release notes. The public release publishes only the DMG; checksums remain internal for integrity verification. Collect independent CI validation failures in one run while keeping all checks mandatory, and test that removing the release hold does not itself break the regression suite.

## Validation and release gates

Local Node.js syntax checks and the complete JavaScript/Python suites are available. Native Rust compiler, rustfmt, Clippy, macOS WebKit, generated editor bundle, real IMAP/SMTP and the freshly resolved dependency graph are not available in this environment. Native regressions and actual packaging remain unverified. Run the exact candidate through all CI jobs, including the separate RustSec audit and both architecture smoke tests; complete `test/vault-manual.md` on real macOS before removing `build/RELEASE-HOLD`. Confirm minimum macOS 12 or correct the advertised minimum and verify the actual DMG size. Earlier installer measurements are not evidence of this candidate's size.

## Remaining constraints and risks

- Password-only encryption cannot provide a recovery backdoor. Back up the entire matching profile, not just exported credentials. Old development profiles are deliberately not migrated or deleted. Encryption at rest cannot protect an unlocked process against a compromised OS, and cannot guarantee erasure of SSD snapshots or previous copies.
- No Mailane credential Keychain/Touch ID integration. Native TLS can still use system trust infrastructure and transitive platform libraries; a dependency download is not evidence that Mailane stores passwords in Keychain.
- SMTP acceptance does not prove recipient delivery. Interrupted server operations can remain ambiguous. Remote images can disclose an IP address and opening time; the loader deliberately supports only bounded static PNG/JPEG and public HTTPS destinations.
- OAuth-only accounts are not supported. No Apple Developer ID notarization or automatic update service is introduced. These are explicit product/distribution boundaries, not promises of universal compatibility.
- The complete large-mailbox virtualization/real-device performance benchmark and safe replacement of all transitive maintenance-warning dependencies are not completed. Preserve dependency audit reporting, and review warnings on the exact resolved graph rather than suppress them. The 8 MB size is a target, not a proven result of this candidate.
- This review is not exhaustive. Do not remove the release hold or advertise a successful public build before native and manual acceptance.

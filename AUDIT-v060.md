# Mailane 0.6.0 — release preparation / acceptance record

Historical record for the original v0.6.0 patch. See `AUDIT-v060-security.md` for the subsequent remediation of findings from CI run 130271012665.

Baseline: distributed v0.5.7 source. This patch changes the version to 0.6.0 but does not publish or authorize a stable release. `build/RELEASE-HOLD` remains in effect.

## User-requested interface and packaging changes

- Folder navigation has a fixed 190 CSS-pixel width at all supported window sizes. It can still be hidden and scrolled. The old drag/keyboard resize separator is removed; legacy `sidebar_width` settings are ignored, and new preference saves clear the obsolete field. The message-list divider remains adjustable and resettable via Settings → Appearance → Message List Width. No database schema change.
- The approved Envelope Check icon represents Mark as Read; the existing closed envelope represents Mark as Unread. Single-message, conversation and bulk actions share these semantics. The approved threaded-list conversation icon and stronger overflow dots are retained.
- The installer window remains 600 × 300 points; both icons and the original arrow move up by 14 points to allow 28 points below the nominal icon for its label. This balances the nominal icon-plus-label bounding box. Finder's actual padding, icon artwork and label layout must be checked visually on macOS.
- Updates are delivered as a standalone binary-capable Git patch. Continue on `develop`; no per-version review branch or pull request is required for testing. Public publishing remains main-only, conditional on successful tests, and uploads the DMG only. GitHub may also display its generated source archives.

## Targeted security changes

- Create the SQLite database file with restrictive Unix mode 0600 before SQLite opens or writes it; correct existing file permissions. This is file-access protection, **not encryption**.
- Validate displayed and native-opened email links: allowed schemes, no literal control/space or bidi override/isolate characters, no HTTP(S) embedded user credentials, and no empty mailto target. Keep the existing confirmation. This is not a phishing detector or a complete network policy.
- Sanitize the suggested attachment filename to remove path components, control/bidi characters and colons, limit its UTF-8 byte length, and reject empty/dot-only path names. Enforce the decoded 16 MiB file limit before saving via the user-selected native dialog. Files remain potentially unsafe; do not auto-open attachments.
- Serialize draft reads/writes with the account store and reject unknown accounts, except the isolated synthetic smoke fixture. This addresses an account-removal/draft-write race; it does not encrypt drafts or restrict all cached mail access while the vault is locked.
- Add a parallel Ubuntu CI job using a pinned cargo-audit 0.22.1 and the RustSec advisory database. A failed audit prevents the public release job from running. The existing npm audit, Rust formatting/lint release gates and native tests are retained. The audit was not executed in this environment; its findings and any warnings require review. No runtime dependency has been added or updated.
- Apple Developer ID signing and notarization are deferred by the maintainer's request. Retain the ad-hoc signature and verification, but do not invoke the optional signing step in this release workflow. The helper script remains for a future release. Gatekeeper can warn about this application; do not disable Gatekeeper globally.

## Outstanding release blockers and accepted limits

- IMAP: keep the current locked `imap` 2.4.1 and `imap-proto` 0.10.2 with Rust 1.95.0. The previously observed future-compatibility warning is unresolved, not proof of a vulnerability. Do not claim compatibility with arbitrary future compiler versions. Review actual RustSec findings; if vulnerable, fix or replace the affected dependency before publication.
- Mailbox encryption: the credential vault does not encrypt cached mail, metadata, drafts or delivery records. File permissions do not replace encryption. SQLCipher or equivalent migration has **not** been implemented. Do not convert an existing database or discard plaintext drafts without an independently tested migration and recovery path. FileVault can help protect a Mac's data at rest. The maintainer must explicitly accept and disclose this limitation or complete encrypted storage before removing the hold.
- Comprehensive security audit: only targeted changes and regression tests in this patch; no independent penetration test, no validated cargo-deny or CodeQL configuration, and no guarantee of complete security. Previous outstanding audit items include full remote-image DNS/redirect protections, cancellation and credential lifetime, synchronization/recovery and end-to-end live account testing.
- Native verification: run strict Rust formatting, Clippy, dependency audit, Rust tests, native WebKit smoke tests and packaging on both architectures. Test actual IMAP/SMTP with disposable test accounts, attachment dialogs, account upgrades and data preservation, physical Touch ID and the DMG in Finder. Confirm the installer size target (8 MB). Test that a saved custom sidebar width is ignored and the list can still resize without moving the folder sidebar.

## Local verification

- `npm run check`, 94 JavaScript tests and 8 Python signing/installer tests passed. The added native/Rust tests are included but not executed locally (no Rust toolchain or Apple SDK). The editor bundle and live services are not validated by these local tests.
- A patch compatibility test against the original v0.5.7 source must pass before distributing the patch.

## Release decision

Retain `build/RELEASE-HOLD`. Do not merge this candidate to main for publication until all release-critical checks pass and any residual limitations are explicitly accepted. The eventual standard v0.6.0 release can be ad-hoc signed and unnotarized; notarization is not a blocker. Do not overwrite an existing version or bypass failing tests.

# Mailane 0.6.0 — final visual polish and targeted hardening

## Scope and baseline

This patch follows the UI polish patch and is based on the reconstructed v0.6.0 source. The user's actual resolved Cargo.lock is not available in this tree; this patch intentionally does not modify any dependency manifest or lockfile. Keep the existing resolved lockfile. No new dependencies, no local development tools, no notarization, no public checksum asset. The release hold remains in place. This is a release candidate, not a completed comprehensive audit or a public release.

## Changes

- Shared neutral selection tokens: light `#EDEDEF`, dark `#303034`. Selected folders, message and conversation rows, accounts, rail, settings, filters and pressed editor/menu controls use the same theme token. Remove message-side selection stripe, preserve keyboard focus and status colors. Pane border tokens: light `#DCDCE0`, dark `#48484D`. Dark surfaces: background `#19191B`, list `#252528`, reader `#222225`. Visible divider grips in both orientations, with stronger hover/focus treatment. Sidebar remains fixed, window dimensions unchanged.
- Appearance > Message List Size: one Reset action persists `list_width:null` and `list_height:null` together without changing reader position. Double-click divider still resets its own dimension. Prior saved preferences remain compatible.
- Privacy tradeoff: disable external images rather than rely on initial URL validation, which cannot prevent private DNS results or redirects. Native CSP limits images to self/data. CID and supported data images retain per-message consent; ordinary confirmed external links remain available. Remote newsletters may lose external imagery. No native image proxy has been implemented.
- Apply the same strict lint checks to held development candidates as release builds, so failures surface before publication. RustSec gate unchanged; no advisory suppression.

## Local verification

Node syntax, 103 JavaScript tests and 12 Python tests. Chromium fixture: actual computed selection colors in light and dark, no stripe, panel border color, visible divider in both orientations, shared reset in Right and Bottom, embedded-image consent and external-image block, previous keyboard/filter and narrow layout tests. Browser fixture used synthetic mail and no native backend. Added native smoke assertions; native macOS compilation/tests and CSP enforcement still require CI. Installer size not measured here.

## Outstanding release requirements

- SQLite mailbox/draft/delivery encryption and crash-safe migration/recovery: not implemented. Data remains plaintext in restricted files; FileVault is a separate disk-at-rest mitigation, not app-level encryption. Test existing account and draft preservation before a migration.
- In-flight request cancellation on vault lock, credential generation barriers, bounded network reads and MIME parser resource limits: not implemented. Existing per-request timeouts and post-request checks are not complete cancellation or untrusted-parser protection.
- Concurrent mailbox sync/flag operations, per-message Sent-copy recovery and large-mailbox profiling: not implemented. See AUDIT-v060-reader.md for concrete remediation and acceptance criteria.
- Four permitted unmaintained dependency warnings and CI tool/cache deprecation warnings remain under review. Do not waive known vulnerabilities, yanked or unsound application dependencies. Strict checks must pass in CI.
- Live IMAP/SMTP provider testing, minimum supported macOS, physical Touch ID, database upgrade, installer size and Finder visual verification remain necessary. No independent audit has been completed.

The public release hold must not be removed simply because the UI is accepted. Resolve or explicitly accept remaining documented risks and complete native/live tests first. Apple notarization is intentionally excluded and is not a release blocker.

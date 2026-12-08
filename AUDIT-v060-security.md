# Mailane v0.6.0 — dependency security correction

## Evidence and scope

CI run 130271012665 (commit 4fa4a7c) on develop completed the macOS compilation and native smoke tests, but failed the independent cargo-audit job. RustSec reported libsqlite3-sys 0.30.1 (RUSTSEC-2026-0459, patched in 0.39.0), lexical-core 0.7.6 unsoundness via nom 5 and imap 2.4.1 (RUSTSEC-2023-0086), yanked serde/serde_core/serde_derive 1.0.229, and unmaintained chrono and zbus-family packages. This is not evidence that a specific user's mailbox was compromised.

## Proposed dependency remediation

- Pin rusqlite 0.41.1 with bundled SQLite, the release series which depends on libsqlite3-sys 0.39.x. The audit and a new native test require an unaffected SQLite runtime (3.54.0 or later). Existing SQL schema and database paths are unchanged. Existing migration, draft persistence, delivery and native tests must pass before publishing.
- Pin imap 3.0.0-alpha.15 and imap-proto 0.16.7. The stable imap 2.4.1 uses legacy nom 5; this newer prerelease uses nom 7-era parsing instead. This is an intentional candidate migration, not a verified stable dependency upgrade. Preserve the existing native TLS socket, certificate and hostname checks, and socket deadlines. Adapt the typed LIST special-use attributes and the APPEND builder (including Seen flag and acknowledgement) without changing the existing UID-specific delete or Sent-copy deduplication policies. New Rust test covers localized special-use folders. Test actual IMAP against disposable mailboxes before release.
- Pin serde 1.0.228 to avoid the yanked 1.0.229 family. Lock resolution must confirm compatible transitive versions. The policy rejects the old family, old parser, or vulnerable SQLite dependency. RustSec must still check the actual resolved lockfile against fresh advisories.
- Keep chrono and zbus-family unmaintained warnings visible. The former remains in upstream IMAP/Tauri dependencies; the latter originate from notification dependencies and need target-graph confirmation. Do not remove or suppress them solely to make the audit output green. New CI policy treats unsound and yanked dependencies as errors in addition to vulnerability failures, without ignoring advisories.
- Cache the pinned RustSec auditor itself, not the audit result; always run a fresh audit. The original install log warned about a yanked dependency in the auditor's own lockfile, separate from the application. This patch retains the known working pinned auditor version; its own dependencies need separate review.
- Apply the exact Rust formatting change from the original build log. Correct the release-gating regression test so it tests the gate's behavior rather than requiring the hold file to exist forever. Keep the actual release hold file in place.

References: https://rustsec.org/advisories/RUSTSEC-2026-0459 ; https://rustsec.org/advisories/RUSTSEC-2023-0086.html ; https://docs.rs/crate/imap/3.0.0-alpha.15 ; https://docs.rs/imap/3.0.0-alpha.15/imap/struct.AppendCmd.html ; https://docs.rs/crate/rusqlite/0.41.1 .

## Reproducible resolution and verification

The editing environment has no Rust/Cargo compiler or registry connection. The old lockfile is left untouched, deliberately. The explicit `resolve-lockfile` job checks the committed lockfile against the version policy and, only on a push to held `develop`, runs the targeted dependency update on an Ubuntu runner. If successful it uploads `resolved-rust-lockfile` and skips the audit/native builds until the maintainer commits the resolved Cargo.lock. All subsequent builds still enforce --locked and the fresh RustSec audit. The workflow retains read-only repository permissions and never auto-commits. A resolution failure blocks progress. No local Rust installation is required. No new lockfile checksum or audit result is invented.

Local checks: 94 JavaScript tests and 11 Python tests (including three dependency-policy tests) pass, as does shell syntax checking. The two new native Rust tests have not run here. Verify the complete Rust formatting and lint checks, actual lock resolution, RustSec, all native builds/tests, macOS minimum-version support, and 8 MB size target in CI. A clean candidate audit is necessary but does not establish comprehensive security.

## Release blockers still open

- Successfully resolve and commit the corrected dependency graph, compile, audit, and exercise the prerelease IMAP client with disposable real accounts. Test login, listing, sync, UID move and delete, Sent APPEND, attachment download, multilingual headers and archive/junk routing.
- Verify upgrades from the previous database with representative account metadata, cached mail, unsent drafts and pending delivery records. This patch makes no mailbox-encryption migration. The vault protects credentials, not mailbox content. Retain the release hold until the maintainer explicitly accepts and discloses this limitation or a tested migration is available.
- Remaining application security work includes remote-image DNS/redirect protections, cancellation and credential lifetime, full native/live testing and physical Touch ID. No independent audit or penetration test has been completed.
- Apple Developer ID and notarization remain intentionally deferred. Publish only the DMG as an uploaded public asset once the release gates pass; do not change the main branch or disable the hold yet.

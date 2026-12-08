# v0.5.0 audit implementation and release hold

Base: distributed Mailane v0.4.6. This is an engineering review candidate, not the completed all-audit release. Keep the public release on hold and do not install against a production database until native validation is complete. The database changes are not automatically downgrade-compatible. Back up the entire application data directory while the app is stopped and export the existing vault separately. Migration creates a private pre-v050 SQLite backup; this contains cached email and is not vault-encrypted. Never send that backup as diagnostics.

## Previously implemented and native-built baseline

- Transactional migration from the legacy JSON state to indexed account, folder, mailbox and message rows; WAL, changed-row writes, legacy backup and configurable cached-body budget. Data is still held in memory and some whole-state cloning remains. Messages retain per-row JSON, not a fully normalized column schema.
- Bounded server history pages and server-side search; local New filter and explicit Select All Loaded; message-list node reuse. History is button-driven, not automatic infinite scroll. Search is folder-scoped and depends on server charset support.
- Up to three concurrent background account jobs, per-folder retry backoff, periodic sync of important standard folders, batched UID operations. The current scheduler still queries full UID sets, and active network requests are not cancelled on vault lock. Some server/provider-specific behavior requires tests.
- Durable SMTP delivery records, separate Sent-copy retry without SMTP retry, generated Message-ID. Sent duplicate avoidance is best-effort; providers may file a copy asynchronously. Uncertain outcomes require manual review. A pending Sent copy is retried by inbox sync, not by resending the message. Raw accepted MIME is temporarily persisted locally for that operation; it is not vault-encrypted. Ledger limits, explicit status UI and detailed SMTP reply classification remain outstanding.
- Single-message Move to Folder, configurable mark-as-read, confirmed UIDPLUS-only permanent delete in Trash, optional quoted reply and HTML forwarding, combined outgoing content validation. Original forward attachments are not automatically carried over. Server drafts remain local-only.
- Account verification and Keychain migration verification outside the database lock; portable encrypted vault backup metadata for matching recreated account identities, orphan cleanup. The existing live vault format and Secure Enclave implementation are unchanged. Restore requires exact matching endpoint identity; backup does not create account configurations. Existing legacy backups still need matching UUIDs.
- Diagnostic event categories and snapshot export; pinned workflow action references and Rust toolchain; npm audit and Rust lint reports are warning-only pending cleanup. Release checksums remain internal and public releases still use DMG-only assets when publishing is enabled.

## Dependency baseline

The lockfiles from the successful smoke-fixed candidate CI build are included unchanged. CI requires npm ci, Cargo locked metadata/tests/builds, and checks that neither lockfile was changed during the build. The npm manifest and Rust root dependency names were checked locally. The supplied locked baseline CI build passed. The changes below have not yet undergone native compilation or WebKit smoke testing.

## Audit follow-up: implementation in this patch

- Server-backed Starred searches across selectable mail folders with per-folder UIDVALIDITY and cursors, bounded batches, partial-failure disclosure and cached cross-folder results. Provider label duplicates may remain. Ordinary mail history loads another page when scrolling near the bottom after the user starts browsing history. Initial history browsing is explicit.
- Original forward attachments retrieved in one IMAP message fetch, with 30-file and 10 MiB limits. Failed retrieval blocks sending and saving until retried or explicitly omitted. Inline original attachments are included as ordinary attachments, not re-created inline.
- Composer, account/folder management, Settings, shortcut preferences and common dialog creation separated from ui.js into classic script modules. This is an incremental split, not a complete application state/dialog redesign.
- Editor popovers moved to an independent dialog-level layer; mixed font/paragraph state; native auto-direction probe; expanded offline emoji search. Native rendering and focus behaviour require smoke testing.
- Durable delivery queue bounded to 500 pending records and 256 MiB raw pending data, pruning old copied/failed records. Sync status provides delivery-state counts. Accepted Sent-copy retry remains separate from SMTP submission.
- Background sync rechecks vault availability and account identity before committing. Touch ID unlock authenticates outside the shared store mutex, then rejects a stale result if the vault generation or file changed. Enrollment still uses the shared store mutex. Active IMAP operations are not forcibly cancelled.
- Diagnostics viewer has cursor-based older pages, live updates for Latest, per-entry operation IDs and separate mail-engine/vault/error logs and timing summary in export. IDs are per entry, not end-to-end correlated across frontend/backend. No raw server response or email body is logged.
- Applied existing Rust formatter diffs from successful baseline CI and added five JavaScript tests and three Rust regression tests. New Rust formatting/lint cleanup is still required. No dependency declarations or lockfiles changed.

## Outstanding before the requested full v0.5.0 release

- Capability-driven UIDNEXT/flag reconciliation, long-lived connection reuse, cancellation of active network work; independent enrollment/other vault operations, durable cross-store credential recovery and comprehensive secret-memory cleanup.
- Fully normalized body/attachment storage, indexed local full-text search and measured macOS CPU/memory/disk performance.
- Complete central state and dialog lifecycle redesign and CSS consolidation. Real WebKit testing of editor changes.
- Optional server drafts, stronger folder-deletion race handling, provider-specific Sent-copy policy and richer SMTP delivery classification/recovery UI.
- Portable full account configuration restore and matching review, more biometric error classification, end-to-end diagnostic correlation and log deduplication.
- Full formatting/Clippy cleanup and enforced lint/security checks, optional notarization, controlled live mail-server integration tests and migration against representative legacy data.

## Verification and release acceptance

Local JavaScript and signing-profile tests can be executed without Apple SDKs. This follow-up passed 71 JavaScript and six signing-profile tests locally. Rust migration, delivery, diagnostic pagination and delayed-unlock regression tests are included but must run on CI. The successful native build of the earlier locked baseline does not validate these new changes. Require both native architecture builds and smoke tests, migration against a disposable copy of v0.4.6 data, real IMAP/SMTP tests (including rejection and uncertain submission, provider auto-Sent behavior, UIDVALIDITY reset and partial batch failure), physical Touch ID, vault backup/restore and cancellation tests, and macOS resource measurement. A successful source-only test run is not proof of native compatibility. Do not remove `build/RELEASE-HOLD` until all remaining items and acceptance checks are complete.

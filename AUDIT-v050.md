# v0.5.0 audit implementation and release hold

Base: distributed Mailane v0.4.6. This is an engineering review candidate, not the completed all-audit release. Keep the public release on hold and do not install against a production database until native validation is complete. The database changes are not automatically downgrade-compatible. Back up the entire application data directory while the app is stopped and export the existing vault separately. Migration creates a private pre-v050 SQLite backup; this contains cached email and is not vault-encrypted. Never send that backup as diagnostics.

## Implemented in source, not native-verified

- Transactional migration from the legacy JSON state to indexed account, folder, mailbox and message rows; WAL, changed-row writes, legacy backup and configurable cached-body budget. Data is still held in memory and some whole-state cloning remains. Messages retain per-row JSON, not a fully normalized column schema.
- Bounded server history pages and server-side search; local New filter and explicit Select All Loaded; message-list node reuse. History is button-driven, not automatic infinite scroll. Search is folder-scoped and depends on server charset support.
- Up to three concurrent background account jobs, per-folder retry backoff, periodic sync of important standard folders, batched UID operations. The current scheduler still queries full UID sets, and active network requests are not cancelled on vault lock. Some server/provider-specific behavior requires tests.
- Durable SMTP delivery records, separate Sent-copy retry without SMTP retry, generated Message-ID. Sent duplicate avoidance is best-effort; providers may file a copy asynchronously. Uncertain outcomes require manual review. A pending Sent copy is retried by inbox sync, not by resending the message. Raw accepted MIME is temporarily persisted locally for that operation; it is not vault-encrypted. Ledger limits, explicit status UI and detailed SMTP reply classification remain outstanding.
- Single-message Move to Folder, configurable mark-as-read, confirmed UIDPLUS-only permanent delete in Trash, optional quoted reply and HTML forwarding, combined outgoing content validation. Original forward attachments are not automatically carried over. Server drafts remain local-only.
- Account verification and Keychain migration verification outside the database lock; portable encrypted vault backup metadata for matching recreated account identities, orphan cleanup. The existing live vault format and Secure Enclave implementation are unchanged. Restore requires exact matching endpoint identity; backup does not create account configurations. Existing legacy backups still need matching UUIDs.
- Diagnostic event categories and snapshot export; pinned workflow action references and Rust toolchain; npm audit and Rust lint reports are warning-only pending cleanup. Release checksums remain internal and public releases still use DMG-only assets when publishing is enabled.

## Dependency baseline

The lockfiles from the successful smoke-fixed candidate CI build are included unchanged. CI requires npm ci, Cargo locked metadata/tests/builds, and checks that neither lockfile was changed during the build. The npm manifest and Rust root dependency names were checked locally. Native locked-build validation remains required.

## Outstanding before the requested full v0.5.0 release

- Full UIDNEXT/capability-driven incremental sync, flag reconciliation, connection reuse beyond bulk operations, cancellable operations, independent vault lock and durable cross-store credential recovery, comprehensive secret-memory cleanup.
- Complete indexed search/normalized storage (including bodies and attachments), cache and outbox total storage policies, performance benchmarks, full history/infinite scrolling and cross-folder Starred.
- Complete frontend module split, central dialog/state manager, CSS consolidation, independent floating editor popovers, mixed-formatting state, Unicode direction and expanded emoji search. Targeted list rendering is only the first step.
- Server-draft sync, original forward attachments, bulk permanent delete if required, stronger folder-deletion race protection, complete Sent-copy policy and delivery status UI.
- Portable full account configuration restore/matching review, detailed safe biometric errors, full diagnostic correlation IDs, viewer pagination, timing/report expansion and log deduplication.
- Enforce Rust formatting/lint and security auditing, JavaScript lint, optional notarization, controlled IMAP/SMTP integration fixtures, failure and performance tests. Verify the committed lockfiles through CI.

## Verification and release acceptance

Local JavaScript and signing-profile tests can be executed without Apple SDKs. Rust migration/delivery tests are included but must run on CI. Require both native architecture builds and smoke tests, migration against a disposable copy of v0.4.6 data, real IMAP/SMTP tests (including rejection and uncertain submission, provider auto-Sent behavior, UIDVALIDITY reset and partial batch failure), physical Touch ID, vault backup/restore and cancellation tests, and macOS resource measurement. A successful source-only test run is not proof of native compatibility. Do not remove `build/RELEASE-HOLD` until all remaining items and acceptance checks are complete.

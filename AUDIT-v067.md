# Mailane v0.6.7 — targeted security, performance and reliability review

## Scope and evidence

Reviewed the reconstructed v0.6.5 migration snapshot plus the v0.6.6 and original v0.6.7 patches. Both patches applied cleanly. The baseline includes the approved account-testing spinner, automatic-lock switch, and RootPrompt bundle identity. The live repository and release status were not accessed. This is a targeted source review, not a penetration test or exhaustive audit.

## Corrected in this release

- Draft autosave: a slow native save previously permitted an unbounded chain of full draft snapshots (including attachments). Keep one active write and coalesce requested revisions. Skip writes for unchanged revisions, preserve retry after failure, and wait for the active write before deletion. Tests cover a burst of 30 edits, retry, discard, and failed saves/deletes.
- Draft deletion: SQLite deletes a draft by its stable ID and persisted account. The old UI used the current From selector even when its value had not yet been saved. Track the last acknowledged account instead, including across an in-flight account move. This prevents a discarded draft surviving under its previous sender.
- Authorization: use the existing native `lockState` command instead of retrieving full vault metadata and account records for routine authorization. A late successful reply no longer replaces the UI vault state or reverses a lock. No native lock rules changed.
- Async response isolation: sequence account-switch folder responses and sync-summary refreshes. Reject stale draft-open responses and notification navigation. Reject late account-test, removal and signature-save completions when the original dialog has been detached or the vault is locked. Clear more mailbox-derived view state on locking. Stop attachment exports after a known lock; ignore detached previews and avoid adding repeated preview images. Native generation checks remain authoritative.
- Todo performance: compute each date once per sort, maintaining the original folder/UID tie-breakers. No changes to search scope or message identity.

## Backend controls inspected and retained

- SQLCipher key setup before schema access, encrypted database and WAL, file permissions, no silent replacement of an existing plaintext or unreadable database; Argon2id and authenticated vault encryption, zeroizing key buffers.
- Native IMAP/SMTP TLS transport, operation registry limits, deadlines, cancellation on lock and account changes, UID/UIDVALIDITY checks, bounded MIME parsing, delivery recovery and explicit send confirmation.
- Strict WebKit CSP and inert HTML reconstruction, blocked external images by default, explicit per-image consent, public-address validation and DNS pinning, response limits, native save dialog and generation checks.
- Locked stable-only registry dependency checks, existing audit commands, native smoke tests, universal packaging and release gates.

## Open review items (not silently changed)

- Native Rust and macOS validation is unavailable in this environment. No Rust files, Cargo dependency versions, database schema, native permission policy or build workflow changed. Current vulnerability/advisory verification still runs in CI; this review did not execute a fresh online RustSec/npm audit.
- Previously reported unmaintained dependencies remain a separate migration risk. Non-prerelease status does not establish maintenance or absence of vulnerabilities.
- Attachment fetch currently reads and parses the full raw message for each attachment; the UI also schedules CID image retrievals concurrently. Consider bounded batching/caching with explicit size and generation limits; this requires native regression testing, so it was not changed in this release.
- Several mailbox mutations clone the in-memory cache before persisting a diff; large real-world mailboxes should be profiled on macOS before changing storage transactions. Do not trade encrypted-storage correctness for speed.
- Inline embedded images use WebKit decoding and can include formats not accepted by the more restrictive external-image fetcher; review raster bounds and compatibility before changing the supported formats.
- Build duration, native memory consumption, real-server behavior and installer size must be measured on the actual compiled app. No native performance improvement is claimed from the synthetic JavaScript tests.

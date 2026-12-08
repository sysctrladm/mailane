# Mailane 0.5.4 — normal view, interface and reliability review

Baseline: distributed 0.5.3 review source. This is a source candidate; not a compiled or published release.

## Changes

- Normal View on fresh installations and once on upgrade from older versions. The native migration records `message_view_v054` in the same SQLite transaction as the updated preference; it does not delete accounts, mail, or credentials. Existing Conversation View preferences are intentionally reset once because older versions cannot distinguish the implicit default from explicit selection. Subsequent choices are preserved. Browser preview has a corresponding local-storage migration.
- Refined selection and keyboard focus in light/dark themes, grouped reader toolbar actions (organise, reply/forward, other actions), tuned spacing around the reader and image permission notice, and clearer conversation-card headers. Layout is inspired by Apple Human Interface Guidelines for toolbar grouping and split views; no extra framework or images added. The actual macOS visual result needs native review.
- Freshly retrieved message content is preserved when combining cached conversation headers with current list results; current list read/star flags are authoritative.
- Remote images remain explicitly opt-in. The initial HTTPS URL filter rejects credentials, IP literals (including alternate numeric notation), non-default ports, single-label hosts, and common private-use hostname suffixes. This is not a DNS or redirect firewall: public names can resolve or redirect to private networks. Remote images still disclose network information to their hosts.
- Sent-copy recovery verifies exact Message-ID matches instead of assuming every IMAP substring-search result is the same email. Bounded fetch and incomplete-search handling prefer retrying over appending a potentially duplicate copy. Pending-copy work now rechecks the credential snapshot and mail endpoint before attempting a copy. Live server validation is needed; no guarantee of exactly-once append after an ambiguous failure.
- Sync conflict and credential-change status no longer incorrectly identify those failures as network connection failures. Actual connection errors and offline state remain distinct.
- Permanent `develop` branch triggers automatic builds on push, with previous review-branch support, Rust/npm caching, and cancellation of obsolete branch builds preserved. Public publication is main-only and still held. No GitHub settings changed; configured repository protection is independent.
- Updated version metadata and About display to 0.5.4. No new application dependencies. Existing logging, MIME repair, fixed-size Settings, and public DMG-only release asset policy remain.

## Validation

- `npm run check`: pass.
- `npm test`: 86 passed, zero failed (editor bundle absent locally; CI requires it).
- `python3 -B -m unittest discover -s test -p 'test_*.py'`: six passed.
- Regression checks cover URL filtering, conversation content/flags, development build trigger/release guard, and sync status. Added native Rust preference migration test and macOS fresh-install smoke assertion; these were not run locally.
- `git diff --check`: pass. Patch compatibility checked against a separate extraction of the distributed 0.5.3 source.

## Outstanding release checks and limitations

- No Rust toolchain or Apple SDK available locally; Rust compilation/tests, Clippy, formatting, dependency audits, real WebKit appearance and accessibility, actual DMG size, and native smoke tests on both architectures remain CI tasks. The IMAP parser compatibility migration is not complete. No live mail or physical Touch ID test performed. Actual build time improvements depend on runner/cache measurements.
- Incremental synchronization, full connection reuse and request cancellation/credential generations, indexed persistent conversation storage and deduplication, broader database recovery and delivery reconciliation, and complete security audit are not finished. Cached mailbox/drafts/pending outgoing mail are not encrypted by the credential vault. Do not equate credential encryption with full mailbox encryption. A dedicated storage migration and recovery design is needed before changing this.
- Test real IMAP/SMTP, ambiguous delivery, exact Sent-copy reconciliation and retries, account changes/locks during network operations, upgrade/migration without data loss, and both light/dark themes before removing the hold. Release hold is intentional. Developer ID signing/notarization is independent of the above.

# Mailane 0.5.3 — quality and build-efficiency review

## Changes in this candidate

- Removed the shortcuts search box and New list filter; notification tracking of newly arrived mail remains independent. Added shared Settings spacing rules and removed redundant filter tooltips. Native visual review of all settings and both themes is still required.
- Replaced full-width conversation bars with an inline, accessible chevron and loaded-message count. Added the Normal View / Conversation View selector; new preferences default to Normal View, existing stored booleans are preserved. Thread membership is calculated before list filtering; root-based identity is more stable when newer replies arrive. A newly discovered older root or a merge of threads can still change its identity. Conversation reader retains quote expansion and scroll state on redraw. Counts are for loaded messages, not a guarantee of server totals.
- Cached conversation lookup now returns connected headers instead of transmitting all cached account headers. It builds an in-memory lookup, not a new persistent database index. Server discovery reports failed folders and search bounds. Distinct folder copies remain distinct; deduplication needs additional work.
- Added action-specific success text for single, bulk and conversation actions; partial failures and cache-save failures have separate wording. A normal trash operation is distinguished from confirmed permanent deletion.
- Added post-network credential/account snapshot checks for message reads, paging, starred results, conversation search, attachments, forwarding and sync, plus a pre-send snapshot check. This is not a full cancellation or vault-generation mechanism: already-started requests can continue, and cached mailbox contents are not encrypted by the vault. A confirmed single server-side action returns a cache status rather than reporting local persistence failure as server failure. Bulk results also carry the cache status; account-change races and partial server failures still require testing.
- Review branches can trigger CI directly on push, with pinned Rust compilation caching and npm download caching. Superseded non-main builds are cancelled. Main-only publication and native arm64/x86_64 validation remain gated. No changes were made to repository settings, environment protection, or branch protection. Actual cold/warm timing is unmeasured; review branch caches are scoped by GitHub.
- Preserved prior MIME decoding, log viewer, credentials, fixed Settings sizing and public DMG-only release asset policy. No new application dependencies.

## Local verification

- `npm run check`: pass.
- `npm test`: 82 passed, zero failed (editor bundle not present locally; native workflow requires editor).
- `python3 -B -m unittest discover -s test -p 'test_*.py'`: six passed.
- `git diff --check`: pass.
- New tests cover action feedback, conversation expansion stability and filtered membership; Rust tests and macOS smoke changes are included but not executed locally.

## Release blockers / remaining scope

- Rust toolchain and Apple SDK are unavailable in this environment. Native compilation, formatting, Clippy, dependency audit, DMG size, and both architecture smoke tests need CI. IMAP parser compatibility migration remains open.
- Verify real IMAP/SMTP, account/vault changes during network requests, cache write failures after successful server actions, folder move and deletion safety, upgrade of existing accounts and preferences, Touch ID, spell-check timeouts, and multilingual rendering. Verify full user interface spacing and accessibility in both themes.
- Larger work still outstanding: incremental IMAP optimization/connection reuse, cancellation and credential epochs, transaction/recovery and indexed storage redesign, duplicate folder copies, broader remote-image/native-command audit, encryption of cached mailbox/drafts, SMTP uncertain delivery/Sent-copy reconciliation, and complete security audit. Cached mail and drafts remain protected by filesystem permissions, not by the credential vault. Do not represent this candidate as a complete audit or stable release.
- Release hold deliberately remains. Public v0.6.0 requires successful native and live acceptance and resolution of release-blocking findings. Developer ID notarization remains separate.

# Mailane 0.5.5 — migration and bulk selection repair

Baseline: distributed Mailane v0.5.4 review source, develop branch. The uploaded v0.5.4 CI run stopped with 38 Rust tests passing and `storage::tests::message_view_upgrade_resets_once_and_preserves_later_choice` failing at `storage.rs:264`: `no such table: state`.

## Changes

- `storage::open` now creates the legacy state table if absent within its migration transaction, matching production startup's table definition. It does not drop an existing table, reset the schema or change credentials. The existing `message_view_v054` marker stays unchanged: one-time Normal View reset, with subsequent explicit choices preserved. Added a fresh-database regression test; strengthened the existing legacy and upgrade tests to check cache preservation and persistent view choices. The failing test is retained, not skipped.
- Bulk selection menu uses the actual set of loaded, currently matching selectable message IDs. It says Deselect All when every such message is selected, otherwise Select All Loaded. Selected counts show the known full folder total only in an unfiltered folder, otherwise the loaded matching count; the tooltip and accessible label specify the loaded scope. New arrivals can make the selection partial again. Cmd+A always selects all loaded matching items, not the whole server mailbox and not a toggle. Escape clears selection (first closes a popover if open). Conversation selection includes loaded collapsed replies; clearing the selection restores the existing expansion state. Added unit and native smoke regressions.
- Applied all 30 matching non-storage Rust formatting hunks emitted by the actual v0.5.4 CI rustfmt check. The remaining reported storage hunk is superseded by the migration test repair. The new code and full formatting gate need a real rustfmt check on CI.
- The pinned Rust cache action may save dependency work on failed develop-branch push runs; other failure-cache policies and PR save guard are unchanged. Cache hits, storage availability and actual speedup remain to be measured. npm cache behavior is unchanged. No lint, tests, native packaging or release gates disabled.
- Updated app version metadata to 0.5.5; unchanged third-party dependency versions. The existing develop push trigger, fixed-size Settings, Normal View default, conversation option and DMG-only public asset configuration are preserved.

## Validation

- npm run check: passed.
- npm test: 88 passed, zero failed. No locally built editor bundle; CI explicitly requires it.
- Python signing profile unit tests: 6 passed.
- git diff --check: passed. Update patch is verified against a separate extraction of the distributed v0.5.4 source; source and patch outputs must match.
- Rust compiler, rustfmt and Apple SDK unavailable locally. Rust tests, native smoke tests, universal DMG build, actual UI appearance and cache performance have not been verified for v0.5.5. The previous CI failure is addressed in source, not claimed to be a successful new native build.

## Remaining release limitations

See AUDIT-v054.md and earlier audit notes. IMAP parser compatibility migration, complete mailbox/draft encryption, comprehensive dependency/security review, request cancellation/connection reuse, broader storage/delivery reconciliation, live email-server checks, upgrade acceptance and physical Touch ID testing remain outstanding. Release hold is intentional; do not promote to main or publish as stable until release acceptance. No repository settings changed.

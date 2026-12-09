# Mailane v0.6.0 — compact sync status and Sent visibility

Baseline: v0.6.0 backend hardening plus its CI Rust formatting correction (successful prior CI). The release hold and dependency locks are unchanged.

## Changes

- Sync details: 28 px icon-only Refresh Now with tooltip/accessible name, locale-aware short timestamp, conditional recovery rows, 26 px recovery action, and indeterminate progress during real refresh activity. The popup follows its anchor after repaint and clamps again after asynchronous content changes. It closes when the mailbox/account/layout changes; stale delivery summaries are discarded. A per-view in-flight guard prevents repeat clicks.
- Composer: the single rounded outer frame clips the editor background at both bottom corners. Visible formatting popovers already move to the dialog shell, so their positioning need not change.
- Sending: persist SMTP acceptance before attempting the IMAP Sent copy. Start the first copy immediately, using the existing exact Message-ID check and durable backoff. The actual IMAP folder path is returned from the copy routine. Upon confirmation, clear the recovery record, invalidate the old cache timestamp and run a real mailbox refresh; do not synthesize UIDs or replay SMTP. Manual and background copy recovery use the same path. Cached reads from a cancelled session are rejected.
- The first copy and cache refresh run on the native blocking pool; the composer can remain busy longer on a slow server. A failed copy retains the accepted recovery record. A failed cache refresh after a successful copy does not requeue SMTP or the confirmed copy. Concurrent mailbox refresh conflicts receive limited retries; normal navigation and explicit refresh remain the fallback.

## Validation and limitations

- Existing plus new JavaScript tests and Python SQLite tests run in the review environment. Browser checks use a mocked native bridge and representative editor DOM; they verify layout, async recovery content, anchor repositioning, refresh guarding and focus/rounding at two sizes in both themes. They do not constitute a native WebKit or live server test.
- New native smoke assertions cover icon size, focus-independent popup behavior and the real composer frame. Native Rust formatting, compilation, Clippy, tests and both architecture smoke jobs require CI. The patch does not change dependencies or remove the release hold.
- An IMAP APPEND or a provider's own Sent filing can be slow. The exact Message-ID search avoids appending an already-visible server copy but cannot guarantee deduplication if a provider independently files a copy after the search. Verify behavior using each live provider, including a failed APPEND and the already-sent recovery case.
- Existing unresolved delivery records are preserved; automatic recovery continues to honor the existing age/backoff policy. They can be retried through Delivery Recovery. No automatic resend is introduced.
- Mailbox encryption, migration, full SMTP cancellation, secure external image loading and the remaining backend roadmap are still open.

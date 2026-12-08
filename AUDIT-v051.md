# Mailane v0.5.1 — logging and maintenance review candidate

Base: `mailane-v0.5.0-audit-review-source.zip`, archive commit 00f270505acb840b574bce5b9c5955a11ee1035c. This is a source update, not a signed/compiled DMG. The supplied v0.5.0 CI logs report successful Apple Silicon and Intel tests; those results do not validate v0.5.1. The release hold remains intentional. The previous `AUDIT-v050.md` still applies to outstanding application-wide work.

## Changes

- Fixed-size Settings with a compact Diagnostics page, View Logs, folder access, retained-storage readout, clear and export. The viewer is a separate resizable modal dialog inside the main WebKit window (not a second operating-system window). It includes live/paused state, search, severity and component filters, auto-scroll, count, copy, export and historical pages. Search and copy operate on the displayed page. Export includes all retained logs. Component labels derive from operation identifiers and safe error categories, not full protocol tracing.
- Errors and warnings are recorded even when optional detailed logging is disabled. Debug/Info/Trace are gated by preferences; trace includes high-frequency state/summary operations. No raw email, address, password, stack, raw server message, token or payload is written. Allowlisted operation IDs and safe categories are retained. The renderer uses text nodes rather than HTML injection.
- 1, 3, 7, 14 or 30 day retention; 50 MiB total cap; 1 MiB new segments; legacy date-only logs remain readable. Expiry is by UTC day. Oldest segments are deleted first. The viewer retains the 2,000-entry paging limit. File storage is private; failures are reported without raw data. Storage statistics count retained application logs, not unrelated files or temporary exports. Native commands use the blocking pool for recording and reading. This is not a dedicated asynchronous queue or durable crash-log service.
- Added explicit non-truncating instance-lock open, simplified Clippy findings, made test-only legacy vault functions/test helpers test-only, grouped IMAP page arguments, silenced unused Objective-C block parameters and applied matching formatter hunks from supplied CI logs plus manual cleanup. No mail or vault protocol upgrade was made.
- SHA-pinned Node 24 Actions versions: checkout v5.0.0, setup-node v5.0.0, upload-artifact v6.0.0 and download-artifact v7.0.0. Added future-incompatibility report and strict release-only npm audit/format/Clippy gates. Public release continues to upload only DMG (checksum stays internal). Rust/npm package versions and lockfile root versions are synchronized; dependency resolutions unchanged.

## Validation performed

- `npm run check`: passed.
- `npm test`: 72 passed, zero failed (including new component/trace filtering tests).
- `python3 -B -m unittest discover -s test -p 'test_*.py'`: six passed.
- New Rust tests for essential logs, trace opt-in, rotation, retention and storage cap; not executed here. Updated native smoke test checks separate dialog, filter, pause/resume, privacy, storage and essential errors with debug disabled. It has not been run on native hardware.
- Native Rust compilation, formatting verification, full Clippy, dependency audit and Apple SDK tests could not run here. The local browser was blocked from loading app pages by environment policy, so visual and interactive verification is pending.

## Still outstanding

- `imap-proto 0.10.2` is required by locked `imap 2.4.1`; do not blindly force a newer incompatible parser. A supported migration or separately reviewed patch requires IMAP integration testing. No claim that future-compatibility warning is fixed.
- The Intel smoke log showed a macOS spell-check service timeout. Technical inputs and log search disable spellcheck. Native spell-check behavior for normal email composition is unchanged; reproduce and measure on macOS before making wider changes.
- Full dependency audit, remaining Rust formatter/Clippy results, macOS spell-check timeout investigation, physical Touch ID, live IMAP/SMTP, database migration and performance acceptance remain outstanding. Prior application-wide audit items remain open. No signing credentials, notarization or GitHub push are provided by this archive. Keep `build/RELEASE-HOLD` until actual acceptance; do not install over production data.

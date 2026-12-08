# Mailane 0.5.7 — icon and installer alignment

Baseline: distributed v0.5.6 review source on develop.

- Replace the open-envelope-with-letter drawing with a simple wider open envelope, including flap and fold lines but no protruding sheet. Keep closed-envelope artwork and read/unread action mapping unchanged. Preserve Option B threaded-list conversation icon.
- Increase the shared overflow ellipsis stroke from 1.65 to 3.2 at the same viewBox size, including bulk-action overflow. Use the main foreground color for More Folders in both themes. Existing action labels and click targets are unchanged.
- Interpret the reported DMG alignment problem as alignment inside the opened installer. Keep the 600 × 300 content layout and 100-point icon size, align Mailane.app and Applications to (150, 150) and (450, 150), and center the existing arrow artwork on the same axis. App/volume artwork is unchanged. The PNG and its binary Git patch are included. Actual Finder presentation, including label spacing and OS-controlled window positioning, must be checked on macOS. This does not change the generic macOS icon of an unopened .dmg file.
- Add a JavaScript overflow styling regression, native smoke assertion and two Python installer geometry tests. Preserve dependencies, lockfile resolution, Normal View preferences, existing CI cache, develop workflow and public release hold.

Validation: JavaScript syntax check; 91/91 JavaScript tests; 8/8 Python tests (six signing-profile, two layout). Local PNG pixel bounds checked. Patch applies to the distributed v0.5.6 archive and resulting tracked files match the full source. Native Rust and WebKit tests, Finder rendering and actual universal DMG are pending CI. No live mailbox or Touch ID tests performed. Prior audit limitations in AUDIT-v056.md and earlier notes remain outstanding; not a stable release.

# Mailane 0.6.0

Lightweight macOS email using Tauri, Rust, native WebKit, SQLite and a local encrypted credential vault (with optional macOS Keychain). No bundled Chromium, Node.js or Electron. Build output is one universal DMG for Intel and Apple Silicon, with an internal CI checksum file. The target download size is 8 MB; the actual size is reported by CI and may be higher.

## Review candidate — not a production release

This v0.6.0 snapshot is a quality and stability review candidate. See `AUDIT-v060-security.md` and the earlier `AUDIT-v060.md`, `AUDIT-v057.md`, `AUDIT-v056.md`, `AUDIT-v055.md`, `AUDIT-v054.md`, `AUDIT-v053.md`, `AUDIT-v052.md`, `AUDIT-v051.md` and `AUDIT-v050.md` for the remaining scope and mandatory native tests. Do not install over a production profile or merge into main. The release workflow deliberately holds public publishing for this candidate.

## Review update (Git only)

Save `mailane-v060-security-fix.patch` directly into Downloads. Starting from the v0.6.0 release-preparation commit (4fa4a7c or equivalent), with a clean working tree:

```sh
git status --short
# Continue on the existing develop branch, not main.
git switch develop
git pull --ff-only origin develop
git apply --check ~/Downloads/mailane-v060-security-fix.patch
git apply ~/Downloads/mailane-v060-security-fix.patch
git apply --check ~/Downloads/mailane-v060-ci-lockfix.patch
git apply ~/Downloads/mailane-v060-ci-lockfix.patch
git add -A
git commit -m "Mailane v0.6.0 - Dependency security correction"
git push origin develop
```

The security patch intentionally does not fabricate a new Cargo.lock. The first push to develop runs an explicit lockfile-resolution job on GitHub Actions, only while the release hold is present. If successful, download the `resolved-rust-lockfile` artifact, extract its `Cargo.lock`, and replace `src-tauri/Cargo.lock` with that file. Commit and push the lockfile. The next run performs the audit, builds and tests using the committed lockfile. If resolution fails, inspect the logs; do not remove the hold or commit an incompatible lockfile. No local Rust installation is required. CI never silently updates the lockfile during builds or releases.

Apply review updates on the permanent `develop` branch without creating another branch. Existing review branches remain supported for CI. The branch push triggers GitHub Actions directly; no pull request or approval is needed for the development build. Repository-side rules and environment approvals, if configured, are independent. Stop if the compatibility check fails. Do not force the patch. The candidate must not be merged until the audit and native validation are complete.

## Build and install

Actions → successful run → `Mailane-v0.6.0-universal`. The candidate is not publicly released. GitHub wraps artifacts in a ZIP for delivery; extract it to get `Mailane-0.6.0-universal.dmg`. Open it and drag Mailane to Applications. The disk image uses a custom grey-arrow background, Finder icon positions and a native Applications symlink via `dmgbuild` on CI, rather than relying on interactive Finder scripting. Native tests and packaging checks must pass on both Mac architectures before tagging.

After the candidate release hold is removed, successful pushes to `main` (or manual runs on `main`) automatically publish the version after both native architecture tests, the RustSec dependency audit and DMG verification succeed. The release job verifies the checksum and tags the tested commit without forcing any existing tag. Published versions are skipped, not overwritten. A conflicting unpublished tag or existing draft release requires manual review. An outdated build is skipped if `main` has advanced. Pull requests and tag-triggered builds only test/package. No personal access token is needed; the repository must permit the release job's `contents: write` token and tag creation.

Download the `dependency-lockfiles` artifact, copy `package-lock.json` into the root and `Cargo.lock` into `src-tauri/`, and commit them if changed. Same-version commits will not replace a published release; increment the version to distribute changes. The GitHub release contains only the universal DMG as an uploaded asset (GitHub also provides source archives). It is ad-hoc signed, not notarised; Developer ID signing and notarization are intentionally deferred. Do not disable Gatekeeper globally. Minimum macOS version is configured as 12.0; actual older OS support is not yet verified.

## Features

- Unicode subject repair for adjacent and folded MIME encoded words; existing cached headers refresh on synchronization without deleting account data. Normal View is the default; v0.5.4 resets older grouping preferences once, then preserves future selections. Settings → Appearance → Message List View selects Normal View or Conversation View; subsequent grouping preferences are preserved. Open in Conversation shows related cached messages across folders, with optional bounded server discovery. Grouping uses exact message IDs and reply headers rather than matching subjects. Individual replies, attachments and quoted sections can be opened separately.

- Onboarding without a sample inbox; account switcher; editable accounts; connection testing with a 30-second network deadline; no autocorrection of technical inputs.
- Consistent form controls, dark mode, read/unread icons, Settings Done and explicit Cancel/Send. Compact message density hides previews. The folder sidebar is fixed at 190 CSS pixels. Drag the message-list divider to resize the list; double-click to reset. Default shortcuts are Cmd+Shift+S for the sidebar and Cmd+Option+P for the reader; Cmd+Option+R for Reply All and Cmd+Shift+F for Forward. Change these in Settings → Keyboard Shortcuts.
- Rich-text composer with automatic bidirectional direction, paragraph styles, fonts, size, colors, emphasis, lists, indentation, alignment, links, local inline images and emojis. Sends HTML and plain-text MIME alternatives. Formatting uses the locally bundled open-source Tiptap 3 editor, with sanitized rich-text paste, paragraph-level automatic direction and a bundled Vazirmatn Arabic-script font subset. No hosted editor service or font requests. Link, emoji, color and highlight controls use anchored popovers. Inline pictures use a native picker that returns cancellation separately from the composer.
- Cc and Bcc are hidden for new messages. They can be revealed beside To; a populated recipient field cannot be hidden. Reply All excludes own accounts and duplicates; replies include message ID and references. Forward includes quoted original text and headers (original attachments must be attached separately). Bcc is included in the SMTP envelope and removed from transmitted message headers by lettre; a native MIME regression test checks this.
- Rich signatures per account in Settings → Signature, including enable/disable and inclusion in replies/forwards. Changing From changes the signature preview separately from the user's draft. Embedded signature images become CID attachments when sending.
- Attach local files using native file picker or drag/drop. Incoming files have on-demand saving with native save dialogs; Download All saves each in turn. Raster previews require permission. Sending: up to 30 files, 10 MiB combined, including embedded pictures. Inline image picker: PNG/JPEG/GIF/WebP, up to 750 KB each. Receiving: up to 25 MiB raw MIME and 16 MiB per saved attachment. Opening an email currently fetches its full MIME payload into memory to parse metadata; raw attachments are not cached to disk. Saving refetches the requested MIME part. Provider limits may be lower.
- Incoming HTML is parsed in an inert template and reconstructed with an allowlist of tags/attributes and restricted styling, not inserted raw. Scripts, forms, frames, external styles, SVG, active objects and embedded resource URLs are discarded. Embedded CID and supported data images require per-message permission. External images are blocked, even after consent, to prevent tracking and private-network requests through redirects or DNS. Permission for embedded images is session-only. Link opening asks for confirmation before opening outside the app. Advanced HTML newsletters may display simplified layouts. Attached files are never automatically executed.

- Drafts autosave locally after 650 ms of inactivity (or every three seconds during continuous editing), and Save and Close or Escape flushes pending changes before closing. The local Drafts folder is per account; provider-side Drafts are not listed separately in this release; local drafts are not uploaded to IMAP. Discard permanently deletes the local draft, after confirmation, and closes the editor. Recipients, formatting, attachments, signature choice and reply/forward context are restored. Successful SMTP acceptance removes the local draft; uncertain delivery retains it with a warning. Drafts are stored in the same SQLCipher-encrypted local database as cached mail. Native window close requests flush pending drafts; abrupt force-quit, power loss or an OS quit that bypasses the window handler can lose the most recent unsaved edits.

## Data and limits

The first public release requires a fresh SQLCipher database; older plaintext development databases are refused, not migrated. The local mailbox, account settings, drafts and delivery recovery records are encrypted at rest with a random 256-bit secret stored in macOS Keychain. FileVault remains recommended. The credential vault independently protects mail passwords; locking it does not hide cached messages or close the database. The cache keeps the latest 150 messages plus up to 1,000 unread and 150 starred messages. Server counts cover the entire folder; the displayed list remains bounded. Gmail, iCloud, Yahoo, Fastmail and custom IMAP/SMTP app-password authentication are supported when permitted by providers. Microsoft OAuth, automatic updates and exhaustive server-wide conversation threading are not implemented. SMTP acceptance is not proof of final delivery; Sent storage depends on your provider.

## Verification

Run `npm run check` and `npm test` on a development machine or let CI run them. Browser-mode interaction checks use in-memory fixtures, not actual email. Rust MIME tests and native WebKit smoke tests are included and run on GitHub Actions. This source release was not compiled on macOS in the development environment; live IMAP/SMTP, native save dialogs, installer appearance and size are pending native verification.

## Keychain and layout

The service and label for each account are `Mailane - Mail Credentials: Account Name`. The account UUID remains stable. After authorised access to an old item, Mailane creates the new item, reads it back, commits the new service to SQLite, and only then deletes the old item. If migration fails, the original credential remains authoritative and migration can be retried at a future login. Account nickname changes use the same process. Exact historical services are retained for account-specific cleanup. The first prompt may still display the old name; macOS controls permission wording and ad-hoc builds can prompt again after updates. In legacy Keychain mode, passwords remain in Keychain and in zeroizing process-memory buffers during a running session; no plaintext passwords are written into SQLite.

For Keychain accounts, Settings → Mail Accounts → Remove offers Clear Stored Credentials, checked by default. Cleanup is limited to known Mailane service names and the selected account UUID. If unchecked, passwords are retained and will not automatically be reused for a new account. Unattributable legacy items are not removed. No server messages are deleted.

The folder sidebar has a fixed width of 190 CSS pixels; old saved sidebar widths are ignored. The list defaults to 35% of space remaining after the sidebar. The saved message-list width remains respected within responsive limits; use Settings → Appearance → Message List Width → Reset to restore its default. Only the message-list divider supports drag, arrow keys and double-click reset. The reading pane header has only mail actions.

## Editor in 0.2.6

GitHub builds the offline editor bundle and Persian font before tests and packaging. Run `npm run build:editor` before opening the frontend or invoking Cargo locally. The generated `app/vendor` directory is intentionally not tracked. The npm lockfile is regenerated on CI if the dependency list changes; copy it back from the dependency-lockfiles artifact after the first successful build. Existing rich-text drafts and signatures are imported as sanitized HTML; unsupported HTML structures can be simplified by the new editor. The editor keeps language direction automatic, while alignment can be explicitly chosen or reset to Automatic Alignment. Font fallback is used in sent HTML; recipients may not have Vazirmatn installed. Image picker cancellation is guarded during and briefly after the native dialog; the smoke test uses a null-returning fixture, not a real interactive picker.

## Keyboard shortcuts and composer in 0.2.7

Settings now has separate pages. Keyboard Shortcuts lets you record Command/Control combinations, clear individual assignments, reset defaults and disable custom mappings. Conflicts are checked within the mail or composer context; physical key codes allow use with Persian keyboard layouts. Reserved system commands remain native. Application tooltips reflect assignments; the native macOS menu itself is not customised in this release. Cc and Bcc remain hidden by default and are exposed by controls inside To. Link, emoji, color and highlight use compact toolbar-anchored popovers; Escape dismisses the popover before the composer. The emoji picker uses a curated local set with recent items, categories, search and arrow-key navigation. No additional npm dependencies were introduced. Native Keychain migration and real WebKit integration still require verification.

## Synchronisation, notifications and folders in 0.2.8

Folder navigation displays cached mail first. A recent cache skips IMAP refresh until the configured interval elapses; manual Refresh bypasses freshness. A Rust worker checks inboxes while the app is running (including minimised when background sync is enabled). It fetches server UID sets and unread/starred flags and only fetches headers missing from the cache. This is polling, not IMAP IDLE, and does not run after quitting. First sync and UIDVALIDITY resets establish a silent baseline. New counts track newly discovered unread UIDs until read or cleared; the All and Unread counts come from the server. Other folders refresh when opened or manually refreshed. Very large mailboxes may require substantial UID searches. The cache is bounded, so not every unread or starred message is necessarily displayed.

Notifications use the Tauri notification plugin, with per-account preferences, optional sounds, grouping, and a Dock badge. Message previews default to off. Native permissions, notification delivery and notification-click behaviour depend on macOS; live tests are pending. Notification previews contain sender and subject, not body text. The selected account uses a tinted row and Active label rather than a tick.

Junk is a permanent navigation item. Manage Folders excludes built-in folders; custom folders may be created, renamed, opened, hidden or shown per account, or deleted after confirmation and an empty-mailbox check. IMAP does not provide an atomic check-and-delete transaction, so avoid changing a folder concurrently in another client. Provider-managed special folders are protected. Folder changes require a server connection; hiding changes only local visibility.

The emoji picker has a fixed seven-column grid, categories, search, recents and internal scrolling. The new native smoke assertions verify layout and insertion after bundling. No actual native build, notification delivery, or live IMAP folder mutation has been executed in this environment.

## Interface polish in 0.2.9

The account selector no longer displays unread counts in the toolbar; nonzero counts remain inside its menu and sidebar. All and Unread are the only filters; counts sit beneath the folder name. New mail tracking still drives notifications. Sync status uses distinct icons and opens an anchored details popover. In-app popovers share theme-aware borders, radius, spacing and shadows. Composer popovers always open beneath the entire formatting toolbar, adapt to the available height, and scroll within the panel or reserve writing space if needed. Font, size and paragraph controls use the same custom popover style. Native operating-system dialogs and native settings selects remain native.

## Message selection, formatting and diagnostics in 0.2.9

Command-click toggles messages, Shift-click selects ranges, and Command-A selects only displayed cached messages (not the whole server mailbox). Hover checkboxes enter selection mode without opening a message. Backspace and Forward Delete move selected messages to Trash outside editable fields. Custom assignments are preserved. Bulk operations use individual UID-validated requests, retain failed items where still cached and report partial failures; refresh before retrying a failed move. Servers must support UID MOVE.

Paragraph, font and size menus and color palettes are attached directly to their respective buttons, overlapping the next toolbar row when needed. Colors have accessible names instead of visible hex strings. Normal-height palettes are compact; unusually short windows may still need scrolling.

Settings → Diagnostics enables local structured logging without restarting. Reproduce the issue and use Export Debug Report to save a ZIP. Logs record event identifiers, safe error categories, UTC timestamps and durations, not raw errors or request payloads. The viewer shows a recent excerpt (up to 2,000 lines); the ZIP includes retained logs, errors, frontend events and basic system information. Logs expire by UTC day and are capped at 50 MiB; detailed logging is off by default, but essential errors and warnings remain enabled. Review the report before sharing. No telemetry or automatic upload.

## Interface cleanup in 0.3.0

- Compact 600 × 300 point DMG layout with matching background.
- One contextual selection toolbar with icon actions and More; the reader has no duplicate actions. Select using Command-click, Shift-click or the checkbox over the sender avatar.
- After successful removal, open the next visible message, or previous if at the end. Failed or partially completed operations do not automatically skip failed messages.
- Diagnostics uses consistent search and level filters, explicit empty states and a dedicated Copy Logs action. Search filters retained log entries locally; exports still contain all retained logs.

## Interface polish in 0.3.1

- Formatting menus attach to the clicked button without a vertical gap. Paragraph, font family and size labels follow the current editor selection.
- Copy Logs and the other diagnostics actions share a tools row below the log viewer.

## Live diagnostics in 0.3.2

- Open Application Logs using View Logs in Diagnostics. The independent resizable dialog polls every two seconds, even when debug logging is disabled. Errors and warnings are retained regardless of the debug setting.
- Search, severity and component filters operate on the current page (up to 2,000 entries). Pause freezes the view, not recording. Auto-Scroll follows new events when checked. Older Logs browses retained pages. Closing the viewer stops its poller. Logs rotate at 1 MiB per segment with a 50 MiB total cap and 1–30 days retention.

## Credential Vault (native verification required)

- New accounts default to Encrypted Vault. Create a vault in Settings → Credential Vault, then add accounts. Existing accounts keep their current Keychain mode until individually migrated. New accounts may instead use macOS Keychain or Session Only. Session Only requires re-entering the mail password after each quit. Existing accounts can migrate to Vault; switching a vault account back to another mode requires removing and re-adding it.
- Vault file `credentials.vault` resides in the private app data directory alongside the existing database. It uses RustCrypto Argon2id (64 MiB, 3 passes, parallelism 1; random 16-byte salt), a random 256-bit data key, XChaCha20-Poly1305 with fresh random 24-byte nonces, and authenticated, versioned domains for the wrapped key and encrypted credential map. Atomic owner-only file replacement and a process-level lock protect writes. There is no plaintext password or unlock key in SQLite. Memory zeroization is best effort; JavaScript, OS and protocol buffers may still retain temporary copies. No custom crypto algorithms.
- Unlock with a master password of at least 12 characters. Manual locking, default 15-minute Mac inactivity locking, sleep/session/screen lock monitoring, and Never (no inactivity locking) are configurable. The separate screen-lock setting must also be disabled if you want to remain unlocked while sleeping or locking the Mac. Never does not persist the unlocked key across quit or restart. Screen-lock notification behavior is best effort and must be verified on macOS. In-flight authenticated requests may complete after locking, but new requests for locked vault accounts fail closed. Cached mail and local drafts remain accessible; they are not encrypted by the credential vault. The background worker skips locked or missing vault credentials; Keychain/session accounts operate independently.
- Optional Touch ID uses CryptoKit Secure Enclave P-256 key agreement with biometric-current-set access control. HKDF-SHA256 derives an AES-GCM key to wrap the existing vault data key; only the hardware-sealed representation and encrypted wrapping record are persisted in the vault. No biometric Keychain entry or entitlement check is required by the new path. Enrollment verifies a fresh cryptographic unwrap before persisting. Password unlock remains independent. Disabling biometrics rotates the vault data key and requires the master password. Physical verification remains necessary.
- Migrate one account at a time by allowing Keychain access or supplying its mail password (tested against the provider). A vault entry is written/read back before changing the account reference. Legacy credentials remain until the explicit Clear Legacy Keychain action, which requires the unlocked vault and may require one final system prompt. A migrated account never falls back to Keychain. On removal, Clear Stored Credentials deletes the selected account's vault entry and known legacy items; denied legacy cleanup leaves the vault entry in place. If unchecked, saved credentials remain orphaned and cannot be reused automatically. SQLite and the vault are different files, so a crash between commits may require re-entering a password or repeating cleanup. Unidentifiable legacy items and old backups are not erased.
- Export creates an encrypted password-only backup of credentials, not account metadata, mail, or drafts. Restore requires the backup master password and every current vault account UUID to be present; it is intended for restoration of the same account configuration, not importing accounts on a fresh install. Restore and password change re-key the vault and disable Touch ID; enable it again afterwards. Old backups retain the old password and credentials, so protect or remove them yourself. Reset requires typing RESET and keeps account settings but deletes local vault credentials; create a new vault and re-enter each account password. If an old biometric item cannot be deleted, the app reports a warning and the new vault uses a different ID/key. A forgotten master password cannot be recovered. An already-working biometric unlock may continue to provide access, but changing the master password requires the old one; otherwise reset and re-enter your mail passwords or restore a backup with a known password.
- Diagnostic reports use a fixed vault event name, result category and duration, never secret payloads or vault files. Native crypto, migration, Touch ID enrollment, wake/lock behavior and actual mail operation verification are required before production use. CI runs the Rust vault regression tests and native smoke test; physical Touch ID requires manual testing. Keep an encrypted backup and do not remove legacy Keychain credentials until verified on your Mac.

### Account setup in 0.4.1

Credential Storage is below the server settings. Test and Save creates or unlocks the vault in a separate modal as needed; cancelling returns to the still-mounted account form without saving. Touch ID is offered only when enrolled and available. Session Only keeps the mail password in memory until quit; the session password dialog verifies it before authenticated operations. No account form or password is persisted by this dialog.

## Vault dialog and Touch ID compatibility in 0.4.3

Credential Vault is in Settings only; there is no permanent mailbox sidebar shortcut. A locked vault can be unlocked from the startup prompt or an explicit sync-status / refresh action. Cancelling leaves the cached mailbox available. All vault authentication forms use compact content-sized dialogs, with no empty error row.

The native availability check uses Secure Enclave hardware and LocalAuthentication, not the application-identifier entitlement. The new path verifies the cryptographic unwrap before recording enrollment. No authentication-only bypass, plaintext unlock key, or unprotected Keychain fallback is used. The old biometric Keychain path is retired; existing credentials remain password-unlockable.

### Optional Developer ID signing (GitHub Actions)

The new biometric path does not require these secrets by design. To enable the optional signed build, configure **all three** repository Actions secrets:

- `MAILANE_APPLE_CERTIFICATE`: base64 of a Developer ID Application PKCS#12 export containing the signing certificate and private key.
- `MAILANE_APPLE_CERT_PASSWORD`: password for that export.
- `MAILANE_APPLE_PROFILE`: base64 of the Apple-issued macOS Developer ID provisioning profile for explicit App ID `com.mailane.desktop`, with authorized application-identifier entitlement. The current helper expects the application ID prefix to equal the Team ID.

Generate these using your own Apple Developer account and authorized certificate; do not paste secrets into a chat, commit them, or send them in debug reports. With none configured the workflow retains ad-hoc signing. Partial configuration fails instead of silently publishing an unsigned fallback. Signing runs only on trusted main-branch push/manual builds, imports the certificate into a temporary runner keychain, embeds the matching profile, signs before the existing native smoke and DMG tests, and checks the signature and claimed entitlements. Profile and signing compatibility remain subject to Apple authorization. Notarization is not configured by this update; physical Touch ID still needs a manual acceptance test. Keep the master password and an encrypted backup.

## Secure Enclave in 0.4.3

The native Swift bridge is compiled for each Rust target on the macOS runner. Ad-hoc signing remains supported; optional Developer ID signing is retained for distribution. Old biometric Keychain enrollment is not used for unlock; use your password and enroll again. Old portable backups omit biometric records. Other local processes with access to the hardware-sealed blob may request authentication; do not approve unexpected Touch ID prompts.

## Settings overlays in 0.4.4

Vault actions use a separate native HTML dialog above Settings. Cancel leaves the existing Settings view and scroll position in place; successful operations update only the vault section. Touch ID uses the existing Secure Enclave implementation, with macOS controlling the actual biometric prompt. All Settings categories use matching outline icons.

## 0.4.5: Settings sizing and single-prompt enrollment
Settings opens at 900 × 650 CSS pixels, clamped to the available main window. Resize using the lower-right grip (arrow keys when focused; double-click resets). Only the content pane scrolls, and the chosen dimensions persist locally. Authentication overlays remain compact. Touch ID enrollment now wraps using an ephemeral software private key and the enclave public key, and verifies the actual private-key unwrap before committing the enrollment. Existing records remain compatible. The intended single-prompt behavior requires physical Mac verification. Release publishing still checks SHA-256 internally but uploads only the universal DMG. Existing releases are not changed.

## 0.4.6: Fixed Settings and inline biometric unlock
Settings uses a fixed 900 × 650 CSS-pixel target, constrained by the main window; previous manual size preferences are ignored. Only the content pane scrolls. The Settings icon and sync status share an aligned footer baseline. Vault unlock dialogs offer a compact fingerprint button inside the password field when Touch ID is enrolled and available. Password unlock remains independent; native biometric behavior still needs physical verification.

### Encrypted storage and clean installation (v0.6.0)

- Production storage uses SQLCipher 4.20.0 / SQLite 3.54.1. Every mailbox and draft connection receives the same independently generated random database secret before accessing any schema. SQLCipher page authentication is required. Temporary SQL storage is in memory; database and WAL files are encrypted. The Keychain item is `Mailane - Database Encryption` (account `mailbox-key-v1`). The database key is not the vault password and is not included in credential exports. Losing the key means losing access to local mail and drafts.
- A legacy plaintext database, absent key for an existing database, or orphaned journal fails closed. Mailane does not delete or silently reset local data. Do not copy a plaintext database into the new installation. A clean install is only appropriate for users who accept reconfiguring their accounts and losing local-only data.
- Close Mailane fully before resetting. The existing macOS app data directory is `~/Library/Application Support/com.mailane.desktop/v2` (Tauri app data directory plus `v2`). Rename the whole directory to a private backup rather than selectively deleting SQLite files. Do not remove the database Keychain item if you need to open a previously encrypted backup. Keep old plaintext backups protected, and remove them when no longer required. Never delete unrelated Keychain entries. Fresh account UUIDs prevent old mail credential records from being reused automatically.
- Encryption protects files at rest, not an attacker controlling the running process, a compromised macOS login, decrypted application memory, or exported/downloaded files. Locking the credential vault continues to limit mail authentication, not cached mail access. Window geometry and privacy-filtered logs are separate files. The app does not perform secure erasure of old plaintext backups or SSD snapshots.

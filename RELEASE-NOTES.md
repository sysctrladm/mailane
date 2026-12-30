# Mailane v1.0.42

Mailane is a lightweight, privacy-conscious email client for macOS, built with Rust, Tauri and native WebKit.

## What’s new in v1.0.42

- Use a theme-aware, tick-free option menu for every single-choice dropdown. The selected row is highlighted; existing values, labels, dimensions and change handlers are preserved.
- Use white dropdown fields in light mode and retain the existing dark field colors.

## Preserved v1.0.40 improvements

- Apply background mailbox sync updates even after older messages have been loaded automatically. Merge fresh rows by account, folder and IMAP UID identity, preserve loaded history and selection, and keep the current scroll position (or show new messages at the top).
- Refresh both individual and All Accounts mailboxes; defer cache updates during foreground paging and message actions, and discard stale scope or vault results.

- Ensure keyboard focus transfers to the message list when WebKit cannot focus a message button, and test navigation only after window activation and the closed Settings dialog has released the mailbox for input. Remove closed transient update dialogs synchronously to avoid stale modal state.
- Compact the manual update dialog to 440 × 180 px in the app theme, with Release Notes, Close and Download. Previously skipped versions remain respected by automatic checks.
- Use equal 6 px gaps in the Settings Current Version text and status. Keep the automatic update notification unchanged.
- Build correction: account for RUSTSEC-2026-0740 on zbus 5.19.0/6.6.0 and RUSTSEC-2026-0741 on zvariant 5.15.1 only when fresh locked dependency trees prove their absence from both shipped macOS architectures. The full audit, strict failure gates and dependency lockfiles remain unchanged.

## Preserved v1.0.38 improvements

- Keep independently forwarded messages in separate conversations and prioritise direct reply headers instead of merging all shared references.
- Show the existing unread styling on a collapsed conversation whenever any of its loaded messages is unread. Expanded rows continue to reflect individual message flags.

## Preserved v1.0.36 improvements

- Move the automatic update notification to 10 px from the right and bottom inner panel edges, keeping its size and layout unchanged.

## Preserved v1.0.34 improvements

- One Automatic Lock dropdown with inactivity intervals, On Screen Lock and On App Restart; restart-only is the default for new profiles.
- Preserve existing locking preferences, including combined inactivity and screen-lock settings, until a new policy is chosen. Manual locking and the locked startup gate remain available in every mode.

## Preserved v1.0.32 improvements

- Automatic update checks show a compact, non-blocking bottom-right notification with Release Notes, Download and dismissal, inset from the active content panel. Manual checks use a separate dialog.
- Remind at most once per 24 hours for the same release, with immediate notification of a newer release. Respect vault locking, active dialogs and undo notices.
- Test the actual notification in a local browser by serving the repository with `python3 -m http.server 8765 --bind 127.0.0.1` and opening `http://127.0.0.1:8765/test/update-notification-preview.html` (no native toolchain or release required).

## Preserved v1.0.30 improvements

- Automatically load older emails when scrolling to the end of the list, including server search results and Todo.
- Remove the Browse Mail History and Latest Messages buttons; refresh returns to recent mail. Preserve server search and loaded message identities.

- Release security gate: still audits the complete locked Rust dependency graph. The exact D-Bus advisory on zbus 5.19.0/6.6.0 and yanked field-offset 0.3.6 only cease blocking the macOS release if Cargo proves they are absent from both Apple Silicon and Intel targets. All other vulnerabilities, unsound and yanked dependency findings remain blocking; maintenance warnings remain visible.

## Preserved v1.0.28 improvements

- Retry automatic update checks after temporary startup failures, without delaying mail startup.
- Record automatic and manual update check outcomes in Diagnostics.

## Preserved v1.0.26 improvements

- Compact Settings rows with balanced 10 px spacing on either side of section dividers.
- Show the update check result directly below the current version, without an extra row.

## Preserved v1.0.24 improvements

- Settings uses subtle dividers between sections only, including shortcut groups, notification groups, diagnostics and About. Individual settings rows no longer have visible separators.

## Preserved v1.0.22 improvements

- Check for Updates is also available in the native Mailane menu, directly below About Mailane.

## Preserved v1.0.20 improvements

- Check for stable Mailane releases after startup, or manually in Settings → General.
- Review release notes, skip a version, defer the notice or open the official universal DMG download in the browser. No background installation.

## Preserved v1.0.18 improvements

- Match the Add Account button colors to the outlined account actions without changing its dimensions.
- Stabilize paragraph, font family and font size dropdown widths in the composer and signature editor.

## Preserved v1.0.16 improvements

- Explicitly activate the main window on its first reveal; native smoke checks wait for keyboard focus before checking search styling.

- Apply the saved Light, Dark or System theme before the initial document paint.
- Prepare the locked startup view and restore native window geometry before revealing the window; no app-controlled startup transitions.
- Retain the existing vault lock, reload and window-size behavior. macOS may still animate native window or fullscreen transitions.

## Preserved v1.0.14 improvements

- Set the default sending account from Mail Accounts. New mail uses it automatically; replies, forwards and drafts retain their account.
- Local encrypted recipient history suggests addresses in To, Cc and Bcc. It learns from synchronized headers and accepted sends, with an enable switch and clear option in General.
- Consistent account controls, row spacing and margins.

## Preserved v1.0.10 improvements

- Undo notices adapt from 280 to 360 CSS pixels, constrained by viewport width.
- DMG Finder window starts at a position centered for a 1440 × 900 reference display; Finder may adjust it on other displays.

## Preserved v1.0.8 improvements

- Native macOS window appearance follows Mailane’s Light, Dark or System preference, including the locked startup screen. Native window controls remain intact.

## Preserved v1.0.6 improvements

- Trash actions are folder-aware: restore to the original folder or permanently delete with confirmation, including multi-account selections. Confirmed IMAP move identities are retained in encrypted storage; messages with unknown origins restore to their own account’s Inbox. Changed or unavailable recorded destinations are not guessed.
- Permanent deletion is UID-specific and requires server support; it never offers Undo.
- Undo Send and Undo Delete use identical inverse-theme popups, with a shrinking time bar and no countdown digits or sending ellipsis.

## Preserved v1.0.4 improvements

- Shared bottom-center Undo Send and Undo Delete notices with shrinking time bars; delayed send closes the composer after saving an encrypted draft.
- The All Accounts trigger no longer duplicates the Inbox unread count.
- Responsive single-row formatting toolbar with More Formatting overflow.

## Preserved v1.0.2 improvements

- All Accounts combines standard mailboxes, unread and Todo counts, search and conversations while keeping each message tied to its original account. Choose an individual account for custom folders.
- Compose from All Accounts requires choosing From. Reply, Forward and saved drafts retain their original account; the signature follows the selected sender.
- Undo Delete (Command+Z or Edit → Undo Delete) restores the last deletion batch when the server supplies exact COPYUID identities. No undo for permanent deletion or unconfirmed mappings. Undo history is cleared when the vault locks or the app exits.
- Send Delay in General defaults to ten seconds (Off, 5, 10, 15, 30 or 60 seconds). Undo Send cancels the countdown before SMTP and retains the draft. If the vault locks or the app stops during the countdown, the saved draft stays unsent.
- The previous Mailane layout, settings, notification sounds and vault design are preserved.

## Preserved v1.0.0 improvements

- Refined conversation rows with dashed guides, centered junction dots, visible subjects, symmetrical row selection and distinct read/unread text.
- Sender Display preference: Resolved Name uses the original message display name when available; Email Address displays the sender address. Both fall back safely if a header is missing.
- System Default notification sound and six original bundled chimes with an integrated preview button; Todo count for synchronized folders.
- Safe HTML table formatting, compact reader, right-click message actions, attachment indicators and improved navigation focus.


- **Recipient headers:** visible To and Cc addresses, expandable long lists, and Bcc only if present in retrieved headers. Applies to individual and conversation messages.
- **Conversations:** parent-child hierarchy derived from Message-ID, References and In-Reply-To; collapsed by default, with individual messages opened independently. Full conversation reader remains available. New profiles default to grouping; existing preferences are preserved.
- **Workspace:** centered responsive search (maximum 640px), focus retained during refresh, 180px folder sidebar, approximately 280px message list at the default window width and Reset Layout control.
- **Appearance:** independently adjustable interface (13px default) and reading (14px default) fonts, compact/comfortable/spacious density, immediate preview and saved preferences. New profiles use Compact. Existing Persian/RTL support and lock screen are preserved.
- **Release presentation:** public asset `Mailane-Universal.dmg`, comparison link only; versioned build artifact and internal checksum remain unchanged.

## Preserved v0.6.7 improvements

- **Account connection feedback:** Add and Edit Mail Account show the existing synchronization spinner beside “Testing…” while IMAP and SMTP are being verified. The button keeps its width and returns to “Test and Save” on completion or failure. Reduced-motion preferences are respected.

- **Security and reliability review:** stale account, folder, draft and summary responses cannot restore cleared mailbox state after a lock or superseded navigation. Attachment export stops when the vault is locked.
- **Draft safety and performance:** autosave coalesces queued edits, skips unchanged revisions and deletes drafts using the last saved sender account. Todo sorting parses each timestamp once.

## Preserved improvements from v0.6.6

- **Automatic Lock switch:** defaults to disabled on new profiles. Lock After starts at five minutes, is unavailable while disabled, and remembers the chosen interval when turned off. Existing enabled settings remain enabled. Manual locking and separate screen-lock and sleep protection are unchanged.

## Preserved improvements from v0.6.5

- **Automatic locking:** removes the one-minute option from production settings. Automatic locking starts at five minutes; existing one-minute preferences migrate to five minutes without disabling protection. The inactivity timer remains disabled by default for new profiles. Other intervals, manual locking, screen-lock and sleep protection remain unchanged.

- **Release efficiency:** routine releases run native smoke tests on macOS 15 Apple Silicon (on the build runner) and Intel (one additional runner). Full macOS 15/26 testing remains available on demand. All existing dependency audits, lint, unit tests, packaging and release integrity checks remain mandatory.

- **App identity:** changes the macOS bundle identifier to `ir.rootprompt.mailane`. Existing encrypted v3 profiles retain their original storage directory; no data migration or reset is required. macOS may request notification permission again; use the master password and re-enable Touch ID if needed.

## Preserved improvements from v0.6.4

- **IMAP migration:** replaces the alpha client with the released `async-imap 0.12.0` and `imap-proto 0.17.0`; retains the existing bounded native TLS transport and UID-specific mutations.
- **Stable dependency policy:** CI rejects prerelease Rust and npm lockfile entries, including indirect dependencies, while retaining vulnerability, unsoundness and yanked-release checks.
- **Build efficiency:** caches registry work during preflight and uses parallel code generation with thin LTO; reports universal executable and installer sizes as before.

## Preserved improvements from v0.6.3

- **Installer:** refreshed drag-and-drop DMG design with a silver gradient, clear installation guidance and standard/Retina background artwork.
- **Unlock screen:** shorter single-line instructions at normal card width, with no empty error row below the button. The footer reads “Encrypted credentials. Keep your password safe.”

## Preserved improvements from v0.6.2

- **Touch ID appearance:** the approved fingerprint design is rendered at 20 × 20 CSS pixels in a 36px inline button, with subtle separation from password visibility.
- **Public documentation:** refreshed README with a product-focused overview, compatibility, installation and security guidance.

## Included improvements from v0.6.1

- **Vault locking:** lock immediately from the padlock above Settings or with the customizable ⌘ Shift L shortcut. The default Todo shortcut is now ⌘ Shift T.
- **Application-specific inactivity:** automatic locking measures inactivity within Mailane, including when minimized while working in other apps. Mail synchronization does not reset the timer. Existing timeout choices are retained, except the retired one-minute interval, which migrates to five minutes. The inactivity timer is disabled by default for new profiles. The separate screen-lock and sleep protection remains enabled by default.
- **Unlock screen:** remembers the selected light, dark or system appearance. Optional Touch ID has a compact, thin-line fingerprint icon inside the password field.
- **Keyboard shortcuts:** recording, clearing, cancelling and resetting use compact single-line controls, with normal conflict checks and customizable vault locking.
- **Diagnostics:** improved local reports identify timer configuration, inactivity, monitor delays, lock decisions and notification/rendering failures. No telemetry or automatic log uploads.

## Mailane features

- Universal application for Apple Silicon and Intel, using native WebKit instead of Electron.
- Password-protected Local Vault and SQLCipher-encrypted local mail, drafts and delivery recovery. Optional device-bound Touch ID where supported; no Keychain credential-storage mode.
- Multiple IMAP accounts, normal and conversation views, Todo, custom folders, search, bulk actions and configurable reading pane.
- Rich text composition, signatures, local autosaved drafts, attachments and multilingual/RTL text.
- Secure IMAP/SMTP, responsive sending and Sent-copy recovery without automatic SMTP replay.
- Remote images blocked by default; individually permitted static PNG/JPEG images use a restricted HTTPS loader.
- Optional quit confirmation in General settings.

## Installation and compatibility

Download the universal DMG, open it and drag Mailane into Applications. See the [README](https://github.com/sysctrladm/mailane#readme) for authentication requirements, installation guidance and limitations. The minimum operating system is macOS 15 Sequoia. This release uses ad-hoc signing and is not Apple-notarized. Accounts requiring OAuth-only authentication are not supported.

Existing compatible v3 profiles are retained. Development builds using the old v2 profile are not migrated automatically. Reconfigure accounts and sync from the server when moving from v2. Keep old data until you have recovered any local-only drafts you need. Remember your master password; no recovery backdoor exists.

Mohammad Naeim · [RootPrompt](https://rootprompt.ir/) · © 2026 RootPrompt

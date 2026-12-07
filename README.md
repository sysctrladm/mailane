# Mailane — macOS

![Mailane icon](branding/mailane.svg)

A quiet inbox. The email companion to Portlane.

An independently implemented, Crooli-inspired email client. The light neutral canvas, narrow navigation rail, rounded inbox and reader cards, and toolbar are based on the upstream public design description, not copied source or trademark assets. The actual upstream PNG could not be retrieved for a pixel comparison. This is an initial build, not a verified production replacement.

## Build without installing developer tools

1. Create an empty GitHub repository (do not initialise it with a README).
2. Extract this ZIP. In Terminal, `cd` into the extracted `mailane` folder.
3. Run the commands below, replacing the owner and repo with your own.

```sh
git init
git add .
git commit -m "Initial Mailane app"
git branch -M main
git remote add origin https://github.com/YOUR-USERNAME/YOUR-REPO.git
git push -u origin main
```

If Git asks you to configure your identity, use `git config user.name "Your Name"` and `git config user.email "you@example.com"`, then retry the commit. GitHub HTTPS pushes require an authenticated Git credential or personal access token, not your GitHub password. Do not put tokens into source or the remote URL. GitHub Actions must be enabled in the repository.

Open the repository's **Actions → Build macOS → latest run → Artifacts**. Download `Mailane-arm64` for Apple Silicon or `Mailane-x64` for Intel. Extract the outer artifact ZIP, open the DMG, and drag Mailane to Applications. The included app ZIP is an alternative. To create a persistent GitHub Release rather than just an expiring Actions artifact:

```sh
git tag v0.1.1
git push origin v0.1.1
```

Then look under **Releases**. The v0.1.0 Apple Silicon GitHub build packaged and passed signature verification but failed the renderer smoke test at the logo check. v0.1.1 keeps the logo mounted and waits for real image decoding; the updated native smoke test still needs to pass on GitHub. No binaries have been built in this environment. If packaging fails, inspect the failing Actions step. Dependencies are exact direct versions but transitive resolution is not locked yet; retain the generated package-lock.json after the first successful install and switch to npm ci for repeatable builds.

## macOS security

The workflow builds locally ad-hoc-signed packages. These are **not** Apple Developer ID signed or notarised. macOS may block them on first launch. For your own trusted build, try opening the app and then use System Settings → Privacy & Security → Open Anyway, if macOS offers it. Do not disable Gatekeeper or run untrusted packages. Proper distribution needs Apple Developer ID signing and notarisation, which require Apple credentials and setup outside this package.

## Mail

Open Settings → Add account. Use a provider-issued app password where required; Gmail typically needs two-step verification enabled, iCloud needs an app-specific password. Providers with app-password support are Gmail, iCloud, Yahoo, Fastmail and custom IMAP/SMTP (manual server fields). This version uses one login username/password for both protocols. Outlook/Microsoft 365 OAuth and Google OAuth are not implemented. No password is needed for demo mode.

The app tests IMAP and SMTP before saving. You can edit accounts in place, set a nickname and change credentials. Native window controls use Electron's macOS hiddenInset titlebar; ⌘⇧R toggles the reader. The optional assistance switch hides the entire card and related buttons when off. The enabled tools are simple local text extraction and inbox review, not generative AI. No Claude Code or Codex is needed.

Reading uses plain text rather than rendering HTML email. Remote images, renderer network requests, external navigation and permissions are blocked; emails are inserted as text, not executable markup. Passwords are encrypted with Electron safeStorage (macOS Keychain-backed); the local cache is not separately encrypted, so enable FileVault if appropriate. Remove an account to clear its local cache. Mail communicates directly with configured servers via TLS. No telemetry or third-party AI service. Sends are confirmed via a native dialog; trash requires explicit confirmation. Archive/trash use server special-use folders rather than permanently deleting mail.

## Implemented / limitations

- Inbox, folder browsing, basic recent-message sync, local cached search, unread/star filters, read/unread, star, archive, move to trash, compose and reply, per-account settings, light/dark mode and sample inbox.
- Only the latest 150 messages per folder are synced on opening or manual refresh. Offline cache includes bodies already opened; there is no background push sync, server-wide search, threading, attachment download/upload, editable server drafts or HTML renderer. SMTP delivery does not explicitly append a Sent copy; some providers do this themselves. Starred is scoped to the loaded inbox. No auto-updates, calendar or contacts integration.
- An Electron application bundles its runtime; it is larger than the upstream Tauri app. No additional runtime needs installing on your Mac. Apple Silicon and Intel are separate packages, and the actual deployment minimum macOS version has not been tested.
- No claim of pixel-perfect replication, zero bugs, or live-provider interoperability until those tests are run. The original project did not display a general open-source licence, so no source code or logos were copied.

## Checks

`npm run check` and `npm test` run on GitHub Actions. Six dependency-free model tests passed in the creation environment. GitHub Actions additionally launches the packaged app with an isolated temporary profile, checks the sample inbox and verifies the reading-pane preference through real Electron IPC before publishing artifacts. The updated smoke test also verifies successful image decoding and that the logo remains mounted across renders. It has not been run on macOS in this environment. The earlier Folio prototype passed browser demo checks for opening messages, reader collapse/restore, assistance and search. The Mailane revision could not repeat those checks because this environment blocks local browser navigation. The native smoke test is included in CI. The real Electron IPC, live IMAP/SMTP, macOS Keychain, packaging and native window controls were not executed in the creation environment. Use a disposable test account before relying on the app for important mail.

Reference: https://github.com/xandertaylorx/crooli-mail and issue https://github.com/xandertaylorx/crooli-mail/issues/1 .

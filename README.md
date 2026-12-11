<p align="center">
  <img src="build/icon.png" width="96" alt="Mailane app icon">
</p>

<h1 align="center">Mailane</h1>
<p align="center"><strong>A lightweight, privacy-conscious email client for macOS.</strong></p>
<p align="center">Intel &amp; Apple Silicon · Encrypted local storage · No telemetry</p>
<p align="center">
  <a href="https://github.com/sysctrladm/mailane/releases/latest">Download for macOS</a> ·
  <a href="https://github.com/sysctrladm/mailane/issues">Report an issue</a> ·
  <a href="https://rootprompt.ir/">Website</a>
</p>

## About

Mailane brings everyday email into a clean, compact desktop interface. Built with Rust, Tauri and macOS WebKit, it uses the system web engine instead of bundling Chromium or Electron. Your mail connects directly to your email provider, without a Mailane cloud service.

## Download and install

| | Requirements |
| --- | --- |
| Operating system | macOS 15 Sequoia or later (latest security updates recommended) |
| Processor | Apple Silicon or Intel |
| Installer | Universal DMG |
| Mail account | IMAP and SMTP with supported password or app-specific password authentication |

1. Visit [GitHub Releases](https://github.com/sysctrladm/mailane/releases) and download the latest published universal DMG, for example `Mailane-0.6.0-universal.dmg`.
2. Open the disk image and drag **Mailane** into **Applications**.
3. Launch Mailane and create a strong master password. Keep it safe: there is no password recovery.
4. Add your email account and let Mailane synchronize your mailbox. Enter your provider's server settings and an app-specific password if required.

Public builds are ad-hoc signed and are not Apple-notarized. macOS may block the first launch or show a security warning. Only if you trust the download from the official repository, use the app-specific **Open Anyway** option in Privacy & Security, when offered after attempting to open Mailane. Do not disable Gatekeeper or bypass a malware warning.

No Rust, Node.js or other development tools are required to install and use the app. If no public DMG is listed yet, a stable release has not been published.

## Features

### Reading and organizing

- Multiple IMAP accounts, account switching and custom folder management.
- Normal and Conversation views, All and Unread filters, search, Todo and bulk message actions. Todo is a virtual view of IMAP-flagged messages, not a separate server folder.
- Right or Bottom reading pane, adjustable message-list width and a collapsible folder sidebar.
- Light and Dark appearance, customizable keyboard shortcuts and window-state restoration.
- Background inbox polling while Mailane is running, with optional macOS notifications and Dock badges.
- HTML email rendering with restricted markup, support for embedded images and on-demand attachment saving.

### Writing and sending

- Rich-text composition with formatting, links, lists, inline pictures and emojis.
- Unicode and bidirectional text support, including Persian and Arabic.
- Per-account signatures, Cc and Bcc, Reply, Reply All and Forward.
- Local autosaved drafts, native file selection and drag-and-drop attachments.
- Automatic Sent-folder updates and recovery of failed Sent-copy operations without automatically resending accepted mail.

### Privacy and security

- SQLCipher-encrypted local database for cached messages, account metadata, drafts and delivery recovery records.
- A randomly generated database encryption secret and account passwords protected by the encrypted Local Vault.
- Lock the vault from the padlock above Settings or press **Cmd + Shift + L** (the customizable default), including inside Mailane Settings. The default Todo shortcut is **Cmd + Shift + T**. The idle timeout measures inactivity within Mailane, including time spent using other apps. A native AppKit local input monitor renews a sleep-inclusive monotonic clock only for Mailane input; an expired session cannot be renewed by returning to the app. An enabled idle timeout keeps the native monitor eligible to run while minimized without preventing Mac sleep; the activity ends on locking or selecting Never. Enable diagnostic logging to inspect `vaultTimerPolicy` and `vaultIdleSample` entries (application visibility, idle seconds, session seconds, timeout, remaining time and lock decision; monitor delays, event dispatch and unlock-screen rendering are also recorded). It defaults to Never for new profiles; existing choices are preserved. A one-minute option is available for testing. The unlock screen remembers the last successfully saved appearance; only the theme is cached in WebView storage. Lock When Mac Is Locked remains a separate setting, enabled by default.
- Master-password unlocking with Argon2id and authenticated XChaCha20-Poly1305 vault encryption. Optional Touch ID uses a device-bound Secure Enclave key; account passwords and the database key remain inside the Local Vault. No Keychain credential-storage mode.
- Secure IMAP and SMTP connections using TLS; bounded network requests and message parsing.
- Remote images blocked by default. Supported external images can be loaded individually with explicit consent and restricted HTTPS fetching.
- Local diagnostic logs and optional manual report export. No telemetry or automatic log uploads.

## Email provider compatibility

Mailane works with standard IMAP/SMTP services that permit the supported authentication methods. Gmail, iCloud Mail, Yahoo Mail, Fastmail and custom mail servers can be configured when their account policies allow password or app-specific password access. IMAP must be enabled if required by the provider.

Microsoft OAuth and other OAuth sign-in flows are not supported. Accounts that require OAuth-only authentication cannot currently connect. Provider-specific folder behavior and features may vary.

## Privacy and data storage

Mailane's local mailbox database and its write-ahead log are encrypted at rest. The random database key is stored inside the password-encrypted Local Vault. Changing the master password preserves that key and disables biometric enrollment. Touch ID requires compatible hardware, enrolled fingerprints and support from macOS for the app signature; if unavailable or cancelled, use the master password. Enable it explicitly in Settings → Credential Vault. Disabling Touch ID rotates the vault wrapping key without changing the mailbox key. Old backups retain their original protection. Losing the password or vault file may make cached mail and drafts unrecoverable.

Locking closes the encrypted mailbox connection, clears displayed mail and cancels authenticated network operations. Already exported files and notifications outside Mailane are not recalled. Encryption at rest does not protect against a compromised running Mac, readable process memory or files you explicitly export or download. Window preferences, the quit-confirmation setting and privacy-filtered logs are stored separately. FileVault is recommended for additional device-level protection.

Loading remote images can disclose your IP address and that you opened an email. Some images and complex newsletters may be restricted or displayed differently for security reasons.

## Current limitations

- The local mailbox cache is bounded; Mailane is not a complete offline archive of every server message.
- Drafts are stored locally, not synchronized to server Drafts folders.
- Background synchronization stops when Mailane quits.
- Sending attachments is limited to 30 files and 10 MiB combined, including inline images; incoming messages and attachments also have size limits. Providers may impose lower limits.
- SMTP acceptance does not guarantee final delivery. If submission status is uncertain, check with your provider before attempting to resend.
- No automatic application updates. Download newer versions from GitHub Releases.

### Upgrading from a development build

This build creates a fresh `~/Library/Application Support/com.mailane.desktop/v3` profile. The previous `v2` directory and any old Keychain entries are left untouched. Reconfigure accounts and sync from the server. Unsynchronized drafts and local-only data do not transfer. Keep the old profile and original encryption key if you need to recover it. For a full new-profile backup, quit Mailane and copy the entire v3 directory, including `credentials.vault`, `mailane.sqlite3` and any accompanying journal files, to a private backup location. Keep the matching master password separately. To restore, quit Mailane, move the current v3 directory aside without deleting it, and copy the complete matching backup into its place. Do not mix individual database and vault files from different backups. A credential-only vault export is not a mailbox backup. If the password is lost there is no recovery backdoor.

## Development and reporting issues

Mailane uses Rust, Tauri 2, native WebKit, SQLCipher, a password-encrypted Local Vault and the locally bundled Tiptap editor. GitHub Actions builds the universal application and runs dependency audits, strict Rust formatting and lint checks, regression tests, DMG verification and native smoke tests on Intel and Apple Silicon. See the [CI workflow](.github/workflows/macos.yml) for build details. Development takes place on `develop`; public releases are published from `main` only after release approval and successful validation.

### Preparing development patches

Patch authors must use the same Rust formatter as CI before exporting a patch. On the patch-authoring machine, install the pinned toolchain once:

```sh
rustup toolchain install 1.95.0 --profile minimal --component rustfmt
```

Stage or intent-to-add any new source files, then use `bash build/export-patch.sh <base-commit> /absolute/path/to/mailane-update.patch` instead of exporting a raw Git diff. The exporter formats the Rust sources, checks formatting again and checks the diff for whitespace errors. It refuses to write a patch if any check fails or Rust tooling is unavailable. Review the formatted changes before distribution. The receiving machine does not need Rust to apply the patch. CI still rejects unformatted commits and enforces the existing lint, test and security gates.

If you encounter a problem, open an [issue](https://github.com/sysctrladm/mailane/issues) with your Mailane version, macOS version, processor type, steps to reproduce and expected behavior. You can export a diagnostic report from Settings → Diagnostics. Review reports before sharing and never include passwords, app-specific passwords, encryption keys or private email content.

## Developer

**Mohammad Naeim**

[RootPrompt](https://rootprompt.ir/)

© 2026 RootPrompt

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
| Operating system | macOS 12 Monterey or later (configured minimum; older-system compatibility is not fully verified) |
| Processor | Apple Silicon or Intel |
| Installer | Universal DMG |
| Mail account | IMAP and SMTP with supported password or app-specific password authentication |

1. Visit [GitHub Releases](https://github.com/sysctrladm/mailane/releases) and download the latest published universal DMG, for example `Mailane-0.6.0-universal.dmg`.
2. Open the disk image and drag **Mailane** into **Applications**.
3. Launch Mailane and add your email account. Enter your provider's server settings and an app-specific password if required.
4. Configure the credential vault and optional Touch ID, then let Mailane synchronize your mailbox.

Public builds are ad-hoc signed and are not Apple-notarized. macOS may block the first launch or show a security warning. Only if you trust the download from the official repository, use the app-specific **Open Anyway** option in Privacy & Security (Security & Privacy on macOS 12), when offered after attempting to open Mailane. Do not disable Gatekeeper or bypass a malware warning.

No Rust, Node.js or other development tools are required to install and use the app. If no public DMG is listed yet, a stable release has not been published.

## Features

### Reading and organizing

- Multiple IMAP accounts, account switching and custom folder management.
- Normal and Conversation views, All and Unread filters, search, starring and bulk message actions.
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
- A randomly generated database encryption secret stored in macOS Keychain.
- A separate encrypted credential vault protected by a master password, with optional Touch ID on compatible Macs.
- Secure IMAP and SMTP connections using TLS; bounded network requests and message parsing.
- Remote images blocked by default. Supported external images can be loaded individually with explicit consent and restricted HTTPS fetching.
- Local diagnostic logs and optional manual report export. No telemetry or automatic log uploads.

## Email provider compatibility

Mailane works with standard IMAP/SMTP services that permit the supported authentication methods. Gmail, iCloud Mail, Yahoo Mail, Fastmail and custom mail servers can be configured when their account policies allow password or app-specific password access. IMAP must be enabled if required by the provider.

Microsoft OAuth and other OAuth sign-in flows are not supported. Accounts that require OAuth-only authentication cannot currently connect. Provider-specific folder behavior and features may vary.

## Privacy and data storage

Mailane's local mailbox database and its write-ahead log are encrypted at rest. The database key is independent of the credential vault password. The Keychain item is `Mailane - Database Encryption`; losing it can make the local database unrecoverable.

Locking the credential vault restricts authentication with stored vault credentials; it does **not** hide already cached emails or lock the entire application. Encryption at rest does not protect against a compromised running Mac, readable process memory or files you explicitly export or download. Window preferences and privacy-filtered logs are stored separately. FileVault is recommended for additional device-level protection.

Loading remote images can disclose your IP address and that you opened an email. Some images and complex newsletters may be restricted or displayed differently for security reasons.

## Current limitations

- The local mailbox cache is bounded; Mailane is not a complete offline archive of every server message.
- Drafts are stored locally, not synchronized to server Drafts folders.
- Background synchronization stops when Mailane quits.
- Sending attachments is limited to 30 files and 10 MiB combined, including inline images; incoming messages and attachments also have size limits. Providers may impose lower limits.
- SMTP acceptance does not guarantee final delivery. If submission status is uncertain, check with your provider before attempting to resend.
- No automatic application updates. Download newer versions from GitHub Releases.

### Upgrading from a development build

Version 0.6.0 uses encrypted storage and does not migrate older plaintext development databases. A clean profile is required for those builds. Quit Mailane and back up the existing `~/Library/Application Support/com.mailane.desktop/v2` directory before moving it aside. Reconfigure accounts in the new installation. Unsynchronized drafts and other local-only data will not automatically transfer. Old plaintext backups remain unencrypted; protect them and do not delete the database Keychain item if an encrypted backup still needs it.

## Development and reporting issues

Mailane uses Rust, Tauri 2, native WebKit, SQLCipher, macOS Keychain and the locally bundled Tiptap editor. GitHub Actions builds the universal application and runs dependency audits, strict Rust formatting and lint checks, regression tests, DMG verification and native smoke tests on Intel and Apple Silicon. See the [CI workflow](.github/workflows/macos.yml) for build details. Development takes place on `develop`; public releases are published from `main` only after release approval and successful validation.

If you encounter a problem, open an [issue](https://github.com/sysctrladm/mailane/issues) with your Mailane version, macOS version, processor type, steps to reproduce and expected behavior. You can export a diagnostic report from Settings → Diagnostics. Review reports before sharing and never include passwords, app-specific passwords, encryption keys or private email content.

## Developer

**Mohammad Naeim**

[RootPrompt](https://rootprompt.ir/)

© 2026 RootPrompt

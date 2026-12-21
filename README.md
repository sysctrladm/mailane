<p align="center">
  <img src="build/icon.png" alt="Mailane app icon" width="120">
</p>

<h1 align="center">Mailane</h1>

<p align="center">
  <strong>A lightweight, privacy-conscious email client for macOS.</strong><br>
  Your email. Your Mac. Your control.
</p>

<p align="center">
  <a href="https://github.com/sysctrladm/mailane/releases/latest"><img alt="Version 1.0.12" src="https://img.shields.io/badge/version-1.0.12-24292f?style=flat-square"></a>
  <img alt="macOS 15+" src="https://img.shields.io/badge/macOS-15%2B-24292f?style=flat-square">
  <img alt="Apple Silicon and Intel" src="https://img.shields.io/badge/architecture-Universal-24292f?style=flat-square">
  <img alt="No telemetry" src="https://img.shields.io/badge/telemetry-none-2e7d65?style=flat-square">
</p>

<p align="center">
  <a href="https://github.com/sysctrladm/mailane/releases/latest"><strong>Download for macOS</strong></a> ·
  <a href="RELEASE-NOTES.md">What's new</a> ·
  <a href="https://github.com/sysctrladm/mailane/issues">Report an issue</a> ·
  <a href="https://rootprompt.ir/">RootPrompt</a>
</p>

---

## Overview

Mailane brings everyday email into a clean, compact macOS interface. It connects directly to your mail provider, keeps cached mail encrypted on your Mac, and does not rely on a Mailane cloud service or collect telemetry.

Built with Rust, Tauri and native WebKit, without bundling Chromium or Electron.

## Features

| | |
| --- | --- |
| **Email** | Multiple IMAP accounts, account switching, search, unread filters and custom folders. |
| **Organization** | Todo (IMAP-flagged messages), conversation view, bulk actions and a configurable reading pane. |
| **Composer** | Rich text, inline images, attachments, emojis, signatures and local autosaved drafts. Supports multilingual and right-to-left text. |
| **Appearance** | Light, dark and system themes, collapsible sidebar, adjustable panels and customizable keyboard shortcuts. |
| **Synchronization** | Background polling while Mailane is running, optional notifications and Dock badges. Sent-copy recovery without automatically resending accepted mail. |
| **Credential Vault** | Password-protected local storage, optional Touch ID, manual locking and application-specific automatic locking. |
| **Privacy** | Encrypted local mailbox, remote images blocked by default and privacy-filtered local diagnostics. |

## Download & installation

| Requirement | Details |
| --- | --- |
| System | macOS 15 Sequoia or later |
| Architecture | Apple Silicon (M series) and Intel |
| Package | Universal DMG |
| Email account | IMAP/SMTP with supported password or app-specific password authentication |

1. Download the latest published universal DMG from [GitHub Releases](https://github.com/sysctrladm/mailane/releases).
2. Open the DMG and drag **Mailane** into **Applications**, following the installer’s on-screen guide.
3. Launch Mailane, create a master password for a new profile, and add your mail account. Existing compatible profiles use their current password.

No additional software or development tools are required. If no DMG is listed yet, the public release is not available.

> **First launch:** Public builds are ad-hoc signed, not Apple-notarized. macOS may block the first launch. If you trust the official download, use the app-specific **Open Anyway** option in System Settings → Privacy & Security, when offered. Never disable Gatekeeper or bypass a malware warning.

## Security & privacy

- Cached messages, account metadata, local drafts and recovery records are encrypted at rest using SQLCipher. The database key and account credentials are protected by the master-password-encrypted Local Vault (Argon2id and XChaCha20-Poly1305).
- Optional Touch ID uses a device-bound Secure Enclave key where supported. The master password remains the fallback; there is no separate Keychain credential-storage mode.
- Lock immediately using the padlock above Settings or the default **⌘ ⇧ L** shortcut. The default Todo shortcut is **⌘ ⇧ T**; both can be customized.
- Automatic locking is configurable in **Settings → Credential Vault**. The **Automatic Lock** switch defaults to off on new profiles; the **Lock After** menu remembers the selected interval, initially five minutes, and is disabled while the switch is off. Existing enabled timeouts are preserved (the retired one-minute interval migrates to five minutes). Interaction in other apps and background mail sync do not reset it. Screen-lock and sleep protection is a separate setting, enabled by default.
- IMAP and SMTP use TLS. Remote images are blocked by default and require explicit permission. Loading them can reveal your IP address and that you opened an email.
- Diagnostics are local and can be exported manually. No telemetry or automatic log uploads.

> **Keep your master password safe.** There is no password recovery. Encryption at rest does not protect against a compromised running Mac, readable process memory or files you explicitly export. FileVault is recommended for additional device-level protection.

<details>
<summary><strong>Backup, restore and upgrades</strong></summary>

Existing compatible v3 profiles are retained when updating from v0.6.x. Earlier v2 development profiles are not automatically migrated; reconfigure accounts and sync from the server. Keep old data and its encryption key if you need to recover unsynchronized drafts or other local-only data.

The macOS bundle identifier is `ir.rootprompt.mailane` starting with v0.6.5. The encrypted profile deliberately remains in its original directory to preserve upgrades and the shared instance lock. macOS may request notification permission again; if Touch ID no longer unlocks after updating, use the master password and re-enable Touch ID.

To back up, quit Mailane and copy the complete `~/Library/Application Support/com.mailane.desktop/v3` directory (including `credentials.vault`, `mailane.sqlite3` and accompanying journal files) to a private location. Keep the matching master password separately. To restore, quit Mailane, move the current v3 directory aside without deleting it, and copy the matching complete backup into place. Do not mix database and vault files from different backups. Credential-only vault exports are not full mailbox backups.

Changing the master password preserves the mailbox encryption key and disables biometric enrollment; disabling Touch ID rotates the vault wrapping key without changing the mailbox key. Old backups retain their original protection. Losing the vault or password may make cached mail and drafts unrecoverable.

</details>

<details>
<summary><strong>Email compatibility and current limitations</strong></summary>

Mailane can connect to Gmail, iCloud Mail, Yahoo Mail, Fastmail and custom IMAP/SMTP servers when the provider permits supported password or app-specific password authentication. Enable IMAP if required. OAuth-only accounts, including those requiring Microsoft OAuth, are not currently supported.

- Cached mail is bounded; Mailane is not a full offline archive.
- Drafts are local, not synchronized to server Drafts folders.
- Background synchronization stops when Mailane quits.
- Outgoing attachments are limited to 30 files and 10 MiB combined, including inline images; incoming size limits also apply.
- SMTP acceptance does not guarantee delivery. If submission status is uncertain, check with your provider before resending.
- Complex newsletters and external images may be restricted for security.
- Window preferences and privacy-filtered logs are stored separately. Notifications and exported files outside Mailane are not recalled when the vault locks.
- Updates are downloaded manually from GitHub Releases.

</details>

## Support

Found a problem? Open a [GitHub issue](https://github.com/sysctrladm/mailane/issues) with your Mailane version, macOS version, processor type, and steps to reproduce it. Export a diagnostic report from **Settings → Diagnostics** if relevant. For locking issues, include the timeout and whether the app was minimized. Review the report before sharing; never include passwords, encryption keys or private email content.

Builds are produced by [GitHub Actions](.github/workflows/macos.yml). Routine releases test the packaged universal DMG on macOS 15 for Apple Silicon and Intel. Run the workflow manually with `full_compatibility` enabled to also test both architectures on macOS 26. Newer macOS versions are not part of the runner matrix.

---

<p align="center">
  Developed by <strong>Mohammad Naeim</strong> · <a href="https://rootprompt.ir/">RootPrompt</a><br>
  © 2026 RootPrompt
</p>

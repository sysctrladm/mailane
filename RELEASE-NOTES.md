# Mailane v0.6.1

Mailane is a lightweight, privacy-conscious email client for macOS, built with Rust, Tauri and native WebKit.

- New Lock Vault icon above Settings and customizable ⌘ ⇧ L default shortcut, available in Settings and other Mailane dialogs. Default Todo shortcut is now ⌘ ⇧ T. Lock Vault uses the normal shortcut editor and conflict checks. The unlock screen remembers the selected appearance, and the fingerprint icon uses the thin rounded pattern reconstructed from the latest reference screenshot. A one-minute idle timeout is available for testing; Never remains the default.
- Native Mailane-only inactivity detection with a sleep-inclusive monotonic clock and lock-state reconciliation when returning to the app. Input in other applications no longer renews the clock; returning after expiry cannot reset it. The native smoke test now exercises the autonomous monitor with a real one-minute session clock and controlled idle samples. The timer holds a scoped native activity while enabled and unlocked, allowing Mac sleep but preventing App Nap; native smoke coverage checks backend locking using the real local clock without simulated idle samples before restoring minimized windows both with and without Settings open. Shortcut recording preserves row alignment with icon-only clear and cancel controls. Diagnostic logs include app state, elapsed and remaining time, lock decision, monitor contention/gaps, lock event dispatch, gate rendering, reconciliation failures and allowlisted vault operation names. Automatic idle locking defaults to Never for new profiles; existing choices and the separate Mac-lock protection are retained.
- Universal application for Apple Silicon and Intel.
- Password-protected Local Vault and SQLCipher-encrypted local mail, drafts and delivery recovery. Optional device-bound Touch ID unlocking where supported; no Keychain credential-storage mode.
- Compact light and dark interfaces, conversation and normal views, configurable reading pane, keyboard navigation and customizable shortcuts.
- Todo for messages requiring follow-up; custom folders visible in the sidebar with Manage Folders controls.
- Rich text composition, signatures, local autosaved drafts, attachments and multilingual/RTL text.
- Secure IMAP/SMTP, responsive sending and Sent-copy recovery without automatic SMTP replay.
- Remote images blocked by default; individually permitted static PNG/JPEG images use a restricted HTTPS loader.
- Local diagnostics and no telemetry. Optional quit confirmation in General settings.

## Installation and compatibility

Download the universal DMG, open it and drag Mailane into Applications. See the [README](https://github.com/sysctrladm/mailane#readme) for authentication requirements, installation guidance and limitations. The minimum operating system is macOS 15 Sequoia. This release uses ad-hoc signing and is not Apple-notarized. Accounts requiring OAuth-only authentication are not supported.

Development builds using the old v2 profile are not migrated automatically. The new profile is separate; reconfigure accounts and sync from the server. Keep old data until you have recovered any local-only drafts you need. Remember your master password; no recovery backdoor exists.

Mohammad Naeim · [RootPrompt](https://rootprompt.ir/) · © 2026 RootPrompt

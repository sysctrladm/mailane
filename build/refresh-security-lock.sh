#!/usr/bin/env bash
# Explicit one-time resolution on a runner; the release build never rewrites its lockfile.
set -euo pipefail
cd "$(dirname "$0")/.."
command -v rustup >/dev/null || { echo 'Run the resolve-lockfile CI job (Rustup is available on the runner).' >&2; exit 1; }
command -v python3 >/dev/null || { echo 'Python 3 is required.' >&2; exit 1; }
rustup toolchain install 1.95.0 --profile minimal
cargo +1.95.0 update --manifest-path src-tauri/Cargo.toml \
  -p rusqlite -p imap -p serde -p serde_core -p serde_derive -p reqwest -p lettre
cargo +1.95.0 metadata --locked --format-version 1 --manifest-path src-tauri/Cargo.toml \
  | python3 build/check-security-lock.py
# Review the resolved lockfile and commit it together with the source changes.
git diff --stat -- src-tauri/Cargo.lock

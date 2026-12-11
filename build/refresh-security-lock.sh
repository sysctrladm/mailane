#!/usr/bin/env bash
# Explicit one-time resolution on a runner; the release build never rewrites its lockfile.
set -euo pipefail
cd "$(dirname "$0")/.."
command -v rustup >/dev/null || { echo 'Run the resolve-lockfile CI job (Rustup is available on the runner).' >&2; exit 1; }
command -v python3 >/dev/null || { echo 'Python 3 is required.' >&2; exit 1; }
rustup toolchain install 1.95.0 --profile minimal
# Resolve manifest changes conservatively, retaining existing versions wherever
# Cargo can. Only apply the previous targeted update when the version policy
# actually requires it; removing a dependency should not upgrade unrelated crates.
metadata=$(mktemp)
trap 'rm -f "$metadata"' EXIT
cargo +1.95.0 metadata --format-version 1 --manifest-path src-tauri/Cargo.toml > "$metadata"
status=$(python3 build/check-security-lock.py --lock-status src-tauri/Cargo.lock)
if [[ "$status" == ready=false ]]; then
  cargo +1.95.0 update --manifest-path src-tauri/Cargo.toml \
    -p rusqlite -p async-imap -p imap-proto -p serde -p serde_core -p serde_derive -p reqwest -p lettre
fi
cargo +1.95.0 metadata --locked --format-version 1 --manifest-path src-tauri/Cargo.toml > "$metadata"
python3 build/check-security-lock.py < "$metadata"
# Also confirm the same read-only preflight that gates the next commit.
test "$(python3 build/check-lock-readiness.py)" = ready=true
# Review the resolved lockfile and commit it together with the source changes.
git diff --stat -- src-tauri/Cargo.lock

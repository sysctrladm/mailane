#!/usr/bin/env bash
# Use the same rustfmt release as macOS CI. Never export unchecked changes.
set -euo pipefail
if [[ $# != 2 || "$2" != /* ]]; then
  echo 'Usage: bash build/export-patch.sh <base-commit> /absolute/path/to/output.patch' >&2
  exit 2
fi
output=$2
cd "$(git rev-parse --show-toplevel)"
base=$(git rev-parse --verify --end-of-options "$1^{commit}")
if ! command -v cargo >/dev/null 2>&1; then
  echo 'Cargo is required on the patch-authoring machine; install Rust 1.95.0 with rustfmt.' >&2
  exit 1
fi
if [[ -n $(git ls-files --others --exclude-standard) ]]; then
  echo 'Untracked files exist. Stage or intent-to-add new source files before exporting.' >&2
  exit 1
fi
cargo +1.95.0 fmt --manifest-path src-tauri/Cargo.toml >&2
cargo +1.95.0 fmt --manifest-path src-tauri/Cargo.toml --check >&2
git diff --check "$base" --
# Write atomically only after all checks have succeeded.
tmp=$(mktemp "${output}.XXXXXX")
trap 'rm -f "$tmp"' EXIT
git diff --binary "$base" -- > "$tmp"
if [[ ! -s "$tmp" ]]; then
  echo 'No changes to export.' >&2
  exit 1
fi
mv -f "$tmp" "$output"

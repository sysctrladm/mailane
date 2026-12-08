#!/usr/bin/env bash
# Optional: sign the already-built universal bundle with a trusted Developer ID
# and a matching Apple-issued profile before smoke tests and DMG packaging.
set -euo pipefail
APP=${1:?Pass the built Mailane.app path}
if [[ -z ${MAILANE_APPLE_CERTIFICATE:-} && -z ${MAILANE_APPLE_CERT_PASSWORD:-} && -z ${MAILANE_APPLE_PROFILE:-} ]]; then
  echo 'Developer ID signing not configured; retaining ad-hoc signature (master-password vault supported).'
  exit 0
fi
: "${MAILANE_APPLE_CERTIFICATE:?Missing certificate secret}"
: "${MAILANE_APPLE_CERT_PASSWORD:?Missing certificate password secret}"
: "${MAILANE_APPLE_PROFILE:?Missing provisioning profile secret}"
test -d "$APP/Contents/MacOS"
umask 077
WORK=$(mktemp -d "${RUNNER_TEMP:-/tmp}/mailane-sign.XXXXXX")
KEYCHAIN="$WORK/signing.keychain-db"
cleanup() { security delete-keychain "$KEYCHAIN" >/dev/null 2>&1 || true; rm -rf "$WORK"; }
trap cleanup EXIT
printf '%s' "$MAILANE_APPLE_CERTIFICATE" | base64 -D > "$WORK/cert.p12"
printf '%s' "$MAILANE_APPLE_PROFILE" | base64 -D > "$WORK/profile.provisionprofile"
security cms -D -i "$WORK/profile.provisionprofile" > "$WORK/profile.plist"
python3 build/developer-entitlements.py "$WORK/profile.plist" "$WORK/entitlements.plist"
TEAM=$(/usr/libexec/PlistBuddy -c 'Print com.apple.developer.team-identifier' "$WORK/entitlements.plist")
KEYCHAIN_PASSWORD=$(openssl rand -hex 32)
security create-keychain -p "$KEYCHAIN_PASSWORD" "$KEYCHAIN"
security set-keychain-settings -lut 1800 "$KEYCHAIN"
security unlock-keychain -p "$KEYCHAIN_PASSWORD" "$KEYCHAIN"
security import "$WORK/cert.p12" -k "$KEYCHAIN" -P "$MAILANE_APPLE_CERT_PASSWORD" -T /usr/bin/codesign >/dev/null
security set-key-partition-list -S apple-tool:,apple:,codesign: -s -k "$KEYCHAIN_PASSWORD" "$KEYCHAIN" >/dev/null
IDENTITY=$(security find-identity -v -p codesigning "$KEYCHAIN" | awk '/"Developer ID Application: / {print $2}')
[[ "$IDENTITY" =~ ^[[:xdigit:]]{40}$ ]] || { echo 'Expected exactly one valid Developer ID Application identity' >&2; exit 1; }
# Mailane has a single native executable; the existing bundle signature is replaced.
cp "$WORK/profile.provisionprofile" "$APP/Contents/embedded.provisionprofile"
codesign --force --sign "$IDENTITY" --keychain "$KEYCHAIN" --options runtime --timestamp --entitlements "$WORK/entitlements.plist" "$APP"
codesign --verify --deep --strict "$APP"
ACTUAL=$(codesign -dv --verbose=4 "$APP" 2>&1 | sed -n 's/^TeamIdentifier=//p')
[[ "$ACTUAL" == "$TEAM" ]] || { echo 'Signing identity does not match the provisioning profile team' >&2; exit 1; }
codesign -d --entitlements :- "$APP" > "$WORK/actual.plist" 2>/dev/null
python3 - "$WORK/entitlements.plist" "$WORK/actual.plist" <<'PY'
import plistlib, sys
with open(sys.argv[1], 'rb') as f: expected = plistlib.load(f)
with open(sys.argv[2], 'rb') as f: actual = plistlib.load(f)
if any(actual.get(k) != v for k, v in expected.items()):
    raise SystemExit('Signed entitlements do not match the expected values')
PY
echo 'Developer ID signature and requested entitlements verified. Physical Touch ID and notarization are separate checks.'

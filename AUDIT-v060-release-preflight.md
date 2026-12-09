# Mailane v0.6.0 — release preflight (held development build)

## Baseline and scope

Reconstructed source through `mailane-v060-send-responsiveness.patch`. The most recent uploaded CI archive (`logs_130620550491.zip`) predates that patch. This preflight must be applied after Send responsiveness; the latter still requires native acceptance. No production Cargo.toml, Cargo.lock, npm lockfile, app UI, public distribution assets, or credential-vault behavior changes. Keep `develop` and `build/RELEASE-HOLD`.

## Encryption-specific dependency finding

- RUSTSEC-2026-0502: https://rustsec.org/advisories/RUSTSEC-2026-0502 — `libsqlite3-sys` 0.39.x with its **SQLCipher** feature selects `sqlcipher-src` 419.0.6 (SQLite 3.53.4), affected by CVE-2026-119375. Normal bundled SQLite and bundled SQLCipher are different engine sources. The current production manifest uses normal `bundled`, not SQLCipher.
- `sqlcipher-src` 420.0.0 fixes that specific advisory (SQLCipher 4.20.0 / SQLite 3.54.1). `rusqlite` 0.43.0 and `libsqlite3-sys` 0.40.0 are the isolated candidate. See https://docs.rs/crate/rusqlite/0.43.0 and https://docs.rs/crate/libsqlite3-sys/0.40.0. This does not certify the complete dependency graph or its native crypto provider.
- Production version-policy check now rejects an older `sqlcipher-src` if it enters the resolved graph. The existing pinned production SQLite version and normal CI audit remain unchanged.

## Changes delivered

1. Stream serialized message rows from SQLite at startup rather than collect the entire messages table into a second intermediate Vec. Preserve mailbox grouping, row order and parse errors. Still retain decoded cache in memory.
2. Skip eviction list allocations and sorting when cached message bodies are already within the configured budget. If over budget, retain the previous oldest-first eviction algorithm and preserve headers. New Rust test covers the exact limit and oldest body eviction; no measured performance claim yet.
3. `publish-release.sh` independently checks the release hold before any checksum/API/tag action. Existing main-only CI gate and DMG-only public asset policy remain unchanged. A new Node test asserts a held checkout cannot tag or publish.
4. A separate **Encryption feasibility (not a release build)** GitHub Actions workflow resolves and audits the candidate graph once and tests the same resolved lock on Intel and ARM macOS runners. This graph is NOT linked into or distributed with the application. No user database or real keys are accepted, and nothing is published. Only disposable synthetic data in a new private scratch directory is used. It checks SQLCipher/SQLite runtime versions, export of representative current schema and rows (including draft and accepted delivery payload, metadata and source WAL writes), target user_version, HMAC/integrity, missing/wrong key failures, plaintext marker absence in encrypted database and WAL, and two independent connection handles. `sqlcipher_export` is the documented plaintext-to-encrypted mechanism: https://www.zetetic.net/sqlcipher/encrypting-plaintext-databases/ and https://www.zetetic.net/sqlcipher/sqlcipher-api/. The probe reports standalone executable size and linkage, not production DMG size. Resolved probe lockfile is a CI artifact, not an application lockfile. No dependency audit exceptions are added.

## Release blockers not yet implemented

- Application encryption and migration are **not enabled**. A passing synthetic experiment is not a passing application migration. The probe does not replace a real database, perform crash recovery, interact with Keychain or Touch ID, or validate encrypted backup/restore. Design the production key lifecycle independent of the credential-vault password so resetting the latter cannot silently destroy unsent drafts; require recoverable protected key storage, explicit key-loss policy and no plaintext fallback. Verify native keychain permission prompts and both application connections before migration; migrate while holding the existing instance lock and before opening the draft connection. Require disk-space preflight, WAL checkpoint and closed source handles, authenticated encrypted export, schema/count/content and integrity verification, reopen with the stored key, fsync and atomic replacement with crash recovery; preserve old data on failure. Never claim secure SSD deletion of old plaintext copies, snapshots or backups. The current database remains plaintext at application level.
- External images remain blocked. No remote HTTP transport introduced. Keep the existing CSP.
- Complete SMTP cancellation and server reconciliation, large mailbox virtualization/benchmarks, dependency maintenance cleanup and comprehensive security review remain outstanding. Verify send responsiveness and delivery recovery on live accounts, physical Touch ID and minimum macOS 12. Do not remove the hold, merge for public release, tag or publish until the approved acceptance requirements are satisfied.

## Local verification and limitations

Node syntax, 122 JS tests and 18 Python tests passed on the reconstructed source. No native Rust compiler or SQLCipher runtime is available in this environment, so new Rust code, the separate probe, production formatting/lint, native smoke tests, dependency audits and real DMG size still require GitHub Actions. The synthetic probe has not yet been executed. No application encryption implementation or public release is claimed.

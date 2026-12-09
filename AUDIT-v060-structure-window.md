# v0.6.0 structural accents and window mode

Baseline: v0.5.7 review archive with the seven successive v0.6.0 patches through `window-polish` applied in order. The real committed Cargo.lock was resolved in CI and is intentionally not touched by this patch.

## Changes

- Light selection `#e2e2e6`; dark selection `#3c3c40`. Common structural tokens `#d7d7dc` and `#4a4a50` feed both `--line` and `--pane-border`. Semantic danger, checkbox and status indicators retain their distinct meanings. Sender-authored email formatting is not rewritten.
- The search focus is a single 1px border, not an additional outline. Removed the search title tooltip while preserving its accessible label and Enter-to-search behavior.
- Mouse-selected messages no longer show a focus box, even if a replaced row receives programmatic focus. Keyboard navigation retains a thin higher-contrast focus indicator. Open Logs Folder retains its disclosure chevron without a leading icon.
- Existing normal-size preferences deserialize as Normal mode. Main-window mode (Normal, Maximized or Fullscreen) is stored with normal logical client dimensions. On launch the normal size is clamped to the available display, then saved window mode is requested. Minimized windows do not overwrite geometry. Screen position and Settings geometry are not persisted.

## Validation and release limitations

- Local: 106 Node tests, 12 Python tests, JavaScript syntax, reconstructed-baseline patch application and Chromium computed-style checks using local in-memory demo fixtures. The browser check does not exercise native WebKit or the bundled editor.
- Native CI must run rustfmt, Clippy, Rust tests and both macOS smoke tests; no Cargo toolchain is available locally. Native smoke assertions now cover pointer/keyboard focus, palette and text-only logs navigation. Test normal, zoomed/maximized and green-button fullscreen states by closing/quitting and relaunching on macOS, including restoring normal size after leaving fullscreen. Fullscreen transitions are asynchronous on macOS and need real testing.
- Release hold unchanged. No dependency or encryption changes. Existing backend hardening and comprehensive security audit remain outstanding. Notarization intentionally deferred.

# v0.6.0 — Window and contrast polish

Baseline: final-candidate patch applied after v0.6.0 UI polish. No changes to dependency manifests or lockfiles, release hold, signing, installer layout, or mailbox data format.

- Labeled account and folder-management buttons and diagnostic report actions are text-only; navigation, rich-text formatting and Touch ID retain their meaningful icons. Destructive action styling remains unchanged.
- Dark panel borders are #6f6f77 (previous #48484d), grips #94949d, muted text #b0b0b8 and internal lines #494950. The existing neutral selection and light mode are preserved. Sender-authored email HTML is not globally recolored.
- Main window saves normal logical client dimensions in a separate private `window-size.json` file in the existing application data directory. Atomic rename avoids partial JSON on interrupted writes. Resize saves are throttled; close and quit request flush the latest normal dimensions. Invalid data falls back to default geometry. Restore fits the monitor work area while preserving configured minimum dimensions; on a very small screen those minimums take precedence. Fullscreen, maximized and minimized dimensions are not deliberately saved. Position, fullscreen state and Settings dialog size are not persisted by this change. Smoke tests do not register or access geometry state.

Local validation: 105 JavaScript tests, 12 Python tests, syntax checks, rendered Chromium layout/selection/keyboard/image-consent checks. Two new Rust tests exercise dimension validation, smaller-monitor clamping, file round-trip and malformed-file fallback; they have not been run locally (no Rust toolchain). Native macOS build, Rust formatting/lint, and physical quit/reopen/fullscreen/display changes remain unverified. A prior intermittent Intel draft smoke failure is not addressed here.

Manual native verification: resize the main window, quit with Cmd-Q and relaunch; close/reopen normally; test fullscreen then quit and relaunch in normal mode; test smaller/Retina display; verify fixed Settings size. Check readability and button consistency in both themes. Existing backend/privacy limitations and release hold remain unchanged.

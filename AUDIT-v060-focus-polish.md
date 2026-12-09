# v0.6.0 — Focus and Settings polish

- Use one existing border for input and dropdown focus, with no second outline or inset focus shadow. Composite search/recipient fields use the parent border; the rich editor uses its wrapper. Touch ID keeps its independent action and separator.
- Mouse and handled Up/Down navigation no longer add a focus rectangle to message rows. Tab focus is indicated by the sender underline; borderless actions retain a single outer keyboard focus indicator. Existing selection and structural colors are unchanged. Sender-authored email HTML and native system dialogs are not restyled.
- Open Logs Folder is a text-only outlined button, without a navigation chevron. Individual shortcut resets are compact reset icons with a tooltip and action-specific accessible names; Reset All to Defaults remains text.
- Local validation: 109 JavaScript tests, 12 Python tests, syntax checks, and headless Chromium demo checks in both themes for arrows, Tab, search, dropdown, inline password, logs, and shortcut controls. Native WebKit checks are extended in app/smoke.js; actual macOS verification is pending.
- Frontend-only change; no dependencies, database changes or release-hold changes. The reconstructed baseline includes all previous v0.6.0 patches; it is not a live repository checkout. Outstanding backend/security work is not addressed here.

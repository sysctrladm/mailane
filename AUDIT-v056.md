# Mailane 0.5.6 — toolbar icon refinement

Baseline: distributed v0.5.5 review source on develop.

- Replace the conversation speech bubble with the selected Option B threaded-list icon, using existing 24×24 SVG viewBox, stroke styling and accessible labels. The existing open/close conversation action and placement are unchanged.
- Redraw the open envelope with a visible sheet of paper and rounded envelope base. Use the open envelope for Mark as Read and closed envelope for Mark as Unread consistently in the single-message toolbar, conversation actions and bulk actions. No changes to mail action semantics.
- Add two frontend regression tests and native smoke checks. Keep Normal View preferences, existing migrations, dependencies, build cache, automatic develop builds and release hold unchanged. Version metadata advanced to 0.5.6.

Local validation: npm run check passed; npm test 90/90 passed; Python signing-profile tests 6/6 passed. Patch verified against the distributed v0.5.5 archive. Native visual/runtime checks, Rust tests and universal DMG build still require GitHub Actions. No live mailbox or Touch ID tests performed. No repository settings changed. Prior audit limitations in AUDIT-v055.md and earlier notes remain outstanding; the build is not a stable release.

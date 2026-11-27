# Contributing

Thanks for helping! The project is intentionally simple: plain JavaScript, no build step.

1. Fork and clone the repo.
2. Load `extension/` unpacked in `chrome://extensions` (Developer mode).
3. Connect it using **Just me** (solo mode) with your own test Lark app, or your own worker. See `docs/ADMIN_SETUP.md`.
4. Make your change. Put pure logic in `extension/lib/format.js` or `columns.js` and add tests in `test/`.
5. Run `node --test` and open a pull request describing what you changed and how you tested it.

Please don't commit App IDs, secrets or `.dev.vars`.

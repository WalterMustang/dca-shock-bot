# dca-shock-bot

Simulate DCA scenarios in Telegram with Telegraf.

Start with `index.js`, `index.test.js`.

## Boundaries

- Test exported calculations and parsers without Telegram interactions.
- Use per-user in-memory state only. Merge and save changes. No database or external feeds. Ask before adding source files or dependencies. Keep polling disabled in tests. Run tests before commits and remove debug output.
- Treat callback input as forged. Use getOwn for lookups, cap callback data at 64 bytes, acknowledge every action safely and replace deleted messages. Provide close or menu navigation.
- Use formatMoney with the current currency (USD default). QuickChart requires JSON-safe Chart.js v2 configuration with labels and named datasets. No callbacks in chart data.

## Commands

- `npm run start`
- `npm run test`

## Pull requests

Use a branch and a PR to `main`. Never push directly to `main` or merge your own PR. Report changes, checks and results, skipped checks, remaining risks and rollback steps for risky changes. Keep credentials and private data out of commits, logs and PRs.

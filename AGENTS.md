# AGENTS.md

Shared instructions for coding agents (Codex, Claude Code and others). `CLAUDE.md` imports this file; edit rules here only.

## Project

DCA Shock Bot is a Telegram bot (Telegraf 4, Node 24 per `.nvmrc`) that simulates dollar-cost averaging with market-shock scenarios, ETF comparisons and portfolio mixes. The only runtime dependency is `telegraf`. State is in-memory per user (`userState: Map<userId, object>`, stale sessions cleaned after 5 minutes); no database or external data feeds. Charts are QuickChart.io URLs. Deployed with the `Dockerfile` (or Railway); `BOT_TOKEN` comes from the environment and is validated and redacted (`resolveBotToken`, `redactSecrets`).

Start with `docs/PRODUCT.md`, `docs/DESIGN.md` and `docs/verify.md`. Context: `PRD.md`, `APP_FLOW.md`, `IMPLEMENTATION_PLAN.md`; `lessons.md` lists known pitfalls; `progress.txt` is the session log.

## Commands

```bash
npm ci
npm test       # node index.test.js; sets NODE_ENV=test so the bot never starts polling
npm start      # needs BOT_TOKEN
npm run build:demo  # static demo (Simulator, Coach, Replay, Compare) in demo/dist
npm run demo        # build, then serve it on http://localhost:8080
npm run compare -- --window bear --assets btc,sp500  # asset comparison on the command line
```

CI (`.github/workflows/test.yml`) runs `npm test`, `npm run build:demo`, `npm audit --audit-level=high` and a Docker build, on pull requests and on pushes to `main`. Changes to only `docs/` or Markdown skip CI, so run `npm test` after editing `README.md` (a test checks its Base example). Run `npm test` before every commit.

## Layout

- `index.js`: constants and presets (`PRESETS`, `ETF_PRESETS`, `DEFAULTS`, `LIMITS`, `CURRENCIES`), state, rate limiting, chart URLs, commands, actions, lifecycle. It re-exports the `src/` helpers for tests.
- `src/config.js`: shared constants (`PRESETS`, `DEFAULTS`, `LIMITS`, `CURRENCIES`, `GOAL_LIMITS`, `COACH`, `COACH_LIMITS`, `COACH_ASSUMPTION_LIMITS`). No Node or Telegram APIs.
- `src/coach/core.js`: Coach wrapper shared by the bot and the browser demo (`planCoach`, `compareCoachAssumptions`, `parseCoachField`, `simulateDCA`, `coachDemoView`). No Node or Telegram APIs.
- `src/sim/demo.js`: Simulator tab of the browser demo (`simulatorDemoView`, `presetForm`, `simulatorImage`, `simulatorCsv`, `presetLink`, `presetFromHash`): form values to `/dca` params via `clampParams` and `simulateDCA`. `plansDemoView` runs that view once per plan for Compare's contribution plans (only the amount differs; growth and differences come from the displayed whole units, so keep them adding up). `scheduleDemoView` and `scheduleImage` are the Simulator's contribution schedule (a pause and one later change, as a per-period amount passed to `simulateDCA`) against the flat plan; keep an empty schedule identical to the flat plan, and the flat results, CSV and image unaffected by it. `src/sim/image.js` renders the downloadable image: indexed (no amounts) unless the visitor opts in; keep it that way. `#preset=<id>` links carry a built-in preset ID only, never form values. `src/ui/svg.js` holds SVG helpers shared with the Replay chart. No Node or Telegram APIs.
- `src/replay/`: historical replay, independent of any dataset. `replay.js` (`checkWeeklySeries`, `replayWeekly`; gaps are errors, never filled), `chart.js` (`renderReplayChartSvg`, the downloadable chart), `replayMonthly` (one asset on Compare's `compareAssets`), `demo.js` (`replayExampleView`; the "What if I had DCA'd?" calculator: `whatIfView`, `whatIfLink`, `whatIfFromHash`; its default form is the fixed example and must keep matching it; weekly only for BTC; `#replay=whatif&…` links and the chart carry the typed amount and the page says so). No Node or Telegram APIs.
- `src/compare/`: the same DCA plan across 2 to 4 assets on monthly average prices. `compare.js` (`compareAssets`, `alignWindow`: one common window, never filled gaps; `sharedMonths`: what custom dates can pick from; `lumpSum` on every asset: the same total at the first buy's price; `compareShock`: the illustrative custom shock; `sweepStarts`: the same monthly plan in every window of a fixed length, using the per-window calculation of `compareAssets`), `card.js` (`renderCompareCardSvg`, the shareable card), `demo.js` (`compareDemoView`, `monthOptions`, `compareLink`, `compareFromHash`; `startsDemoView`: the Start dates mode, whose window links are `#compare=range` links with monthly buys, so they must keep matching it; never word its counts as probabilities; window IDs `covid`, `bear`, `cycle`, `range` for custom dates, `custom` for the shock). `#compare=` links, the card and the CSV carry the typed amount and the page says so. `scripts/compare-assets.js` is the CLI on the same view. No Node or Telegram APIs in `src/compare/`.
- `data/replay/monthly/`: Compare datasets, written by `scripts/import-monthly.js`; same rules as below.
- `data/replay/`: replay datasets (`<id>.json`) and `examples.json`. Not MIT: Coin Metrics data under CC BY-NC 4.0 (`monthly/sp500.json`: DataHub, ODC-PDDL-1.0); keep source, commit and license fields and the attribution. Regenerate datasets with `scripts/import-coinmetrics.js`, never edit prices by hand. See `data/replay/README.md`.
- `demo/` + `scripts/build-demo.js`: static browser demo with Simulator (the default, clean URL), Coach (`#coach`), Replay (`#replay`) and Compare (`#compare`) tabs, in that order (`demo/tabs.js`); Compare has three modes, Assets (default), Contribution plans and Start dates, all scripted in `demo/compare.js`; the plans mode puts nothing in the address, and Start dates only when a window is opened in Assets; `demo/export.js` is the shared PNG/SVG save code (Replay chart, Simulator "Download image", Compare card); `npm run build:demo` bundles `src/coach/core.js`, `src/sim/demo.js`, `src/replay/demo.js`, `src/compare/demo.js` and the `src/` modules they require into `demo/dist/demo-core.js` (gitignored), and writes `replay-data.js`, `compare-data.js` and the replay chart SVG from `data/replay/`. `demo/presets.json` holds fork-editable Coach presets (Coach tab only); the build validates them with Coach's own parser and limits, fails with the scenario and field on bad input, and writes `presets.js`. Charts are inline SVG. The page icons are `demo/favicon.svg` and `demo/apple-touch-icon.png` (the same drawing at 180×180, square corners). Never bundle `index.js` or `telegraf`; keep asset paths relative for `/dca-shock-bot/` on GitHub Pages.
- `src/sim/simulation.js`: `weeklyRateFromAnnual`, `weeklyFeeFactorFromAnnual`, `clampParams`, `simulateDCA`.
- `src/parsing/commands.js`: `parseDcaCommand`, `parseCompareCommand`, `normalizeMixAllocations`.
- `src/ui/formatting.js`: `formatMoney`, `keyboardFor`, `buildCaption`, `buildScenarioSummary`, Coach message helpers (`buildCoachMessage`, `buildCoachComparison`, `buildCoachPrompt`), mix helpers.
- Change helpers in their `src/` module, not in `index.js`. Ask before adding source files or dependencies.
- Tests in `index.test.js` cover exported pure functions only (calculations, parsing, security regressions); never Telegram interactions.

## Rules

- Treat callback data as forged: look tables up with `getOwn(table, key)`, never `TABLE[input]`. Telegram rejects `callback_data` over 64 bytes; build numeric callbacks with `simCallbackData`.
- Every action handler acknowledges safely: `try { await ctx.answerCbQuery(); } catch {}`. Commands and actions guard `ctx.from?.id` and rate limits (`isRateLimited`, `isFlooding`).
- Every message offers close or menu navigation. Never `ctx.deleteMessage()` without sending a replacement (use the `close` action pattern).
- State updates merge and save: `userState.set(userId, { ...cur, changed })`.
- Money always via `formatMoney(value, curr)` with the user's currency (default `usd`); never hardcode `$`.
- HTML parse mode; escape dynamic strings with `escHtml`.
- QuickChart uses Chart.js v2 (`scales.xAxes` / `yAxes`). Config must be JSON-safe (no callbacks), always include `labels`, and name every dataset with `label`.
- No debug `console.log` in commits. Keep polling disabled in tests.

## Pull requests

Use a branch and a PR to `main`. Never push directly to `main` or merge your own PR. Report changes, checks and results, skipped checks, remaining risks and rollback steps for risky changes. Keep `BOT_TOKEN`, other credentials and private data out of commits, logs and PRs.

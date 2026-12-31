# Product

DCA Shock Bot shows what a market crash does to a plan of regular contributions (dollar-cost averaging).

## Two surfaces, one calculation

- **Telegram bot** (`index.js`): `/dca` with an optional `shock`, ETF presets, `/compare`, `/mix`, `/goal` and `/coach`. State is in memory, per user, and stale sessions are cleared. No database.
- **Browser demo** (`demo/`): Simulator, Coach, Replay and Compare at <https://waltermustang.github.io/dca-shock-bot/>. No account and no server. What a visitor types stays in the browser unless they share a file, a Simulator plan link, or a Replay or Compare link.

Simulator and Coach run the bot's own code from `src/`, so the same inputs give the same numbers in both.

## Illustrative or historical, always labeled

- **Illustrative:** Simulator, Coach, the bot, and Compare's custom shock and contribution plans. A constant assumed return with at most one crash.
- **Historical:** Replay (one asset: weekly BTC/USD, or monthly averages), Compare's other windows and its Start dates mode (monthly averages). Fixed past prices, price only. Gaps are errors, never filled in. Counts of past windows are never presented as probabilities.

Neither is a prediction or financial advice. Every demo tab, the `/dca` caption and Coach say so. USD, EUR and CHF are display labels; nothing is converted.

## Data licenses

The code is MIT. The price data in `data/replay/` is not:

- BTC, ETH and SOL: Coin Metrics Community Data, **CC BY-NC 4.0**. Non-commercial use only, with attribution.
- S&P 500: Robert Shiller's series via DataHub, **ODC-PDDL-1.0** as stated by the DataHub maintainer.

Keep the source, commit and license fields in each dataset, and the credits on the page and in the Replay chart and Compare card. A commercial fork must remove or replace the Coin Metrics data. Details: [data/replay/README.md](../data/replay/README.md).

## Out of scope

Live prices, accounts, analytics, third-party scripts and trading.

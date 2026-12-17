# Reproducible Demo Scenarios

Three scenarios you can verify against the [live browser demo](https://waltermustang.github.io/dca-shock-bot/) or a local build (`npm run demo`).

- **Scenarios 1 and 2 are hypothetical**: they use constant return and crash assumptions in the **Simulator** tab (`#simulator`) and match the Telegram bot's `/dca` command.
- **Scenario 3 is historical**: the **Replay** tab (`#replay`) uses pinned weekly BTC/USD prices from 2021 to 2025 (price only; not a prediction).

## 1. Simple no-crash plan (Hypothetical — Simulator)

Uses the same inputs as `/dca 100 10 7` with the crash toggle switched off.

**Inputs**
- Contribution: `100` (`USD`), **Weekly**
- Years: `10`
- Annual return: `7`%
- Advanced: Annual fee `0`%, Inflation `3`%
- Add a market crash: **Off**

**Expected results**
- Total contributed: `$52,000`
- Projected balance (nominal): `$74,380` (`$22,380` gains)
- After 3% inflation: `$55,346`
- No-crash comparison overlay: not shown

## 2. Crash vs. no-crash comparison (Hypothetical — Simulator, Base preset)

Click the **Base** preset on the **Simulator** tab (matches `/dca 100 10 7 shock -30 at 3`).

**Inputs**
- Contribution: `100` (`USD`), **Weekly**
- Years: `10`
- Annual return: `7`%
- Advanced: Annual fee `0`%, Inflation `3`%
- Add a market crash: **On**, Crash size `30`% drop, In year `3`

**Expected results**
- Total contributed: `$52,000`
- Projected balance with crash (nominal): `$66,043` (`$14,043` gains)
- After 3% inflation: `$49,142`
- Same plan without the crash (overlay): `$74,380` (`$8,337` / `11.2%` lower with the crash)

## 3. Pinned BTC/USD five-year replay (Historical — Replay)

Open the **Replay** tab (`#replay`), which runs the pinned `btc-usd-100-weekly-5y` example on `data/replay/btc-usd.json` (Coin Metrics Community Data `PriceUSD`, commit `f1a36afb962731c387bb03982758ab0103063da5`, CC BY-NC 4.0).

**Inputs**
- Fixed example: `$100` every Monday from `4 Jan 2021` to `29 Dec 2025` (`261` weekly buys, price only)

**Expected results**
- Total contributed: `$26,100`
- Value on `29 Dec 2025`: `$56,447` (`+$30,347` / `+116.3%` vs. money put in)
- BTC bought: `0.6478 BTC` (average cost `$40,289.08` per BTC; price on `29 Dec 2025`: `$87,133.51`)
- Largest weekly drawdown: `−76.6%` (`8 Nov 2021` to `21 Nov 2022`)

## Verify from source

```sh
npm test
npm run build:demo
```

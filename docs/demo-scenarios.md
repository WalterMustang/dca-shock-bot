# Reproducible Demo Scenarios

Six scenarios you can verify against the [live browser demo](https://waltermustang.github.io/dca-shock-bot/) or a local build (`npm run demo`).

- **Scenarios 1 and 2 are hypothetical**: they use constant return and crash assumptions in the **Simulator** tab (`#simulator`) and match the Telegram bot's `/dca` command.
- **Scenario 3 is historical**: the **Replay** tab (`#replay`) opens on pinned weekly BTC/USD prices from 2021 to 2025 (price only; not a prediction).
- **Scenario 4 is historical**: the **Compare** tab (`#compare`) uses pinned monthly average prices (price only; not a prediction).
- **Scenario 5 is hypothetical**: **Contribution plans** in the **Compare** tab, with the same assumptions as scenario 2.
- **Scenario 6 is historical**: **Start dates** in the **Compare** tab runs one plan from every start month in the same monthly data as scenario 4.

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

Open the **Replay** tab (`#replay`), which opens on the pinned `btc-usd-100-weekly-5y` example on `data/replay/btc-usd.json` (Coin Metrics Community Data `PriceUSD`, commit `f1a36afb962731c387bb03982758ab0103063da5`, CC BY-NC 4.0).

**Inputs**
- Default example: `$100` every Monday from `4 Jan 2021` to `29 Dec 2025` (`261` weekly buys, price only)

**Expected results**
- Total contributed: `$26,100`
- Value on `29 Dec 2025`: `$56,447` (`+$30,347` / `+116.3%` vs. money put in)
- BTC bought: `0.6478 BTC` (average cost `$40,289.08` per BTC; price on `29 Dec 2025`: `$87,133.51`)
- Largest weekly drawdown: `−76.6%` (`8 Nov 2021` to `21 Nov 2022`)

**A shared calculation:** [this link](https://waltermustang.github.io/dca-shock-bot/#replay=whatif&asset=eth&amount=100&freq=monthly&from=2020-03) opens `$100` of ETH every month from `Mar 2020` to `Dec 2025` (`70` buys at monthly average prices): `$7,000` put in, `$19,127` at the end (`+173.2%`), `6.3377 ETH`.

## 4. Four assets through the 2022 bear market (Historical — Compare)

Open [this link](https://waltermustang.github.io/dca-shock-bot/#compare=bear&assets=btc,eth,sol,sp500&amount=100&cadence=weekly), or run `npm run compare`.

**Inputs**
- Window: **2022 bear market** (Nov 2021 – Dec 2022), assets: BTC, ETH, SOL and S&P 500
- `$100` **Weekly**: one buy per Monday at the month's average price (`61` buys)

**Expected results** (`$6,100` put into each)

| Asset | Final value | Multiple | Max drawdown | Underwater | Avg cost |
| --- | --- | --- | --- | --- | --- |
| S&P 500 | `$5,734` | `0.94×` | `−20.3%` | 12 of 14 months | `4,162` index points |
| ETH | `$3,902` | `0.64×` | `−72.2%` | 13 of 14 months | `$1,933` |
| BTC | `$3,771` | `0.62×` | `−72.1%` | 13 of 14 months | `$27,397` |
| SOL | `$1,808` | `0.30×` | `−94.4%` | 13 of 14 months | `$42.09` |

Against a **lump sum** (the same `$6,100` per asset, all bought in Nov 2021):

| Asset | Lump sum final value | DCA vs lump sum |
| --- | --- | --- |
| S&P 500 | `$5,113` (`−16.2%`) | `+$621` (`+12.1%`) |
| ETH | `$1,697` (`−72.2%`) | `+$2,204` (`+129.9%`) |
| BTC | `$1,703` (`−72.1%`) | `+$2,069` (`+121.5%`) |
| SOL | `$340` (`−94.4%`) | `+$1,468` (`+431.4%`) |

Switch to **2020 COVID shock**: a badge says that SOL has no full month of prices before May 2020, so all four start there. Turn SOL off and the badge goes away and the window starts in Jan 2020.

**Custom dates:** open [this link](https://waltermustang.github.io/dca-shock-bot/#compare=range&assets=btc,sp500&amount=100&cadence=weekly&from=2020-06&to=2023-06), or run `npm run compare -- --from 2020-06 --to 2023-06 --assets btc,sp500`. `161` buys, `$16,100` put into each:

| Asset | DCA final value | Lump sum final value | DCA vs lump sum |
| --- | --- | --- | --- |
| BTC | `$18,876` | `$47,153` (`+192.9%`) | `−$28,277` (`−60.0%`) |
| S&P 500 | `$17,596` | `$22,534` (`+40.0%`) | `−$4,938` (`−21.9%`) |

## 5. $100 against $150 a week (Hypothetical — Compare, Contribution plans)

Open the **Compare** tab and tap **Contribution plans**.

**Inputs** (the values it opens with)
- Plan A `100`, plan B `150` (`USD`), **Weekly**
- Years `10`, annual return `7`%, annual fee `0`%
- Add a market crash to both: **On**, Crash size `30`% drop, In year `3`

**Expected results**

| | Plan A | Plan B | B − A |
| --- | --- | --- | --- |
| Total contributed | `$52,000` | `$78,000` | `+$26,000` |
| Projected growth | `$14,043` | `$21,064` | `+$7,021` |
| Projected ending value | `$66,043` | `$99,064` | `+$33,021` |

Set plan B to `100`: every difference is `$0`. With plan B back at `150`, turn the crash off and set the return to `0`: growth is `$0` for both plans, and the whole `+$26,000` difference is the added contributions.

## 6. Twelve months from every start month (Historical — Compare, Start dates)

Open the **Compare** tab and tap **Start dates**.

**Inputs** (the values it opens with)
- BTC, ETH, SOL and S&P 500
- `$100` a month, `12` months held

**Expected results**: `57 windows of 12 months`, `$1,200` put into each asset in each window, and a note that `4` windows (starting Jan to Apr 2020) are left out because SOL has no prices for them.

| Asset | Best | Median | Worst | Below money put in |
| --- | --- | --- | --- | --- |
| BTC | `3.68×` `$4,414` May 2020 – Apr 2021 | `1.27×` `$1,521` | `0.56×` `$675` Aug 2021 – Jul 2022 | 15 of 57 |
| ETH | `5.86×` `$7,038` Jun 2020 – May 2021 | `1.12×` `$1,342` | `0.50×` `$601` Jul 2021 – Jun 2022 | 17 of 57 |
| SOL | `27.72×` `$33,267` Oct 2020 – Sep 2021 | `1.33×` `$1,593` | `0.34×` `$413` Jan 2022 – Dec 2022 | 20 of 57 |
| S&P 500 | `1.18×` `$1,421` May 2020 – Apr 2021 | `1.09×` `$1,304` | `0.89×` `$1,064` Nov 2021 – Oct 2022 | 13 of 57 |

Tap BTC's worst window, **Aug 2021 – Jul 2022**: Compare opens with custom dates and monthly buys, and BTC ends with `$675` (`0.56×`) there too. `npm run compare -- --from 2021-08 --to 2022-07 --cadence monthly` prints the same. **Back to the start-date challenge** returns.

Type `70` for months held: an error says the four assets cover `68` months and to leave out SOL. Turn every asset but BTC off and set `12`: `61` windows, best `$4,911` (Apr 2020 – Mar 2021).

## Verify from source

```sh
npm test
npm run build:demo
```

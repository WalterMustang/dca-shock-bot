# DCA Shock Bot

![Node.js](https://img.shields.io/badge/Node.js-24_LTS-green)
![License](https://img.shields.io/badge/License-MIT-blue)
![Telegram Bot](https://img.shields.io/badge/Telegram-Bot-blue)

## What does a crash change?

DCA Shock Bot simulates dollar-cost averaging with weekly or monthly contributions.
In the **Base** example, you put in **$100 a week for 10 years** at an assumed 7% annual return with no fees.
A 30% drop in year 3 leaves **$66,043** at the end, compared with **$74,380** without the crash.
That’s **$8,337 less** even though the balance regains its pre-crash peak in **44 weeks** as contributions continue.

[Try the live Simulator](https://waltermustang.github.io/dca-shock-bot/#simulator) and toggle the crash, or open [DCA Shock Bot on Telegram](https://t.me/DcaShockBot), send `/start`, then send `/dca 100 10 7 shock -30 at 3` in weekly mode with USD selected.

> Returns, crashes and presets are **illustrative assumptions, not predictions**.

### [🧭 Try DCA Coach in your browser](https://waltermustang.github.io/dca-shock-bot/#coach) · [Start here if you want to contribute](#start-here)

No Telegram or sign-up needed: check whether a monthly contribution reaches a savings goal, right on your phone.

**[Try it on Telegram](#try-it-on-telegram)** · **[Self-host it](#self-host-it)** · [DCA Coach](#dca-coach) · [Commands](#commands) · [Contributing](#contributing)

## Try it on Telegram

Open [t.me/DcaShockBot](https://t.me/DcaShockBot), send `/start`, then `/help` for the command list and quick buttons.

### Example output structure

The Telegram chart caption describes the plan with the crash. The browser Simulator adds the comparison with the same plan without a crash.

| Result | Base example in USD |
| --- | --- |
| Header | 📈 DCA Shock Bot · Weekly: $100 · Years: 10 · Return: 7% |
| Shock | -30% @ year 3 |
| Total contributed | $52,000 |
| Final balance (nominal) | $66,043 |
| Gains | $14,043 (27.0% ROI) |
| Maximum drawdown | -30.0% |
| Real balance after 3% annual inflation | $49,142 in today’s money |
| Crash impact (Simulator) | $8,337 (11.2%) below the $74,380 no-crash balance |
| Recovery time | 44 weeks to regain the pre-crash peak |
| Caption and disclaimer | 🧾 Assumptions: constant return, no taxes, fees as shown. ⚠️ Education only — not financial advice. |

[Reproduce this comparison and explore the other demo scenarios](docs/demo-scenarios.md).

### Quick demo: DCA Coach in CHF

1. Send `/currency` and tap **CHF**. Coach amounts use your selected currency as a display label; nothing is converted.
2. Send `/coach 100000 500 10`: a target of 100,000, saving 500 a month, for 10 years.

The reply, as plain text (Telegram shows the headings in bold):

```text
🧭 DCA Coach

Goal: CHF 100,000 in 10 years
Saving: CHF 500/month (CHF 60,000 contributed)

Three illustrative scenarios
⚠️ Baseline (7%/yr)
   CHF 86,009 · CHF 13,991 short (86% of goal)
⚠️ Lower return (4%/yr)
   CHF 73,588 · CHF 26,412 short (73% of goal)
⚠️ Baseline + crash (7%/yr, -30% crash at year 3)
   CHF 76,368 · CHF 23,632 short (76% of goal)

Rates and crash timing are illustrative assumptions, not predictions.

Ways to close the gap (baseline 7%/yr)
1️⃣ Contribute more: CHF 581.34/month (+CHF 81.34) reaches CHF 100,001 by the same deadline.
2️⃣ Take longer: keep CHF 500/month for 11 years 2 months (+1 year 2 months) to reach CHF 100,378.

Nominal values: no inflation, fees or taxes. Currency is a display setting, not a conversion.
```

### Browser demo (no Telegram)

[Open the live demo](https://waltermustang.github.io/dca-shock-bot/). `demo/` is a static, mobile-friendly page with four tabs: **Simulator** (the default), **Coach** ([`#coach`](https://waltermustang.github.io/dca-shock-bot/#coach)), **Replay** ([`#replay`](https://waltermustang.github.io/dca-shock-bot/#replay)) and **Compare** ([`#compare`](https://waltermustang.github.io/dca-shock-bot/#compare)); each can be linked directly. **Coach** runs this same Coach example in the browser: edit the goal, monthly amount and years, and toggle the crash scenario. It shows the projected balance, the gap to the goal and the monthly amount needed to the cent, using the selected scenario's assumptions (Coach's defaults for the CHF example). Results are illustrative. There is no backend, account, API key, analytics or saved plan.

```sh
npm run build:demo   # writes demo/dist/
npm run demo         # builds, then serves http://localhost:8080/
```

Amounts take plain digits with a dot for cents (`1000.50`). The demo also reads unambiguous phone input such as `500,50` or `1’000` and says how it read it. It refuses `1,000` or `1.000`, which could mean a thousand or one, instead of guessing. Telegram's `/coach` parser is unchanged. **[Simulator](https://waltermustang.github.io/dca-shock-bot/#simulator)** is the browser version of `/dca`: set a weekly or monthly contribution, years and an assumed annual return (fees and inflation under Advanced), or start from the bot's Base, Bull and Pain presets. It charts money contributed against the projected balance. With an optional crash, it overlays the same plan without the crash and shows the difference. Balances are nominal; the inflation-adjusted figure is labelled separately. Out-of-range values are limited exactly as `/dca` limits them, with a note saying so.

**Download image** (Simulator) previews, then saves, a PNG or SVG of your own hypothetical plan: the timeline, the assumptions, the demo link and an "Illustrative, not a prediction" label, plus the same plan without the crash only when a crash is on. It is private by default: the chart is indexed (money put in by the end = 100) with no currency axis, and no contribution, balance or currency amount appears in the image text, the SVG or the file. Monetary amounts (the contribution, money put in and balances, with totals rounded to whole currency units) appear only if you switch on "Show monetary amounts in the image" in the preview, which starts off each time. The image is made in your browser; nothing is uploaded or saved.

**Download CSV** (Simulator) saves every contribution period of the plan on screen, not the sampled chart points. **The file contains your plan's amounts**; it is made in your browser and never uploaded.

| Column | Meaning |
| --- | --- |
| `period_week` or `period_month` | Contribution number, from 1 |
| `year_fraction` | Years since the start: weeks ÷ 52 or months ÷ 12, six decimals |
| `contributed_usd` | Money put in so far |
| `ending_balance_nominal_usd` | Balance at the end of the period, not adjusted for inflation |
| `no_crash_balance_nominal_usd` | The same plan without the crash; only when a crash is on |

Amounts have two decimals, a dot and no thousands separators. The `usd` suffix follows the currency label (`eur`, `chf`); nothing is converted. Fields are separated by commas, so a spreadsheet set to a decimal comma may need its import dialog.

**Share this plan** (Simulator) restores your cadence, amount, currency label, years, return, fee, inflation, crash and active schedule, including any savings goal. **Anyone with the link can read your private financial inputs.** The browser leaves the fragment (`#plan=1:…`) out of the initial HTTP request, but the full link can remain in browser history and the clipboard. Opt in, then choose **Copy plan link**. Fix any limited or invalid values before copying. A damaged or unsupported link shows an error and leaves the current plan intact. Image privacy settings are separate.

**Copy preset link** (Simulator) copies a link that opens the Base, Bull or Pain preset: [`#preset=base`](https://waltermustang.github.io/dca-shock-bot/#preset=base), [`#preset=bull`](https://waltermustang.github.io/dca-shock-bot/#preset=bull) or [`#preset=pain`](https://waltermustang.github.io/dca-shock-bot/#preset=pain). It holds only the preset's name, never your inputs: after you change a value it still opens the original preset, and the page says so. An unknown name opens the usual default.

#### Change the contribution schedule

In **Simulator**, switch on **Change the contribution schedule** to add a pause and one later change to the regular amount, and compare the result with the same plan left flat. To reproduce this example, start from the **Base** preset ($100 a week, 10 years, 7% a year, a 30% crash in year 3), switch the schedule on (it opens with a pause in months 13–18 and $150 from month 25) and enter a savings goal of `100000`:

| Illustrative result in USD | Flat plan | With the schedule | Difference |
| --- | --- | --- | --- |
| Money contributed | $52,000 | $70,200 | +$18,200 |
| Projected growth | $14,043 | $18,870 | +$4,827 |
| Projected ending value | $66,043 | $89,070 | +$23,027 |
| Against a $100,000 goal | $33,957 short | $10,930 short | +$23,027 |

These are illustrative assumptions, not predictions.

- **Cadence.** One contribution at the start of each week (52 a year) or month (12 a year), which then gets that period's return and fee.
- **Months** are counted from the start of the plan, not the calendar. A week belongs to the month it starts in, so months 13–18 are weeks 53–78 (26 contributions skipped) and month 25 begins with week 105.
- **Pause and change.** A pause adds nothing while the balance stays invested; afterwards the regular amount is whatever it is by then. A change month inside the pause is refused.
- **Crash.** Both plans get it at the same point, here at the end of week 156, after that week's contribution and return, even if it falls inside the pause.

The page also lists each year, with the money put in that year and both balances. **Download schedule image** follows the same rule as the Simulator image: private by default (indexed so the flat plan's money put in is 100, with no amounts or goal), and amounts only if you switch them on. The months of your schedule and the shape of the curves do show. The chart, cards, CSV and preset links below the comparison stay those of the flat plan. Telegram commands are unchanged.

Maintainers can [validate local historical data and inspect coverage](docs/historical.md).

**[Replay](https://waltermustang.github.io/dca-shock-bot/#replay)** is historical, not illustrative: "What if I had DCA'd?" for BTC, ETH, SOL or the S&P 500. Pick an amount, a start month and monthly buys (weekly for BTC only); the plan runs to the last price in the data. It opens on $100 of BTC/USD bought every Monday from 4 Jan 2021 to 29 Dec 2025 (261 buys). Everything is price only. The chart downloads as an SVG or PNG stating the dates, amount, data source, result and demo URL, and "Copy link" restores a calculation, amount included, such as [$100 of ETH a month from March 2020](https://waltermustang.github.io/dca-shock-bot/#replay=whatif&asset=eth&amount=100&freq=monthly&from=2020-03). Monthly buys use the [monthly average prices](data/replay/README.md#monthly-data-for-compare) Compare uses. The weekly prices are [Coin Metrics Community Data](https://github.com/coinmetrics/data) at a pinned commit and are **not MIT licensed**: they are CC BY-NC 4.0 (non-commercial, with attribution). See [data/replay/README.md](data/replay/README.md) for the license, the import command and how to add another dataset; the replay logic in `src/replay/` does not depend on any one dataset.

#### Compare assets through a crash

**[Compare](https://waltermustang.github.io/dca-shock-bot/#compare)** puts the same money, on the same dates, into 2 to 4 of BTC, ETH, SOL and the S&P 500, then shows them side by side: a gain or loss chart, and a table with total invested, final value, multiple, max drawdown, months underwater and average cost. Each DCA result also stands next to a **lump sum**: the same total, all invested on day one.

| Window | Prices | $100 a week, final value ÷ money put in |
| --- | --- | --- |
| 2020 COVID shock | Jan 2020 – Dec 2020 | SOL has no full month before May 2020, so with SOL every asset starts there and misses the March 2020 crash |
| 2022 bear market (default) | Nov 2021 – Dec 2022 | S&P 500 0.94×, ETH 0.64×, BTC 0.62×, SOL 0.30× |
| 2021–2025 cycle | Jan 2021 – Dec 2025 | SOL 3.42×, BTC 2.19×, S&P 500 1.45×, ETH 1.35× |
| Custom dates | Any 2 months or more, Jan 2020 – Dec 2025 | Pick the first and last month. With SOL, the earliest start is May 2020 |
| Custom shock | Illustrative, not real prices | You set the years, crash year, S&P 500 drop and growth |

These windows were picked with hindsight, and so were the assets. They are history, not a prediction.

- **Same start for everyone.** If an asset's history starts after the window does, the comparison starts later for all of them, and a badge says which asset caused it and whether part of the crash is missing.
- **Custom dates.** The From and To pickers offer only the months that every chosen asset has prices for. A range that ends before it starts, is shorter than 2 months or falls outside the data gives an error next to the picker; no price is ever made up. If you add SOL to a range that starts before May 2020, the comparison starts in May 2020 for every asset, with the same badge as above.
- **Lump sum.** The same total per asset, all bought on the first buy date (at the first month's average price) and held to the end. "DCA vs lump sum" is the DCA result minus the lump-sum result, in dollars and as a percent of the lump-sum result. Buying in slowly tends to win when prices fall and lose when they rise: with these four assets DCA ended ahead of the lump sum for all of them in the 2022 bear market, and behind for all of them in 2021–2025. A lump sum also needs all the money on day one.
- **Monthly average prices.** The S&P 500 source publishes only monthly averages, so every asset uses them. "Weekly" means one buy for every Monday in the month, at that month's average price. Results therefore differ a little from Replay: for BTC, 2021 to 2025, Compare gives $57,137 and Replay, on real Monday prices, $56,447. Max drawdown is also measured between monthly averages, so the daily fall was deeper.
- **Price only.** No dividends, fees, spreads or taxes, for the lump sum too. Leaving out dividends understates the S&P 500.
- **Custom shock.** Every asset grows at the rate you set. The crash copies each asset's own 2022 fall and recovery, scaled to the S&P 500 drop you choose. ETH and SOL recover only as far as they had by December 2025.

**Download card** saves a 1200×675 PNG or SVG with the window, the plan, the curves, the ranked results and the lump-sum difference, ready to post. **CSV** saves the table. **Copy link** restores the exact comparison, for example [`#compare=bear&assets=btc,eth,sol,sp500&amount=100&cadence=weekly`](https://waltermustang.github.io/dca-shock-bot/#compare=bear&assets=btc,eth,sol,sp500&amount=100&cadence=weekly) or, with custom dates, [`#compare=range&assets=btc,eth,sol,sp500&amount=100&cadence=weekly&from=2020-06&to=2023-06`](https://waltermustang.github.io/dca-shock-bot/#compare=range&assets=btc,eth,sol,sp500&amount=100&cadence=weekly&from=2020-06&to=2023-06). A damaged link is not applied, and the page says so. Unlike preset links and the private Simulator image, **the card, the CSV and the link contain the buy amount you typed**. All are made in your browser; nothing is uploaded.

![Comparison card: BTC, ETH, SOL and the S&P 500 through the 2022 bear market, ranked by DCA final value, each with its difference from a lump sum](docs/sample-compare-card.png)

The same comparison runs from the command line:

```sh
npm run compare                                  # the default: 2022 bear market, all four assets
npm run compare -- --window cycle --assets btc,sp500 --amount 250 --cadence monthly
npm run compare -- --from 2020-06 --to 2023-06 --assets btc,sp500   # custom dates
npm run compare -- --window custom --years 5 --crash-year 1 --drop 20 --growth 7
npm run compare -- --window bear --svg card.svg --csv summary.csv
```

`--link <url>` runs a copied link and `--json` prints the numbers. The BTC, ETH and SOL prices are CC BY-NC 4.0 (non-commercial); sources, licenses and rebuild commands are in [data/replay/README.md](data/replay/README.md#monthly-data-for-compare).

You can also open `demo/dist/index.html` directly (PNG export needs http(s); from a file the SVG download still works). Coach and Simulator use the bot's own calculations, and the charts are drawn in the browser: `scripts/build-demo.js` bundles `src/coach/core.js`, `src/sim/demo.js`, `src/replay/demo.js`, `src/compare/demo.js` and the `src/` modules they need, never `index.js` or Telegraf. It also writes `replay-data.js` and `compare-data.js` from `data/replay/` and the downloadable replay chart. For exact inputs and expected outputs across Simulator, Replay and Compare, see [Reproducible demo scenarios](docs/demo-scenarios.md).

#### Historical Start-Date Challenge

In **Compare**, switch to **Start dates** to see how much a historical DCA result depends on the month you started. Pick 1 to 4 of BTC, ETH, SOL and the S&P 500, a monthly buy and a holding period (12, 24, 36, 48 or 60 months, or any other whole number from 2 up to what the data covers). The same plan then runs from every start month that leaves a full window.

The page opens on $100 a month held for 12 months, all four assets: 57 windows, from May 2020 – Apr 2021 to Jan 2025 – Dec 2025, with $1,200 put into each asset in each window.

| Historical, $1,200 put in | Best | Median | Worst | Windows below money put in |
| --- | --- | --- | --- | --- |
| BTC | $4,414 (May 2020 – Apr 2021) | $1,521 | $675 (Aug 2021 – Jul 2022) | 15 of 57 |
| ETH | $7,038 (Jun 2020 – May 2021) | $1,342 | $601 (Jul 2021 – Jun 2022) | 17 of 57 |
| SOL | $33,267 (Oct 2020 – Sep 2021) | $1,593 | $413 (Jan 2022 – Dec 2022) | 20 of 57 |
| S&P 500 | $1,421 (May 2020 – Apr 2021) | $1,304 | $1,064 (Nov 2021 – Oct 2022) | 13 of 57 |

**Method**

- **Same windows for every asset.** A window counts only when every chosen asset has a price for each of its months; the others are listed as left out (here the four starting Jan–Apr 2020, before SOL's data). No price is filled in or extrapolated. BTC on its own therefore has 61 windows and a different best start (Apr 2020 – Mar 2021, $4,911).
- **Same money in every window.** One buy a month at that month's average price, and the value at the end uses the last month's average. Each window is the same calculation as Compare's custom dates with monthly buys. Weekly buys are not offered: with one buy every Monday, a window would put in more or less depending on its start.
- **Best, median, worst.** Tied windows are counted and the oldest is shown. The median is the middle result (halfway between the two middle ones for an even count): a statistic, with no dates of its own.
- **Spread.** A chart of ending value ÷ money put in by start month (on a doubling scale when the results are more than 8× apart) and a count of windows in fixed ranges.
- **Open in Compare.** Best, worst and any window picked on the chart open as that exact custom-date comparison. Compare needs two assets, so for a single asset another is added and named; the chosen asset's figures are the same. Back returns to the challenge.

**Limitations**

- Monthly averages, price only: no dividends, fees, spreads, taxes or currency conversion. Nobody could count on trading at these prices.
- The data starts in Jan 2020 (SOL: May 2020) and ends in Dec 2025, so nothing earlier, 2008 included, is tested.
- The four assets were picked with hindsight: assets that collapsed or vanished are not offered.
- Neighboring windows overlap. With 12 months they share 11, and only 5 of the 57 could fit side by side without sharing a month.
- The counts describe past windows only. They are not probabilities, forecasts or advice.

Prices: [Coin Metrics Community Data](https://github.com/coinmetrics/data) (BTC, ETH, SOL; CC BY-NC 4.0, non-commercial) and Robert Shiller's S&P 500 series via [DataHub](https://github.com/datasets/s-and-p-500) (ODC-PDDL-1.0). See [data/replay/README.md](data/replay/README.md).

#### Compare two contribution plans

In **Compare**, switch to **Contribution plans** to see what a different regular amount changes. Plan A and plan B share the cadence, years, assumed return, fee, currency label and crash; only the contribution differs. The example is $100 against $150 a week with the Base assumptions (10 years, 7% a year, a 30% crash in year 3):

| Illustrative result in USD | Plan A: $100 a week | Plan B: $150 a week | B − A |
| --- | --- | --- | --- |
| Total contributed | $52,000 | $78,000 | +$26,000 |
| Projected growth | $14,043 | $21,064 | +$7,021 |
| Projected ending value | $66,043 | $99,064 | +$33,021 |

**Copy my Simulator plan** fills both plans from the flat Simulator plan (without its schedule or goal), so you only need to change plan B. Both plans run the Simulator's own calculation, and a year-by-year table shows the two ending values. Projected growth is the ending value minus the money put in; the simulator has no starting balance. Amounts are in whole units, and growth and differences are worked out from those, so the figures on screen add up (a difference can be one unit away from the same sum on unrounded values). The returns and the crash are assumptions, not expected returns or advice. Nothing from this comparison goes into a link or a file.

#### Customize Coach presets in a fork

Edit [`demo/presets.json`](demo/presets.json), then run `npm run build:demo` again.
The checked-in **Shorter savings goal** entry is an example. Each object needs a
unique `name` plus numeric `target` (CHF), `monthly` (CHF), and `deadline`
(years). Optional: `baselineReturnPct` (whole 5–15), `crashYear` (whole 1–50),
and `crash` (`true` or `false`). Omitting these uses the Coach defaults and
shows the crash. The crash size remains −30%. Use `[]` to hide the picker.

The original CHF example still loads first. Selecting a preset fills the form
and applies its assumptions; the amounts, deadline and crash toggle remain
editable. Invalid entries fail the build with the scenario and field. Presets
are bundled as a local file, so opening the built HTML directly still works.

![DCA Coach tab of the browser demo on a phone](docs/demo-coach-phone.png)
![Simulator tab of the browser demo on a phone, with a crash and the no-crash overlay](docs/demo-simulator-phone.png)
![Simulator tab on a phone, light and dark: Copy Bull preset link and Download CSV after editing the preset](docs/demo-simulator-csv-preset-link-phone.png)
![Replay tab of the browser demo on a phone: BTC/USD, $100 every Monday, 2021 to 2025](docs/demo-replay-phone.png)
![Compare tab of the browser demo on a phone: BTC, ETH, SOL and the S&P 500 through the 2022 bear market](docs/demo-compare-phone.png)
![Compare contribution plans on a phone: $100 against $150 a week, with the difference split into added contributions and projected growth](docs/demo-compare-plans-phone.png)
![Compare with custom dates on a phone: the month pickers, the inline error for a reversed range, and the lump-sum rows in light and dark](docs/demo-compare-custom-dates-phone.png)

More quick tries (the classic simulator and comparison):

```text
/dca 100 10 8 shock -30 at 3
/compare voo qqq
```

<a id="coach"></a>

## DCA Coach

`/coach <target> <monthly> <years>` answers one question: if I put this much in every month, will I reach my target by my deadline? Send `/coach` on its own and it asks for the three values one at a time, with a Cancel button on each prompt.

### The three scenarios

Coach runs your plan through three fixed scenarios and shows the projected balance for each, with how far above or short of your goal it lands.

| Scenario | Annual return | Crash |
|----------|---------------|-------|
| Baseline | 7% | none |
| Lower return | 4% | none |
| Baseline + crash | 7% | -30% at year 3 |

These rates and the crash timing are illustrative assumptions, not predictions. If your deadline is shorter than 3 years, the crash would fall after it, so that scenario is reported as not run instead of being moved earlier.

### When the baseline falls short

If the baseline misses your target, Coach adds **Ways to close the gap**, both worked out at the 7% baseline:

- **Contribute more**: the smallest monthly amount, to the cent, that reaches the target by the same deadline (CHF 581.34 a month in the demo).
- **Take longer**: how long the same monthly amount needs to reach the target (11 years 2 months in the demo).

If a way cannot work, Coach says "not reachable": a zero contribution never grows, and the bot supports at most 1,000,000 a month and 50 years. If neither works, it suggests a smaller target. When the baseline reaches your goal, these options are left out; the lower-return and crash lines still show whether the plan holds up in weaker conditions.

### Change assumptions on a result

After getting a Coach result in a private chat, tap **⚙️ Change assumptions** below it. Tap **Return +1%** or **Return -1%** to rerun the same plan with a different baseline annual return. Tap **Crash 1 yr earlier** or **Crash 1 yr later** to change when the crash happens without re-entering your target, monthly amount or deadline.

For example, on the CHF demo result above, tap **Return +1%**, then **Crash 1 yr later** on the updated card. The header shows an 8% annual baseline and a 30% crash in year 4. The crash size and 4% lower-return scenario stay fixed. These are illustrative scenarios, not predictions.

When an assumption differs from its default, the card also shows:

- **Original vs adjusted assumptions**: the projected balance and the change in the gap to your goal, for each scenario the change affects. Both sides use the same goal, monthly amount and deadline. Moving only the crash year affects only the crash scenario. A crash after your deadline is shown as "not run", without a balance or difference.
- **↩️ Reset assumptions**: goes back to the default return and crash year for that card's plan.

### Edit one input

Tap **✏️ Goal**, **✏️ Monthly amount** or **✏️ Deadline** below a result and send only that value. Coach replies with a new card that keeps the other two inputs, the currency and the assumptions of the card you tapped, even if it is an older one. The original card stays as it was, and **Cancel** changes nothing.

### Good to know

- **Private chats only.** In a group, Coach replies that it works in private chat only.
- **No AI and no model API key.** Coach is plain arithmetic on the bot's own simulator. It calls no AI model or other external service, and the only secret a self-hosted bot needs is `BOT_TOKEN`.
- **Plain numbers only.** Target: 1 to 1,000,000,000,000. Monthly amount: 0 to 1,000,000. Years: 1 to 50 (decimals such as `7.5` work). Out-of-range values are rejected, not changed. Currency symbols or codes (`$`, `CHF`, `eur`) are rejected too; use `/currency` first.
- **Simple model.** Fixed monthly contributions from a zero balance, in nominal values: no inflation, fees or taxes.
- **No saved plans.** Coach does not keep a plan after it replies. A half-finished guided plan or edit lives in memory only, expires after 5 minutes without an answer, and is lost if the bot restarts.

## Self-host it

The bot uses Telegram long polling, so you do not need a webhook, a public domain or a paid platform. It runs on Node.js 24 LTS and has one dependency, `telegraf`.

1. **Get a token.** Create a bot with [@BotFather](https://t.me/BotFather) using `/newbot`.
2. **Install.** If you use nvm, run `nvm install` and `nvm use` after cloning.

   ```bash
   git clone https://github.com/WalterMustang/dca-shock-bot.git
   cd dca-shock-bot
   npm ci
   ```

3. **Run it** with `BOT_TOKEN` set in the environment of that process.

   **Option A: your own machine**

   Linux/macOS:
   ```bash
   export BOT_TOKEN="your-telegram-bot-token"
   npm start
   ```

   Windows (PowerShell):
   ```powershell
   $env:BOT_TOKEN="your-telegram-bot-token"
   npm start
   ```

   **Option B: Docker**

   ```bash
   docker build -t dca-shock-bot .
   # Run after setting BOT_TOKEN in your shell
   docker run --rm --env BOT_TOKEN --name dca-shock-bot dca-shock-bot
   ```

   **Option C: 24/7 on a VPS** with a process manager such as PM2 (with `BOT_TOKEN` set in its environment):

   ```bash
   npm install -g pm2
   pm2 start index.js --name dca-shock-bot
   pm2 save
   pm2 startup
   ```

4. **Check it.** Open a direct chat with your bot and send `/ping` (expect `pong`), then `/start` and `/help`. Try the [quick demo](#quick-demo-dca-coach-in-chf).

Keep the token in your local environment and run one polling process per token. Do not commit a `.env` file, and do not put the token on a command line or in a log. If a token is exposed, revoke it in BotFather and start again with a new one.

## Features

- **Weekly or monthly DCA contributions** with compound growth, an optional annual management fee (0-5%), and annual returns from -100% to +200%.
- **Market shocks** at a chosen year, with maximum drawdown and recovery time (weeks) tracked after the event.
- **Results per run:** total contributed, final value, gains with ROI percentage, drawdown and recovery.
- **DCA Coach:** [target planning](#dca-coach) with three scenarios and ways to close a shortfall.
- **Comparisons and mixes:** ETF presets side by side, custom scenarios side by side, and blended ETF allocations.
- **Interactive UI:** QuickChart charts, inline buttons for quick tweaks, Base/Bull/Pain presets, and share buttons that export a command.

## Commands

| Command | Description |
|---------|-------------|
| `/start` | Welcome message |
| `/help` | Show usage examples and preset buttons |
| `/dca <weekly> <years> <return> [options]` | Run custom simulation |
| `/monthly` | Toggle weekly/monthly contribution mode |
| `/goal <target> <years> <return>` | Reverse-calc required weekly/monthly contribution |
| `/coach [<target> <monthly> <years>]` | Private chats only: will a monthly contribution reach a target? Three illustrative scenarios plus options if short |
| `/mix <pct> <etf> <pct> <etf> ...` | Simulate blended ETF allocation |
| `/currency` | Choose display currency (USD, EUR, CHF) |
| `/etf` | Show all ETF presets with historical returns |
| `/base` | Preset: $100/wk, 10yr, 7%, -30% shock at year 3 |
| `/bull` | Preset: $100/wk, 10yr, 12%, no shock |
| `/pain` | Preset: $100/wk, 10yr, 7%, -50% shock at year 2 |
| `/compare <etf1> <etf2>` | Compare two ETF presets side-by-side |
| `/compare <w1> <y1> <r1> vs <w2> <y2> <r2>` | Compare two custom scenarios |
| `/ping` | Health check |

### ETF presets

| Command | ETF | Avg Return | Fee | Typical Crash |
|---------|-----|------------|-----|---------------|
| `/voo` | S&P 500 (VOO) | 10.5% | 0.03% | -35% |
| `/qqq` | Nasdaq 100 (QQQ) | 14% | 0.20% | -50% |
| `/vti` | Total US Market | 10% | 0.03% | -35% |
| `/vxus` | International | 5% | 0.08% | -40% |
| `/bnd` | US Bonds | 4% | 0.03% | -10% |
| `/btc` | Bitcoin | 20% | 0% | -50% |

*Preset returns are editable simulation assumptions, not predictions.*

### `/dca` syntax and examples

```text
/dca <weekly_amount> <years> <annual_return> [fee <fee_pct>] [shock <shock_pct> at <year>]
```

A fractional shock year maps to the corresponding period in the selected
contribution frequency. In weekly mode, `1.5` years is `1.5 × 52 = 78` weeks,
so the shock at year 1.5 below is applied at week 78:

```text
# Basic: $100/week for 10 years at 8% return
/dca 100 10 8

# With a -30% market crash at year 3
/dca 100 10 8 shock -30 at 3

# With a -30% market crash at year 1.5 (week 78 in weekly mode)
/dca 100 10 8 shock -30 at 1.5

# With 0.2% annual fee and shock
/dca 100 10 8 fee 0.2 shock -30 at 3

# Higher contributions
/dca 500 20 10 shock -40 at 5

# Compare two ETF presets
/compare voo qqq

# Compare two custom scenarios
/compare 100 10 8 vs 100 10 12
```

## Configuration

| Variable | Required | Description |
|----------|----------|-------------|
| `BOT_TOKEN` | To run the bot | Telegram Bot API token. Environment only. |
| `NODE_ENV` | No | The test runner sets it to `test` automatically |

Amounts are in your selected `/currency`.

| Parameter | Min | Max | Default |
|-----------|-----|-----|---------|
| Weekly amount | 0 | 1,000,000 | 100 |
| Years | 0 | 50 | 10 |
| Annual return | -100% | 200% | 7% |
| Annual fee | 0% | 5% | 0% |
| Shock | -95% | 0% | -30% |
| Inflation | 0% | 20% | 3% |

## How it works

1. Convert annual return to weekly rate: `(1 + annual)^(1/52) - 1`
2. For each week:
   - Add weekly contribution
   - Apply weekly return
   - Deduct weekly fee
   - Apply shock at configured week (if any)
   - Track peak, drawdown, and recovery
3. Return final metrics and render chart URL via QuickChart

DCA Coach reuses this simulator in monthly mode for its scenarios and shortfall options.

## Troubleshooting

- **401 Unauthorized:** `BOT_TOKEN` is invalid, incomplete, or has extra spaces or quotes. Re-copy it from BotFather, set it again and restart with `npm start`.
- **Bot does not reply:** check the process is still running and no startup errors were logged, then send `/start` again.
- **No response in group chats:** Telegram privacy mode limits which messages a bot receives. Use `/help@YourBotUsername`, or review privacy mode and permissions in BotFather. Buttons on a result work for the person who opened that result.
- **"DCA Coach works in private chat only":** open a direct chat with the bot and send `/coach` there.

## Development

Run the tests after `npm ci`:

```bash
npm test
```

They run offline with a dummy token, so no Telegram or QuickChart access is needed.

```text
dca-shock-bot/
├── index.js          # Main bot logic
├── index.test.js     # Unit tests
├── src/              # Simulation, command parsing, and formatting
├── package.json      # Dependencies and scripts
├── package-lock.json # Lock file
├── Dockerfile        # Container configuration
├── .nvmrc            # Node version
└── CONTRIBUTING.md   # Contributor setup and first PR
```

**Tech stack:** Node.js 24 LTS, [Telegraf](https://telegraf.js.org/) v4.16, [QuickChart.io](https://quickchart.io) for charts. Runs on your machine, in Docker, or on a VPS.

**Known limitations**

- Saved scenarios and guided Coach plans live in the bot process and reset when it restarts.
- Chart rendering uses QuickChart. The simulation runs locally in the bot, and chart labels and plotted values are sent to QuickChart for rendering.

## Contributing

Small fixes to simulation accuracy, Telegram usability, setup and docs are welcome.

### Start here

- **Web:** [Make the Simulator chart lines easier to tell apart](https://github.com/WalterMustang/dca-shock-bot/issues/104).
- **Telegram:** [Fix a misleading Coach message](https://github.com/WalterMustang/dca-shock-bot/issues/84).
- **Research, no code needed:** [Find a USD gold price dataset we can redistribute](https://github.com/WalterMustang/dca-shock-bot/issues/106). Share source and license links, not data files.

Comment on the issue before you start and wait for a maintainer to confirm, so nobody duplicates the work.

### More ways to help

- Browse the [open issues](https://github.com/WalterMustang/dca-shock-bot/issues). Those labelled [good first issue](https://github.com/WalterMustang/dca-shock-bot/issues?q=is%3Aissue+is%3Aopen+label%3A%22good+first+issue%22) are a gentle way in.
- Read [CONTRIBUTING.md](CONTRIBUTING.md) to get started without a Telegram token (`npm ci`, `npm run demo`, `npm test`), for the file map and for the PR checklist.
- Branch from `main`, run `npm test`, and open a pull request. Keep `BOT_TOKEN` and other credentials out of commits, logs and PRs.

## About this project

I built DCA Shock Bot to combine financial modeling with a Telegram-first experience: a tool for exploring long-term DCA, then stress-testing it with crash and recovery scenarios instead of smooth, idealized growth curves. It is also a small codebase to learn from:

- A Node.js Telegram bot with command parsing, input validation and inline-keyboard controls.
- A deterministic simulation core covering contributions, compounding, fees, shocks, drawdown and time-to-recovery.
- Charts rendered in chat from QuickChart URLs.
- A production-friendly setup: environment-variable config and a Docker image, with no database.

Released under the [MIT License](LICENSE). The historical price data in `data/replay/` (and the demo's `replay-data.js`, `compare-data.js`, replay chart and comparison cards built from it) is not covered by the MIT License. The crypto prices are Coin Metrics Community Data under CC BY-NC 4.0; the S&P 500 series comes from DataHub under ODC-PDDL-1.0. See [data/replay/README.md](data/replay/README.md).

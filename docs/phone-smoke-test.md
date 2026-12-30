# Five-Minute Phone Smoke Test

A quick check that the [live demo](https://waltermustang.github.io/dca-shock-bot/) works on a real phone. No account, Telegram or code needed.

Use the preset values as they are; don't enter your own plan. Report only what you ran, on the device and browser you used. If you skipped a step, write "not tested".

## Steps

### 1. Simulator opens by default

Open <https://waltermustang.github.io/dca-shock-bot/>.

- [ ] The **Simulator** tab is selected and the **Base** preset is highlighted.
- [ ] The chart and results show without sideways scrolling. Total contributed is `$52,000` and Ending balance is `$66,043`.

### 2. Toggle the crash

**Add a market crash** starts on. Turn it off, then on again.

- [ ] Off: Ending balance changes to `$74,380`. The crash marker, the "Same plan without the crash" line and the **Difference the crash made** card disappear.
- [ ] On: Ending balance returns to `$66,043`, and the card shows `−$8,337`, 11.2% less than without the crash.

**Base** is no longer highlighted, and a note says you changed the plan. That is expected after any edit, even one you undo.

### 3. Download a private Simulator image

Scroll below the results and tap **Download image**. Leave **Show monetary amounts in the image** off, then tap **Download PNG**.

- [ ] The switch is off when the preview opens.
- [ ] You get `dca-simulator-plan-private.png`. Some browsers ask first or open a share sheet.
- [ ] Open the saved file. It says "Exact amounts hidden · values are indexed" and shows "Money put in (index)" as `100.0`. There is no `$` and no contribution or balance amount anywhere.

If an amount does appear, mark this step as failed.

### 4. Coach and Replay direct links

Open each link in a new tab.

- [ ] <https://waltermustang.github.io/dca-shock-bot/#coach> opens with **Coach** selected and a projected balance of `CHF 86,009`.
- [ ] <https://waltermustang.github.io/dca-shock-bot/#replay> opens with **Replay** selected, `$26,100` put in and a value of `$56,447`.
- [ ] <https://waltermustang.github.io/dca-shock-bot/#replay=whatif&asset=eth&amount=100&freq=monthly&from=2020-03> opens **Replay** on ETH, `$7,000` put in and a value of `$19,127`. Tap **SOL**: an error under Start says SOL prices begin in May 2020. Then tap **Back to the example**.

### 5. Download the Replay chart

On the Replay tab, tap **Download chart (PNG)**.

- [ ] You get `replay-btc-usd-100-weekly-5y.png`. Open it: the chart, the dates and the Coin Metrics credit are readable.

The dollar amounts here are expected: this is the fixed public example, not anyone's plan.

### 6. Compare and its card

Open <https://waltermustang.github.io/dca-shock-bot/#compare> in a new tab.

- [ ] **Compare** is selected, and the chart and the four-column table show without sideways scrolling. S&P 500 is first with `$5,734`, SOL last with `$1,808`.
- [ ] Tap **2020 COVID shock**: a badge says SOL has no full month of prices before May 2020.
- [ ] Tap **Custom dates** and set From to **Jun 2020** and To to **Jun 2023**. The title line says 161 buys, and "DCA vs lump sum" for BTC shows `−60.0%` and `−$28,277`.
- [ ] Set To to **May 2020**: an error under the picker says the range ends before it starts. Then tap **2020 COVID shock** again.
- [ ] Tap **Download card (PNG)**. You get `dca-compare-covid-btc-eth-sol-sp500.png`, and the ranking and credits are readable.
- [ ] Tap **Contribution plans** at the top of the tab. Plan B ($150 a week) ends `+$33,021` above plan A ($100): `+$26,000` added contributions and `+$7,021` projected growth, without sideways scrolling.
- [ ] Tap **Start dates**. It says `57 windows of 12 months`, BTC's best is `$4,414` and its worst `$675`, without sideways scrolling.
- [ ] Tap BTC's worst window (**Aug 2021 – Jul 2022**). Compare opens on those dates and BTC ends with `$675`. Tap **Back to the start-date challenge**: you are where you left it.

## Report

Fill this in and paste it where it helps:

- **Testing a change or an issue:** in the pull request, or a comment on that issue.
- **Just trying the demo:** nothing to post if every step passes. If one fails, check the [open issues](https://github.com/WalterMustang/dca-shock-bot/issues) and add your report to a matching one, or open a new issue.

```text
Phone smoke test
Date:
Device:
OS and version:
Browser and version:

1. Simulator opens by default:   pass / fail / not tested
2. Crash toggle:                 pass / fail / not tested
3. Private Simulator image:      pass / fail / not tested
4. Coach and Replay links:       pass / fail / not tested
5. Replay chart download:        pass / fail / not tested
6. Compare and its card:         pass / fail / not tested

What went wrong (step, expected, actual):
Screenshots (optional):
```

- Name the real browser and device. Desktop phone emulation is useful, but say "emulated"; it does not count as a Safari or iPhone test.
- Screenshots are optional. Show only the preset plan, and crop out notifications, other tabs and anything personal.

To check a local change instead, run `npm run demo` and use <http://localhost:8080/>, <http://localhost:8080/#coach>, <http://localhost:8080/#replay> and <http://localhost:8080/#compare> on the same computer. The local server does not accept connections from a phone.

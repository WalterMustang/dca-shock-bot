# Implementation Plan

_Last verified against code on 2026-03-27._

## Completed Features ✓

### Phase 1: Core Bot (Done)
- [x] Basic /dca command with simulation
- [x] Chart generation via QuickChart.io
- [x] Inline keyboard with adjustment buttons
- [x] Preset scenarios (base, bull, pain)
- [x] Rate limiting
- [x] Graceful shutdown

### Phase 2: ETF Support (Done)
- [x] ETF presets (VOO, QQQ, VTI, VXUS, BND, BTC)
- [x] /etf command with explanations
- [x] ETF buttons in keyboard
- [x] Realistic return expectations (BTC: 20%)

### Phase 3: Advanced Features (Done)
- [x] Goal Calculator (/goal)
- [x] Compare ETFs and custom scenarios (/compare)
- [x] Portfolio Mix (/mix)
- [x] Twitter Share
- [x] Milestones in results
- [x] Inflation-adjusted returns
- [x] Session-only save + run saved scenario buttons

### Phase 4: UX Polish (Done)
- [x] Improved /start onboarding
- [x] Close button → Home menu
- [x] Adjustment buttons in mix view
- [x] Currency support (USD, EUR, CHF)
- [x] Weekly ↔ Monthly contribution mode toggle (/monthly)

### Phase 5: Documentation (Done)
- [x] README.md
- [x] LICENSE (MIT)
- [x] Unit tests (31 tests)
- [x] PRD.md
- [x] APP_FLOW.md
- [x] IMPLEMENTATION_PLAN.md
- [x] CLAUDE.md
- [x] lessons.md
- [x] progress.txt

---

## Future Roadmap

### Phase 6: Persistence (Not Started)
- [ ] Database integration (SQLite or PostgreSQL)
- [ ] Save user preferences
- [ ] Historical simulations
- [ ] User accounts

### Phase 7: More Assets (Not Started)
- [ ] Additional ETFs (ARKK, VGT, SPY, IWM)
- [ ] Custom asset creation
- [ ] Crypto beyond BTC (ETH, SOL)
- [ ] Real estate REITs

### Phase 8: Monetization (Not Started)
- [ ] Affiliate links to brokers
- [ ] Premium features (PDF reports)
- [ ] Referral tracking
- [ ] Ad integration

### Phase 9: Engagement (Not Started)
- [ ] Weekly market updates
- [ ] Portfolio reminders
- [ ] Achievement badges
- [ ] Leaderboards

### Later / Blocked

Deferred, not implemented. Each item waits on the prerequisites below; please don't start the code until a maintainer confirms they are met. The dataset license rules in [data/replay/README.md](data/replay/README.md) apply to both.

#### 2008 broad-market example in Historical Replay ([#89](https://github.com/WalterMustang/dca-shock-bot/issues/89))

**Blocked by:** an approved, redistributable broad-market dataset that covers 2008.

Propose the source first: one broad-market benchmark or fund, with the original source, exact redistribution terms, currency, dates and weekly coverage, and whether the series includes dividends. Leave the raw data out of the repo until a maintainer verifies the terms and coverage.

Acceptance criteria:
- [ ] Reuse the existing replay engine and format; this is a second example, not a new engine.
- [ ] Add the approved dataset and a named 2008 example, focused on the 2008 financial crisis.
- [ ] Show the exact window, the benchmark, the price or total-return convention, and when contributions are applied.
- [ ] Keep the fixed historical window distinct from a Coach goal deadline, and don't imply FX conversion.
- [ ] Show total contributed, ending value and peak-to-trough drawdown over the displayed window, labeled historical, not predictive.
- [ ] Keep the existing BTC example working.
- [ ] Test the start and end dates, buy timing and missing-week behavior. Don't fill gaps or invent data.
- [ ] No live data dependency or API keys.

#### Compare two assets in Historical Replay ([#113](https://github.com/WalterMustang/dca-shock-bot/issues/113))

**Update (2026-12-23):** the **Compare** tab covers this on monthly average prices (BTC, ETH, SOL, S&P 500), with one buy per Monday at the month's average for "weekly". It is separate from Replay, which keeps its weekly prices. What is still open here is a comparison on weekly prices.

**Weekly version blocked by:**
- A second approved USD dataset: at least one of those proposed in [#106](https://github.com/WalterMustang/dca-shock-bot/issues/106) (gold) or [#109](https://github.com/WalterMustang/dca-shock-bot/issues/109) (global equity ETF).
- An agreed weekly buy convention from [#110](https://github.com/WalterMustang/dca-shock-bot/issues/110).

Acceptance criteria:
- [ ] Use overlapping dates and the same schedule and contribution for both assets.
- [ ] Label each asset clearly as price-only or total-return.
- [ ] Show the ending value, the amount put in and each asset's peak-to-trough drawdown.
- [ ] Don't mix currencies or claim comparability when conventions differ.
- [ ] Reuse the Replay calculations. This is separate from comparing two hypothetical Simulator plans ([#103](https://github.com/WalterMustang/dca-shock-bot/issues/103)).

---

## Technical Debt

### Known Issues
1. In-app help text still references BTC at 50% in some messages, while `ETF_PRESETS.btc` is 20%.
2. Mix amount/years handlers have duplicated blending/render logic and should be consolidated.
3. Mix callback payload parser only supports integer percentages in compact strings (e.g., `60voo-40bnd`), so fractional weights are not supported in button flows.

### Refactoring Opportunities
1. Extract mix calculation logic into shared function
2. Create keyboard factory functions
3. Add TypeScript for better type safety
4. Add integration tests

---

## How to Add New Features

### Adding a New ETF
1. Add to `ETF_PRESETS` constant
2. Add command: `bot.command("newetf", ...)`
3. Update /etf list display
4. Update help text

### Adding a New Command
1. Define handler: `bot.command("newcmd", async (ctx) => {...})`
2. Add rate limiting check
3. Add keyboard with close/menu button
4. Add to /help text
5. Add tests if applicable

### Adding a New Button Action
1. Define regex pattern: `bot.action(/^pattern:(.+)$/, ...)`
2. Parse parameters from ctx.match
3. Get/update user state
4. Respond appropriately
5. Always call ctx.answerCbQuery()

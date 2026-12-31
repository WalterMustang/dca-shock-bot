// index.test.js - Unit tests for DCA Shock Bot

process.env.NODE_ENV = "test";

const assert = require("assert");
const simModule = require("./src/sim/simulation");
const parsingModule = require("./src/parsing/commands");
const formattingModule = require("./src/ui/formatting");
const {
  PRESETS,
  ETF_PRESETS,
  DEFAULTS,
  LIMITS,
  toNum,
  clamp,
  escHtml,
  buildWelcomeMenu,
  replyWithWelcomeMenu,
  keyboardFor,
  buildMixControlsKeyboard,
  HELP_QUICK_ETF_TEXT,
  COACH,
  COACH_LIMITS,
  planCoach,
  parseCoachField,
  buildCoachMessage,
  buildCoachPrompt,
  buildCoachCurrencyNotice,
  coachPromptKeyboard,
  beginCoachSession,
  advanceCoachSession,
  coachPreferredCurrency,
  cancelCoachSession,
  COACH_CANCEL_PATTERN,
  HELP_ETF_RETURNS_TEXT,
  RATE_LIMIT,
  FLOOD_LIMIT,
  CURRENCIES,
  getOwn,
  isFlooding,
  cleanupStaleSessions,
  userState,
  lastCall,
  floodState,
  computeGoal,
  sendGoal,
  sendCompare,
  sendScenarioCompare,
  simCallbackData,
  adjustMixAmount,
  renderMixSummary,
  coachResultKeyboard,
  coachAssumptionCallback,
  parseCoachAssumptionCallback,
  buildCoachAssumptionsCard,
  parseCoachEditCallback,
  buildCoachResultCard,
  isNotModifiedError,
  beginCoachEdit,
  COACH_ASSUMPTION_LIMITS,
  mixRunParams,
  SIM_CALLBACK_PATTERN,
  normalizeMixAllocations,
  resolveBotToken,
  redactSecrets,
  rememberCardOwner,
  callbackDecision,
  rememberShareSnapshot,
  getShareSnapshot,
  buildShareCard,
  shareSnapshots,
  SHARE_SNAPSHOT_TTL_MS,
  trackOwnedReplies,
  quickChartUrl,
  quickCompareChartUrl
} = require("./index.js");

const weeklyRateFromAnnual = simModule.weeklyRateFromAnnual;
const weeklyFeeFactorFromAnnual = simModule.weeklyFeeFactorFromAnnual;
const clampParams = (p) => simModule.clampParams(p, { DEFAULTS, LIMITS, toNum, clamp, CURRENCIES });
const simulateDCA = (params) => simModule.simulateDCA(params, { clampParams, weeklyRateFromAnnual, weeklyFeeFactorFromAnnual });
const parseDcaCommand = (text) => parsingModule.parseDcaCommand(text, { DEFAULTS, toNum, clampParams });
const parseCompareCommand = (text) => parsingModule.parseCompareCommand(text, { DEFAULTS, toNum, clampParams });
const parseMixShortAllocations = (mixShort) => parsingModule.parseMixShortAllocations(mixShort, { ETF_PRESETS });
const buildMixSimulationState = (allocations, baseState) => parsingModule.buildMixSimulationState(allocations, baseState, { simulateDCA });
const formatMoney = (x, currencyCode = "usd") => formattingModule.formatMoney(x, currencyCode, {
  CURRENCIES: {
    usd: { symbol: "$", name: "US Dollar", code: "USD" },
    eur: { symbol: "€", name: "Euro", code: "EUR" },
    chf: { symbol: "CHF ", name: "Swiss Franc", code: "CHF" }
  }
});

// Test runner
let passed = 0;
let failed = 0;

function test(name, fn) {
  try {
    fn();
    passed++;
    console.log(`  ✓ ${name}`);
  } catch (err) {
    failed++;
    console.log(`  ✗ ${name}`);
    console.log(`    Error: ${err.message}`);
  }
}

function assertClose(actual, expected, tolerance = 0.01) {
  if (!Number.isFinite(actual) || !Number.isFinite(expected) || Math.abs(actual - expected) > tolerance) {
    throw new Error(`Expected ${actual} to be close to ${expected} (tolerance: ${tolerance})`);
  }
}

function inlineRows(markup) {
  return markup.reply_markup.inline_keyboard;
}

function buttonActions(rows) {
  return rows.flat().map((button) => button.callback_data);
}

// ─────────────────────────────────────────────────────────────────────────────
// Utility Function Tests
// ─────────────────────────────────────────────────────────────────────────────

console.log("\nUtility Functions:");

test("toNum converts valid numbers", () => {
  assert.strictEqual(toNum(42, 0), 42);
  assert.strictEqual(toNum("100", 0), 100);
  assert.strictEqual(toNum(3.14, 0), 3.14);
});

test("toNum returns fallback for invalid input", () => {
  assert.strictEqual(toNum("abc", 10), 10);
  assert.strictEqual(toNum(NaN, 5), 5);
  assert.strictEqual(toNum(Infinity, 7), 7);
  assert.strictEqual(toNum(undefined, 99), 99);
  // Note: Number(null) === 0, which is a finite number, so it returns 0
  assert.strictEqual(toNum(null, 1), 0);
});

test("clamp restricts values to range", () => {
  assert.strictEqual(clamp(5, 0, 10), 5);
  assert.strictEqual(clamp(-5, 0, 10), 0);
  assert.strictEqual(clamp(15, 0, 10), 10);
  assert.strictEqual(clamp(0, 0, 10), 0);
  assert.strictEqual(clamp(10, 0, 10), 10);
});

test("escHtml escapes special characters", () => {
  assert.strictEqual(escHtml("<script>"), "&lt;script&gt;");
  assert.strictEqual(escHtml("A & B"), "A &amp; B");
  assert.strictEqual(escHtml("normal text"), "normal text");
  assert.strictEqual(escHtml("<a href='test'>link</a>"), "&lt;a href='test'&gt;link&lt;/a&gt;");
});

test("formatMoney formats numbers correctly", () => {
  assert.strictEqual(formatMoney(1234), "$1,234");
  assert.strictEqual(formatMoney(1234, "usd"), "$1,234");
  assert.strictEqual(formatMoney(1234, "eur"), "€1,234");
  assert.strictEqual(formatMoney(1234, "chf"), "CHF 1,234");
  assert.strictEqual(formatMoney(1000000), "$1,000,000");
  assert.strictEqual(formatMoney(NaN), "0");
  assert.strictEqual(formatMoney(Infinity), "0");
});

// ─────────────────────────────────────────────────────────────────────────────
// Financial Calculation Tests
// ─────────────────────────────────────────────────────────────────────────────

console.log("\nFinancial Calculations:");

test("formatMoney keeps every digit of a BigInt, and formats numbers as before", () => {
  const deps = { CURRENCIES, locale: "en-US" };
  // Past 2^53, a Number would round the last digits away.
  assert.strictEqual(formattingModule.formatMoney(9007199254740993n, "chf", deps), "CHF 9,007,199,254,740,993");
  assert.strictEqual(formattingModule.formatMoney(1234n, "eur", deps), "€1,234");
  assert.strictEqual(formattingModule.formatMoney(1234.5, "usd", deps), "$1,235");
  assert.strictEqual(formattingModule.formatMoney("1234", "usd", deps), "$1,234");
  assert.strictEqual(formattingModule.formatMoney(Infinity, "usd", deps), "0");
});

test("weeklyRateFromAnnual calculates correct compound rate", () => {
  // 7% annual should give ~0.13% weekly
  const weekly7 = weeklyRateFromAnnual(7);
  assertClose(weekly7, 0.00130, 0.0001);

  // Verify it compounds back to annual
  const compounded = Math.pow(1 + weekly7, 52) - 1;
  assertClose(compounded, 0.07, 0.001);
});

test("weeklyRateFromAnnual handles edge cases", () => {
  assert.strictEqual(weeklyRateFromAnnual(0), 0);
  assert.strictEqual(weeklyRateFromAnnual(-100), -1);
  assert(weeklyRateFromAnnual(-50) < 0);
});

test("weeklyFeeFactorFromAnnual calculates correct factor", () => {
  // 0% fee should give factor of 1
  assert.strictEqual(weeklyFeeFactorFromAnnual(0), 1);

  // 1% annual fee
  const factor1 = weeklyFeeFactorFromAnnual(1);
  assertClose(factor1, 0.9998, 0.0001);

  // Verify compounding: 52 weeks of fees should equal annual fee
  const yearlyEffect = Math.pow(factor1, 52);
  assertClose(yearlyEffect, 0.99, 0.001);
});

test("weeklyFeeFactorFromAnnual handles edge cases", () => {
  assert.strictEqual(weeklyFeeFactorFromAnnual(-1), 1);
  assert.strictEqual(weeklyFeeFactorFromAnnual(100), 0);
});

// ─────────────────────────────────────────────────────────────────────────────
// Parameter Validation Tests
// ─────────────────────────────────────────────────────────────────────────────

console.log("\nParameter Validation:");

test("clampParams applies defaults for missing values", () => {
  const result = clampParams({});
  assert.strictEqual(result.weeklyAmount, DEFAULTS.weeklyAmount);
  assert.strictEqual(result.years, DEFAULTS.years);
  assert.strictEqual(result.annualReturnPct, DEFAULTS.annualReturnPct);
  assert.strictEqual(result.annualFeePct, DEFAULTS.annualFeePct);
});

test("clampParams enforces limits", () => {
  const result = clampParams({
    weeklyAmount: -100,
    years: 100,
    annualReturnPct: 500,
    annualFeePct: 10
  });

  assert.strictEqual(result.weeklyAmount, LIMITS.weeklyAmount.min);
  assert.strictEqual(result.years, LIMITS.years.max);
  assert.strictEqual(result.annualReturnPct, LIMITS.annualReturnPct.max);
  assert.strictEqual(result.annualFeePct, LIMITS.annualFeePct.max);
});

// Crash input validation

test("clampParams falls back independently for invalid crash sizes and years", () => {
  for (const invalid of [NaN, Infinity, -Infinity, "invalid", {}]) {
    const size = clampParams({ shockPct: invalid, shockYear: 2 });
    assert.strictEqual(size.shockPct, -30);
    assert.strictEqual(size.shockYear, 2);

    const year = clampParams({ shockPct: -40, shockYear: invalid });
    assert.strictEqual(year.shockPct, -40);
    assert.strictEqual(year.shockYear, 3);
  }
});

test("clampParams accepts numeric crash strings", () => {
  const params = clampParams({ shockPct: "-42.5", shockYear: "1.5" });
  assert.strictEqual(params.shockPct, -42.5);
  assert.strictEqual(params.shockYear, 1.5);
});

test("clampParams ignores inherited crash settings and an own constructor key", () => {
  const inherited = Object.create({ shockPct: -90, shockYear: 1 });
  inherited.constructor = { shockPct: -50, shockYear: 2 };
  assert.deepStrictEqual(clampParams(inherited), clampParams({}));
});

test("clampParams handles shock parameters", () => {
  const withShock = clampParams({ shockPct: -30, shockYear: 5, years: 10 });
  assert.strictEqual(withShock.shockPct, -30);
  assert.strictEqual(withShock.shockYear, 5);

  const noShock = clampParams({ shockPct: null, shockYear: null });
  assert.strictEqual(noShock.shockPct, null);
  assert.strictEqual(noShock.shockYear, null);
});

test("clampParams clamps shockYear to years", () => {
  const result = clampParams({ shockPct: -30, shockYear: 15, years: 10 });
  assert.strictEqual(result.shockYear, 10);
});

test("clampParams enforces shock percentage limits", () => {
  const tooLow = clampParams({ shockPct: -99, shockYear: 3 });
  assert.strictEqual(tooLow.shockPct, LIMITS.shockPct.min);

  const positive = clampParams({ shockPct: 10, shockYear: 3 });
  assert.strictEqual(positive.shockPct, LIMITS.shockPct.max);
});

// ─────────────────────────────────────────────────────────────────────────────
// DCA Simulation Tests
// ─────────────────────────────────────────────────────────────────────────────

console.log("\nDCA Simulation:");

test("simulateDCA calculates basic DCA correctly", () => {
  const result = simulateDCA({
    weeklyAmount: 100,
    years: 1,
    annualReturnPct: 0,
    annualFeePct: 0,
    shockPct: null,
    shockYear: null
  });

  assert.strictEqual(result.contributed, 100 * 52);
  assert.strictEqual(result.finalValue, 100 * 52);
  assert.strictEqual(result.gains, 0);
  assert.strictEqual(result.series.length, 52);
});

test("simulateDCA applies compound growth", () => {
  const result = simulateDCA({
    weeklyAmount: 100,
    years: 10,
    annualReturnPct: 7,
    annualFeePct: 0,
    shockPct: null,
    shockYear: null
  });

  // With 7% growth, final should be more than contributed
  assert(result.finalValue > result.contributed);
  assert(result.gains > 0);

  // Rough check: 10 years of $100/week with 7% should be ~$70k-80k
  assert(result.finalValue > 60000);
  assert(result.finalValue < 90000);
});

test("simulateDCA applies fees correctly", () => {
  const noFee = simulateDCA({
    weeklyAmount: 100,
    years: 10,
    annualReturnPct: 7,
    annualFeePct: 0,
    shockPct: null,
    shockYear: null
  });

  const withFee = simulateDCA({
    weeklyAmount: 100,
    years: 10,
    annualReturnPct: 7,
    annualFeePct: 1,
    shockPct: null,
    shockYear: null
  });

  // Fee should reduce final value
  assert(withFee.finalValue < noFee.finalValue);
});

// Crash size, contributions and fees

test("simulateDCA records a zero-size shock without changing any balance", () => {
  const plan = { years: 2, annualReturnPct: 7 };
  const result = simulateDCA({ ...plan, shockPct: 0, shockYear: 1 });
  assert.strictEqual(result.shockPeriod, 52);
  assert.deepStrictEqual(result.series, simulateDCA(plan).series);
  assert.strictEqual(result.maxDrawdownPct, 0);
  assert.strictEqual(result.recoveryWeeks, 0);
});

test("simulateDCA applies the largest allowed crash and stays below the peak through year end", () => {
  const result = simulateDCA({
    weeklyAmount: 100, years: 3, annualReturnPct: 0, frequency: "monthly",
    shockPct: LIMITS.shockPct.min, shockYear: 2
  });
  assertClose(result.series[23], 120);
  assertClose(result.finalValue, 1320);
  assertClose(result.maxDrawdownPct, -95);
  assert.strictEqual(result.recoveryWeeks, null);
});

test("simulateDCA keeps a zero contribution at zero through a crash", () => {
  const result = simulateDCA({ ...PRESETS.base, weeklyAmount: 0 });
  assert.strictEqual(result.shockPeriod, 156);
  assert.deepStrictEqual(result.series, Array(520).fill(0));
  assert.strictEqual(result.contributed, 0);
  assert.strictEqual(result.gains, 0);
  assert.strictEqual(result.maxDrawdownPct, 0);
  assert.strictEqual(result.recoveryWeeks, 0);
});

test("simulateDCA charges the maximum fee through the crash and subsequent contributions", () => {
  const plan = { years: 2, weeklyAmount: 100, annualReturnPct: 0, annualFeePct: LIMITS.annualFeePct.max };
  const baseline = simulateDCA(plan);
  const result = simulateDCA({ ...plan, shockPct: -50, shockYear: 1 });
  // The missing half of the first year's balance incurs one more year of fees.
  const lost = baseline.series[51] / 2;
  assertClose(result.series[51], lost);
  assertClose(baseline.finalValue - result.finalValue, lost * 0.95);
});

// Crash timing and recovery

test("simulateDCA applies no crash to an empty horizon even with a shock scheduled", () => {
  const result = simulateDCA({ ...PRESETS.base, years: LIMITS.years.min });
  assert.deepStrictEqual(result.series, []);
  assert.strictEqual(result.contributed, 0);
  assert.strictEqual(result.finalValue, 0);
  assert.strictEqual(result.maxDrawdownPct, 0);
  assert.strictEqual(result.recoveryWeeks, null);
});

test("simulateDCA handles shock events", () => {
  const noShock = simulateDCA({
    weeklyAmount: 100,
    years: 10,
    annualReturnPct: 7,
    annualFeePct: 0,
    shockPct: null,
    shockYear: null
  });

  const withShock = simulateDCA({
    weeklyAmount: 100,
    years: 10,
    annualReturnPct: 7,
    annualFeePct: 0,
    shockPct: -30,
    shockYear: 3
  });

  // Shock should reduce final value
  assert(withShock.finalValue < noShock.finalValue);

  // Max drawdown should be at least 30%
  assert(withShock.maxDrawdownPct <= -25);
});

test("simulateDCA schedules fractional-year shocks in the selected frequency", () => {
  const params = {
    weeklyAmount: 100,
    years: 3,
    annualReturnPct: 0,
    annualFeePct: 0,
    shockPct: -50,
    shockYear: 1.5
  };
  const weekly = simulateDCA({ ...params, frequency: "weekly" });
  const monthly = simulateDCA({ ...params, frequency: "monthly" });

  assert.deepStrictEqual(weekly.series.slice(76, 78), [7700, 3900]);
  assert.deepStrictEqual(monthly.series.slice(16, 18), [1700, 900]);
});

test("simulateDCA measures a first-period shock and counts elapsed recovery", () => {
  const params = {
    weeklyAmount: 100,
    years: 1,
    annualReturnPct: 0,
    annualFeePct: 0,
    shockPct: -50,
    shockYear: 0
  };
  const weekly = simulateDCA({ ...params, frequency: "weekly" });
  const monthly = simulateDCA({ ...params, frequency: "monthly" });

  assert.strictEqual(weekly.series[0], 50);
  assert.strictEqual(weekly.maxDrawdownPct, -50);
  assert.strictEqual(weekly.recoveryWeeks, 1);
  assert.strictEqual(monthly.maxDrawdownPct, -50);
  assert.strictEqual(monthly.recoveryWeeks, 4);
});

test("simulateDCA applies a final-period shock even when recovery falls outside the horizon", () => {
  const result = simulateDCA({
    weeklyAmount: 100,
    years: 1,
    annualReturnPct: 0,
    annualFeePct: 0,
    shockPct: -50,
    shockYear: 1
  });

  assert.strictEqual(result.contributed, 5200);
  assert.strictEqual(result.finalValue, 2600);
  assert.strictEqual(result.maxDrawdownPct, -50);
  assert.strictEqual(result.recoveryWeeks, null);
});

test("simulateDCA calculates recovery time", () => {
  const result = simulateDCA({
    weeklyAmount: 100,
    years: 10,
    annualReturnPct: 10,
    annualFeePct: 0,
    shockPct: -20,
    shockYear: 2
  });

  // With good returns, should eventually recover
  assert(result.recoveryWeeks !== null);
  assert(result.recoveryWeeks > 0);
});

// Horizon and return limits

test("simulateDCA handles 0 years", () => {
  const result = simulateDCA({
    weeklyAmount: 100,
    years: 0,
    annualReturnPct: 7,
    annualFeePct: 0,
    shockPct: null,
    shockYear: null
  });

  assert.strictEqual(result.contributed, 0);
  assert.strictEqual(result.finalValue, 0);
  assert.strictEqual(result.series.length, 0);
});

test("simulateDCA handles negative returns", () => {
  const result = simulateDCA({
    weeklyAmount: 100,
    years: 5,
    annualReturnPct: -10,
    annualFeePct: 0,
    shockPct: null,
    shockYear: null
  });

  // With negative returns, final should be less than contributed
  assert(result.finalValue < result.contributed);
  assert(result.gains < 0);
  // Note: maxDrawdownPct can be 0 with DCA and negative returns
  // because weekly contributions may keep pushing to new peaks
  // even as the portfolio loses value. The drawdown calculation
  // is from peak, which keeps updating with new contributions.
  assert(result.maxDrawdownPct <= 0);
});

// ─────────────────────────────────────────────────────────────────────────────
// Command Parsing Tests
// ─────────────────────────────────────────────────────────────────────────────

console.log("\nCommand Parsing:");

test("parseDcaCommand parses basic command", () => {
  const result = parseDcaCommand("/dca 150 20 10");
  assert.strictEqual(result.weeklyAmount, 150);
  assert.strictEqual(result.years, 20);
  assert.strictEqual(result.annualReturnPct, 10);
});

test("parseDcaCommand parses fee parameter", () => {
  const result = parseDcaCommand("/dca 100 10 7 fee 0.5");
  assert.strictEqual(result.annualFeePct, 0.5);
});

test("parseDcaCommand parses shock parameters", () => {
  const result = parseDcaCommand("/dca 100 10 7 shock -25 at 4");
  assert.strictEqual(result.shockPct, -25);
  assert.strictEqual(result.shockYear, 4);
});

test("parseDcaCommand parses complex command", () => {
  const result = parseDcaCommand("/dca 200 15 8 fee 0.2 shock -40 at 5");
  assert.strictEqual(result.weeklyAmount, 200);
  assert.strictEqual(result.years, 15);
  assert.strictEqual(result.annualReturnPct, 8);
  assert.strictEqual(result.annualFeePct, 0.2);
  assert.strictEqual(result.shockPct, -40);
  assert.strictEqual(result.shockYear, 5);
});

test("shared DCA commands round-trip weekly and monthly simulations", () => {
  for (const frequency of ["weekly", "monthly"]) {
    const original = clampParams({
      weeklyAmount: 100, years: 10, annualReturnPct: 8,
      annualFeePct: 0.2, shockPct: -30, shockYear: 3, frequency
    });
    const command = parsingModule.buildDcaCommand(original);
    const replayed = parseDcaCommand(command);

    assert.strictEqual(replayed.weeklyAmount, original.weeklyAmount);
    assert.strictEqual(replayed.years, original.years);
    assert.strictEqual(replayed.annualReturnPct, original.annualReturnPct);
    assert.strictEqual(replayed.annualFeePct, original.annualFeePct);
    assert.strictEqual(replayed.shockPct, original.shockPct);
    assert.strictEqual(replayed.shockYear, original.shockYear);
    assert.strictEqual(replayed.frequency, original.frequency);
  }

  assert.strictEqual(parseDcaCommand("/dca 100 10 8").frequency, "weekly");
});

test("Share card builds for weekly, monthly and no-crash plans, with a command that reproduces the plan", () => {
  for (const extra of [{}, { frequency: "monthly", currency: "chf", annualFeePct: 0.2 }, { shockPct: null, shockYear: null }]) {
    const params = clampParams({ weeklyAmount: 100, years: 10, annualReturnPct: 7, shockPct: -30, shockYear: 3, ...extra });
    const { msg, twitterUrl } = buildShareCard(params);
    const command = msg.match(/<code>(\/dca [^<]+)<\/code>/);
    assert(command, "the message shows the command");
    assert.strictEqual(simulateDCA(parseDcaCommand(command[1])).finalValue, simulateDCA(params).finalValue);
    assert(twitterUrl.startsWith("https://twitter.com/intent/tweet?text="));
  }
});

test("parseDcaCommand uses defaults for missing params", () => {
  const result = parseDcaCommand("/dca");
  assert.strictEqual(result.weeklyAmount, DEFAULTS.weeklyAmount);
  assert.strictEqual(result.years, DEFAULTS.years);
  assert.strictEqual(result.annualReturnPct, DEFAULTS.annualReturnPct);
});

test("parseDcaCommand handles invalid input gracefully", () => {
  const result = parseDcaCommand("/dca abc xyz");
  assert.strictEqual(result.weeklyAmount, DEFAULTS.weeklyAmount);
  assert.strictEqual(result.years, DEFAULTS.years);
});

test("parseCompareCommand parses ETF compare", () => {
  const result = parseCompareCommand("/compare voo qqq");
  assert.strictEqual(result.kind, "etf");
  assert.strictEqual(result.etf1, "voo");
  assert.strictEqual(result.etf2, "qqq");
});

test("parseCompareCommand parses scenario compare", () => {
  const result = parseCompareCommand("/compare 100 10 8 vs 100 10 12");
  assert.strictEqual(result.kind, "scenario");
  assert.strictEqual(result.left.weeklyAmount, 100);
  assert.strictEqual(result.left.years, 10);
  assert.strictEqual(result.left.annualReturnPct, 8);
  assert.strictEqual(result.right.annualReturnPct, 12);
});

test("parseCompareCommand treats vs in any case as a scenario compare", () => {
  const expected = parseCompareCommand("/compare 100 10 8 vs 100 10 12");
  for (const separator of ["VS", "Vs", "vS"]) {
    const result = parseCompareCommand(`/compare 100 10 8 ${separator} 100 10 12`);
    assert.deepStrictEqual(result, expected, separator);
  }
  assert.strictEqual(expected.kind, "scenario");
});

test("parseCompareCommand still parses ETF compare without vs", () => {
  assert.deepStrictEqual(parseCompareCommand("/compare VOO qqq"), { kind: "etf", etf1: "voo", etf2: "qqq" });
  assert.strictEqual(parseCompareCommand("/compare 100 10 VS").kind, "invalid");
});

test("sendCompare reports the selected amount and cadence, preserving zero contributions", () => {
  const userId = 987654321;
  const messages = [];
  const ctx = { reply: (message) => { messages.push(message); return message; } };

  userState.set(userId, { weeklyAmount: 0, years: 10, frequency: "weekly", currency: "usd" });
  sendCompare(ctx, userId, "voo", "qqq");
  assert(messages[0].includes("$0/week for 10 years"));

  messages.length = 0;
  userState.set(userId, { weeklyAmount: 100, years: 10, frequency: "monthly", currency: "chf" });
  sendCompare(ctx, userId, "voo", "qqq");
  assert(messages[0].includes("CHF 100/month for 10 years"));

  userState.delete(userId);
});

test("sendCompare reports a tie when both ETFs end at the same value", () => {
  const userId = 987654322;
  const messages = [];
  const ctx = { reply: (message) => { messages.push(message); return message; } };

  userState.set(userId, { weeklyAmount: 100, years: 10, frequency: "weekly", currency: "usd" });
  sendCompare(ctx, userId, "voo", "voo");
  assert(messages[0].includes("🤝 <b>Tie</b>"), messages[0]);
  assert(!messages[0].includes("wins by"), messages[0]);

  messages.length = 0;
  sendCompare(ctx, userId, "voo", "bnd");
  assert(messages[0].includes("🏆 <b>VOO</b> wins by"), messages[0]);

  userState.delete(userId);
});

test("sendScenarioCompare reports a tie for two equal scenarios and a winner otherwise", () => {
  const userId = 987654323;
  const captions = [];
  const ctx = { replyWithPhoto: (chart, options) => { captions.push(options.caption); return options; } };
  userState.set(userId, { currency: "usd" });

  const same = parseCompareCommand("/compare 100 1 0 vs 100 1 0");
  // The caption is handed to replyWithPhoto before the function's first await, so it is there synchronously.
  sendScenarioCompare(ctx, userId, same.left, same.right);
  assert(captions[0].includes("🤝 <b>Tie</b>"), captions[0]);
  assert(!captions[0].includes("ahead by"), captions[0]);

  const different = parseCompareCommand("/compare 100 1 0 vs 200 1 0");
  sendScenarioCompare(ctx, userId, different.left, different.right);
  assert(captions[1].includes("🏆 <b>Scenario B</b> ahead by"), captions[1]);

  userState.delete(userId);
});

test("sendScenarioCompare shows cents when the results differ by less than one unit", () => {
  const userId = 987654324;
  const captions = [];
  const ctx = { replyWithPhoto: (chart, options) => { captions.push(options.caption); return options; } };
  userState.set(userId, { currency: "usd" });

  // 100/week for a year at 0% vs 0.01%: about 26 cents apart, which whole units showed as "$0".
  const close = parseCompareCommand("/compare 100 1 0 vs 100 1 0.01");
  sendScenarioCompare(ctx, userId, close.left, close.right);
  assert(captions[0].includes("🏆 <b>Scenario B</b> ahead by $0.26"), captions[0]);

  // A gap of one unit or more keeps whole units.
  const apart = parseCompareCommand("/compare 100 1 0 vs 100 1 1");
  sendScenarioCompare(ctx, userId, apart.left, apart.right);
  assert(captions[1].includes("🏆 <b>Scenario B</b> ahead by $26"), captions[1]);

  userState.delete(userId);
});

test("parseCompareCommand rejects invalid syntax", () => {
  const result = parseCompareCommand("/compare 100 10 vs");
  assert.strictEqual(result.kind, "invalid");
});


test("parseMixShortAllocations parses valid ETF mix and preserves names for rendering", () => {
  const allocations = parseMixShortAllocations("60voo-40bnd");
  assert.strictEqual(allocations.length, 2);
  assert.strictEqual(allocations[0].pct, 60);
  assert.strictEqual(allocations[0].name, "voo");
  assert.strictEqual(allocations[0].etf.name, "VOO");
  assert.strictEqual(allocations[1].pct, 40);
  assert.strictEqual(allocations[1].name, "bnd");
  assert.strictEqual(allocations[1].etf.name, "BND");

  const mixName = allocations.map(a => `${a.pct}% ${a.etf.name}`).join(" + ");
  assert.strictEqual(mixName, "60% VOO + 40% BND");
});

test("parseMixShortAllocations filters invalid entries", () => {
  const allocations = parseMixShortAllocations("60voo-bad-40zzz-20bnd");
  assert.strictEqual(allocations.length, 2);
  assert.strictEqual(allocations[0].name, "voo");
  assert.strictEqual(allocations[1].name, "bnd");
});

test("parseMixShortAllocations supports existing three-leg callback payloads", () => {
  const allocations = parseMixShortAllocations("50voo-30qqq-20bnd");
  assert.strictEqual(allocations.length, 3);
  assert.deepStrictEqual(allocations.map((a) => a.pct), [50, 30, 20]);
  assert.deepStrictEqual(allocations.map((a) => a.name), ["voo", "qqq", "bnd"]);
});

test("buildMixSimulationState preserves callback mixShort and blends weighted metrics", () => {
  const allocations = parseMixShortAllocations("70vti-30vxus");
  const mixState = buildMixSimulationState(allocations, clampParams({ weeklyAmount: 200, years: 8 }));

  assert.strictEqual(mixState.mixShort, "70vti-30vxus");
  assert.strictEqual(mixState.mixName, "70% VTI + 30% VXUS");
  assert.strictEqual(mixState.blendedReturn, 8.5);
  assert.strictEqual(mixState.blendedFee, 0.05);
  assert.strictEqual(mixState.blendedShock, -36);
  assert(mixState.sim.finalValue > 0);
});

test("same allocations produce identical blended metrics across /mix, mix:amt, and mix:yrs paths", () => {
  const allocationsFromMix = [
    { pct: 60, name: "voo", etf: { annualReturnPct: 10.5, annualFeePct: 0.03, typicalShock: -35, name: "VOO" } },
    { pct: 40, name: "bnd", etf: { annualReturnPct: 4, annualFeePct: 0.03, typicalShock: -10, name: "BND" } }
  ];
  const mixShort = "60voo-40bnd";
  const allocationsFromCallbacks = parseMixShortAllocations(mixShort);
  const baseState = clampParams({ weeklyAmount: 150, years: 12, currency: "usd" });

  const fromMixCommand = buildMixSimulationState(allocationsFromMix, baseState);
  const fromMixAmt = buildMixSimulationState(allocationsFromCallbacks, baseState);
  const fromMixYrs = buildMixSimulationState(parseMixShortAllocations(mixShort), baseState);

  assert.strictEqual(fromMixCommand.blendedReturn, fromMixAmt.blendedReturn);
  assert.strictEqual(fromMixCommand.blendedReturn, fromMixYrs.blendedReturn);
  assert.strictEqual(fromMixCommand.blendedFee, fromMixAmt.blendedFee);
  assert.strictEqual(fromMixCommand.blendedFee, fromMixYrs.blendedFee);
  assert.strictEqual(fromMixCommand.blendedShock, fromMixAmt.blendedShock);
  assert.strictEqual(fromMixCommand.blendedShock, fromMixYrs.blendedShock);
});

test("parseMixShortAllocations parity with previous inline mix:yrs parsing", () => {
  function parseMixShortInlineLegacy(mixShort) {
    const knownEtfs = new Set(["voo", "qqq", "vti", "vxus", "bnd", "btc"]);
    const parts = mixShort.split("-");
    const allocations = [];
    for (const part of parts) {
      const match = part.match(/^(\d+)(\w+)$/);
      if (match && knownEtfs.has(match[2])) {
        allocations.push({ pct: Number(match[1]), name: match[2] });
      }
    }
    return allocations;
  }

  const mixShort = "70vti-20vxus-10bnd";
  const sharedParser = parseMixShortAllocations(mixShort);
  const legacyInline = parseMixShortInlineLegacy(mixShort);

  assert.strictEqual(sharedParser.length, legacyInline.length);
  for (let i = 0; i < sharedParser.length; i++) {
    assert.strictEqual(sharedParser[i].pct, legacyInline[i].pct);
    assert.strictEqual(sharedParser[i].name, legacyInline[i].name);
  }
});


// ─────────────────────────────────────────────────────────────────────────────
// HTML Rendering Safety Tests
// ─────────────────────────────────────────────────────────────────────────────

console.log("\nHTML Rendering Safety:");

test("buildCaption escapes dynamic currency-formatted values in HTML captions", () => {
  const originalName = Number.prototype.toLocaleString;
  Number.prototype.toLocaleString = function patchedLocaleString() {
    return "<1 & 2>";
  };

  try {
    const sim = simulateDCA(clampParams({ weeklyAmount: 100, years: 1, annualReturnPct: 7 }));
    const caption = formattingModule.buildCaption(sim, { escHtml, formatMoney });

    assert(caption.includes("&lt;1 &amp; 2&gt;"));
    assert(!caption.includes("Weekly: $<1 & 2>"));
  } finally {
    Number.prototype.toLocaleString = originalName;
  }
});

test("buildCaption marks monthly recovery as approximate without changing weekly or unreached captions", () => {
  const params = { weeklyAmount: 100, years: 1, annualReturnPct: 0, annualFeePct: 0, shockPct: -50, shockYear: 0 };
  const weekly = simulateDCA({ ...params, frequency: "weekly" });
  const monthly = simulateDCA({ ...params, frequency: "monthly" });
  const unreached = simulateDCA({ ...params, years: 1, shockYear: 1, frequency: "monthly" });

  assert.strictEqual(weekly.recoveryWeeks, 1);
  assert.strictEqual(monthly.recoveryWeeks, 4);
  assert(formattingModule.buildCaption(weekly, { escHtml, formatMoney }).includes("Recovery: 1 weeks"));
  assert(formattingModule.buildCaption(monthly, { escHtml, formatMoney }).includes("Recovery: about 4 weeks"));
  assert(formattingModule.buildCaption(unreached, { escHtml, formatMoney }).includes("Recovery: not reached"));
});

test("formatMixMessage escapes dynamic mix labels and money values", () => {
  const mixState = {
    mixName: "60% <VOO> & 40% BND",
    blendedReturn: 7,
    blendedFee: 0.03,
    blendedShock: -25,
    roi: "12.3",
    sim: {
      contributed: 1000,
      finalValue: 1200,
      gains: 200,
      maxDrawdownPct: -5
    }
  };
  const unsafeMoney = () => "$<100 & 200>";
  const msg = formattingModule.formatMixMessage(mixState, { years: 5, weeklyAmount: 100, currency: "usd" }, {
    escHtml,
    formatMoney: unsafeMoney
  });

  assert(msg.includes("60% &lt;VOO&gt; &amp; 40% BND"));
  assert(msg.includes("$&lt;100 &amp; 200&gt;"));
  assert(!msg.includes("$<100 & 200>"));
});

test("formatMixMessage shows a zero contribution instead of the default", () => {
  const mixState = {
    mixName: "60% VOO + 40% BND",
    blendedReturn: 7,
    blendedFee: 0.03,
    blendedShock: -25,
    roi: "0.0",
    sim: { contributed: 0, finalValue: 0, gains: 0, maxDrawdownPct: 0 }
  };
  const msg = formattingModule.formatMixMessage(mixState, { years: 10, weeklyAmount: 0, currency: "usd" }, { escHtml, formatMoney });

  assert(msg.includes("Simulation (10 years, $0/wk):"), msg);
});

test("adjustMixAmount keeps zero as a real amount and still clamps at zero", () => {
  assert.strictEqual(adjustMixAmount(0, 50), 50);
  assert.strictEqual(adjustMixAmount(0, -50), 0);
  assert.strictEqual(adjustMixAmount(100, 50), 150);
  assert.strictEqual(adjustMixAmount(undefined, 50), 150);
});

// ─────────────────────────────────────────────────────────────────────────────
// Keyboard UX Tests
// ─────────────────────────────────────────────────────────────────────────────

console.log("\nKeyboard UX:");

test("welcome menu exposes the same core entry points", () => {
  const { msg, kb } = buildWelcomeMenu("Ava");
  const rows = inlineRows(kb);
  const actions = buttonActions(rows);

  assert(msg.includes("Ava"));
  assert(actions.includes("etf:voo"));
  assert(actions.includes("mix:60voo-40bnd"));
  assert(actions.includes("goal:1000000"));
  assert(actions.includes("showetf"));
  assert(actions.includes("showhelp"));
  assert(rows.every((row) => row.length <= 2));
});

test("welcome menu offers DCA Coach in private chats only", () => {
  const replies = [];
  const ctx = (type) => ({
    from: { first_name: "Ava" },
    chat: { type },
    // replyWithWelcomeMenu replies before any await, and this runner doesn't await tests.
    reply: (msg, options) => replies.push({ msg, actions: options.reply_markup.inline_keyboard.flat().map((b) => b.callback_data) })
  });

  replyWithWelcomeMenu(ctx("private"));
  replyWithWelcomeMenu(ctx("group"));
  replyWithWelcomeMenu(ctx("supergroup"));
  const [privateChat, group, supergroup] = replies;

  // coach:new is the action that starts the same guided flow as /coach, at the target.
  assert(privateChat.actions.includes("coach:new"), privateChat.actions.join(", "));
  assert(privateChat.msg.includes("DCA Coach"));
  for (const other of [group, supergroup]) {
    assert(!other.actions.includes("coach:new"), other.actions.join(", "));
    assert(!other.msg.includes("DCA Coach"));
  }
  for (const reply of replies) {
    for (const action of ["etf:voo", "mix:60voo-40bnd", "goal:1000000", "showetf", "showhelp"]) {
      assert(reply.actions.includes(action), `missing ${action}`);
    }
  }
  const { kb } = buildWelcomeMenu("Ava", { privateChat: true });
  assert(inlineRows(kb).every((row) => row.length <= 2));
});

test("simulation keyboard uses mobile-friendly rows without changing actions", () => {
  const kb = keyboardFor({
    weeklyAmount: 100,
    years: 10,
    annualReturnPct: 7,
    annualFeePct: 0,
    shockPct: -30,
    shockYear: 3
  }, { cta: { label: "Next", action: "journey:goal:1000000" }, hasSaved: true });
  const rows = inlineRows(kb);
  const actions = buttonActions(rows);

  assert(rows.every((row) => row.length <= 2));
  for (const action of [
    "amt:-50", "amt:+50", "years:-1", "years:+1", "ret:-2", "ret:+2",
    "shock:toggle", "shockpct:-10", "etf:voo", "etf:qqq", "etf:vti", "etf:btc",
    "preset:base", "preset:bull", "preset:pain", "share", "save", "runsaved",
    "showetf", "showhelp", "close", "journey:goal:1000000"
  ]) {
    assert(actions.includes(action), `missing ${action}`);
  }
});

test("simulation keyboard labels contribution buttons with the selected currency and interval", () => {
  const usdWeekly = keyboardFor({
    weeklyAmount: 100, years: 10, annualReturnPct: 7, annualFeePct: 0,
    shockPct: null, shockYear: null, currency: "usd", frequency: "weekly"
  });
  const chfMonthly = keyboardFor({
    weeklyAmount: 100, years: 10, annualReturnPct: 7, annualFeePct: 0,
    shockPct: null, shockYear: null, currency: "chf", frequency: "monthly"
  });
  const usdActions = buttonActions(inlineRows(usdWeekly));
  const chfActions = buttonActions(inlineRows(chfMonthly));
  const usdLabels = inlineRows(usdWeekly).flat().map((button) => button.text);
  const chfLabels = inlineRows(chfMonthly).flat().map((button) => button.text);

  assert(usdLabels.includes("$-50/wk"));
  assert(usdLabels.includes("$+50/wk"));
  assert(chfLabels.includes("CHF -50/mo"));
  assert(chfLabels.includes("CHF +50/mo"));
  assert(usdActions.includes("amt:-50"));
  assert(usdActions.includes("amt:+50"));
  assert(chfActions.includes("amt:-50"));
  assert(chfActions.includes("amt:+50"));
});

test("Portfolio Mix labels the contribution per month in monthly mode, also after an edit", () => {
  const userId = 987654330;
  const sent = [];
  const record = (text, options) => {
    const labels = options.reply_markup.inline_keyboard.flat().map((button) => button.text);
    sent.push({ text, labels });
  };
  // renderMixSummary sends before its first await, and this runner doesn't await tests, so
  // the replies are recorded synchronously.
  const ctx = { reply: (text, options) => record(text, options), editMessageText: (text, options) => record(text, options) };
  const allocations = normalizeMixAllocations(parseMixShortAllocations("60voo-40bnd"));

  for (const [frequency, interval] of [["monthly", "mo"], ["weekly", "wk"]]) {
    sent.length = 0;
    userState.set(userId, clampParams({ weeklyAmount: 100, years: 1, annualReturnPct: 0, frequency }));
    renderMixSummary(ctx, userId, allocations);
    // What the mix:amt and mix:yrs buttons do: change the state, then edit the card.
    userState.set(userId, { ...userState.get(userId), weeklyAmount: 150 });
    renderMixSummary(ctx, userId, allocations, { edit: true, keyboardOptions: { amountButtonsWithDollar: false } });

    assert(sent[0].text.includes(`1 years, $100/${interval}):`), sent[0].text);
    assert(sent[0].labels.includes(`$-50/${interval}`) && sent[0].labels.includes(`$+50/${interval}`), sent[0].labels.join(", "));
    assert(sent[1].text.includes(`1 years, $150/${interval}):`), sent[1].text);
    assert(sent[1].labels.includes(`-50/${interval}`) && sent[1].labels.includes(`+50/${interval}`), sent[1].labels.join(", "));
  }

  // Only the labels follow the cadence: a monthly mix still contributes once a month.
  const monthly = buildMixSimulationState(allocations, clampParams({ weeklyAmount: 100, years: 1, annualReturnPct: 0, frequency: "monthly" }));
  assert.strictEqual(monthly.sim.contributed, 1200);
  userState.delete(userId);
});

test("Full simulation on an older mix card charts that card's mix, not the latest one", () => {
  const userId = 987654331;
  const ctx = { reply: () => {} };
  const allocations = (mixShort) => normalizeMixAllocations(parseMixShortAllocations(mixShort));

  userState.set(userId, clampParams({ weeklyAmount: 100, years: 10, annualReturnPct: 7, frequency: "weekly" }));
  renderMixSummary(ctx, userId, allocations("60voo-40bnd"));
  const first = { ...userState.get(userId) };
  renderMixSummary(ctx, userId, allocations("80voo-20bnd"));
  const second = { ...userState.get(userId) };
  assert.notStrictEqual(first.annualReturnPct, second.annualReturnPct);

  // The latest state holds the 80/20 blend; each card's button still charts its own mix.
  const fromFirstCard = mixRunParams("60voo-40bnd", userState.get(userId));
  const fromSecondCard = mixRunParams("80voo-20bnd", userState.get(userId));
  for (const key of ["annualReturnPct", "annualFeePct", "shockPct", "_mixName"]) {
    assert.deepStrictEqual(fromFirstCard[key], first[key], `first card ${key}`);
    assert.deepStrictEqual(fromSecondCard[key], second[key], `second card ${key}`);
  }
  assert.strictEqual(fromFirstCard.weeklyAmount, 100);
  assert.strictEqual(mixRunParams("not-a-mix", userState.get(userId)), null);
  userState.delete(userId);
});

test("mix controls keyboard splits adjustment controls into mobile-friendly rows", () => {
  const kb = buildMixControlsKeyboard("60voo-40bnd");
  const rows = inlineRows(kb);
  const actions = buttonActions(rows);

  assert(rows.every((row) => row.length <= 2));
  for (const action of [
    "mix:amt:-50:60voo-40bnd", "mix:amt:+50:60voo-40bnd",
    "mix:yrs:-1:60voo-40bnd", "mix:yrs:+1:60voo-40bnd",
    "mix:run:60voo-40bnd", "mix:60voo-40bnd", "mix:80voo-20bnd",
    "mix:70vti-30vxus", "mix:50voo-50qqq", "home"
  ]) {
    assert(actions.includes(action), `missing ${action}`);
  }
});

// ─────────────────────────────────────────────────────────────────────────────
// Preset Tests
// ─────────────────────────────────────────────────────────────────────────────

console.log("\nPresets:");

test("help quick ETF text reflects BTC preset return and not legacy 50%", () => {
  assert(HELP_QUICK_ETF_TEXT.includes(`/btc - Bitcoin (${ETF_PRESETS.btc.annualReturnPct}% avg`));
  assert(!HELP_QUICK_ETF_TEXT.includes("50% avg"));
});

test("help ETF returns summary reflects BTC preset return and not legacy 50%", () => {
  assert(HELP_ETF_RETURNS_TEXT.includes(`BTC ${ETF_PRESETS.btc.annualReturnPct}%`));
  assert(!HELP_ETF_RETURNS_TEXT.includes("BTC 50%"));
});

test("PRESETS.base is correctly defined", () => {
  assert.strictEqual(PRESETS.base.weeklyAmount, 100);
  assert.strictEqual(PRESETS.base.years, 10);
  assert.strictEqual(PRESETS.base.annualReturnPct, 7);
  assert.strictEqual(PRESETS.base.shockPct, -30);
  assert.strictEqual(PRESETS.base.shockYear, 3);
});

test("PRESETS.bull has no shock", () => {
  assert.strictEqual(PRESETS.bull.annualReturnPct, 12);
  assert.strictEqual(PRESETS.bull.shockPct, null);
  assert.strictEqual(PRESETS.bull.shockYear, null);
});

test("PRESETS.pain has larger shock", () => {
  assert.strictEqual(PRESETS.pain.shockPct, -50);
  assert.strictEqual(PRESETS.pain.shockYear, 2);
});

test("All presets produce valid simulations", () => {
  for (const [name, preset] of Object.entries(PRESETS)) {
    const result = simulateDCA(preset);
    assert(result.finalValue > 0, `${name} should produce positive final value`);
    assert(result.series.length > 0, `${name} should produce series data`);
  }
});


// ─────────────────────────────────────────────────────────────────────────────
// Security regression tests
// ─────────────────────────────────────────────────────────────────────────────

console.log("\nSecurity regressions:");

test("getOwn ignores prototype-chain keys", () => {
  for (const key of ["constructor", "__proto__", "toString", "hasOwnProperty", "valueOf"]) {
    assert.strictEqual(getOwn(ETF_PRESETS, key), undefined, `ETF_PRESETS.${key}`);
    assert.strictEqual(getOwn(PRESETS, key), undefined, `PRESETS.${key}`);
    assert.strictEqual(getOwn(CURRENCIES, key), undefined, `CURRENCIES.${key}`);
  }
  assert.strictEqual(getOwn(ETF_PRESETS, "voo"), ETF_PRESETS.voo);
  assert.strictEqual(getOwn(ETF_PRESETS, undefined), undefined);
});

test("formatMoney falls back to USD for prototype-chain currency codes", () => {
  assert.strictEqual(formatMoney(1000, "constructor"), "$1,000");
  assert.strictEqual(formatMoney(1000, "__proto__"), "$1,000");
});

test("parseMixShortAllocations rejects prototype-chain ETF names", () => {
  const allocs = parseMixShortAllocations("50constructor-50voo");
  assert.deepStrictEqual(allocs.map((a) => [a.name, a.pct]), [["voo", 100]]);
  assert.strictEqual(parseMixShortAllocations("50__proto__-50tostring").length, 0);
});

test("normalizeMixAllocations rescales forged/unnormalized percentages to 100", () => {
  const allocs = normalizeMixAllocations([{ pct: 99999, name: "voo" }, { pct: 1, name: "bnd" }]);
  assert.strictEqual(allocs.reduce((s, a) => s + a.pct, 0), 100);
  const mix = buildMixSimulationState(allocs, clampParams({}));
  assert(mix.blendedReturn <= ETF_PRESETS.voo.annualReturnPct, "blended return must stay within component returns");
  assert(mix.blendedShock >= -100, "blended crash must be a valid percentage");
});

test("normalizeMixAllocations sums to exactly 100 with rounding", () => {
  const allocs = normalizeMixAllocations([{ pct: 33.3, name: "voo" }, { pct: 33.3, name: "qqq" }, { pct: 33.3, name: "bnd" }]);
  assert.strictEqual(allocs.reduce((s, a) => s + a.pct, 0), 100);
});

test("normalizeMixAllocations rejects non-finite, zero and negative percentages", () => {
  assert.strictEqual(normalizeMixAllocations([{ pct: Infinity, name: "voo" }]).length, 0);
  assert.strictEqual(normalizeMixAllocations([{ pct: -50, name: "voo" }, { pct: 0, name: "bnd" }]).length, 0);
  const huge = normalizeMixAllocations([{ pct: 1e308, name: "voo" }, { pct: 1e308, name: "bnd" }]);
  assert.strictEqual(huge.length, 0, "overflowing totals are rejected instead of producing 0% allocations");
});

test("normalizeMixAllocations merges duplicates so mix callback_data stays <= 64 bytes", () => {
  const pairs = [];
  for (let i = 0; i < 300; i++) pairs.push({ pct: 1, name: Object.keys(ETF_PRESETS)[i % 6] });
  const allocs = normalizeMixAllocations(pairs);
  assert(allocs.length <= Object.keys(ETF_PRESETS).length);
  const mix = buildMixSimulationState(allocs, clampParams({}));
  const rows = buildMixControlsKeyboard(mix.mixShort).reply_markup.inline_keyboard;
  for (const row of rows) for (const b of row) {
    assert(Buffer.byteLength(b.callback_data) <= 64, `callback_data too long: ${b.callback_data}`);
  }
});

test("computeGoal always returns finite, positive contributions", () => {
  const cases = [
    [1000000, 0, 10],
    [1000, 10, -150],
    [-1000000, 20, 10],
    [-1.2345678901234567e300, 10.123456789012345, 7.123456789012345],
    [Infinity, NaN, "abc"],
    [1e300, 1e300, 1e300]
  ];
  for (const [t, y, r] of cases) {
    const g = computeGoal(t, y, r);
    assert(Number.isFinite(g.weeklyNeeded) && g.weeklyNeeded >= 0, `weekly for ${t},${y},${r}: ${g.weeklyNeeded}`);
    assert(Number.isFinite(g.monthlyNeeded) && g.monthlyNeeded >= 0);
    assert(g.years >= 1 && g.years <= LIMITS.years.max);
    assert(g.target >= 1);
  }
});

test("computeGoal reaches the target in both simulation frequencies", () => {
  for (const [target, years, annualReturn] of [
    [1000000, 20, 10],
    [25000, 2.3, 0],
    [80000, 3.1, -15]
  ]) {
    const goal = computeGoal(target, years, annualReturn);
    assert.strictEqual(goal.target, target);
    assert.strictEqual(goal.years, years);
    assert.strictEqual(goal.annualReturn, annualReturn);
    for (const [frequency, amount] of [["weekly", goal.weeklyNeeded], ["monthly", goal.monthlyNeeded]]) {
      const result = simulateDCA({
        weeklyAmount: amount,
        frequency,
        years: goal.years,
        annualReturnPct: goal.annualReturn
      });
      assertClose(result.finalValue, target, 0.00001);
    }
  }
});

test("goal presets follow the display currency without changing callback amounts", () => {
  const ctx = { reply: (text, options) => ({ text, ...options }) };
  const userId = 88003;
  for (const [currency, symbol] of [["usd", "$"], ["eur", "€"], ["chf", "CHF "]]) {
    userState.set(userId, { currency });
    const card = sendGoal(ctx, userId, 1000000, 20, 10);
    const presets = inlineRows(card).flat().filter((button) => button.callback_data.startsWith("goal:"));
    assert.deepStrictEqual(presets.map(({ text, callback_data }) => [text, callback_data]), [
      [`🎯 ${symbol}500k goal`, "goal:500000"],
      [`🎯 ${symbol}1M goal`, "goal:1000000"]
    ]);
  }
  userState.delete(userId);
});

test("the goal card simulates the displayed whole weekly contribution", () => {
  const ctx = { reply: (text, options) => ({ text, ...options }) };
  const target = 12000;
  const card = sendGoal(ctx, 88001, target, 1.2, 5);
  const callback = buttonActions(inlineRows(card)).find((action) => action.startsWith("sim:"));
  const [, amount, years, annualReturnPct] = callback.split(":").map(Number);

  assert(card.text.includes(`/dca ${amount} ${years} ${annualReturnPct}`));
  const params = { years, annualReturnPct };
  assert(simulateDCA({ ...params, weeklyAmount: amount }).finalValue >= target);
  assert(simulateDCA({ ...params, weeklyAmount: amount - 1 }).finalValue < target);
});

test("the goal card omits a simulation that would clamp the weekly contribution", () => {
  const ctx = { reply: (text, options) => ({ text, ...options }) };
  const card = sendGoal(ctx, 88002, 1e12, 1, 0);

  assert.match(card.text, /Weekly simulation supports up to/);
  assert(!buttonActions(inlineRows(card)).some((action) => action.startsWith("sim:")));
});

test("fractional scenario callbacks preserve the compared weekly contribution", () => {
  const data = simCallbackData(100.49, 1, 0);
  const match = SIM_CALLBACK_PATTERN.exec(data);
  assert(match, `pattern mismatch: ${data}`);

  const result = simulateDCA({
    weeklyAmount: Number(match[1]),
    years: Number(match[2]),
    annualReturnPct: Number(match[3]),
    frequency: "weekly"
  });
  assertClose(result.finalValue, 5225.48, 0.000001);
});

test("simCallbackData matches the sim action pattern and fits in 64 bytes", () => {
  const simPattern = SIM_CALLBACK_PATTERN;
  const cases = [
    [429.3, 20, 7.5],
    [Infinity, 0, 10],
    [NaN, 10, -150],
    [-1.6e297, 10.123456789012344, 7.123456789012345],
    [1e12, 49.99999999999, -99.9999999999]
  ];
  for (const [w, y, r] of cases) {
    const data = simCallbackData(w, y, r);
    assert(simPattern.test(data), `pattern mismatch: ${data}`);
    assert(Buffer.byteLength(data) <= 64, `too long: ${data}`);
  }
  assert.strictEqual(simCallbackData(429.3, 20, 7.5), "sim:429.3:20:7.5");
  assert.strictEqual(simCallbackData(100, 1, 0), "sim:100:1:0");
});

test("isFlooding allows normal use and blocks bursts above FLOOD_LIMIT", () => {
  const uid = -101;
  const t0 = 1_000_000;
  for (let i = 0; i < FLOOD_LIMIT.maxUpdates; i++) {
    assert.strictEqual(isFlooding(uid, t0 + i), false, `update ${i + 1} should pass`);
  }
  assert.strictEqual(isFlooding(uid, t0 + 100), true, "burst above limit should be blocked");
  assert.strictEqual(isFlooding(uid, t0 + FLOOD_LIMIT.windowMs + 1), false, "new window resets the counter");
  floodState.delete(uid);
});

test("cleanupStaleSessions expires state for users who never hit a cooldown", () => {
  const uid = -202;
  const t0 = 5_000_000;
  isFlooding(uid, t0);              // flood middleware records activity
  userState.set(uid, clampParams({}));
  assert.strictEqual(lastCall.has(uid), false, "precondition: no per-handler cooldown entry");

  cleanupStaleSessions(t0 + 1000);
  assert(userState.has(uid), "active session must be kept");

  cleanupStaleSessions(t0 + RATE_LIMIT.maxAge + 1);
  assert.strictEqual(userState.has(uid), false, "stale session must be removed");
  assert.strictEqual(floodState.has(uid), false, "flood entry must be removed");
});

test("cleanupStaleSessions removes orphaned state with no activity record", () => {
  const uid = -303;
  userState.set(uid, clampParams({}));
  cleanupStaleSessions(Date.now());
  assert.strictEqual(userState.has(uid), false);
});

test("clampParams keeps known settings inside their limits", () => {
  const payload = JSON.parse('{"__proto__":{"polluted":true},"weeklyAmount":40,"inflationPct":100,"frequency":"YEARLY","currency":"constructor","bonus":1}');
  const result = clampParams(payload);

  assert.strictEqual(result.weeklyAmount, 40);
  assert.strictEqual(result.inflationPct, LIMITS.inflationPct.max);
  assert.strictEqual(result.frequency, "weekly");
  assert.strictEqual(result.currency, "usd");
  assert.strictEqual(result.bonus, undefined);
  assert.strictEqual(Object.prototype.hasOwnProperty.call(result, "__proto__"), false);
  assert.strictEqual(Object.prototype.polluted, undefined);

  const selected = clampParams({ frequency: "Monthly", currency: "EUR", inflationPct: 0 });
  assert.strictEqual(selected.frequency, "monthly");
  assert.strictEqual(selected.currency, "eur");
  assert.strictEqual(selected.inflationPct, 0);
});

test("simulateDCA honors a zero inflation rate and clamps an excessive one", () => {
  const zero = simulateDCA({ weeklyAmount: 100, years: 1, annualReturnPct: 0, inflationPct: 0 });
  assert.strictEqual(zero.params.inflationPct, 0);
  assert.strictEqual(zero.inflationAdjusted, zero.finalValue);

  const capped = simulateDCA({ weeklyAmount: 100, years: 1, annualReturnPct: 0, inflationPct: 100 });
  assert.strictEqual(capped.params.inflationPct, LIMITS.inflationPct.max);
  const caption = formattingModule.buildCaption(zero, { escHtml, formatMoney });
  assert(caption.includes("After 0% inflation"));
});

test("resolveBotToken ignores the environment during tests and rejects a bad token", () => {
  const secret = "123456" + ":" + "abcdefghij" + "klmnopqrst";
  const fromTestMode = resolveBotToken({ BOT_TOKEN: secret }, true);
  if (fromTestMode !== "test-token") throw new Error("test mode loaded an env token");

  const trimmed = resolveBotToken({ BOT_TOKEN: "  " + secret + "\n" }, false);
  if (trimmed !== secret) throw new Error("valid token was not accepted");

  let threw = false;
  try {
    resolveBotToken({ BOT_TOKEN: "not-a-token" }, false);
  } catch (err) {
    threw = true;
    if (String(err.message).includes("not-a-token")) throw new Error("error included the supplied token");
    if (!/invalid/i.test(err.message)) throw new Error("unexpected token error");
  }
  if (!threw) throw new Error("invalid token was accepted");
});

test("redactSecrets removes a bot token from log text", () => {
  const secret = "123456" + ":" + "abcdefghij" + "klmnopqrst";
  const text = "request to https://api.telegram.org/bot" + secret + "/getMe failed " + secret;
  const logged = redactSecrets(text, []);
  if (logged.includes(secret)) throw new Error("token remained in log text");
  if (!logged.includes("[REDACTED]")) throw new Error("expected redaction marker");

  const ordinary = redactSecrets("Error: 400 Bad Request: message is not modified", []);
  assert.strictEqual(ordinary, "Error: 400 Bad Request: message is not modified");
});

test("share buttons keep each card bound to its original simulation snapshot", () => {
  shareSnapshots.clear();
  const userId = 4242;
  const firstParams = clampParams({ weeklyAmount: 100, years: 1, annualReturnPct: 0, frequency: "weekly" });
  const secondParams = clampParams({ weeklyAmount: 200, years: 1, annualReturnPct: 0, frequency: "weekly" });

  const firstId = rememberShareSnapshot(userId, firstParams, 1000);
  const firstKeyboard = keyboardFor(firstParams, { shareAction: `share:${firstId}` });
  const secondId = rememberShareSnapshot(userId, secondParams, 2000);
  const secondKeyboard = keyboardFor(secondParams, { shareAction: `share:${secondId}` });

  const findShareData = (markup) => inlineRows(markup).flat().find((button) => button.text === "Share").callback_data;
  const firstShareData = findShareData(firstKeyboard);
  const secondShareData = findShareData(secondKeyboard);
  const firstCallback = firstShareData.slice("share:".length);
  const secondCallback = secondShareData.slice("share:".length);
  assert(Buffer.byteLength(firstShareData) <= 64);
  assert(Buffer.byteLength(secondShareData) <= 64);
  const firstSnapshot = getShareSnapshot(firstCallback, userId, 2001);
  const secondSnapshot = getShareSnapshot(secondCallback, userId, 2001);

  assert.strictEqual(firstSnapshot.status, "ok");
  assert.strictEqual(secondSnapshot.status, "ok");
  assert.strictEqual(simulateDCA(firstSnapshot.params).contributed, 5200);
  assert.strictEqual(simulateDCA(secondSnapshot.params).contributed, 10400);
  assert.notStrictEqual(firstCallback, secondCallback);
  shareSnapshots.clear();
});

test("share snapshots enforce owner and expiry checks", () => {
  shareSnapshots.clear();
  const params = clampParams({ weeklyAmount: 100, years: 1, annualReturnPct: 0 });
  const id = rememberShareSnapshot(7, params, 1000);

  assert.strictEqual(getShareSnapshot(id, 8, 2000).status, "forbidden");
  assert.strictEqual(getShareSnapshot("missing-snapshot", 7, 2000).status, "expired");
  assert.strictEqual(getShareSnapshot(id, 7, 1000 + SHARE_SNAPSHOT_TTL_MS + 1).status, "expired");
  assert.strictEqual(shareSnapshots.has(id), false);
  shareSnapshots.clear();
});

test("stale share snapshots are removed during session cleanup", () => {
  shareSnapshots.clear();
  const params = clampParams({ weeklyAmount: 100, years: 1, annualReturnPct: 0 });
  const id = rememberShareSnapshot(7, params, 1000);

  cleanupStaleSessions(1000 + SHARE_SNAPSHOT_TTL_MS + 1);
  assert.strictEqual(shareSnapshots.has(id), false);
  shareSnapshots.clear();
});

test("group card buttons only work for the person who opened the card", () => {
  const chatId = -501;
  const messageId = 42;
  const owner = 9001;
  const other = 9002;
  const now = 8_000_000;

  rememberCardOwner(chatId, messageId, owner, now);
  assert.strictEqual(callbackDecision("private", chatId, messageId, other, now), "ok");
  assert.strictEqual(callbackDecision("group", chatId, messageId, owner, now), "ok");
  assert.strictEqual(callbackDecision("supergroup", chatId, messageId, other, now), "forbidden");
  assert.strictEqual(callbackDecision("group", chatId, 99, owner, now), "expired");

  rememberCardOwner(chatId, messageId, owner, now);
  assert.strictEqual(callbackDecision("group", chatId, messageId, other, now + RATE_LIMIT.maxAge - 1), "forbidden");
  cleanupStaleSessions(now + RATE_LIMIT.maxAge + 1);
  assert.strictEqual(callbackDecision("group", chatId, messageId, owner, now + RATE_LIMIT.maxAge + 1), "expired");

  rememberCardOwner(chatId, 77, owner, now);
  assert.strictEqual(callbackDecision("group", chatId, 77, owner, now + RATE_LIMIT.maxAge - 1), "ok");
  cleanupStaleSessions(now + RATE_LIMIT.maxAge + 1);
  assert.strictEqual(callbackDecision("group", chatId, 77, owner, now + RATE_LIMIT.maxAge + 1), "ok");
  cleanupStaleSessions(now + (RATE_LIMIT.maxAge * 3));
});

test("group replies record the opener only when the message has buttons", () => {
  const chatId = -777;
  const userId = 42;
  const groupCtx = {
    from: { id: userId },
    chat: { id: chatId, type: "group" },
    reply(text, extra) {
      return { message_id: extra && extra.reply_markup ? 9 : 10 };
    }
  };
  trackOwnedReplies(groupCtx);
  groupCtx.reply("result", { reply_markup: { inline_keyboard: [] } });
  groupCtx.reply("plain text");
  assert.strictEqual(callbackDecision("group", chatId, 9, userId, Date.now()), "ok");
  assert.strictEqual(callbackDecision("group", chatId, 9, 43, Date.now()), "forbidden");
  assert.strictEqual(callbackDecision("group", chatId, 10, userId, Date.now()), "expired");

  const privateCtx = {
    from: { id: 1 },
    chat: { id: 2, type: "private" },
    reply() {
      return { message_id: 3 };
    }
  };
  trackOwnedReplies(privateCtx);
  privateCtx.reply("hi", { reply_markup: { inline_keyboard: [] } });
  assert.strictEqual(callbackDecision("group", 2, 3, 1, Date.now()), "expired");
  cleanupStaleSessions(Date.now() + RATE_LIMIT.maxAge + 1);
});

test("chart urls stay on quickchart.io", () => {
  const urls = [
    quickChartUrl([10, 20, 30]),
    quickCompareChartUrl([1], [2], "https://evil.example/chart", "B <script>")
  ];
  for (const url of urls) {
    const parsed = new URL(url);
    assert.strictEqual(parsed.protocol, "https:");
    assert.strictEqual(parsed.hostname, "quickchart.io");
    assert.strictEqual(parsed.pathname, "/chart");
    assert(!url.includes("evil.example/chart?"));
  }
});

// ─────────────────────────────────────────────────────────────────────────────
// DCA Coach
// ─────────────────────────────────────────────────────────────────────────────

const coachSim = (monthly, months, returnPct, shock) => simulateDCA({
  weeklyAmount: monthly,
  years: months / 12,
  annualReturnPct: returnPct,
  frequency: "monthly",
  shockPct: shock ? shock.pct : null,
  shockYear: shock ? shock.year : null
});
const coachText = (html) => html.replace(/<[^>]+>/g, "");
const coachMsgDeps = { escHtml, formatMoney, LIMITS, CURRENCIES };
const coachPromptDeps = { escHtml, formatMoney, COACH_LIMITS, CURRENCIES };
const coachParse = (field, text) => parseCoachField(field, text, { COACH_LIMITS, CURRENCIES });

test("coach: attainable goal reaches the target in the baseline and offers no options", () => {
  const plan = planCoach({ target: 30000, monthly: 300, months: 120 });
  assert.strictEqual(plan.baseline.reached, true);
  assert.strictEqual(plan.baseline.shortfall, 0);
  assert.strictEqual(plan.lowerReturn.reached, true);
  assert.strictEqual(plan.crash.status, "ok");
  assert.strictEqual(plan.options, null);
  const msg = coachText(buildCoachMessage(plan, "usd", coachMsgDeps));
  assert(msg.includes("Baseline"));
  assert(!msg.includes("Ways to close the gap"));
});

test("coach: three scenarios use the labelled assumptions and the existing simulator", () => {
  const plan = planCoach({ target: 60000, monthly: 300, months: 120 });
  assert.strictEqual(plan.assumptions.baselineReturnPct, COACH.baselineReturnPct);
  assert.strictEqual(plan.baseline.finalValue, coachSim(300, 120, COACH.baselineReturnPct).finalValue);
  assert.strictEqual(plan.lowerReturn.finalValue, coachSim(300, 120, COACH.lowerReturnPct).finalValue);
  assert.strictEqual(
    plan.crash.finalValue,
    coachSim(300, 120, COACH.baselineReturnPct, { pct: COACH.crashPct, year: COACH.crashYear }).finalValue
  );
  assert(plan.lowerReturn.finalValue < plan.baseline.finalValue);
  assert(plan.crash.finalValue < plan.baseline.finalValue);

  const msg = coachText(buildCoachMessage(plan, "usd", coachMsgDeps));
  assert(msg.includes("illustrative assumptions, not predictions"));
  assert(msg.includes("Lower return"));
  assert(msg.includes("-30% crash at year 3"));
});

test("coach: shortfall offers the smallest extra contribution and the shortest extension", () => {
  const plan = planCoach({ target: 60000, monthly: 300, months: 120 });
  assert.strictEqual(plan.baseline.reached, false);
  assert(plan.baseline.shortfall > 0);

  const { morePerMonth, longer } = plan.options;
  assert.strictEqual(morePerMonth.status, "ok");
  assert(morePerMonth.monthly > 300);
  assert.strictEqual(morePerMonth.extra, Math.round((morePerMonth.monthly - 300) * 100) / 100);
  assert(coachSim(morePerMonth.monthly, 120, COACH.baselineReturnPct).finalValue >= 60000);
  assert(coachSim(morePerMonth.monthly - 0.01, 120, COACH.baselineReturnPct).finalValue < 60000);

  assert.strictEqual(longer.status, "ok");
  assert(longer.months > 120);
  assert.strictEqual(longer.extraMonths, longer.months - 120);
  assert(coachSim(300, longer.months, COACH.baselineReturnPct).finalValue >= 60000);
  assert(coachSim(300, longer.months - 1, COACH.baselineReturnPct).finalValue < 60000);

  const msg = coachText(buildCoachMessage(plan, "usd", coachMsgDeps));
  assert(msg.includes("Ways to close the gap"));
  assert(msg.includes("Contribute more"));
  assert(msg.includes("Take longer"));
});

test("coach: suggested top-up is the smallest cent amount that reaches the target", () => {
  const plan = planCoach({ target: 100, monthly: 8, months: 12 });
  const { morePerMonth } = plan.options;
  assert.strictEqual(morePerMonth.status, "ok");
  assert(coachSim(morePerMonth.monthly, 12, COACH.baselineReturnPct).finalValue >= 100);
  assert(coachSim(Math.round(morePerMonth.monthly * 100 - 1) / 100, 12, COACH.baselineReturnPct).finalValue < 100);
  assert(!Number.isInteger(morePerMonth.monthly));
  assert.strictEqual(morePerMonth.extra, Math.round((morePerMonth.monthly - 8) * 100) / 100);

  const msg = coachText(buildCoachMessage(plan, "usd", coachMsgDeps));
  const shown = morePerMonth.monthly.toFixed(2);
  assert(msg.includes(`$${shown}/month`), msg);
  assert(msg.includes(`(+$${morePerMonth.extra.toFixed(2)})`), msg);
});

test("coach: zero contribution cannot be extended but can still be solved by contributing", () => {
  const plan = planCoach({ target: 50000, monthly: 0, months: 120 });
  assert.strictEqual(plan.baseline.reached, false);
  assert.strictEqual(plan.baseline.finalValue, 0);
  assert.strictEqual(plan.options.longer.status, "unreachable");
  assert.strictEqual(plan.options.longer.reason, "zero");
  assert.strictEqual(plan.options.morePerMonth.status, "ok");
  assert.strictEqual(plan.options.morePerMonth.extra, plan.options.morePerMonth.monthly);
  const msg = coachText(buildCoachMessage(plan, "usd", coachMsgDeps));
  assert(msg.includes("never grows"));
  assert(!msg.includes("cannot be reached within the supported limits"));
});

test("coach: goal beyond the supported limits is reported as unreachable", () => {
  const plan = planCoach({ target: COACH_LIMITS.target.max, monthly: COACH_LIMITS.monthly.max, months: COACH_LIMITS.deadline.max * 12 });
  assert.strictEqual(plan.baseline.reached, false);
  assert.strictEqual(plan.options.morePerMonth.status, "unreachable");
  assert.strictEqual(plan.options.longer.status, "unreachable");
  const msg = coachText(buildCoachMessage(plan, "usd", coachMsgDeps));
  assert(msg.includes("cannot be reached within the supported limits"));

  // A zero contribution with a target no allowed contribution can reach: both options are out.
  const zero = planCoach({ target: COACH_LIMITS.target.max, monthly: 0, months: 12 });
  assert.strictEqual(zero.options.morePerMonth.status, "unreachable");
  assert.strictEqual(zero.options.longer.status, "unreachable");
});

test("coach: a crash after the deadline is reported as outside the timeline, not shifted", () => {
  const crashMonth = COACH.crashYear * 12;
  const before = planCoach({ target: 50000, monthly: 300, months: crashMonth - 1 });
  assert.strictEqual(before.crash.status, "outside");
  assert.strictEqual(before.crash.finalValue, undefined);
  const msg = coachText(buildCoachMessage(before, "usd", coachMsgDeps));
  assert(msg.includes("falls after your deadline"));
  assert(msg.includes("not moved earlier"));

  const atDeadline = planCoach({ target: 50000, monthly: 300, months: crashMonth });
  assert.strictEqual(atDeadline.crash.status, "ok");
  assert.strictEqual(
    atDeadline.crash.finalValue,
    coachSim(300, crashMonth, COACH.baselineReturnPct, { pct: COACH.crashPct, year: COACH.crashYear }).finalValue
  );
});

test("coach: baseline and crash agree with /dca for the same inputs", () => {
  const plan = planCoach({ target: 60000, monthly: 300, months: 120 });
  const dca = simulateDCA(parseDcaCommand("/dca 300 10 7 monthly"));
  const dcaCrash = simulateDCA(parseDcaCommand("/dca 300 10 7 monthly shock -30 at 3"));
  assert.strictEqual(plan.baseline.finalValue, dca.finalValue);
  assert.strictEqual(plan.baseline.contributed, dca.contributed);
  assert.strictEqual(plan.crash.finalValue, dcaCrash.finalValue);

  // A non-whole-year deadline lands on the same month count as /dca.
  const odd = planCoach({ target: 60000, monthly: 125.5, months: 90 });
  assert.strictEqual(odd.baseline.finalValue, simulateDCA(parseDcaCommand("/dca 125.5 7.5 7 monthly")).finalValue);
});

test("coach: amounts use the display currency and never a hardcoded dollar sign", () => {
  const plan = planCoach({ target: 60000, monthly: 300, months: 120 });
  const eur = buildCoachMessage(plan, "eur", coachMsgDeps);
  assert(eur.includes("€"));
  assert(!eur.includes("$"));
  const chf = buildCoachPrompt("monthly", { target: 60000 }, "chf", null, coachPromptDeps);
  assert(chf.includes("CHF"));
  assert(!chf.includes("$"));
});

test("coach: answers are validated and rejected rather than silently clamped", () => {
  const parse = coachParse;
  assert.deepStrictEqual(parse("target", "50000"), { ok: true, value: 50000 });
  assert.deepStrictEqual(parse("target", "50,000"), { ok: true, value: 50000 });
  assert.deepStrictEqual(parse("target", "1,500.6"), { ok: true, value: 1500.6 });
  assert.deepStrictEqual(parse("target", "12.499"), { ok: true, value: 12.5 });
  assert.deepStrictEqual(parse("monthly", "0"), { ok: true, value: 0 });
  assert.deepStrictEqual(parse("monthly", "99.999"), { ok: true, value: 100 });
  assert.deepStrictEqual(parse("deadline", "10"), { ok: true, value: 120 });
  assert.deepStrictEqual(parse("deadline", "7.5 years"), { ok: true, value: 90 });

  for (const bad of ["", "abc", "-5", "1e5", "0x10", "Infinity", "NaN", "1,23", "5 5", "9".repeat(400) + "x"]) {
    assert.deepStrictEqual(parse("target", bad), { ok: false, reason: "format" }, `format: ${bad}`);
  }
  assert.strictEqual(parse("target", "0").reason, "range");
  assert.strictEqual(parse("target", "1000000000001").reason, "range");
  assert.strictEqual(parse("target", "9".repeat(400)).ok, false);
  assert.strictEqual(parse("monthly", "1000001").reason, "range");
  assert.strictEqual(parse("deadline", "0.5").reason, "range");
  assert.strictEqual(parse("deadline", "51").reason, "range");

  for (const field of ["constructor", "__proto__", "toString", "hasOwnProperty"]) {
    assert.deepStrictEqual(parse(field, "5"), { ok: false, reason: "format" }, field);
  }
});

test("coach: /coach 13 1.01 1 is not marked reached when the balance is below the target", () => {
  const parsed = [coachParse("target", "13"), coachParse("monthly", "1.01"), coachParse("deadline", "1")];
  assert(parsed.every((r) => r.ok));
  const input = { target: parsed[0].value, monthly: parsed[1].value, months: parsed[2].value };
  assert.deepStrictEqual(input, { target: 13, monthly: 1.01, months: 12 });

  const plan = planCoach(input);
  assert(plan.baseline.finalValue > 12.5 && plan.baseline.finalValue < 12.6, "about $12.57");
  assert.strictEqual(Math.round(plan.baseline.finalValue), 13, "rounds up to the target when displayed");
  assert.strictEqual(plan.baseline.reached, false);
  assert.strictEqual(plan.lowerReturn.reached, false);
  assert(plan.options, "a shortfall offers options");

  const msg = coachText(buildCoachMessage(plan, "usd", coachMsgDeps));
  assert(msg.includes("$12.57"), msg);
  assert(msg.includes("$1.01/month"), msg);
  assert(msg.includes("$0.43 short"), msg);
  assert(!msg.includes("above goal"), msg);
  assert(msg.includes("Ways to close the gap"));
});

test("coach: contribution and deadline options are the smallest that reach the target unrounded", () => {
  const cases = [
    { target: 13, monthly: 1.01, months: 12 },
    { target: 60000, monthly: 300, months: 120 },
    { target: 5000, monthly: 49.99, months: 36 }
  ];
  for (const input of cases) {
    const { morePerMonth, longer } = planCoach(input).options;
    assert.strictEqual(morePerMonth.status, "ok");
    const reachesMore = coachSim(morePerMonth.monthly, input.months, COACH.baselineReturnPct).finalValue;
    const justUnder = coachSim(morePerMonth.monthly - 1, input.months, COACH.baselineReturnPct).finalValue;
    assert(reachesMore >= input.target, `${JSON.stringify(input)} extra contribution reaches the target`);
    assert(justUnder < input.target, `${JSON.stringify(input)} one unit less does not`);
    assert.strictEqual(morePerMonth.finalValue, reachesMore);

    assert.strictEqual(longer.status, "ok");
    const reachesLonger = coachSim(input.monthly, longer.months, COACH.baselineReturnPct).finalValue;
    const monthBefore = coachSim(input.monthly, longer.months - 1, COACH.baselineReturnPct).finalValue;
    assert(reachesLonger >= input.target, `${JSON.stringify(input)} longer deadline reaches the target`);
    assert(monthBefore < input.target, `${JSON.stringify(input)} one month less does not`);
    assert.strictEqual(longer.finalValue, reachesLonger);
  }
});

test("coach: cents appear for fractional contributions and small gaps only", () => {
  const fractional = coachText(buildCoachMessage(planCoach({ target: 60000, monthly: 125.5, months: 120 }), "usd", coachMsgDeps));
  assert(fractional.includes("$125.50/month"), fractional);

  const nearMiss = planCoach({ target: 51700, monthly: 300, months: 120 });
  assert(nearMiss.baseline.shortfall > 0 && nearMiss.baseline.shortfall < 100);
  const nearText = coachText(buildCoachMessage(nearMiss, "usd", coachMsgDeps));
  assert(/short/.test(nearText) && /\$\d{2},\d{3}\.\d{2}/.test(nearText), nearText);

  // Whole-unit input stays in whole units, except the suggested top-up, which is found to the cent.
  const whole = coachText(buildCoachMessage(planCoach({ target: 60000, monthly: 300, months: 120 }), "usd", coachMsgDeps));
  const wholeRest = whole.split("\n").filter((l) => !l.includes("Contribute more")).join("\n");
  assert(!/\.\d{2}\b/.test(wholeRest.replace(/\d+\.\d+%/g, "")), whole);

  const eur = coachText(buildCoachMessage(planCoach({ target: 13, monthly: 1.01, months: 12 }), "eur", coachMsgDeps));
  assert(eur.includes("€12.57") && !eur.includes("$"), eur);
});

test("coach: a target with cents keeps them, in /coach 12.49 0.97 1 and in the guided flow", () => {
  // The one-line command: each argument goes through parseCoachField.
  const parsed = [coachParse("target", "12.49"), coachParse("monthly", "0.97"), coachParse("deadline", "1")];
  const input = { target: parsed[0].value, monthly: parsed[1].value, months: parsed[2].value };
  assert.deepStrictEqual(input, { target: 12.49, monthly: 0.97, months: 12 });

  const plan = planCoach(input);
  assert(plan.baseline.finalValue > 12 && plan.baseline.finalValue < 12.49, "about $12.08, below the target");
  assert.strictEqual(plan.baseline.reached, false, "rounding the goal to $12 used to mark this reached");
  const msg = coachText(buildCoachMessage(plan, "usd", coachMsgDeps));
  assert(msg.includes("Goal: $12.49"), msg);
  assert(msg.includes("short") && !msg.includes("above goal"), msg);
  assert(!/\$\d+(?!\.\d{2})\b/.test(msg.replace(/\$[\d,]+\.\d{2}/g, "")), `every amount has cents: ${msg}`);
  const { morePerMonth, longer } = plan.options;
  assert(coachSim(morePerMonth.monthly, 12, COACH.baselineReturnPct).finalValue >= 12.49);
  assert(longer.status !== "ok" || coachSim(0.97, longer.months, COACH.baselineReturnPct).finalValue >= 12.49);

  // The guided flow: the same answers, one at a time.
  const userId = 910010;
  userState.delete(userId);
  try {
    userState.set(userId, { currency: "usd" });
    beginCoachSession(userId);
    const afterTarget = advanceCoachSession(userId, "12.49");
    assert.strictEqual(afterTarget.coach.target, 12.49);
    const echoed = coachText(buildCoachPrompt("monthly", afterTarget.coach, "usd", null, coachPromptDeps));
    assert(echoed.includes("Target: $12.49"), echoed);
    advanceCoachSession(userId, "0.97");
    const done = advanceCoachSession(userId, "1");
    assert.strictEqual(done.kind, "result");
    assert.deepStrictEqual(done.input, input);
  } finally {
    userState.delete(userId);
  }

  // Whole targets stay whole.
  const whole = coachText(buildCoachMessage(planCoach({ target: 60000, monthly: 300, months: 120 }), "usd", coachMsgDeps));
  assert(whole.includes("Goal: $60,000 ") && !whole.includes("$60,000.00"), whole);
});

test("coach: Change assumptions reruns the plan of the card whose button was tapped (#69)", () => {
  const actions = (kb) => kb.reply_markup.inline_keyboard.flat().map((button) => button.callback_data);
  const changeOf = (kb) => actions(kb).find((data) => data.startsWith("ca:"));

  // Two result cards with different plans and currencies.
  const first = { target: 60000, monthly: 300, months: 120 };
  const second = { target: 12.49, monthly: 0.97, months: 12 };
  const fromFirst = parseCoachAssumptionCallback(changeOf(coachResultKeyboard(first, "eur")));
  const fromSecond = parseCoachAssumptionCallback(changeOf(coachResultKeyboard(second, "usd")));
  assert.deepStrictEqual(fromFirst, { mode: "ca", input: first, assumptions: { baselineReturnPct: 7, crashYear: 3 }, curr: "eur" });
  assert.deepStrictEqual(fromSecond, { mode: "ca", input: second, assumptions: { baselineReturnPct: 7, crashYear: 3 }, curr: "usd" });

  // A higher return reruns the baseline and the options of that plan only.
  const card = buildCoachAssumptionsCard(first, { baselineReturnPct: 9, crashYear: 3 }, "eur");
  const defaults = planCoach(first);
  assert.strictEqual(card.plan.assumptions.baselineReturnPct, 9);
  assert(card.plan.baseline.finalValue > defaults.baseline.finalValue);
  assert.strictEqual(card.plan.lowerReturn.finalValue, defaults.lowerReturn.finalValue, "the fixed lower-return scenario stays");
  assert.strictEqual(card.plan.assumptions.crashPct, defaults.assumptions.crashPct, "the crash size stays fixed");
  const text = coachText(card.msg);
  assert(text.includes("Changed assumptions: baseline 9%/yr, -30% crash at year 3. Illustrative, not predictions."), text);
  assert(text.includes("Baseline (9%/yr)") && text.includes("€"), text);

  // Each change button carries this card's plan with one assumption changed.
  const next = actions(card.kb).filter((data) => data.startsWith("cx:")).map(parseCoachAssumptionCallback);
  assert.deepStrictEqual(next.map((n) => [n.input, n.curr]), Array(5).fill([first, "eur"]));
  assert.deepStrictEqual(next.map((n) => n.assumptions), [
    { baselineReturnPct: 8, crashYear: 3 },
    { baselineReturnPct: 10, crashYear: 3 },
    { baselineReturnPct: 9, crashYear: 2 },
    { baselineReturnPct: 9, crashYear: 4 },
    { baselineReturnPct: COACH.baselineReturnPct, crashYear: COACH.crashYear } // Reset assumptions
  ]);

  // A crash after the deadline is explained, not moved earlier.
  const late = coachText(buildCoachAssumptionsCard({ target: 5000, monthly: 100, months: 24 }, { baselineReturnPct: 7, crashYear: 5 }, "usd").msg);
  assert(late.includes("Not run: the assumed crash at year 5 falls after your deadline"), late);

  // At a limit the button does nothing.
  const { min, max } = COACH_ASSUMPTION_LIMITS.baselineReturnPct;
  assert(actions(buildCoachAssumptionsCard(first, { baselineReturnPct: min, crashYear: 1 }, "usd").kb).filter((d) => d === "noop").length === 2);
  assert(actions(buildCoachAssumptionsCard(first, { baselineReturnPct: max, crashYear: 3 }, "usd").kb).includes("noop"));
});

test("coach: assumption callbacks fit 64 bytes and forged values are refused", () => {
  const biggest = { target: 1_000_000_000_000, monthly: 999_999.99, months: COACH_LIMITS.deadline.max * 12 };
  const data = coachAssumptionCallback("cx", biggest, { baselineReturnPct: 15, crashYear: 50 }, "chf");
  assert(data && Buffer.byteLength(data, "utf8") <= 64, data);
  assert(parseCoachAssumptionCallback(data));

  const ok = "ca:60000:300:120:7:3:usd";
  assert(parseCoachAssumptionCallback(ok));
  for (const forged of [
    "ca:60000:300:120:3:3:usd", // return below the lower-return scenario
    "ca:60000:300:120:16:3:usd", // return above the maximum
    "ca:60000:300:120:7:0:usd", // crash before year 1
    "ca:60000:300:11:7:3:usd", // a deadline below one year
    "ca:60000:300:601:7:3:usd", // a deadline above 50 years
    "ca:0:300:120:7:3:usd", // target below the minimum
    "ca:60000:300:120:7:3:gbp", // unknown currency
    "ca:60000:300:120:7:3:__proto__",
    "ca:60000:-1:120:7:3:usd",
    "cz:60000:300:120:7:3:usd"
  ]) {
    assert.strictEqual(parseCoachAssumptionCallback(forged), null, forged);
  }
});

const coachActions = (card) => card.kb.reply_markup.inline_keyboard.flat();
const coachButton = (card, label) => (coachActions(card).find((b) => b.text === label) || {}).callback_data;
/** The "Original vs adjusted assumptions" block of a card, without the plan below it. */
const comparisonText = (card) => {
  const text = coachText(card.msg);
  const start = text.indexOf("🔁 Original vs adjusted assumptions");
  return start < 0 ? null : text.slice(start, text.indexOf("🧭 DCA Coach"));
};

test("coach comparison: a return change compares the baseline and the crash scenario like for like (#86)", () => {
  const input = { target: 60000, monthly: 300, months: 120 };
  const text = comparisonText(buildCoachAssumptionsCard(input, { baselineReturnPct: 9, crashYear: 3 }, "eur"));
  const shock = { pct: COACH.crashPct, year: 3 };
  const values = [
    [coachSim(300, 120, 7).finalValue, coachSim(300, 120, 9).finalValue],
    [coachSim(300, 120, 7, shock).finalValue, coachSim(300, 120, 9, shock).finalValue]
  ];
  const [baseline, crash] = text.split("Baseline + crash");
  [baseline, crash].forEach((block, i) => {
    const [before, after] = values[i];
    assert(block.includes(`Original: ${formatMoney(before, "eur")} (${formatMoney(60000 - before, "eur")} short)`), text);
    assert(block.includes(`Adjusted: ${formatMoney(after, "eur")} (${formatMoney(60000 - after, "eur")} short)`), text);
    assert(block.includes(`Gap change: −${formatMoney(Math.round(after) - Math.round(before), "eur")}`), text);
  });
  assert(baseline.includes("Baseline (7%/yr → 9%/yr)"), text);
  assert(crash.includes("(7%/yr → 9%/yr, crash at year 3)"), text);
  assert(text.includes("Not affected: Lower return.") && text.includes("Illustrative"), text);
  assert(!text.includes("$"), text);

  // A lower return widens the gap.
  const lower = comparisonText(buildCoachAssumptionsCard(input, { baselineReturnPct: 6, crashYear: 3 }, "eur"));
  assert(lower.includes("Gap change: +€") && !lower.includes("−"), lower);
});

test("coach comparison: a crash-year-only change on an older card leaves the baseline out (#86)", () => {
  const older = { target: 60000, monthly: 300, months: 120 };
  const newer = { target: 9000, monthly: 50, months: 60 };
  const later = coachButton(buildCoachAssumptionsCard(older, { baselineReturnPct: 7, crashYear: 4 }, "chf"), "Crash 1 yr later");
  buildCoachAssumptionsCard(newer, { baselineReturnPct: 12, crashYear: 1 }, "usd");

  const tapped = parseCoachAssumptionCallback(later);
  const card = buildCoachAssumptionsCard(tapped.input, tapped.assumptions, tapped.curr);
  const text = comparisonText(card);
  const before = coachSim(300, 120, 7, { pct: COACH.crashPct, year: 3 }).finalValue;
  const after = coachSim(300, 120, 7, { pct: COACH.crashPct, year: 5 }).finalValue;
  assert(text.includes("Baseline + crash (7%/yr, crash at year 3 → year 5)"), text);
  assert(text.includes(`Original: ${formatMoney(before, "chf")}`) && text.includes(`Adjusted: ${formatMoney(after, "chf")}`), text);
  assert(text.includes(`Gap change: +${formatMoney(Math.round(before) - Math.round(after), "chf")}`), text);
  assert(!text.includes("Baseline (7%"), text);
  assert(text.includes("Not affected: Baseline (no crash) and Lower return."), text);
  assert.strictEqual(card.plan.baseline.finalValue, planCoach(older).baseline.finalValue);
  assert.strictEqual((text.match(/Gap change/g) || []).length, 1);
});

test("coach comparison: a crash outside the deadline is not run, with no balance or difference (#86)", () => {
  const noNumbers = (line) => assert(!/\d/.test(line.replace(/year \d+/g, "")), line);
  const lineOf = (text, label) => text.split("\n").find((l) => l.trim().startsWith(label));

  // Moved past the deadline.
  const input = { target: 60000, monthly: 300, months: 120 };
  const moved = comparisonText(buildCoachAssumptionsCard(input, { baselineReturnPct: 7, crashYear: 11 }, "usd"));
  assert(lineOf(moved, "Original:").includes("$45,821"), moved);
  assert.strictEqual(lineOf(moved, "Adjusted:").trim(), "Adjusted: not run");
  assert(moved.includes("Gap change: not available"), moved);
  noNumbers(lineOf(moved, "Gap change:"));

  // Moved inside a two-year deadline.
  const short = { target: 5000, monthly: 100, months: 24 };
  const inside = comparisonText(buildCoachAssumptionsCard(short, { baselineReturnPct: 7, crashYear: 2 }, "usd"));
  assert.strictEqual(lineOf(inside, "Original:").trim(), "Original: not run");
  assert(/Adjusted: \$[\d,]+/.test(inside) && inside.includes("Gap change: not available"), inside);

  // Outside on both sides: the crash has no numbers, the baseline still does.
  const both = comparisonText(buildCoachAssumptionsCard(short, { baselineReturnPct: 8, crashYear: 4 }, "usd"));
  const [baseline, crash] = both.split("Baseline + crash");
  assert(baseline.includes("Gap change: −$26"), both);
  assert(crash.includes("Not run in either") && !crash.includes("Original:") && !crash.includes("Gap change") && !crash.includes("$"), both);
});

test("coach comparison: crossing the goal, zero contributions and tiny differences are worded plainly (#86)", () => {
  const crossed = comparisonText(buildCoachAssumptionsCard({ target: 55000, monthly: 300, months: 120 }, { baselineReturnPct: 9, crashYear: 3 }, "usd"));
  assert(/Original: \$51,606 \(\$3,394 short\)\n\s+Adjusted: \$57,326 \(\$2,326 above goal\)\n\s+Gap change: −\$5,720/.test(crossed), crossed);
  const zero = comparisonText(buildCoachAssumptionsCard({ target: 55000, monthly: 0, months: 120 }, { baselineReturnPct: 9, crashYear: 3 }, "usd"));
  assert.strictEqual((zero.match(/Gap change: none/g) || []).length, 2, zero);
  const tiny = comparisonText(buildCoachAssumptionsCard({ target: 55000, monthly: 0.01, months: 12 }, { baselineReturnPct: 6, crashYear: 3 }, "usd"));
  assert(tiny.includes("Gap change: less than one cent larger"), tiny);
});

test("coach comparison: the comparison and the plan below it show the same balances (#86)", () => {
  for (const [input, assumptions, cents] of [
    [{ target: 5000, monthly: 100, months: 24 }, { baselineReturnPct: 8, crashYear: 3 }, false],
    [{ target: 60000, monthly: 1, months: 12 }, { baselineReturnPct: 6, crashYear: 1 }, true], // whole units hide the change
    [{ target: 51700, monthly: 300, months: 120 }, { baselineReturnPct: 9, crashYear: 3 }, true] // the original is near the goal
  ]) {
    const card = buildCoachAssumptionsCard(input, assumptions, "usd");
    const text = coachText(card.msg);
    const adjusted = /Adjusted: (\S+) \(/.exec(text)[1];
    assert.strictEqual(adjusted.includes("."), cents, text);
    assert(text.slice(text.indexOf("🧭 DCA Coach")).includes(`   ${adjusted} · `), text);
  }
});

test("coach: a repeated tap on an unchanged card is told apart from a card that can't be edited", () => {
  assert.strictEqual(isNotModifiedError(new Error("400: Bad Request: message is not modified: specified new message content is the same")), true);
  assert.strictEqual(isNotModifiedError(new Error("400: Bad Request: message can't be edited")), false);
  assert.strictEqual(isNotModifiedError(undefined), false);
});

test("coach reset: shown only when an assumption differs, and restores the defaults of its own card (#87)", () => {
  const older = { target: 12345.67, monthly: 89.5, months: 90 };
  const newer = { target: 60000, monthly: 300, months: 120 };
  const defaults = { baselineReturnPct: COACH.baselineReturnPct, crashYear: COACH.crashYear };
  const label = "↩️ Reset assumptions";

  const olderCard = buildCoachAssumptionsCard(older, { baselineReturnPct: 10, crashYear: 6 }, "chf");
  const newerCard = buildCoachAssumptionsCard(newer, { baselineReturnPct: 5, crashYear: 3 }, "eur");
  const newerBefore = JSON.stringify([newerCard.msg, coachActions(newerCard)]);

  const tapped = parseCoachAssumptionCallback(coachButton(olderCard, label));
  assert.deepStrictEqual(tapped, { mode: "cx", input: older, assumptions: defaults, curr: "chf" });
  const reset = buildCoachAssumptionsCard(tapped.input, tapped.assumptions, tapped.curr);
  assert.deepStrictEqual(reset.plan, planCoach(older));
  assert(coachText(reset.msg).startsWith("⚙️ Default assumptions"), reset.msg);
  assert.strictEqual(comparisonText(reset), null);
  assert(reset.msg.includes("CHF 12,345.67") && reset.msg.includes("7 years 6 months"), reset.msg);

  // The other card still carries its own plan and assumptions.
  assert.strictEqual(JSON.stringify([newerCard.msg, coachActions(newerCard)]), newerBefore);
  assert.deepStrictEqual(parseCoachAssumptionCallback(coachButton(newerCard, label)).input, newer);

  assert.strictEqual(coachButton(reset, label), undefined);
  for (const changed of [{ baselineReturnPct: 8 }, { crashYear: 4 }]) {
    assert(coachButton(buildCoachAssumptionsCard(newer, { ...defaults, ...changed }, "usd"), label), JSON.stringify(changed));
  }
  assert.strictEqual(coachButton({ kb: coachResultKeyboard(newer, "usd") }, label), undefined);
});

test("coach edit: each input changes alone and keeps the card's other inputs, currency and assumptions (#88)", () => {
  const userId = 910020;
  const older = { target: 60000, monthly: 300, months: 90 };
  const assumptions = { baselineReturnPct: 9, crashYear: 5 };
  const olderCard = buildCoachAssumptionsCard(older, assumptions, "chf");
  try {
    for (const [label, field, answer, expected] of [
      ["✏️ Goal", "target", "50000.50", { ...older, target: 50000.5 }],
      ["✏️ Monthly amount", "monthly", "450", { ...older, monthly: 450 }],
      ["✏️ Deadline", "deadline", "7.25 years", { ...older, months: 87 }]
    ]) {
      // A newer guided plan is in progress, in another currency.
      userState.set(userId, { currency: "eur" });
      beginCoachSession(userId);
      advanceCoachSession(userId, "999");

      const tapped = parseCoachEditCallback(coachButton(olderCard, label));
      assert.deepStrictEqual(tapped, { field, input: older, assumptions, curr: "chf" });
      const session = beginCoachEdit(userId, tapped);
      const prompt = coachText(buildCoachPrompt(session.step, session, session.currency, null, coachPromptDeps));
      assert(prompt.includes("Goal: CHF 60,000 in 7 years 6 months") && prompt.includes("Saving: CHF 300/month"), prompt);
      assert(prompt.includes("baseline 9%/yr, crash at year 5") && !prompt.includes("€") && !prompt.includes("step "), prompt);

      const done = advanceCoachSession(userId, answer);
      assert.deepStrictEqual(done, { kind: "result", input: expected, currency: "chf", assumptions });
      assert.strictEqual(userState.get(userId).coach, undefined);
      assert.strictEqual(userState.get(userId).currency, "eur", "the /currency preference is untouched");

      // Both sides of the comparison use the edited inputs, never the old goal or deadline.
      const card = buildCoachResultCard(done.input, done.currency, done.assumptions);
      assert.deepStrictEqual(card.plan, planCoach(expected, assumptions));
      const original = planCoach(expected).baseline.finalValue;
      const text = comparisonText(card);
      assert(text.includes(`Original: CHF ${original.toLocaleString(undefined, { maximumFractionDigits: 0 })}`) ||
        text.includes(`Original: CHF ${original.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`), text);
      // Every button on the new card works, including with a deadline that is not whole years.
      for (const { text: name, callback_data: data } of coachActions(card)) {
        if (/^c[ax]:/.test(data)) assert(parseCoachAssumptionCallback(data), `${name}: ${data}`);
        if (/^e[tmd]:/.test(data)) assert.deepStrictEqual(parseCoachEditCallback(data).input, expected);
      }
    }
  } finally {
    userState.delete(userId);
  }

  // From a plain result the assumptions stay the defaults: a plain result, with no comparison.
  const plain = parseCoachEditCallback(coachButton({ kb: coachResultKeyboard(older, "usd") }, "✏️ Goal"));
  const plainCard = buildCoachResultCard({ ...plain.input, target: 40000 }, plain.curr, plain.assumptions);
  assert.strictEqual(comparisonText(plainCard), null);
  assert.strictEqual(plainCard.msg, buildCoachMessage(planCoach({ ...older, target: 40000 }), "usd", coachMsgDeps));
});

test("coach edit: an invalid answer asks again, and cancel or expiry leaves the plan alone (#88)", () => {
  const userId = 910021;
  const card = buildCoachAssumptionsCard({ target: 60000, monthly: 300, months: 120 }, { baselineReturnPct: 8, crashYear: 3 }, "eur");
  const before = JSON.stringify([card.msg, coachActions(card)]);
  const tap = (label) => beginCoachEdit(userId, parseCoachEditCallback(coachButton(card, label)));
  try {
    userState.set(userId, { currency: "usd", weeklyAmount: 250 });
    const session = tap("✏️ Deadline");
    for (const [answer, error] of [["soon", "format"], ["0.5", "range"], ["51", "range"], ["€10", "currency"]]) {
      const retry = advanceCoachSession(userId, answer);
      assert.strictEqual(retry.kind, "retry");
      assert.strictEqual(retry.error, error, answer);
      assert.deepStrictEqual(userState.get(userId).coach, session, "the edit is still open and unchanged");
      const prompt = coachText(buildCoachPrompt(retry.coach.step, retry.coach, retry.coach.currency, error, coachPromptDeps));
      assert(prompt.includes("⚠️") && prompt.includes("edit deadline") && prompt.includes("€60,000") && !prompt.includes("/currency"), prompt);
    }

    // A Cancel button from an earlier edit does nothing; the current one ends the edit only.
    const second = tap("✏️ Goal");
    assert.strictEqual(cancelCoachSession(userId, session.id), false);
    assert.strictEqual(userState.get(userId).coach.id, second.id);
    assert.strictEqual(cancelCoachSession(userId, second.id), true);
    assert.deepStrictEqual(userState.get(userId), { currency: "usd", weeklyAmount: 250 });
    assert.deepStrictEqual(advanceCoachSession(userId, "50000"), { kind: "none" });

    const third = tap("✏️ Goal");
    assert.deepStrictEqual(advanceCoachSession(userId, "50000", third.at + RATE_LIMIT.maxAge + 1), { kind: "expired", editing: true });
    assert.strictEqual(userState.get(userId).coach, undefined);

    assert.strictEqual(JSON.stringify([card.msg, coachActions(card)]), before);
    assert.deepStrictEqual(parseCoachEditCallback(coachButton(card, "✏️ Goal")).input, { target: 60000, monthly: 300, months: 120 });
  } finally {
    userState.delete(userId);
  }
});

test("coach edit: two plans stay independent, whichever card is edited (#88)", () => {
  const plans = {
    910022: { input: { target: 60000, monthly: 300, months: 120 }, assumptions: { baselineReturnPct: 9, crashYear: 3 }, curr: "eur" },
    910023: { input: { target: 12.49, monthly: 0.97, months: 12 }, assumptions: { baselineReturnPct: 7, crashYear: 1 }, curr: "usd" }
  };
  const [a, b] = Object.values(plans);
  const cardOf = (p) => buildCoachAssumptionsCard(p.input, p.assumptions, p.curr);
  const edit = (p, label) => parseCoachEditCallback(coachButton(cardOf(p), label));
  const users = [910022, 910023];
  try {
    // The same user edits the newer card, then the older one.
    beginCoachEdit(users[0], edit(b, "✏️ Monthly amount"));
    assert.deepStrictEqual(advanceCoachSession(users[0], "2"), { kind: "result", input: { ...b.input, monthly: 2 }, currency: "usd", assumptions: b.assumptions });
    beginCoachEdit(users[0], edit(a, "✏️ Monthly amount"));
    assert.deepStrictEqual(advanceCoachSession(users[0], "400"), { kind: "result", input: { ...a.input, monthly: 400 }, currency: "eur", assumptions: a.assumptions });

    // Two users edit at the same time.
    beginCoachEdit(users[0], edit(a, "✏️ Goal"));
    beginCoachEdit(users[1], edit(b, "✏️ Goal"));
    assert.deepStrictEqual(advanceCoachSession(users[0], "70000").input, { ...a.input, target: 70000 });
    assert.deepStrictEqual(advanceCoachSession(users[1], "20").input, { ...b.input, target: 20 });
    assert.deepStrictEqual(edit(a, "✏️ Goal").input, a.input);
  } finally {
    users.forEach((id) => userState.delete(id));
  }
});

test("coach edit: callbacks fit 64 bytes and forged values are refused (#88)", () => {
  const biggest = { target: 999_999_999_999.99, monthly: 999_999.99, months: COACH_LIMITS.deadline.max * 12 };
  for (const { text, callback_data: data } of coachActions(buildCoachAssumptionsCard(biggest, { baselineReturnPct: 14, crashYear: 49 }, "chf"))) {
    assert(Buffer.byteLength(data, "utf8") <= 64, data);
    if (text.startsWith("✏️")) assert.deepStrictEqual(parseCoachEditCallback(data).input, biggest);
  }
  for (const forged of [
    "ex:60000:300:120:7:3:usd", // unknown field
    "ca:60000:300:120:7:3:usd", // not an edit button
    "et:0:300:120:7:3:usd",
    "et:9999999999999:300:120:7:3:usd",
    "em:60000:1000001:120:7:3:usd",
    "ed:60000:300:0:7:3:usd",
    "ed:60000:300:601:7:3:usd",
    "et:60000:300:120:4:3:usd",
    "et:60000:300:120:7:51:usd",
    "et:60000:300:120:7:3:gbp",
    "et:60000:300:120:7:3:constructor",
    "et:60000:300:120:7:3:usd:extra",
    "et:NaN:300:120:7:3:usd",
    "",
    null
  ]) {
    assert.strictEqual(parseCoachEditCallback(forged), null, String(forged));
  }
  assert.strictEqual(parseCoachAssumptionCallback("et:60000:300:120:7:3:usd"), null);
});

test("coach: currency symbols and codes are rejected, never relabelled", () => {
  for (const field of ["target", "monthly", "deadline"]) {
    for (const bad of ["CHF50000", "€300", "$50", "£5", "¥5", "50 usd", "300eur", "300 EUR", "chf 1,500", "5 CHF"]) {
      assert.deepStrictEqual(coachParse(field, bad), { ok: false, reason: "currency" }, `${field}: ${bad}`);
    }
  }
  // Letters that are not a currency stay an ordinary format error; plain numbers still work.
  assert.deepStrictEqual(coachParse("target", "abc"), { ok: false, reason: "format" });
  assert.deepStrictEqual(coachParse("target", "usdx"), { ok: false, reason: "format" });
  assert.deepStrictEqual(coachParse("deadline", "10 years"), { ok: true, value: 120 });
  assert.deepStrictEqual(coachParse("deadline", "10y"), { ok: true, value: 120 });

  const usd = buildCoachCurrencyNotice("usd", { CURRENCIES });
  assert(usd.includes("USD") && usd.includes("/currency") && usd.includes("Nothing is converted"), usd);
  assert(buildCoachCurrencyNotice("chf", { CURRENCIES }).includes("CHF"));
  assert(buildCoachCurrencyNotice("constructor", { CURRENCIES }).includes("USD"), "unknown keys fall back to USD");

  const prompt = coachText(buildCoachPrompt("monthly", { target: 50000 }, "usd", "currency", coachPromptDeps));
  assert(prompt.includes("USD") && prompt.includes("/currency") && prompt.includes("step 2 of 3"), prompt);
});

test("coach: a Cancel button only cancels the session that created it", () => {
  const userId = 910001;
  const otherUser = 910002;
  userState.delete(userId);
  userState.delete(otherUser);
  try {
    const first = beginCoachSession(userId);
    const second = beginCoachSession(userId);
    assert.notStrictEqual(first.id, second.id);

    const buttonFor = (session) => coachPromptKeyboard(session.id).reply_markup.inline_keyboard[0][0].callback_data;
    const oldButton = buttonFor(first);
    const currentButton = buttonFor(second);
    for (const data of [oldButton, currentButton]) {
      assert(Buffer.byteLength(data) <= 64, "Telegram callback_data limit");
      assert(COACH_CANCEL_PATTERN.test(data));
    }
    assert.strictEqual(COACH_CANCEL_PATTERN.exec(oldButton)[1], first.id);
    assert.strictEqual(COACH_CANCEL_PATTERN.exec(currentButton)[1], second.id);
    assert(!COACH_CANCEL_PATTERN.test("coach:cancel"));
    assert(!COACH_CANCEL_PATTERN.test("coach:cancel:constructor"));

    // Old button: refused, current plan untouched.
    assert.strictEqual(cancelCoachSession(userId, first.id), false);
    assert.strictEqual(userState.get(userId).coach.id, second.id);
    assert.strictEqual(userState.get(userId).coach.step, "target");

    // Another user's session cannot be cancelled with this user's button.
    beginCoachSession(otherUser);
    assert.strictEqual(cancelCoachSession(otherUser, second.id), false);
    assert(userState.get(otherUser).coach);

    // Current button: cancels, and then it is stale too.
    assert.strictEqual(cancelCoachSession(userId, second.id), true);
    assert.strictEqual(userState.get(userId).coach, undefined);
    assert.strictEqual(cancelCoachSession(userId, second.id), false);
    assert.strictEqual(cancelCoachSession(123456789, second.id), false);
  } finally {
    userState.delete(userId);
    userState.delete(otherUser);
  }
});

test("coach: switching /currency mid-session leaves the current plan in its starting currency", () => {
  const userId = 910003;
  userState.delete(userId);
  // The /currency button handler does exactly this: merge the new currency into state.
  const selectCurrency = (code) => userState.set(userId, { ...(userState.get(userId) || {}), currency: code });
  const prompt = (step, coach, error = null) => coachText(buildCoachPrompt(step, coach, coach.currency, error, coachPromptDeps));
  try {
    selectCurrency("chf");
    const session = beginCoachSession(userId);
    assert.strictEqual(session.currency, "chf");
    assert(prompt("target", session).includes("CHF"));

    const afterTarget = advanceCoachSession(userId, "50000");
    assert.strictEqual(afterTarget.kind, "ask");
    assert.strictEqual(afterTarget.coach.step, "monthly");
    assert(prompt("monthly", afterTarget.coach).includes("CHF 50,000"));

    // Mid-session: the preference changes, the session keeps going.
    selectCurrency("eur");
    assert.strictEqual(coachPreferredCurrency(userId), "eur");
    assert.strictEqual(userState.get(userId).coach.id, session.id, "session survives /currency");

    // A validation message in the same session still names CHF, not EUR.
    const retry = advanceCoachSession(userId, "CHF300");
    assert.strictEqual(retry.kind, "retry");
    assert.strictEqual(retry.error, "currency");
    const retryText = prompt("monthly", retry.coach, retry.error);
    assert(retryText.includes("CHF") && !retryText.includes("EUR") && !retryText.includes("€"), retryText);

    const afterMonthly = advanceCoachSession(userId, "300");
    assert.strictEqual(afterMonthly.kind, "ask");
    const deadlinePrompt = prompt("deadline", afterMonthly.coach);
    assert(deadlinePrompt.includes("CHF 50,000") && deadlinePrompt.includes("CHF 300"), deadlinePrompt);
    assert(!deadlinePrompt.includes("€"), deadlinePrompt);

    const done = advanceCoachSession(userId, "10");
    assert.strictEqual(done.kind, "result");
    assert.strictEqual(done.currency, "chf");
    assert.deepStrictEqual(done.input, { target: 50000, monthly: 300, months: 120 });
    const result = coachText(buildCoachMessage(planCoach(done.input), done.currency, coachMsgDeps));
    assert(result.includes("CHF 50,000"), result);
    assert(!result.includes("€") && !result.includes("$"), result);
    assert.strictEqual(userState.get(userId).coach, undefined, "session cleared");

    // The preference is still EUR: the next guided plan and a one-line plan start in EUR.
    assert.strictEqual(userState.get(userId).currency, "eur");
    const next = beginCoachSession(userId);
    assert.strictEqual(next.currency, "eur");
    assert(prompt("target", next).includes("EUR"));
    const nextResult = advanceCoachSession(userId, "50000");
    assert.strictEqual(nextResult.coach.currency, "eur");
    assert(prompt("monthly", nextResult.coach).includes("€50,000"));
    const oneLine = coachText(buildCoachMessage(planCoach(done.input), coachPreferredCurrency(userId), coachMsgDeps));
    assert(oneLine.includes("€50,000") && !oneLine.includes("CHF"), oneLine);

    // No conversion: same numbers either way.
    assert.strictEqual(oneLine.replace(/€/g, "").replace(/CHF /g, ""), result.replace(/€/g, "").replace(/CHF /g, ""));
  } finally {
    userState.delete(userId);
  }
});

// ─────────────────────────────────────────────────────────────────────────────
// DCA Coach browser demo (demo/, built by scripts/build-demo.js)
// ─────────────────────────────────────────────────────────────────────────────

const demoFs = require("fs");
const demoVm = require("vm");
const { buildCoachBundle, buildDemo } = require("./scripts/build-demo");
const bot = require("./index.js");

/** Load the browser bundle the way a page does: a bare global object, no require or process. */
function loadDemoCoach() {
  const sandbox = {};
  demoVm.runInNewContext(buildCoachBundle(), sandbox, { filename: "demo-core.js" });
  return sandbox.DcaCoach;
}

/** The Simulator tab's module from the same browser bundle. */
function loadDemoSimulator() {
  const sandbox = {};
  demoVm.runInNewContext(buildCoachBundle(), sandbox, { filename: "demo-core.js" });
  return sandbox.DcaSimulator;
}

/** The demo form's prefilled values, read from demo/index.html. */
function demoPrefill() {
  const html = demoFs.readFileSync("./demo/index.html", "utf8");
  const value = (id) => {
    const m = new RegExp(`<input id="${id}"[^>]*\\svalue="([^"]*)"`).exec(html);
    assert(m, `no prefilled value for #${id}`);
    return m[1];
  };
  const crash = /<input id="crash"[^>]*\schecked[\s>]/.test(html);
  return { answers: { target: value("target"), monthly: value("monthly"), deadline: value("deadline") }, crash };
}

test("Demo bundle runs without Node or Telegram and holds only src/ modules", () => {
  const bundle = buildCoachBundle();
  assert(!/telegraf|index\.js|process\.env/.test(bundle), "bundle must not include the bot");
  const ids = [...bundle.matchAll(/^ {2}"([^"]+)": \[/gm)].map((m) => m[1]).sort();
  assert.deepStrictEqual(ids, ["src/coach/core.js", "src/compare/card.js", "src/compare/compare.js", "src/compare/demo.js", "src/config.js", "src/parsing/commands.js", "src/replay/chart.js", "src/replay/demo.js", "src/replay/replay.js", "src/sim/demo.js", "src/sim/image.js", "src/sim/simulation.js", "src/ui/formatting.js", "src/ui/svg.js"]);
  const coach = loadDemoCoach();
  assert.strictEqual(typeof coach.coachDemoView, "function");
  assert.deepStrictEqual(JSON.parse(JSON.stringify(coach.COACH)), COACH, "same default assumptions as the bot");
});

/** Plain numbers from a plan, so results from the vm bundle compare with the bot's. */
const planNumbers = (plan) => JSON.parse(JSON.stringify(plan));

test("Demo prefill is the README example and gives the bot's numbers, including the CHF 581.34 top-up", () => {
  const { answers, crash } = demoPrefill();
  assert.deepStrictEqual(answers, { target: "100000", monthly: "500", deadline: "10" });
  assert.strictEqual(crash, true, "the crash scenario starts on, as in Telegram");

  const result = loadDemoCoach().coachDemoView(answers, { crash, currency: "chf" });
  assert(result.ok, JSON.stringify(result.errors));
  const input = { target: 100000, monthly: 500, months: 120 };
  const botPlan = planCoach(input);
  // Numbers, not formatted text: Telegram formats in Node's default locale, the demo in en-US.
  assert.deepStrictEqual(planNumbers(result.plan), planNumbers(botPlan), "same plan as the bot");

  const { baseline, crash: crashResult, options } = result.plan;
  assert.strictEqual(options.morePerMonth.status, "ok");
  assert.strictEqual(options.morePerMonth.monthly, 581.34);
  assert.strictEqual(options.morePerMonth.extra, 81.34);
  assert.strictEqual(Math.round(options.morePerMonth.finalValue), 100001);
  assert.strictEqual(Math.round(baseline.finalValue), 86009);
  assert.strictEqual(Math.round(baseline.shortfall), 13991);
  assert.strictEqual(crashResult.status, "ok");
  assert.strictEqual(Math.round(crashResult.finalValue), 76368);
  assert.strictEqual(Math.round(crashResult.shortfall), 23632);

  // The Telegram reply shows the same top-up, in whatever locale the bot runs in.
  const telegram = coachText(buildCoachMessage(botPlan, "chf", coachMsgDeps));
  const cents = (x) => formattingModule.formatMoneyCents(x, "chf", { CURRENCIES });
  assert(telegram.includes(`Contribute more: ${cents(581.34)}/month (+${cents(81.34)})`), telegram);
});

test("A fork preset builds and supplies editable inputs and assumptions to Coach", () => {
  const path = require("path");
  const dir = demoFs.mkdtempSync(path.join(require("os").tmpdir(), "coach-demo-"));
  try {
    const file = path.join(dir, "presets.json");
    const out = path.join(dir, "dist");
    demoFs.writeFileSync(file, JSON.stringify([{
      name: "Fork example", target: 75000, monthly: 450, deadline: 8,
      baselineReturnPct: 9, crashYear: 4, crash: false
    }]));
    buildDemo(out, file);
    const sandbox = {};
    for (const asset of ["demo-core.js", "presets.js"]) {
      demoVm.runInNewContext(demoFs.readFileSync(path.join(out, asset), "utf8"), sandbox);
    }
    const [preset] = sandbox.DcaCoachPresets;
    assert.strictEqual(preset.name, "Fork example");
    const result = sandbox.DcaCoach.coachDemoView(preset, {
      crash: preset.crash, currency: "chf", assumptions: {
        baselineReturnPct: preset.baselineReturnPct,
        crashYear: preset.crashYear
      }
    });
    assert(result.ok);
    assert.strictEqual(result.view.goal, "CHF 75,000");
    assert.strictEqual(result.view.monthly, "CHF 450");
    assert.strictEqual(result.view.duration, "8 years");
    assert.strictEqual(result.view.baselineReturnPct, 9);
    assert.strictEqual(result.plan.assumptions.crashYear, 4);
    assert.strictEqual(result.view.crash, null);
  } finally {
    demoFs.rmSync(dir, { recursive: true, force: true });
  }
});

test("A malformed fork preset names the scenario and the invalid field", () => {
  const path = require("path");
  const dir = demoFs.mkdtempSync(path.join(require("os").tmpdir(), "coach-demo-"));
  try {
    const file = path.join(dir, "presets.json");
    const out = path.join(dir, "dist");
    const valid = { name: "Fork example", target: 75000, monthly: 450, deadline: 8 };
    for (const [field, value] of [
      ["target", 0], ["monthly", -1], ["deadline", 51], ["baselineReturnPct", 4],
      ["crashYear", null], ["crash", "yes"], ["unexpected", true]
    ]) {
      demoFs.writeFileSync(file, JSON.stringify([{ ...valid, [field]: value }]));
      assert.throws(() => buildDemo(out, file), new RegExp(`Fork example.*${field}`));
    }
    assert(!demoFs.existsSync(out), "invalid inputs must fail before creating output");
  } finally {
    demoFs.rmSync(dir, { recursive: true, force: true });
  }
});

test("Demo formats money in en-US whatever the runtime locale", () => {
  const coach = loadDemoCoach();
  const prefill = { target: "100000", monthly: "500", deadline: "10" };
  const v = coach.coachDemoView(prefill, { crash: true, currency: "chf" }).view;
  assert.strictEqual(v.goal, "CHF 100,000");
  assert.strictEqual(v.contributed, "CHF 60,000");
  assert.strictEqual(v.baseline.balance, "CHF 86,009");
  assert.strictEqual(v.baseline.gap, "CHF 13,991 short");
  assert.strictEqual(v.topUp.monthly, "CHF 581.34");
  assert.strictEqual(v.topUp.extra, "CHF 81.34");
  assert.strictEqual(v.topUp.reaches, "CHF 100,001");
  assert.strictEqual(v.crash.balance, "CHF 76,368");
  assert.strictEqual(v.crash.gap, "CHF 23,632 short");
  assert.strictEqual(v.duration, "10 years");
});

test("Demo crash toggle off and crash after the deadline match the bot", () => {
  const coach = loadDemoCoach();
  const prefill = { target: "100000", monthly: "500", deadline: "10" };

  // Toggle off: the card is hidden, the numbers do not change.
  const off = coach.coachDemoView(prefill, { crash: false, currency: "chf" });
  assert.strictEqual(off.view.crash, null);
  assert.deepStrictEqual(planNumbers(off.plan), planNumbers(planCoach({ target: 100000, monthly: 500, months: 120 })));
  assert.strictEqual(off.plan.options.morePerMonth.monthly, 581.34);

  // A 2-year deadline: the year-3 crash is not run, in the demo and in Telegram.
  const early = coach.coachDemoView({ ...prefill, deadline: "2" }, { crash: true, currency: "chf" });
  const botEarly = planCoach({ target: 100000, monthly: 500, months: 24 });
  assert.deepStrictEqual(planNumbers(early.plan), planNumbers(botEarly));
  assert.strictEqual(early.plan.crash.status, "outside");
  assert.strictEqual(early.view.crash.status, "outside");
  assert(early.view.crash.note.includes("falls after your deadline (2 years)"), early.view.crash.note);
  assert(coachText(buildCoachMessage(botEarly, "chf", coachMsgDeps)).includes("Not run: the assumed crash at year 3 falls after your deadline (2 years)"));
});

test("Demo validates answers with the bot's Coach rules", () => {
  const coach = loadDemoCoach();
  const prefill = { target: "100000", monthly: "500", deadline: "10" };
  const cases = [
    ["target", "CHF 100000"], ["target", "0"], ["target", "1e5"], ["target", "__proto__"],
    ["monthly", "-5"], ["monthly", "1000001"], ["monthly", "500 chf"],
    ["deadline", "51"], ["deadline", "0.5"], ["deadline", "ten"]
  ];
  for (const [field, text] of cases) {
    assert.strictEqual(parseCoachField(field, text).ok, false, `${field} ${text}`);
    const result = coach.coachDemoView({ ...prefill, [field]: text }, { currency: "chf" });
    assert.strictEqual(result.ok, false, `${field} ${text}`);
    assert.deepStrictEqual(Object.keys(result.errors), [field]);
  }
  const ok = coach.coachDemoView({ target: "100000.00", monthly: "500.00", deadline: "10 years" }, { crash: true, currency: "chf" });
  assert(ok.ok);
  assert.strictEqual(ok.plan.options.morePerMonth.monthly, 581.34);
  assert.deepStrictEqual(Object.keys(ok.readAs), [], "input the bot's parser takes as is gets no note");
  // A goal the baseline reaches needs no top-up.
  assert.strictEqual(coach.coachDemoView({ ...prefill, target: "50000" }, { currency: "chf" }).view.topUp, null);
});

test("Demo reads unambiguous phone input and refuses ambiguous amounts; Telegram's parser is unchanged", () => {
  const coach = loadDemoCoach();
  const monthly = (text) => coach.coachDemoView({ target: "100000", monthly: text, deadline: "10" }, { currency: "chf" });

  const read = [
    ["500,50", 500.5, "Read as 500.50"],
    ["500,5", 500.5, "Read as 500.50"],
    ["1’000", 1000, "Read as 1000.00"],
    ["1'000.50", 1000.5, "Read as 1000.50"],
    ["1’000,50", 1000.5, "Read as 1000.50"],
    ["1.000,50", 1000.5, "Read as 1000.50"],
    ["1.000.000", 1000000, "Read as 1000000.00"],
    [" 500,50 ", 500.5, "Read as 500.50"]
  ];
  for (const [text, value, note] of read) {
    const r = monthly(text);
    assert(r.ok, `${text}: ${JSON.stringify(r.errors)}`);
    assert.strictEqual(r.plan.input.monthly, value, text);
    assert.strictEqual(r.readAs.monthly, note, `${text} is never changed silently`);
  }

  // Forms the bot's parser already reads one way only pass through untouched.
  for (const [text, value] of [["500.50", 500.5], ["1,000.50", 1000.5], ["1,000,000", 1000000], ["500", 500]]) {
    const r = monthly(text);
    assert(r.ok && r.plan.input.monthly === value && r.readAs.monthly === undefined, text);
  }

  // One separator followed by exactly three digits: thousands or decimals? Refused, not guessed.
  for (const text of ["1,000", "1.000", "500,505", "100,000"]) {
    const r = monthly(text);
    assert.strictEqual(r.ok, false, text);
    assert(r.errors.monthly.includes("unclear"), r.errors.monthly);
  }
  const target = coach.coachDemoView({ target: "100,000", monthly: "500", deadline: "10" }, { currency: "chf" });
  assert(!target.ok && target.errors.target.includes("could mean 100000 or 100"), JSON.stringify(target.errors));
  // The thousands reading is a number, without the zeros left in front once the separator goes.
  for (const text of ["0.004", "0,004"]) {
    const { errors } = monthly(text);
    assert(errors.monthly.includes("could mean 4 or 0.004. Type 4 without a separator"), errors.monthly);
  }
  assert(monthly("1 000").errors.monthly.includes("1000.50"), "other input gets the format hint");
  assert.strictEqual(monthly("500,5,0").ok, false);

  // Telegram keeps its own rules: dot decimals, comma grouping, nothing else.
  assert.deepStrictEqual(parseCoachField("monthly", "500.50"), { ok: true, value: 500.5 });
  assert.deepStrictEqual(parseCoachField("monthly", "1,000"), { ok: true, value: 1000 });
  assert.deepStrictEqual(parseCoachField("target", "100,000"), { ok: true, value: 100000 });
  for (const text of ["500,50", "1’000", "1'000", "1.000,50", "1.000.000"]) {
    assert.strictEqual(parseCoachField("monthly", text).ok, false, `Telegram still refuses ${text}`);
  }
  // The deadline field is not rewritten.
  assert.strictEqual(coach.coachDemoView({ target: "100000", monthly: "500", deadline: "7,5" }, { currency: "chf" }).ok, false);
});

// ─────────────────────────────────────────────────────────────────────────────
// Browser demo: Simulator tab (src/sim/demo.js, demo/simulator.js)
// ─────────────────────────────────────────────────────────────────────────────

/** Numbers and params from the vm bundle, comparable with the bot's own. */
const plain = (x) => JSON.parse(JSON.stringify(x));
const simNumbers = (sim) => plain({
  params: sim.params,
  contributed: sim.contributed,
  finalValue: sim.finalValue,
  gains: sim.gains,
  maxDrawdownPct: sim.maxDrawdownPct,
  recoveryWeeks: sim.recoveryWeeks,
  inflationAdjusted: sim.inflationAdjusted,
  milestones: sim.milestones,
  series: sim.series
});

// Each case: a /dca command and the same plan as typed into the Simulator form.
const SIM_PARITY_CASES = [
  {
    name: "weekly",
    command: "/dca 100 10 7 shock -30 at 3",
    form: { amount: "100", cadence: "weekly", years: "10", returnPct: "7", feePct: "0", inflationPct: "3", crash: true, crashSize: "30", crashYear: "3" }
  },
  {
    name: "monthly",
    command: "/dca 500 20 8 monthly fee 0.25 shock -40 at 5.5",
    form: { amount: "500", cadence: "monthly", years: "20", returnPct: "8", feePct: "0.25", inflationPct: "3", crash: true, crashSize: "40", crashYear: "5.5" }
  }
];

test("Simulator gives the same results as Telegram /dca for a weekly and a monthly plan", () => {
  const Sim = loadDemoSimulator();
  for (const { name, command, form } of SIM_PARITY_CASES) {
    const telegramParams = bot.parseDcaCommand(command);
    const result = Sim.simulatorDemoView(form);
    assert(result.ok, `${name}: ${JSON.stringify(result.errors)}`);
    assert.deepStrictEqual(plain(result.params), plain(telegramParams), `${name}: same params as ${command}`);
    // Every number /dca uses, compared as numbers so the runtime locale does not matter.
    assert.deepStrictEqual(simNumbers(result.sim), simNumbers(bot.simulateDCA(telegramParams)), `${name}: same simulation`);

    // The Telegram caption shows the same contributed, final and inflation-adjusted values.
    const caption = formattingModule.buildCaption(bot.simulateDCA(telegramParams), { escHtml, formatMoney: bot.formatMoney });
    assert(caption.includes(`Contributed: ${bot.formatMoney(result.sim.contributed, "usd")}`), caption);
    assert(caption.includes(`Final: ${bot.formatMoney(result.sim.finalValue, "usd")}`), caption);
    assert(caption.includes(`After 3% inflation: ${bot.formatMoney(result.sim.inflationAdjusted, "usd")}`), caption);
    assert.deepStrictEqual(Object.keys(result.notes), [], `${name}: nothing adjusted`);
  }
  // The monthly case really is monthly with a fee, and the weekly case weekly.
  const monthly = Sim.simulatorDemoView(SIM_PARITY_CASES[1].form);
  assert.strictEqual(monthly.sim.series.length, 240);
  assert.strictEqual(monthly.params.annualFeePct, 0.25);
  assert.strictEqual(Sim.simulatorDemoView(SIM_PARITY_CASES[0].form).sim.series.length, 520);
});

test("Simulator breakdown uses actual year boundaries and keeps the final partial year", () => {
  const Sim = loadDemoSimulator();
  const money = (value) => formattingModule.formatMoney(value, "chf", { CURRENCIES, locale: "en-US" });
  for (const { name, form } of SIM_PARITY_CASES) {
    const perYear = name === "weekly" ? 52 : 12;
    for (const crash of [false, true]) {
      const { sim, comparison, view } = Sim.simulatorDemoView({
        ...form, years: "49.55", currency: "chf", crash, crashYear: "2", crashSize: "50", returnPct: "0"
      });
      assert.strictEqual(view.chart.points.some((point) => point.year === 1), false);
      assert.strictEqual(view.yearBreakdown.length, 50);
      for (const [index, row] of view.yearBreakdown.entries()) {
        const year = index + 1;
        const period = Math.min(year * perYear, sim.series.length);
        const ending = sim.series[period - 1];
        const contributed = index === 49 ? sim.contributed : sim.params.weeklyAmount * period;
        assert.deepStrictEqual(plain(row), {
          year, partial: year === 50, contributed: money(contributed),
          gains: money(ending - contributed), ending: money(ending)
        });
      }
      const last = view.yearBreakdown.at(-1);
      assert.strictEqual(last.contributed, view.contributed);
      assert.strictEqual(last.gains, view.gains);
      assert.strictEqual(last.ending, view.ending);
      assert.strictEqual(last.ending, money(view.chart.points.at(-1).balance));
      if (crash) assert.notStrictEqual(last.ending, money(comparison.sim.finalValue));
    }
    const whole = Sim.simulatorDemoView({ ...form, years: "5" }).view.yearBreakdown;
    assert.strictEqual(whole.length, 5);
    assert.strictEqual(whole.at(-1).partial, false);
    assert.strictEqual(Sim.simulatorDemoView({ ...form, years: "0" }).view.yearBreakdown.length, 0);
  }
});

test("Simulator no-crash comparison changes only the crash settings", () => {
  const Sim = loadDemoSimulator();
  for (const { name, form } of SIM_PARITY_CASES) {
    const result = Sim.simulatorDemoView(form);
    const { comparison, params } = result;
    assert(comparison, `${name}: comparison shown when the crash is on`);
    const changed = Object.keys(params).filter((k) => comparison.params[k] !== params[k]).sort();
    assert.deepStrictEqual(changed, ["shockPct", "shockYear"], `${name}: only the crash differs`);
    assert.strictEqual(comparison.params.shockPct, null);
    assert.strictEqual(comparison.params.shockYear, null);
    assert.deepStrictEqual(Object.keys(comparison.params).sort(), Object.keys(params).sort());

    // The comparison is the bot's own simulation of that plan, i.e. /dca without "shock ... at ...".
    const withoutShock = SIM_PARITY_CASES.find((c) => c.name === name).command.replace(/ shock \S+ at \S+$/, "");
    assert.deepStrictEqual(plain(comparison.params), plain(bot.parseDcaCommand(withoutShock)));
    assert.deepStrictEqual(simNumbers(comparison.sim), simNumbers(bot.simulateDCA(comparison.params)));

    // Same contributions; only the balance differs, and the card reports that difference.
    assert.strictEqual(comparison.sim.contributed, result.sim.contributed);
    const cost = comparison.sim.finalValue - result.sim.finalValue;
    assert(cost > 0, `${name}: the crash lowers the balance`);
    assert.strictEqual(result.view.crash.cost, formattingModule.formatMoney(cost, "usd", { CURRENCIES, locale: "en-US" }));
    assert.strictEqual(result.view.crash.withoutCrash, formattingModule.formatMoney(comparison.sim.finalValue, "usd", { CURRENCIES, locale: "en-US" }));
    // The overlay plots the comparison: its last point is the no-crash ending balance.
    assert.strictEqual(result.view.chart.points.at(-1).noCrash, comparison.sim.finalValue);
  }

  // Crash off: no comparison and no overlay; the crash inputs are ignored, as in /dca without "shock".
  const off = Sim.simulatorDemoView({ ...SIM_PARITY_CASES[0].form, crash: false, crashSize: "oops" });
  assert(off.ok);
  assert.strictEqual(off.comparison, null);
  assert.strictEqual(off.view.crash, null);
  assert(off.view.chart.points.every((pt) => pt.noCrash === null));
  assert.deepStrictEqual(plain(off.params), plain(bot.parseDcaCommand("/dca 100 10 7")));
});

test("Simulator presets are the bot's /base, /bull and /pain values", () => {
  const Sim = loadDemoSimulator();
  assert.deepStrictEqual(plain(Sim.PRESETS), plain(PRESETS), "same PRESETS object as the bot");
  assert.deepStrictEqual(PRESETS.base, { weeklyAmount: 100, years: 10, annualReturnPct: 7, annualFeePct: 0, shockPct: -30, shockYear: 3 });
  assert.deepStrictEqual(PRESETS.bull, { weeklyAmount: 100, years: 10, annualReturnPct: 12, annualFeePct: 0, shockPct: null, shockYear: null });
  assert.deepStrictEqual(PRESETS.pain, { weeklyAmount: 100, years: 10, annualReturnPct: 7, annualFeePct: 0, shockPct: -50, shockYear: 2 });
  for (const key of ["base", "bull", "pain"]) {
    const form = Sim.presetForm(key);
    // The bull preset has no crash; the form keeps its crash fields, so fill them in to show they are ignored.
    const result = Sim.simulatorDemoView({ crashSize: "30", crashYear: "3", ...form });
    assert(result.ok, key);
    // /base, /bull and /pain run clampParams(PRESETS[key]) in renderCard.
    assert.deepStrictEqual(plain(result.params), plain(bot.clampParams(PRESETS[key])), key);
    assert.deepStrictEqual(simNumbers(result.sim), simNumbers(bot.simulateDCA(PRESETS[key])), key);
  }
  assert.strictEqual(Sim.presetForm("constructor"), null);
  assert.strictEqual(Sim.presetForm("__proto__"), null);
});

test("Simulator applies the bot's limits openly and refuses unreadable input", () => {
  const Sim = loadDemoSimulator();
  const base = SIM_PARITY_CASES[0].form;

  // Out-of-range values are clamped exactly like clampParams in /dca, with a note saying so.
  const wide = Sim.simulatorDemoView({ ...base, amount: "2000000", years: "80", returnPct: "-150", feePct: "9", inflationPct: "40", crashSize: "99", crashYear: "70" });
  assert(wide.ok);
  const expected = bot.clampParams({ weeklyAmount: 2000000, years: 80, annualReturnPct: -150, annualFeePct: 9, inflationPct: 40, frequency: "weekly", shockPct: -99, shockYear: 70 });
  assert.deepStrictEqual(plain(wide.params), plain(expected));
  assert.deepStrictEqual(Object.keys(wide.notes).sort(), ["amount", "crashSize", "crashYear", "feePct", "inflationPct", "returnPct", "years"]);
  assert(wide.notes.years.includes("50"), wide.notes.years);
  assert(wide.notes.crashYear.includes("end of the plan"), wide.notes.crashYear);

  // A crash year after the plan ends moves to the last year, as clampParams does in Telegram.
  const late = Sim.simulatorDemoView({ ...base, crashYear: "12" });
  assert.strictEqual(late.params.shockYear, 10);
  assert.deepStrictEqual(plain(late.params), plain(bot.parseDcaCommand("/dca 100 10 7 shock -30 at 12")));

  // Telegram falls back to defaults for unreadable text; the form says what is wrong instead.
  for (const [field, text] of [["amount", "abc"], ["years", ""], ["returnPct", "7%"], ["feePct", "1e2"], ["crashYear", "three"], ["amount", "1,000"], ["amount", "-5"]]) {
    const r = Sim.simulatorDemoView({ ...base, [field]: text });
    assert.strictEqual(r.ok, false, `${field} ${text}`);
    assert.deepStrictEqual(Object.keys(r.errors), [field], `${field} ${text}`);
  }
  // Phone input with one reading is read and reported; signs work where the bot allows them.
  const phone = Sim.simulatorDemoView({ ...base, amount: "100,50", returnPct: "-2", crashSize: "-30" });
  assert(phone.ok);
  assert.strictEqual(phone.params.weeklyAmount, 100.5);
  assert.strictEqual(phone.notes.amount, "Read as 100.5");
  assert.strictEqual(phone.params.annualReturnPct, -2);
  assert.strictEqual(phone.params.shockPct, -30);
  assert.strictEqual(phone.notes.crashSize, "Read as a 30% drop");
});

test("Simulator labels nominal and inflation-adjusted results apart, in en-US", () => {
  const Sim = loadDemoSimulator();
  const v = Sim.simulatorDemoView({ ...SIM_PARITY_CASES[0].form, currency: "chf" }).view;
  assert.strictEqual(v.contributed, "CHF 52,000");
  assert.strictEqual(v.ending, "CHF 66,043");
  assert.strictEqual(v.crash.withoutCrash, "CHF 74,380");
  assert.strictEqual(v.crash.cost, "CHF 8,337");
  assert.strictEqual(v.crash.costPct, 11.2);
  assert.strictEqual(v.inflationAdjusted, "CHF 49,142");
  assert.strictEqual(Sim.simulatorDemoView({ ...SIM_PARITY_CASES[0].form, currency: "__proto__" }).view.contributed, "$52,000");

  const html = demoFs.readFileSync("./demo/index.html", "utf8");
  assert(/Ending balance <span class="tag">nominal<\/span>/.test(html));
  assert(/In today's money <span class="tag">inflation-adjusted<\/span>/.test(html));
  assert((html.match(/Illustrative results <span class="muted">· not a prediction<\/span>/g) || []).length === 2, "both tabs say illustrative");
  // The chart starts at zero and ends at the plan's own totals.
  const r = Sim.simulatorDemoView(SIM_PARITY_CASES[1].form);
  const pts = r.view.chart.points;
  assert.deepStrictEqual(plain(pts[0]), { year: 0, contributed: 0, balance: 0, noCrash: 0 });
  assert.strictEqual(pts.at(-1).year, 20);
  assert.strictEqual(pts.at(-1).contributed, r.sim.contributed);
  assert.strictEqual(pts.at(-1).balance, r.sim.finalValue);
  assert(pts.length <= 122);
});

/**
 * Check that a Simulator chart plots the crash at the simulated period: the points just
 * before and at the crash are kept, the marker sits there, and the final point remains.
 */
function assertCrashCharted(name, result, expectedPeriod, perYear) {
  const { sim, comparison, view } = result;
  const pts = view.chart.points;
  const yearOf = (period) => period / perYear;
  assert.strictEqual(sim.shockPeriod, expectedPeriod, `${name}: simulated crash period`);
  assert.strictEqual(view.chart.crashYear, yearOf(expectedPeriod), `${name}: marker at the crash period`);

  const at = pts.findIndex((pt) => pt.year === yearOf(expectedPeriod));
  assert(at > 0, `${name}: crash period ${expectedPeriod} is plotted`);
  const before = pts[at - 1];
  assert.strictEqual(before.year, yearOf(expectedPeriod - 1), `${name}: the period just before the crash is the previous point`);
  assert.strictEqual(before.balance, sim.series[expectedPeriod - 2]);
  assert.strictEqual(pts[at].balance, sim.series[expectedPeriod - 1]);
  // One period: one contribution and one period of return, then the crash. The drop is drawn there.
  assert(pts[at].balance < before.balance * 0.8, `${name}: the drop happens between these two points`);
  // The no-crash overlay is plotted at the same periods, from the unchanged comparison.
  assert.strictEqual(before.noCrash, comparison.sim.series[expectedPeriod - 2]);
  assert.strictEqual(pts[at].noCrash, comparison.sim.series[expectedPeriod - 1]);
  // Final point kept; points stay in order and few.
  assert.strictEqual(pts.at(-1).year, sim.params.years);
  assert.strictEqual(pts.at(-1).balance, sim.finalValue);
  assert.strictEqual(pts.at(-1).noCrash, comparison.sim.finalValue);
  assert(pts.every((pt, i) => i === 0 || pt.year > pts[i - 1].year), `${name}: points in order`);
  assert(pts.length <= 124, `${name}: ${pts.length} points`);
}

test("Simulator chart keeps the actual crash week in a 50-year weekly plan", () => {
  const Sim = loadDemoSimulator();
  const form = { amount: "100", cadence: "weekly", years: "50", returnPct: "7", feePct: "0", inflationPct: "3", crash: true, crashSize: "30", crashYear: "3" };
  const result = Sim.simulatorDemoView(form);
  assert(result.ok);
  // 2600 weeks sampled every 22: weeks 154 and 176 are sampled, the crash in week 156 is not.
  assert.strictEqual(result.sim.series.length, 2600);
  assertCrashCharted("50y weekly", result, 156, 52);
  // The simulation itself is the bot's, unchanged.
  const telegram = bot.parseDcaCommand("/dca 100 50 7 shock -30 at 3");
  assert.deepStrictEqual(simNumbers(result.sim), simNumbers(bot.simulateDCA(telegram)));
  assert.strictEqual(bot.simulateDCA(telegram).shockPeriod, 156);
  assert.deepStrictEqual(simNumbers(result.comparison.sim), simNumbers(bot.simulateDCA(bot.parseDcaCommand("/dca 100 50 7"))));
});

test("Simulator chart places a fractional-year monthly crash at its simulated month", () => {
  const Sim = loadDemoSimulator();
  // 35 years monthly = 420 months sampled every 4 (indices 3, 7, 11, ...). A crash at year 7.3
  // is applied in month floor(7.3 * 12) = 87 (index 86), so it and month 86 fall between samples.
  const form = { amount: "500", cadence: "monthly", years: "35", returnPct: "8", feePct: "0.25", inflationPct: "3", crash: true, crashSize: "40", crashYear: "7.3" };
  const result = Sim.simulatorDemoView(form);
  assert(result.ok);
  assertCrashCharted("35y monthly, crash at 7.3", result, 87, 12);
  assert.strictEqual(result.view.chart.crashYear, 7.25, "marker at month 87, not at the typed 7.3");
  assert.strictEqual(result.view.crash.year, 7.3, "the typed crash year is still what the text reports");
  assert.deepStrictEqual(simNumbers(result.sim), simNumbers(bot.simulateDCA(bot.parseDcaCommand("/dca 500 35 8 monthly fee 0.25 shock -40 at 7.3"))));

  // A crash in the first period: the point before it is the starting point.
  const first = Sim.simulatorDemoView({ ...form, crashYear: "0" });
  assert.strictEqual(first.sim.shockPeriod, 1);
  assert.strictEqual(first.view.chart.points[1].year, 1 / 12);
  assert.strictEqual(first.view.chart.crashYear, 1 / 12);
  // A crash year past the end is clamped to the last month; that month is the final point.
  const last = Sim.simulatorDemoView({ ...form, crashYear: "40" });
  assert.strictEqual(last.sim.shockPeriod, 420);
  assert.strictEqual(last.view.chart.crashYear, 35);
  assert.strictEqual(last.view.chart.points.at(-1).balance, last.sim.finalValue);
  assert.strictEqual(last.view.chart.points.at(-2).year, 419 / 12);
  // No crash: no marker.
  assert.strictEqual(Sim.simulatorDemoView({ ...form, crash: false }).view.chart.crashYear, null);
});

// README example

test("README Base example matches the weekly simulation and no-crash comparison", () => {
  const readme = demoFs.readFileSync(require.resolve("./README.md"), "utf8");
  const section = (heading) => readme.split(heading)[1].split(/^#/m)[0];
  const intro = section("## What does a crash change?");
  const table = section("### Example output structure");
  const result = simulateDCA(PRESETS.base);
  const baseline = simulateDCA({ ...PRESETS.base, shockPct: null, shockYear: null });
  const money = (value) => formattingModule.formatMoney(value, "usd", { CURRENCIES, locale: "en-US" });
  const difference = baseline.finalValue - result.finalValue;
  const percent = (100 * difference / baseline.finalValue).toFixed(1);
  const roi = (100 * result.gains / result.contributed).toFixed(1);

  const p = result.params;
  const command = intro.match(/`(\/dca [^`]+)`/);
  assert(command, "Missing Telegram quickstart command");
  assert.deepStrictEqual(parseDcaCommand(command[1]), p, "Telegram command must reproduce the Base plan");
  assert.strictEqual(p.frequency, "weekly");
  assert(intro.includes(`${money(p.weeklyAmount)} a week for ${p.years} years`));
  assert(intro.includes("weekly mode"));
  const recovery = `${result.recoveryWeeks} weeks`;
  assert(intro.includes(recovery), "Show recovery in weeks in the introduction");
  assert(table.includes(`| Recovery time | ${recovery} `), "Show recovery in weeks in the table");
  assert(table.includes(`Weekly: ${money(p.weeklyAmount)}`), "Show the weekly contribution in the header");

  const figures = (text) => text.match(/-?\$?\d+(?:,\d{3})*(?:\.\d+)?%?/g);
  const inputs = [money(p.weeklyAmount), String(p.years), p.annualReturnPct + "%"];
  assert.deepStrictEqual(figures(intro), [
    ...inputs, Math.abs(p.shockPct) + "%", String(p.shockYear),
    money(result.finalValue), money(baseline.finalValue), money(difference), String(result.recoveryWeeks),
    String(p.weeklyAmount), String(p.years), String(p.annualReturnPct), String(p.shockPct), String(p.shockYear)
  ]);

  const rows = table.split(/\r?\n/);
  const expected = [
    ["Header", inputs],
    ["Shock", [p.shockPct + "%", String(p.shockYear)]],
    ["Total contributed", [money(result.contributed)]],
    ["Final balance (nominal)", [money(result.finalValue)]],
    ["Gains", [money(result.gains), roi + "%"]],
    ["Maximum drawdown", [result.maxDrawdownPct.toFixed(1) + "%"]],
    ["Real balance after " + p.inflationPct + "% annual inflation", [money(result.inflationAdjusted)]],
    ["Crash impact (Simulator)", [money(difference), percent + "%", money(baseline.finalValue)]],
    ["Recovery time", [String(result.recoveryWeeks)]]
  ];
  for (const [label, values] of expected) {
    const row = rows.find((line) => line.startsWith("| " + label + " |"));
    assert(row, label);
    assert.deepStrictEqual(figures(row.split("|")[2]), values, label);
  }
});

// Browser demo navigation

test("Demo page: Simulator is the default tab, tabs run Simulator, Coach, Replay, Compare, and every asset path is relative", () => {
  const html = demoFs.readFileSync("./demo/index.html", "utf8");
  const tabs = [...html.matchAll(/<button[^>]*role="tab"[^>]*>/g)].map((m) => m[0]);
  assert.deepStrictEqual(tabs.map((t) => /data-hash="([^"]+)"/.exec(t)[1]), ["simulator", "coach", "replay", "compare"]);
  assert(/id="tab-simulator"[^>]*aria-selected="true"/.test(html), "Simulator selected at the page's own URL");
  assert(!/id="tab-simulator"[^>]*tabindex/.test(html) && tabs.slice(1).every((t) => /aria-selected="false"[^>]*tabindex="-1"/.test(t)), "only the selected tab is in the tab order");
  assert(!/id="panel-simulator"[^>]*hidden/.test(html), "Simulator panel is visible at first");
  assert(/id="panel-coach"[^>]*hidden/.test(html) && /id="panel-replay"[^>]*hidden/.test(html) && /id="panel-compare"[^>]*hidden/.test(html), "the other panels are hidden until chosen");
  assert.deepStrictEqual([...html.matchAll(/<section class="panel" id="(panel-[a-z]+)"/g)].map((m) => m[1]), ["panel-simulator", "panel-coach", "panel-replay", "panel-compare"], "panels follow the tab order");
  const assets = [...html.matchAll(/\s(?:src|href)="([^"]+)"/g)].map((m) => m[1]).filter((u) => !u.startsWith("https://t.me/"));
  assert.deepStrictEqual(assets, ["apple-touch-icon.png", "favicon.svg", "apple-touch-icon.png", "styles.css", "demo-core.js", "replay-data.js", "compare-data.js", "export.js", "tabs.js", "presets.js", "app.js", "simulator.js", "replay.js", "compare.js"]);
  for (const name of assets) assert(demoFs.existsSync(`./demo/${name}`) || ["demo-core.js", "replay-data.js", "compare-data.js", "presets.js"].includes(name), name);
  // An icon the page names itself, so browsers do not ask for /favicon.ico at the domain root.
  assert(/<link rel="icon" href="favicon\.svg" type="image\/svg\+xml"/.test(html) && /<link rel="apple-touch-icon" href="apple-touch-icon\.png">/.test(html));
  const touchIcon = demoFs.readFileSync("./demo/apple-touch-icon.png");
  assert.deepStrictEqual([touchIcon.toString("latin1", 1, 4), touchIcon.readUInt32BE(16), touchIcon.readUInt32BE(20)], ["PNG", 180, 180]);
  assert(/^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg"/.test(demoFs.readFileSync("./demo/favicon.svg", "utf8")));
  // The page may show images from itself and from blob: URLs it makes (the image preview), nothing else.
  assert(/img-src 'self' blob:;/.test(html) && /default-src 'none'/.test(html) && !/connect-src|data:/.test(html));
  // The built page has exactly those files.
  const { buildDemo } = require("./scripts/build-demo");
  const out = buildDemo(require("path").join(require("os").tmpdir(), `dca-demo-test-${process.pid}`));
  assert.deepStrictEqual(demoFs.readdirSync(out).sort(), ["app.js", "apple-touch-icon.png", "compare-data.js", "compare.js", "demo-core.js", "export.js", "favicon.svg", "index.html", "presets.js", "replay-btc-usd-100-weekly-5y.svg", "replay-data.js", "replay.js", "simulator.js", "styles.css", "tabs.js"]);
  demoFs.rmSync(out, { recursive: true, force: true });
});

/** Run demo/tabs.js against a tiny fake page, to test deep links and keyboard navigation. */
function loadTabsPage(hash) {
  const names = ["simulator", "coach", "replay", "compare"];
  const panels = {};
  const listeners = {};
  const tabs = names.map((name) => {
    panels[`panel-${name}`] = { hidden: true };
    const attrs = { "data-hash": name, "aria-controls": `panel-${name}`, "aria-selected": "false" };
    const tab = {
      name, tabIndex: -1, listeners: {}, focused: false,
      getAttribute: (k) => attrs[k], setAttribute: (k, v) => { attrs[k] = v; },
      addEventListener: (type, fn) => { tab.listeners[type] = fn; },
      focus: () => { tab.focused = true; }
    };
    return tab;
  });
  const page = {
    tabs, panels, urls: [],
    location: { hash, pathname: "/dca-shock-bot/", search: "" },
    key(tab, key) {
      let prevented = false;
      tab.listeners.keydown({ key, preventDefault: () => { prevented = true; } });
      return prevented;
    },
    selected: () => tabs.filter((t) => t.getAttribute("aria-selected") === "true").map((t) => t.name),
    visible: () => Object.entries(panels).filter(([, p]) => !p.hidden).map(([id]) => id),
    changeHash(next) { page.location.hash = next; listeners.hashchange(); }
  };
  const sandbox = {
    document: { querySelectorAll: () => tabs, getElementById: (id) => panels[id], dispatchEvent: () => {} },
    window: { addEventListener: (type, fn) => { listeners[type] = fn; } },
    location: page.location,
    history: { replaceState: (a, b, url) => { page.urls.push(url); page.location.hash = url.includes("#") ? url.slice(url.indexOf("#")) : ""; } },
    CustomEvent: function CustomEvent() {}
  };
  demoVm.runInNewContext(demoFs.readFileSync("./demo/tabs.js", "utf8"), sandbox, { filename: "tabs.js" });
  return page;
}

test("Demo tabs: the page opens on Simulator, #simulator, #coach, #replay, #compare and shared comparisons are deep links", () => {
  for (const [hash, tab] of [["", "simulator"], ["#simulator", "simulator"], ["#coach", "coach"], ["#replay", "replay"], ["#replay=whatif&asset=eth&amount=100&freq=monthly&from=2020-03", "replay"], ["#replay=nope", "replay"], ["#replayed", "simulator"], ["#compare", "compare"], ["#compare=bear&assets=btc,eth&amount=100&cadence=weekly", "compare"], ["#compared", "simulator"], ["#nope", "simulator"], ["#preset=bull", "simulator"], ["#preset=nope", "simulator"]]) {
    const page = loadTabsPage(hash);
    assert.deepStrictEqual(page.selected(), [tab], `hash "${hash}"`);
    assert.deepStrictEqual(page.visible(), [`panel-${tab}`], `only the ${tab} panel shows for "${hash}"`);
    assert.strictEqual(page.tabs.find((t) => t.name === tab).tabIndex, 0);
    assert.strictEqual(page.location.hash, hash, "opening a link does not rewrite it");
  }
  const page = loadTabsPage("#replay");
  page.changeHash("#coach");
  assert.deepStrictEqual(page.selected(), ["coach"], "following a link inside the page switches tabs");
});

test("Demo tabs: arrow keys, Home and End move between tabs; Simulator keeps the clean URL", () => {
  const page = loadTabsPage("");
  const [sim, coach, replay, compare] = page.tabs;
  assert(page.key(sim, "ArrowRight"), "arrow keys are handled");
  assert.deepStrictEqual(page.selected(), ["coach"]);
  assert(coach.focused, "focus follows the keyboard");
  assert.strictEqual(page.location.hash, "#coach");
  page.key(coach, "ArrowRight");
  assert.deepStrictEqual(page.selected(), ["replay"]);
  assert.strictEqual(page.location.hash, "#replay");
  page.key(replay, "ArrowRight");
  assert.deepStrictEqual(page.selected(), ["compare"]);
  assert.strictEqual(page.location.hash, "#compare");
  page.key(compare, "ArrowRight");
  assert.deepStrictEqual(page.selected(), ["simulator"], "wraps to the first tab");
  assert.strictEqual(page.urls[page.urls.length - 1], "/dca-shock-bot/", "Simulator goes back to the page's own URL");
  page.key(sim, "ArrowLeft");
  assert.deepStrictEqual(page.selected(), ["compare"], "wraps to the last tab");
  page.key(compare, "Home");
  assert.deepStrictEqual(page.selected(), ["simulator"]);
  page.key(sim, "End");
  assert.deepStrictEqual(page.selected(), ["compare"]);
  assert(!page.key(sim, "a"), "other keys are left alone");
});

// ─────────────────────────────────────────────────────────────────────────────
// Historical replay (src/replay/, data/replay/, demo #replay tab)
// ─────────────────────────────────────────────────────────────────────────────

const { checkWeeklySeries, replayWeekly } = require("./src/replay/replay");
const { importCoinMetrics, formatDataset, addDays: replayAddDays } = require("./scripts/import-coinmetrics");
const { loadReplayData, buildReplayDataScript, buildReplayCharts } = require("./scripts/build-demo");

/** Checked-out text with CRLF line endings turned into LF; nothing else changes. */
function replayFileLf(text) {
  return text.replace(/\r\n/g, "\n");
}

function weeklyFixture(from, prices) {
  return { prices: prices.map((p, i) => [replayAddDays(from, 7 * i), p]) };
}

test("Replay: one buy per week, each at that week's price, inclusive of both ends", () => {
  const ds = weeklyFixture("2024-01-01", [100, 50, 200, 100]);
  const r = replayWeekly(ds, { amount: 100, from: "2024-01-08", to: "2024-01-22" });
  assert(r.ok, r.error);
  assert.strictEqual(r.buys, 3);
  assert.strictEqual(r.contributed, 300);
  assert.strictEqual(r.units, 2 + 0.5 + 1);
  assert.strictEqual(r.endPrice, 100);
  assert.strictEqual(r.endingValue, 350);
  assert.strictEqual(r.gain, 50);
  assertClose(r.gainPct, 50 / 3, 1e-9);
  assertClose(r.averageCost, 300 / 3.5, 1e-9);
  assert.deepStrictEqual(r.weeks.map((w) => w.date), ["2024-01-08", "2024-01-15", "2024-01-22"]);
  assert.deepStrictEqual(r.weeks.map((w) => w.contributed), [100, 200, 300]);
  assert.deepStrictEqual(r.priceDrawdown, { pct: -50, peakDate: "2024-01-15", troughDate: "2024-01-22" });
});

test("Replay: refuses gaps, unsorted or duplicate weeks, bad prices and dates outside the data", () => {
  const ok = weeklyFixture("2024-01-01", [1, 2, 3]).prices;
  assert(checkWeeklySeries(ok).ok);
  const gap = [ok[0], ok[2]];
  assert(/Missing week after 2024-01-01.*Gaps are not filled in/.test(checkWeeklySeries(gap).error));
  assert(!checkWeeklySeries([ok[1], ok[0]]).ok, "unsorted");
  assert(!checkWeeklySeries([ok[0], ok[0]]).ok, "duplicate");
  assert(!checkWeeklySeries([["2024-01-01", 0]]).ok, "zero price");
  assert(!checkWeeklySeries([["2024-02-30", 1]]).ok, "impossible date");
  assert(!checkWeeklySeries([]).ok);
  assert(!replayWeekly({ prices: gap }, { amount: 1, from: "2024-01-01", to: "2024-01-15" }).ok);
  const ds = { prices: ok };
  assert(/start date 2023-12-25/.test(replayWeekly(ds, { amount: 1, from: "2023-12-25", to: "2024-01-15" }).error));
  assert(/end date 2024-01-22/.test(replayWeekly(ds, { amount: 1, from: "2024-01-01", to: "2024-01-22" }).error));
  assert(!replayWeekly(ds, { amount: 0, from: "2024-01-01", to: "2024-01-15" }).ok);
  assert(!replayWeekly(ds, { amount: NaN, from: "2024-01-01", to: "2024-01-15" }).ok);
  assert(!replayWeekly(ds, { amount: 1, from: "2024-01-15", to: "2024-01-01" }).ok);
});

test("Replay importer: keeps every 7th day's price unchanged and never fills a gap", () => {
  const sha = "f1a36afb962731c387bb03982758ab0103063da5";
  const csv = "time,AdrActCnt,PriceUSD\n2024-01-01,5,100.5\n2024-01-02,5,101\n2024-01-08,5,90.25\n2024-01-15,5,120\n";
  const ds = importCoinMetrics(csv, { asset: "btc", commit: sha, from: "2024-01-01", to: "2024-01-15" });
  assert.deepStrictEqual(ds.prices, [["2024-01-01", 100.5], ["2024-01-08", 90.25], ["2024-01-15", 120]]);
  assert.strictEqual(ds.source.commit, sha);
  assert.strictEqual(ds.license.name, "CC BY-NC 4.0");
  assert.deepStrictEqual(JSON.parse(formatDataset(ds)), ds, "formatted JSON round-trips");
  const holed = csv.replace("2024-01-08,5,90.25", "2024-01-08,5,");
  assert.throws(() => importCoinMetrics(holed, { asset: "btc", commit: sha, from: "2024-01-01", to: "2024-01-15" }), /2024-01-08; nothing is filled in/);
  assert.throws(() => importCoinMetrics(csv, { asset: "btc", commit: "f1a36af", from: "2024-01-01", to: "2024-01-15" }), /40-character/);
  assert.throws(() => importCoinMetrics(csv, { asset: "btc", commit: sha, from: "2024-01-01", to: "2024-01-10" }), /whole number of weeks/);
  assert.throws(() => importCoinMetrics(csv, { asset: "__proto__", commit: sha, from: "2024-01-01", to: "2024-01-15" }), /Unknown asset/);
});

test("Replay data: BTC/USD is 261 consecutive Mondays with source, commit and license", () => {
  const data = loadReplayData();
  const ds = data.datasets["btc-usd"];
  assert(ds, "btc-usd dataset");
  assert(checkWeeklySeries(ds.prices).ok);
  assert.strictEqual(ds.prices.length, 261);
  assert.strictEqual(ds.prices[0][0], "2021-01-04");
  assert.strictEqual(ds.prices[260][0], "2025-12-29");
  for (const [date] of ds.prices) assert.strictEqual(new Date(`${date}T00:00:00Z`).getUTCDay(), 1, `${date} is a Monday`);
  assert.strictEqual(ds.priceType, "price-only");
  assert.strictEqual(ds.source.url, "https://github.com/coinmetrics/data");
  assert.strictEqual(ds.source.file, "csv/btc.csv");
  assert.strictEqual(ds.source.column, "PriceUSD");
  assert(/^[0-9a-f]{40}$/.test(ds.source.commit));
  assert.strictEqual(ds.license.name, "CC BY-NC 4.0");
  assert.strictEqual(ds.license.attribution, "Coin Metrics, Inc.");
  // The committed file is exactly what the importer writes. Git on Windows may check it out
  // with CRLF line endings; only those are normalized, every other byte must match.
  const committed = demoFs.readFileSync("./data/replay/btc-usd.json", "utf8");
  assert.strictEqual(replayFileLf(committed), formatDataset(ds));
  // A CRLF checkout passes, but a real change to the data still fails.
  const expected = formatDataset(ds);
  assert.strictEqual(replayFileLf(committed.replace(/\r?\n/g, "\r\n")), expected, "CRLF copy passes");
  const changed = {
    price: committed.replace('["2021-01-04",31802.1467136178]', '["2021-01-04",31802.1467136179]'),
    date: committed.replace('["2025-12-29",', '["2025-12-30",'),
    commit: committed.replace(ds.source.commit, "0".repeat(40)),
    license: committed.replace('"CC BY-NC 4.0"', '"CC BY 4.0"'),
    attribution: committed.replace('"Coin Metrics, Inc."', '"Coin Metrics"')
  };
  for (const [what, text] of Object.entries(changed)) {
    assert.notStrictEqual(text, committed, `fixture changes the ${what}`);
    assert.notStrictEqual(replayFileLf(text.replace(/\r?\n/g, "\r\n")), expected, `a changed ${what} is caught in a CRLF copy`);
  }
  // Every example points at a dataset and at dates it holds.
  for (const ex of data.examples) {
    assert(Object.prototype.hasOwnProperty.call(data.datasets, ex.dataset), ex.id);
    assert(replayWeekly(data.datasets[ex.dataset], ex).ok, ex.id);
  }
  // The data script the page loads carries the license note and the same data.
  const script = buildReplayDataScript(data);
  assert(/Not MIT licensed/.test(script.slice(0, 300)), "license header on the data script");
  const sandbox = { window: {} };
  demoVm.runInNewContext(script, sandbox);
  assert.deepStrictEqual(JSON.parse(JSON.stringify(sandbox.window.DcaReplayData)), data);
});

test("Replay example: BTC/USD, $100 every Monday for five years, pinned result", () => {
  const sandbox = {};
  demoVm.runInNewContext(buildCoachBundle(), sandbox, { filename: "demo-core.js" });
  const r = sandbox.DcaReplay.replayExampleView(loadReplayData(), "btc-usd-100-weekly-5y");
  assert(r.ok, r.error);
  assert.strictEqual(r.result.buys, 261);
  assert.strictEqual(r.result.contributed, 26100);
  assertClose(r.result.units, 0.6478181531357123, 1e-12);
  assertClose(r.result.endingValue, 56446.67, 0.01);
  assertClose(r.result.averageCost, 40289.08, 0.01);
  assert.strictEqual(r.result.priceDrawdown.peakDate, "2021-11-08");
  assert.strictEqual(r.result.priceDrawdown.troughDate, "2022-11-21");
  const v = r.view;
  assert.strictEqual(v.subtitle, "$100 every Monday · 4 Jan 2021 – 29 Dec 2025 · 261 weekly buys");
  assert.strictEqual(v.contributed, "$26,100");
  assert.strictEqual(v.endingValue, "$56,447");
  assert.strictEqual(v.gainPct, "+116.3%");
  assert.strictEqual(v.url, "https://waltermustang.github.io/dca-shock-bot/#replay");
  assert(!sandbox.DcaReplay.replayExampleView(loadReplayData(), "nope").ok);
  assert(!sandbox.DcaReplay.replayExampleView(loadReplayData(), "__proto__").ok);
});

test("Replay chart: the download states dates, amount, source, license, result and demo URL", () => {
  const charts = buildReplayCharts(loadReplayData());
  assert.strictEqual(charts.length, 1);
  const { file, svg } = charts[0];
  assert.strictEqual(file, "replay-btc-usd-100-weekly-5y.svg");
  assert.strictEqual(buildReplayCharts(loadReplayData())[0].svg, svg, "deterministic");
  for (const text of ["4 Jan 2021", "29 Dec 2025", "$100 every Monday", "261 weekly buys", "Coin Metrics", "PriceUSD",
    "CC BY-NC 4.0", "f1a36af", "$26,100", "$56,447", "+$30,347", "+116.3%", "0.6478 BTC", "Historical, not a prediction",
    "waltermustang.github.io/dca-shock-bot/#replay"]) {
    assert(svg.includes(text), `chart shows ${text}`);
  }
  assert(/^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg"/.test(svg));
  assert(!/<script|href=|xlink|<image|url\(|@import/i.test(svg), "no scripts or outside references");
});

test("Demo page: Replay has its own #replay tab and panel, hidden until chosen", () => {
  const html = demoFs.readFileSync("./demo/index.html", "utf8");
  assert(/id="tab-replay"[^>]*aria-controls="panel-replay"[^>]*aria-selected="false"[^>]*data-hash="replay"/.test(html));
  assert(/id="panel-replay"[^>]*hidden/.test(html));
  assert(/CC BY-NC 4\.0/.test(html), "license stated on the page");
  const replayPanel = html.slice(html.indexOf('id="panel-replay"'), html.indexOf('id="panel-compare"'));
  assert(/Historical result/.test(replayPanel) && !/Illustrative/.test(replayPanel), "Replay is labelled historical, not illustrative");
});

// Replay calculator: "What if I had DCA'd?" (src/replay/demo.js, demo/replay.js)
const { replayMonthly } = require("./src/replay/replay");
const whatIf = require("./src/replay/demo");
const whatIfData = () => ({ weekly: loadReplayData(), monthly: require("./scripts/build-demo").loadCompareData() });
const ETH_FORM = { asset: "eth", amount: "100", freq: "monthly", from: "2020-03" };

test("What if: monthly buys on a tiny series, worked out by hand", () => {
  const ds = { id: "x", prices: [["2024-01", 40], ["2024-02", 50], ["2024-03", 20], ["2024-04", 100]] };
  // From February: 100/50 + 100/20 + 100/100 = 2 + 5 + 1 = 8 units, worth 800 at the last price.
  const r = replayMonthly(ds, { amount: 100, from: "2024-02" });
  assert(r.ok, r.error);
  assert.deepStrictEqual([r.from, r.to, r.buys, r.contributed, r.units, r.endingValue, r.gain, r.averageCost], ["2024-02", "2024-04", 3, 300, 8, 800, 500, 37.5]);
  assertClose(r.gainPct, 500 / 3, 1e-9);
  assertClose(r.priceDrawdown.pct, -60, 1e-9);
  assert.deepStrictEqual([r.priceDrawdown.peakDate, r.priceDrawdown.troughDate], ["2024-02", "2024-03"]);
  assert.deepStrictEqual(r.weeks.map((w) => [w.date, w.contributed, w.value]), [["2024-02", 100, 100], ["2024-03", 200, 140], ["2024-04", 300, 800]]);

  assert(!replayMonthly(ds, { amount: 100, from: "2023-12" }).ok, "a start before the data is refused, not moved");
  assert(!replayMonthly(ds, { amount: 100, from: "2024-04" }).ok, "one month is no window");
  assert(!replayMonthly(ds, { amount: 0, from: "2024-01" }).ok);
  assert(!replayMonthly({ id: "x", prices: ds.prices.filter((_, i) => i !== 2) }, { amount: 100, from: "2024-01" }).ok, "a gap is refused, not filled");
});

test("What if: every asset from its own prices, ETH from March 2020 recomputed from the data file", () => {
  const data = whatIfData();
  for (const [asset, from] of [["btc", "2020-01"], ["eth", "2020-03"], ["sol", "2020-05"], ["sp500", "2025-11"]]) {
    const r = whatIf.whatIfView(data, { asset, amount: "100", freq: "monthly", from });
    assert(r.ok, JSON.stringify(r.errors));
    const prices = data.monthly[asset].prices.filter(([m]) => m >= from).map(([, p]) => p);
    const units = prices.reduce((sum, p) => sum + 100 / p, 0);
    assert.strictEqual(r.result.buys, prices.length);
    assertClose(r.result.units, units, units * 1e-12);
    assertClose(r.result.endingValue, units * prices[prices.length - 1], 1e-6 * units * prices[prices.length - 1]);
    assert(r.view.chartSvg.includes(data.monthly[asset].license.attribution) && r.view.chartSvg.includes(data.monthly[asset].license.name), `${asset} chart keeps its credit`);
  }
  const { view } = whatIf.whatIfView(data, ETH_FORM);
  assert.strictEqual(view.subtitle, "$100 every month · Mar 2020 – Dec 2025 · 70 monthly buys");
  assert.deepStrictEqual([view.contributed, view.endingValue, view.gain, view.gainPct, view.units], ["$7,000", "$19,127", "+$12,127", "+173.2%", "6.3377 ETH"]);
  assert.strictEqual(view.chartFile, "replay-eth-monthly-from-2020-03.svg");
});

test("What if: the default form is the fixed example, chart file included", () => {
  const data = whatIfData();
  const r = whatIf.whatIfView(data, whatIf.WHATIF_DEFAULT_FORM);
  assert(r.ok, JSON.stringify(r.errors));
  const fixed = whatIf.replayExampleView(data.weekly, "btc-usd-100-weekly-5y");
  assert.deepStrictEqual(r.view, fixed.view);
  const later = whatIf.whatIfView(data, { ...whatIf.WHATIF_DEFAULT_FORM, from: "2022-02" });
  assert.strictEqual(later.result.from, "2022-02-07", "weekly starts on the month's first Monday");
  assert.strictEqual(later.view.chartFile, "replay-btc-weekly-from-2022-02.svg");
});

test("What if: weekly is for BTC only", () => {
  const data = whatIfData();
  for (const asset of ["eth", "sol", "sp500"]) {
    const form = { asset, amount: "100", freq: "weekly", from: "2022-01" };
    assert(/BTC only/.test(whatIf.whatIfView(data, form).errors.freq), asset);
    assert.strictEqual(whatIf.whatIfFromHash(`#replay=whatif&asset=${asset}&amount=100&freq=weekly&from=2022-01`, data), null);
  }
  assert(whatIf.whatIfView(data, { asset: "btc", amount: "100", freq: "weekly", from: "2022-01" }).ok);
  // A fork that removed the weekly file gets a message, not a crash, and monthly buys still work.
  data.weekly = { datasets: {}, examples: [] };
  assert(/no weekly prices/.test(whatIf.whatIfView(data, whatIf.WHATIF_DEFAULT_FORM).errors.freq));
  assert(whatIf.whatIfView(data, ETH_FORM).ok);
});

test("What if: clear messages for the start month and the amount", () => {
  const data = whatIfData();
  const errors = (changes) => { const r = whatIf.whatIfView(data, { ...ETH_FORM, ...changes }); return r.ok ? {} : r.errors; };
  assert.deepStrictEqual(errors({ asset: "sol" }), { from: "SOL prices begin in May 2020. Start then or later." });
  assert.deepStrictEqual(errors({ asset: "btc", freq: "weekly" }), { from: "Weekly BTC prices begin in Jan 2021. Start then or later, or switch to monthly." });
  assert.deepStrictEqual(errors({ from: "2025-12" }), { from: "Too close to the end of the data (Dec 2025). Start in Nov 2025 or earlier." });
  assert.deepStrictEqual(errors({ from: "2025-11" }), {});
  for (const from of ["", "2020-13", "2020", undefined]) assert(errors({ from }).from, String(from));
  for (const amount of ["0", "0.99", "1000001"]) assert.strictEqual(errors({ amount }).amount, "Use an amount from $1 to $1,000,000.", amount);
  for (const amount of ["", "abc", "-5", "1,125"]) assert(errors({ amount }).amount, amount);
  assert(errors({ asset: "__proto__" }).asset);
});

test("What if: small and huge plans stay readable", () => {
  const data = whatIfData();
  const small = whatIf.whatIfView(data, { asset: "btc", amount: "1", freq: "monthly", from: "2025-11" }).view;
  assert(Number(small.units.split(" ")[0]) > 0, small.units);
  assert.strictEqual(small.contributed, "$2.00");
  assert(small.chartSvg.includes(">Nov 2025<") && small.chartSvg.includes(">Dec 2025<"), "a short window labels its months");
  const axis = [...small.chartSvg.matchAll(/text-anchor="end">\$(\d+)</g)].map((m) => m[1]);
  assert.strictEqual(new Set(axis).size, axis.length, "no repeated axis labels");
  assert(whatIf.whatIfView(data, { asset: "sol", amount: "1000000", freq: "monthly", from: "2020-05" }).ok);
});

test("What if link: round trip, with only the page's origin and path besides", () => {
  const data = whatIfData();
  const page = { protocol: "https:", origin: "https://example.org", pathname: "/demo/", search: "?q=private", hash: "#x" };
  for (const form of [ETH_FORM, whatIf.WHATIF_DEFAULT_FORM, { asset: "sp500", amount: "12.5", freq: "monthly", from: "2024-07" }, { asset: "btc", amount: "1.1250", freq: "weekly", from: "2023-01" }]) {
    const r = whatIf.whatIfView(data, form);
    const url = whatIf.whatIfLink(r.values, page);
    assert(url.startsWith("https://example.org/demo/#replay=whatif&") && !url.includes("private"), url);
    const back = whatIf.whatIfFromHash(url.slice(url.indexOf("#")), data);
    assert(back, url);
    assert.deepStrictEqual(whatIf.whatIfView(data, back), r);
  }
  assert.strictEqual(whatIf.whatIfLink(whatIf.whatIfView(data, ETH_FORM).values, page), "https://example.org/demo/#replay=whatif&asset=eth&amount=100&freq=monthly&from=2020-03");
  assert(whatIf.whatIfLink(whatIf.whatIfView(data, ETH_FORM).values, { protocol: "file:", origin: "null", pathname: "/home/me/x" }).startsWith("https://waltermustang.github.io/dca-shock-bot/#replay="));
});

test("What if link: damaged or out-of-range links are refused", () => {
  const data = whatIfData();
  const good = "#replay=whatif&asset=eth&amount=100&freq=monthly&from=2020-03";
  assert(whatIf.whatIfFromHash(good, data));
  for (const hash of [null, undefined, "", "#replay", "#replay=", "#replay=whatif", "#replay=whatif&", "#replay=other&asset=eth&amount=100&freq=monthly&from=2020-03",
    good.slice(0, -1), good.replace("&from=2020-03", ""), good.replace("eth", "doge"), good.replace("eth", "__proto__"), good.replace("eth", "sol"),
    good.replace("100", "0"), good.replace("100", "1000001"), good.replace("100", "1e3"), good.replace("100", "-5"), good.replace("100", ""), good.replace("100", "<b>"),
    good.replace("monthly", "daily"), good.replace("2020-03", "2019-12"), good.replace("2020-03", "2025-12"), good.replace("2020-03", "2020-13"),
    `${good}&from=2020-04`, `${good}&__proto__=1`, `${good}&to=2021-01`, `${good}=1`, good + "0".repeat(300)]) {
    assert.strictEqual(whatIf.whatIfFromHash(hash, data), null, String(hash));
  }
});

// ─────────────────────────────────────────────────────────────────────────────
// Simulator "Download image" (src/sim/image.js, demo/simulator.js)
// ─────────────────────────────────────────────────────────────────────────────

const IMG_FORM = { amount: "137.25", cadence: "weekly", years: "10", returnPct: "7", feePct: "0", inflationPct: "2.5", crash: true, crashSize: "30", crashYear: "3", currency: "usd" };

function imageFor(form, options) {
  const Sim = loadDemoSimulator();
  const result = Sim.simulatorDemoView(form);
  assert(result.ok);
  const image = Sim.simulatorImage(result, options);
  assert(image.ok, image.error);
  return { Sim, result, image };
}

/** Every piece of visible text in an SVG string, plus its <title>. */
function svgTexts(svg) {
  return [...svg.matchAll(/<(?:text|title)\b[^>]*>([^<]*)<\/(?:text|title)>/g)].map((m) => m[1].replace(/&amp;/g, "&"));
}

test("Simulator image, private by default: no exact contribution, balance or currency amount anywhere", () => {
  for (const crash of [true, false]) {
    for (const currency of ["usd", "chf"]) {
      const form = { ...IMG_FORM, crash, currency };
      const { result, image } = imageFor(form);
      assert.strictEqual(image.amounts, false);
      const sim = result.sim;
      const exact = [sim.contributed, sim.finalValue, sim.inflationAdjusted, result.comparison && result.comparison.sim.finalValue, 137.25]
        .filter((v) => v !== null).flatMap((v) => [String(Math.round(v)), v.toFixed(2), Math.round(v).toLocaleString("en-US")]);
      const text = svgTexts(image.svg).join("\n");
      for (const needle of exact) assert(!image.svg.includes(needle), `SVG holds ${needle}`);
      assert(!/[$€£¥]|CHF|USD|EUR|GBP|JPY/.test(text), "no currency symbol or code in any text");
      assert(!/\d{1,3}(,\d{3})+/.test(text) && !/\d{4,}/.test(text), "no thousands-formatted or long numbers in any text");
      assert(!/<metadata|<desc|<script|<image|href=|data-|<style|\sstyle=/.test(image.svg), "no metadata, scripts, images or styles");
      assert(!/137|71370|2\.5/.test(text), "no contribution or inflation text");
      assert(/Illustrative, not a prediction/.test(text) && /waltermustang\.github\.io\/dca-shock-bot\/#simulator/.test(text));
      assert(/Index: money put in by the end = 100/.test(text) && /Exact amounts hidden/.test(text));
      assert(/7%\/yr return/.test(text) && /Weekly contributions for 10 years/.test(text), "assumptions and timeline");
      assert.strictEqual(/Same plan|Crash effect/.test(text), crash, "comparison wording only when a crash is on");
      assert.strictEqual(image.fileName, "dca-simulator-plan-private.png", "the file name holds no amount");
      assert.deepStrictEqual(svgTexts(image.svg), svgTexts(imageFor(form).image.svg), "deterministic");
    }
  }
});

test("Simulator image, private: the same shape gives the same image whatever the amount or currency", () => {
  const a = imageFor({ ...IMG_FORM, amount: "137.25", currency: "usd" }).image.svg;
  const b = imageFor({ ...IMG_FORM, amount: "5", currency: "chf" }).image.svg;
  const c = imageFor({ ...IMG_FORM, amount: "99999", currency: "jpy" }).image.svg;
  assert.strictEqual(a, b, "the image cannot reveal the contribution");
  assert.strictEqual(a, c);
  const exact = (amount) => imageFor({ ...IMG_FORM, amount }, { amounts: true }).image.svg;
  assert.notStrictEqual(exact("137.25"), exact("5"), "opting in does show the monetary amounts");
});

test("Simulator image, private: values are indexed to the money put in", () => {
  const { result, image } = imageFor(IMG_FORM);
  const m = image.model;
  const last = m.points[m.points.length - 1];
  assertClose(last.contributed, 100, 1e-9);
  assertClose(last.balance, (result.sim.finalValue / result.sim.contributed) * 100, 1e-9);
  assertClose(last.noCrash, (result.comparison.sim.finalValue / result.sim.contributed) * 100, 1e-9);
  assert.deepStrictEqual(plain(m.stats.map((s) => s.value)), ["100.0", "127.0", "143.0", "−11.2%"]);
  assert.strictEqual(result.sim.contributed, result.view.chart.points[result.view.chart.points.length - 1].contributed);
  assert.strictEqual(m.symbol, null, "an index axis, not a currency axis");
});

test("Simulator image, private, crash off: the regular plan, with no crash comparison", () => {
  const { image } = imageFor({ ...IMG_FORM, crash: false });
  const text = svgTexts(image.svg).join("\n");
  assert(!/Same plan|Crash effect|−30%|crash in year/.test(text), "nothing about a crash comparison");
  assert.strictEqual((image.svg.match(/<polyline/g) || []).length, 2, "only the plan and the money put in");
  assert(!image.svg.includes("#15803d") && !image.svg.includes("#c2410c"), "no no-crash line or crash marker");
  assert.deepStrictEqual(plain(image.model.stats.map((s) => s.label)), ["Money put in (index)", "Ending balance (index)", "Growth on money put in"]);
  assert(/no crash/.test(image.model.headline));
});

test("Simulator image, private, crash on: the no-crash comparison and the crash marker are drawn", () => {
  const { image } = imageFor(IMG_FORM);
  const text = svgTexts(image.svg).join("\n");
  assert(/Same plan without the crash/.test(text) && /Crash effect on the ending balance/.test(text) && /−30% crash in year 3/.test(text));
  assert.strictEqual((image.svg.match(/<polyline/g) || []).length, 3);
  assert(image.svg.includes("#c2410c"), "crash marker");
});

test("Simulator image, opt-in: monetary amounts are right (totals rounded to whole units), with crash on and off", () => {
  const on = imageFor(IMG_FORM, { amounts: true });
  const t = svgTexts(on.image.svg).join("\n");
  assert.strictEqual(on.image.amounts, true);
  assert(t.includes("$137.25 every week for 10 years"), "contribution keeps its cents");
  assert.deepStrictEqual(plain(on.image.model.stats.map((s) => s.value)), ["$71,370", "$90,644", "$102,087", "−$11,443 (−11.2%)"]);
  assert.deepStrictEqual(plain(on.image.model.stats.map((s) => s.value).slice(0, 3)), [on.result.view.contributed, on.result.view.ending, on.result.view.crash.withoutCrash]);
  assert(/\$150k|\$100k/.test(t), "money axis");
  assert(/Amounts in USD, a label only/.test(t) && /Monetary amounts are shown/.test(t) && /rounded to whole currency units/.test(t) && !/Exact amounts hidden/.test(t) && !/[Ee]xact/.test(t));
  assert.strictEqual(on.image.fileName, "dca-simulator-plan-amounts.png");
  const off = imageFor({ ...IMG_FORM, crash: false, currency: "chf" }, { amounts: true });
  const t2 = svgTexts(off.image.svg).join("\n");
  assert(t2.includes("CHF 137.25 every week") && !/Same plan|Crash effect/.test(t2));
  assert.deepStrictEqual(plain(off.image.model.stats.map((s) => s.value)), ["CHF 71,370", "CHF 102,087", "+CHF 30,717"]);
  assert.strictEqual((off.image.svg.match(/<polyline/g) || []).length, 2);
  // Monthly plans and whole contributions.
  const monthly = imageFor({ ...IMG_FORM, cadence: "monthly", amount: "500", crash: false }, { amounts: true });
  assert(svgTexts(monthly.image.svg).join("\n").includes("$500 every month for 10 years"));
});

test("Simulator image: nothing to export for an invalid form or a zero contribution", () => {
  const Sim = loadDemoSimulator();
  assert.strictEqual(Sim.simulatorImage(Sim.simulatorDemoView({ ...IMG_FORM, amount: "abc" })).ok, false);
  assert.strictEqual(Sim.simulatorImage(null).ok, false);
  const zero = Sim.simulatorImage(Sim.simulatorDemoView({ ...IMG_FORM, amount: "0" }));
  assert(!zero.ok && /above 0/.test(zero.error));
});

test("Simulator image: the page has a preview with a private default and an explicit amounts switch", () => {
  const html = demoFs.readFileSync("./demo/index.html", "utf8");
  assert(/id="sim-share-open"[^>]*aria-expanded="false"[^>]*>🖼️ Download image</.test(html));
  assert(/id="sim-share"[^>]*hidden/.test(html), "preview closed until asked for");
  assert(/<input id="sim-share-amounts" type="checkbox"(?![^>]*checked)[^>]*>/.test(html), "amounts are off by default");
  assert(/Show monetary amounts in the image/.test(html) && !/Show exact amounts/.test(html));
  const js = demoFs.readFileSync("./demo/simulator.js", "utf8");
  assert(/Monetary amounts are on:[^"]*rounded to whole currency units/.test(js) && !/Exact amounts are on/.test(js), "the opt-in warning promises no exact precision");
  assert(/shareAmounts\.checked = false; \/\/ every preview starts private/.test(js), "each preview opens private");
  assert(!/fetch\(|XMLHttpRequest|sendBeacon|localStorage|sessionStorage|indexedDB|document\.cookie/.test(js + demoFs.readFileSync("./demo/export.js", "utf8")), "no uploads or saved plans");
});

// ─────────────────────────────────────────────────────────────────────────────
// Simulator "Download CSV" and preset links (src/sim/demo.js, demo/simulator.js)
// ─────────────────────────────────────────────────────────────────────────────

test("Simulator CSV: every contribution period, with the simulator's own balances and totals (#105)", () => {
  const Sim = loadDemoSimulator();
  for (const [form, rows] of [
    [IMG_FORM, 520],
    [{ ...IMG_FORM, crash: false }, 520],
    [{ ...IMG_FORM, cadence: "monthly" }, 120],
    [{ ...IMG_FORM, cadence: "monthly", crash: false, currency: "chf" }, 120],
    [{ ...IMG_FORM, years: "50", amount: "0.1", feePct: "0.5" }, 2600], // far more rows than chart points
    [{ ...IMG_FORM, years: "2.3" }, 119], // a partial last year
    [{ ...IMG_FORM, crashSize: "0" }, 520]
  ]) {
    const result = Sim.simulatorDemoView(form);
    const file = Sim.simulatorCsv(result);
    const label = JSON.stringify(form);
    assert(file.ok, label);
    assert.strictEqual(file.rows, rows, label);
    assert(file.csv.endsWith("\r\n") && !/[^\r]\n/.test(file.csv), "CRLF line endings");
    const [header, ...lines] = file.csv.trimEnd().split("\r\n").map((line) => line.split(","));

    const unit = form.cadence === "monthly" ? "month" : "week";
    const expected = [`period_${unit}`, "year_fraction", `contributed_${form.currency}`, `ending_balance_nominal_${form.currency}`];
    if (form.crash) expected.push(`no_crash_balance_nominal_${form.currency}`);
    assert.deepStrictEqual(header, expected, label);
    assert.strictEqual(lines.length, result.sim.series.length, label);

    const perYear = unit === "month" ? 12 : 52;
    lines.forEach((cells, i) => {
      assert.strictEqual(cells.length, expected.length);
      assert.strictEqual(cells[0], String(i + 1));
      assert.strictEqual(cells[1], ((i + 1) / perYear).toFixed(6));
      assert(cells.slice(2).every((cell) => /^\d+\.\d{2}$/.test(cell)), `${label}: ${cells}`);
      assertClose(Number(cells[3]), result.sim.series[i], 0.00501);
      if (form.crash) assertClose(Number(cells[4]), result.comparison.sim.series[i], 0.00501);
    });
    const last = lines[lines.length - 1];
    assert.strictEqual(last[2], result.sim.contributed.toFixed(2), label);
    assert.strictEqual(last[3], result.sim.finalValue.toFixed(2), label);
    if (form.crash) assert.strictEqual(last[4], result.comparison.sim.finalValue.toFixed(2), label);
  }
});

test("Simulator CSV: huge balances stay plain digits, and an empty or invalid plan has no file (#105)", () => {
  const Sim = loadDemoSimulator();
  const huge = Sim.simulatorDemoView({ ...IMG_FORM, amount: "1000000", years: "50", returnPct: "200", crash: false });
  assert(huge.sim.finalValue > 1e21);
  const last = Sim.simulatorCsv(huge).csv.trimEnd().split("\r\n").pop();
  assert(/^2600,50\.000000,2600000000\.00,\d{22,}\.\d{2}$/.test(last), last);
  const zero = Sim.simulatorCsv(Sim.simulatorDemoView({ ...IMG_FORM, amount: "0", crash: false }));
  assert(zero.ok && zero.csv.trimEnd().endsWith("520,10.000000,0.00,0.00"));
  for (const bad of [Sim.simulatorDemoView({ ...IMG_FORM, years: "0" }), Sim.simulatorDemoView({ ...IMG_FORM, amount: "abc" }), null]) {
    assert.strictEqual(Sim.simulatorCsv(bad).ok, false);
  }
});

test("Simulator preset links: only a built-in preset ID, never a query, fragment or file path (#107)", () => {
  const Sim = loadDemoSimulator();
  // The page address, with extras that must not be copied.
  const page = { protocol: "https:", origin: "https://waltermustang.github.io", pathname: "/dca-shock-bot/", search: "?amount=98765", hash: "#simulator", href: "https://waltermustang.github.io/dca-shock-bot/?amount=98765#simulator" };
  for (const key of ["base", "bull", "pain"]) {
    const link = Sim.presetLink(key, page);
    assert.strictEqual(link, `https://waltermustang.github.io/dca-shock-bot/#preset=${key}`);
    assert.strictEqual(Sim.presetFromHash(new URL(link).hash), key);
  }
  const file = { protocol: "file:", origin: "null", pathname: "/Users/someone/dca/demo/dist/index.html" };
  assert.strictEqual(Sim.presetLink("pain", file), "https://waltermustang.github.io/dca-shock-bot/#preset=pain");
  assert.strictEqual(Sim.presetLink("bull", { protocol: "http:", origin: "http://localhost:8080", pathname: "/" }), "http://localhost:8080/#preset=bull");

  for (const hash of ["", "#", "#simulator", "#coach", "#replay", "#preset", "#preset=", "#preset=BULL", "#preset=bull&amount=5", "#preset=bull ", "preset=bull", "#preset=__proto__", "#preset=constructor", "#preset=Shorter savings goal", null, undefined]) {
    assert.strictEqual(Sim.presetFromHash(hash), null, String(hash));
  }
  for (const key of ["custom", "toString", "", null]) assert.strictEqual(Sim.presetLink(key, page), null);
});

test("Demo page: CSV and preset link controls say what they contain (#105, #107)", () => {
  const html = demoFs.readFileSync("./demo/index.html", "utf8");
  assert(/<button type="button"[^>]*id="sim-csv" aria-describedby="sim-csv-hint">📄 Download CSV</.test(html));
  assert(/<button type="button"[^>]*id="sim-preset-copy"/.test(html));
  assert(/<input id="sim-preset-link" type="text" readonly aria-label="Preset link" hidden>/.test(html));
  const js = demoFs.readFileSync("./demo/simulator.js", "utf8");
  assert(js.includes("Contains your plan's amounts in ") && js.includes("nothing is uploaded"));
  assert(js.includes("The link opens the original ") && js.includes("without your changes"));
  assert(js.includes("Sim.presetLink(key, window.location)"), "the link is built from the preset ID and the page address only");
});

/** Run demo/simulator.js against a tiny fake page. `clipboard` stands in for navigator.clipboard. */
function loadSimulatorPage(hash, clipboard) {
  const node = () => {
    const attrs = {};
    const n = {
      value: "", textContent: "", hidden: false, checked: false, children: [], listeners: {}, focused: 0,
      setAttribute: (k, v) => { attrs[k] = v; }, getAttribute: (k) => attrs[k], removeAttribute: (k) => { delete attrs[k]; },
      appendChild: (child) => { n.children.push(child); return child; }, replaceChildren: () => {},
      addEventListener: (type, fn) => { n.listeners[type] = fn; }, focus: () => { n.focused++; }, select: () => {},
      querySelectorAll: () => n.children
    };
    return n;
  };
  const nodes = {};
  const el = (id) => (nodes[id] = nodes[id] || node());
  const cadence = { weekly: node(), monthly: node() };
  el("sim-form").querySelector = (selector) => {
    if (selector === ".advanced") return node();
    const value = (/value="(\w+)"/.exec(selector) || [])[1];
    if (!value) return { value: cadence.monthly.checked ? "monthly" : "weekly" };
    cadence.weekly.checked = cadence.monthly.checked = false;
    return cadence[value];
  };
  el("sim-share").hidden = true;
  el("sim-preset-link").hidden = true;
  el("sim-currency").value = "usd";
  const location = { protocol: "https:", origin: "https://example.test", pathname: "/dca-shock-bot/", search: "", hash };
  const windowListeners = {};
  const sandbox = {
    document: { getElementById: el, createElement: node, createElementNS: node, createDocumentFragment: node },
    location, navigator: { clipboard },
    history: { replaceState: (a, b, url) => { location.hash = url.includes("#") ? url.slice(url.indexOf("#")) : ""; } },
    addEventListener: (type, fn) => { windowListeners[type] = fn; }
  };
  sandbox.window = sandbox;
  demoVm.createContext(sandbox);
  demoVm.runInContext(buildCoachBundle(), sandbox);
  demoVm.runInContext(demoFs.readFileSync("./demo/simulator.js", "utf8"), sandbox, { filename: "simulator.js" });
  return {
    el, location,
    pressed: () => el("sim-presets").children.filter((b) => b.getAttribute("aria-pressed") === "true").map((b) => b.getAttribute("data-preset")),
    pick: (key) => el("sim-presets").children.find((b) => b.getAttribute("data-preset") === key).listeners.click(),
    edit(field, value) { el(`sim-${field}`).value = value; el("sim-form").listeners.input(); },
    copy: () => el("sim-preset-copy").listeners.click(),
    changeHash(next) { location.hash = next; windowListeners.hashchange(); }
  };
}

test("Simulator plan links reproduce the full calculation and omit inactive private fields", () => {
  const Sim = loadDemoSimulator();
  const page = { protocol: "https:", origin: "https://example.test", pathname: "/demo/", search: "?secret", hash: "#coach" };
  for (const cadence of ["weekly", "monthly"]) {
    for (const schedule of [false, true]) {
      for (const crash of [true, false]) {
        const form = {
          ...Sim.presetForm("base"), cadence, crash, currency: "chf", amount: "123,45",
          feePct: "0.25", inflationPct: "2.5", schedule, pauseFrom: "13", pauseTo: "18",
          changeMonth: "25", changeAmount: "150", goal: cadence === "weekly" ? "100000" : ""
        };
        const link = Sim.planLink(form, page);
        assert(link.startsWith("https://example.test/demo/#plan=1:"));
        const restored = Sim.planFromHash(new URL(link).hash);
        assert.strictEqual("goal" in restored, schedule);
        assert.strictEqual("crashYear" in restored, crash);
        const run = schedule ? Sim.scheduleDemoView : Sim.simulatorDemoView;
        assert(run(form).ok);
        assert.deepStrictEqual(run(restored), run(form));
      }
    }
  }
});

test("Simulator plan links reject incomplete, forged, oversized and clamped plans atomically", () => {
  const Sim = loadDemoSimulator();
  const form = {
    ...Sim.presetForm("base"), currency: "usd", schedule: true, pauseFrom: "13", pauseTo: "18",
    changeMonth: "25", changeAmount: "150", goal: ""
  };
  const hash = Sim.planLink(form, { protocol: "file:" }).split("#")[1];
  const encode = json => "#plan=1:" + encodeURIComponent(json);
  const json = decodeURIComponent(hash.slice("plan=1:".length));
  const valid = JSON.parse(json);
  assert(Sim.planFromHash("#" + hash));
  for (const key of Object.keys(valid)) {
    const partial = { ...valid };
    delete partial[key];
    assert.strictEqual(Sim.planFromHash(encode(JSON.stringify(partial))), null, key);
  }
  for (const edit of [
    { currency: "constructor" }, { cadence: "daily" }, { crash: 1 }, { schedule: "true" },
    { years: "999" }, { crashYear: "11" }, { amount: "1,000" }, { feePct: "999" },
    { goal: "-5" }, { pauseFrom: "2024-02-30" }, { pauseTo: "12" }, { changeMonth: "14" },
    { changeMonth: "121" }, { changeAmount: "999999999" }, { pauseTo: "" }, { goal: "<script>" },
    { amount: ["10"] }, { extra: true }
  ]) assert.strictEqual(Sim.planFromHash(encode(JSON.stringify({ ...valid, ...edit }))), null);

  const page = loadSimulatorPage("", fakeClipboard());
  page.edit("amount", "222");
  for (const bad of ["#plan=2:" + hash.slice(7), "#plan=%XX", "#plan=1:%", "#plan=1:" + "0".repeat(1024),
    encode('{"__proto__":{},' + json.slice(1)), encode('{"amount":"99",' + json.slice(1)), "#" + hash.slice(0, -3)]) {
    page.changeHash(bad);
    assert.match(page.el("sim-plan-error").textContent, /No changes applied/);
    assert.strictEqual(page.el("sim-amount").value, "222");
    assert.strictEqual(page.el("sim-schedule").checked, false);
  }
});

test("Simulator page requires fresh consent, restores the schedule and drops stale links", () => {
  const board = fakeClipboard();
  const page = loadSimulatorPage("", board);
  const consent = page.el("sim-plan-consent");
  const copy = page.el("sim-plan-copy");
  page.el("sim-schedule").checked = true;
  page.edit("goal", "100000");
  copy.listeners.click();
  assert.strictEqual(board.text, null);
  consent.checked = true;
  consent.listeners.change();
  copy.listeners.click();
  assert(!consent.checked && copy.disabled);
  const restored = loadSimulatorPage(new URL(board.text).hash, fakeClipboard());
  assert(restored.el("sim-schedule").checked);
  assert.strictEqual(restored.el("sim-goal").value, "100000");
  assert.strictEqual(restored.el("sim-pauseFrom").value, "");
  for (const id of ["sim-share-amounts", "sim-sched-share-amounts"]) {
    restored.el(id).checked = true;
    restored.changeHash(new URL(board.text).hash);
    assert.strictEqual(restored.el(id).checked, false);
  }
  assert(restored.el("sim-plan-copy").disabled);
  restored.edit("goal", "200000");
  assert.strictEqual(restored.location.hash, "");
  page.edit("goal", "300000");
  board.fail();
  assert(page.el("sim-plan-link").hidden);
});

test("Simulator page: the chart leaves room for CHF axis labels", () => {
  const page = loadSimulatorPage("", fakeClipboard());
  page.el("sim-currency").value = "chf";
  page.edit("amount", "250");
  const labels = page.el("sim-chart").children.at(-1).children.filter((n) => /^CHF /.test(n.textContent));
  assert(labels.length > 2);
  // About 6.8 units per character at 11px, right-aligned at x.
  for (const label of labels) assert(label.getAttribute("x") >= label.textContent.length * 6.8, label.textContent);
});

test("Simulator image: long amounts shrink to fit; usual ones keep their size", () => {
  const values = (form) => {
    const svg = imageFor({ ...IMG_FORM, ...form }, { amounts: true }).image.svg;
    return [...svg.matchAll(/y="574" font-size="(\d+)"[^>]*>([^<]+)</g)].map(([, size, value]) => ({ size: Number(size), value }));
  };
  assert(values({}).every((v) => v.size === 28));
  const long = values({ currency: "chf", amount: "1000000", years: "50" });
  assert.strictEqual(long.length, 4);
  // Four columns of 270; the last one also has the 60 margin. About 0.58em per bold character.
  long.forEach((v, i) => assert(v.size >= 14 && v.size * 0.58 * v.value.length <= (i === 3 ? 330 : 270), `${v.value} at ${v.size}`));
});

/** A clipboard whose write finishes, at once, when the test calls ok() or fail(). */
function fakeClipboard() {
  const board = { text: null, writeText(text) { board.text = text; return { then: (ok, fail) => { board.ok = ok; board.fail = fail; } }; } };
  return board;
}

test("Simulator page: preset links load their preset; the address and note stay true after edits (#107)", () => {
  for (const [hash, key, rate] of [["", "base", "7"], ["#simulator", "base", "7"], ["#preset=bull", "bull", "12"], ["#preset=pain", "pain", "7"], ["#preset=nope", "base", "7"]]) {
    const page = loadSimulatorPage(hash, fakeClipboard());
    assert.deepStrictEqual(page.pressed(), [key], hash);
    assert.strictEqual(page.el("sim-returnPct").value, rate, hash);
    assert.strictEqual(page.el("sim-crashSize").value, key === "pain" ? "50" : "30", "crash fields are never empty");
    assert.strictEqual(page.location.hash, hash, "opening a link does not rewrite it");
  }

  const board = fakeClipboard();
  const page = loadSimulatorPage("#preset=bull", board);
  page.edit("amount", "98765.43");
  assert.deepStrictEqual(page.pressed(), []);
  assert.strictEqual(page.location.hash, "");
  assert(/opens the original Bull preset, without your changes/.test(page.el("sim-preset-modified").textContent));
  page.copy();
  assert.strictEqual(board.text, "https://example.test/dca-shock-bot/#preset=bull", "the edited plan is not in the link");
  board.ok();
  assert.strictEqual(page.el("sim-preset-note").textContent, "Link to the Bull preset copied.");
  assert(page.el("sim-preset-link").hidden);

  page.changeHash("#preset=nope");
  assert.strictEqual(page.el("sim-amount").value, "98765.43", "an unknown ID keeps the plan on screen");
  page.changeHash("#preset=pain");
  assert.deepStrictEqual(page.pressed(), ["pain"]);
  assert.strictEqual(page.el("sim-preset-modified").textContent, "");
  page.pick("base");
  assert.strictEqual(page.location.hash, "", "another preset drops the old link from the address");
});

test("Simulator page: a blocked, missing or failing clipboard shows the link to copy by hand (#107)", () => {
  const link = "https://example.test/dca-shock-bot/#preset=base";
  const blocked = fakeClipboard();
  for (const clipboard of [undefined, {}, { writeText() { throw new Error("not allowed"); } }, blocked]) {
    const page = loadSimulatorPage("", clipboard);
    page.copy();
    if (clipboard === blocked) blocked.fail();
    assert.strictEqual(page.el("sim-preset-link").hidden, false);
    assert.strictEqual(page.el("sim-preset-link").value, link);
    assert(/blocked copying/.test(page.el("sim-preset-note").textContent));
  }

  // The refusal arrives after the visitor went back to typing: leave their focus alone.
  const late = fakeClipboard();
  const page = loadSimulatorPage("", late);
  page.copy();
  page.edit("amount", "250");
  late.fail();
  assert.strictEqual(page.el("sim-preset-link").hidden, true);
  assert.strictEqual(page.el("sim-preset-link").focused, 0);
});

// ─────────────────────────────────────────────────────────────────────────────
// Compare assets (src/compare/, data/replay/monthly/, demo #compare tab, npm run compare)
// ─────────────────────────────────────────────────────────────────────────────

const compareEngine = require("./src/compare/compare");
const { importMonthly } = require("./scripts/import-monthly");
const { loadCompareData, buildCompareDataScript } = require("./scripts/build-demo");
const compareCli = require("./scripts/compare-assets");

const COMPARE_FORM = { window: "bear", assets: ["btc", "eth", "sol", "sp500"], amount: "100", cadence: "weekly" };
const PAGE = { protocol: "https:", origin: "https://example.test", pathname: "/dca-shock-bot/", search: "?x=1", hash: "#old" };

/** The Compare module from the browser bundle, and its data as the page loads it. */
function loadDemoCompare() {
  const sandbox = { window: {} };
  demoVm.runInNewContext(buildCoachBundle(), sandbox, { filename: "demo-core.js" });
  demoVm.runInNewContext(buildCompareDataScript(), sandbox, { filename: "compare-data.js" });
  return { Compare: sandbox.DcaCompare, data: sandbox.window.DcaCompareData };
}

/** A made-up monthly dataset: one price per month from `start`. */
function monthly(id, start, prices) {
  return { id, prices: prices.map((p, i) => [compareEngine.addMonths(start, i), p]) };
}

test("Compare data: four complete monthly USD series, each with source, license and exact file format", () => {
  const data = loadCompareData();
  assert.deepStrictEqual(Object.keys(data), ["btc", "eth", "sol", "sp500"]);
  const starts = { btc: "2020-01", eth: "2020-01", sol: "2020-05", sp500: "2020-01" };
  for (const [id, ds] of Object.entries(data)) {
    assert(compareEngine.checkMonthlySeries(ds.prices).ok, id);
    assert.strictEqual(ds.prices[0][0], starts[id], `${id} start`);
    assert.strictEqual(ds.prices.at(-1)[0], "2025-12", `${id} end`);
    assert.strictEqual(ds.currency, "usd");
    assert.strictEqual(ds.priceType, "price-only");
    assert(ds.license.name && ds.license.url && ds.license.attribution && ds.license.changes, `${id} license`);
    assert(/^[0-9a-f]{40}$/.test(ds.source.commit || "") || (/^[0-9a-f]{64}$/.test(ds.source.sha256) && ds.source.query && ds.source.retrieved), `${id} is pinned`);
    assert.strictEqual(replayFileLf(demoFs.readFileSync(`./data/replay/monthly/${id}.json`, "utf8")), formatDataset(ds), `${id} is what the importer writes`);
  }
  for (const id of ["btc", "eth", "sol"]) assert.strictEqual(data[id].license.name, "CC BY-NC 4.0");
  assert.strictEqual(data.sp500.license.name, "ODC-PDDL-1.0");
  assert(/Not MIT licensed/.test(buildCompareDataScript(data).slice(0, 300)));
  // The monthly BTC series agrees with the weekly one Replay uses: same money, close result.
  const weekly = replayWeekly(loadReplayData().datasets["btc-usd"], { amount: 100, from: "2021-01-04", to: "2025-12-29" });
  const r = compareEngine.compareAssets([data.btc, data.eth], { amount: 100, cadence: "weekly", ...compareEngine.WINDOWS.cycle });
  assert.strictEqual(r.buys, 261);
  assert.strictEqual(r.contributed, weekly.contributed);
  assert(Math.abs(r.assets[0].finalValue / weekly.endingValue - 1) < 0.02, "within 2% of the exact weekly replay");
});

test("Compare import: averages every day of the month, never fills a gap, and needs a pinned source", () => {
  const days = (skip) => ["time,PriceUSD", ...Array.from({ length: 29 }, (_, i) => `2024-02-${String(i + 1).padStart(2, "0")},${i + 1}`).filter((_, i) => i !== skip)].join("\n");
  const options = { asset: "btc", commit: "a".repeat(40), from: "2024-02", to: "2024-02" };
  assert.deepStrictEqual(importMonthly(days(), options).prices, [["2024-02", 15]]);
  assert.throws(() => importMonthly(days(9), options), /2024-02-10; nothing is filled in/);
  assert.throws(() => importMonthly(days(), { ...options, commit: "abc" }), /40-character/);
  assert.throws(() => importMonthly(days(), { ...options, asset: "sol" }), /--retrieved/);
  assert.throws(() => importMonthly(days(), { ...options, asset: "__proto__" }), /Unknown asset/);
  const gap = [["2024-01", 1], ["2024-03", 1]];
  assert(/Gaps are not filled in/.test(compareEngine.checkMonthlySeries(gap).error));
  assert(!compareEngine.checkMonthlySeries([["2024-13", 1]]).ok && !compareEngine.checkMonthlySeries([["2024-01", 0]]).ok && !compareEngine.checkMonthlySeries([]).ok);
});

test("Compare: buys, value, drawdown, underwater months and average cost on a hand-checked example", () => {
  assert.strictEqual(compareEngine.mondaysIn("2024-02"), 4);
  assert.strictEqual(compareEngine.mondaysIn("2024-04"), 5);
  assert.strictEqual(compareEngine.mondaysIn("2021-02"), 4, "a month that starts on a Monday");
  assert.strictEqual(compareEngine.addMonths("2020-11", 3), "2021-02");
  const r = compareEngine.compareAssets([monthly("a", "2024-01", [100, 50, 200, 100]), monthly("b", "2024-01", [10, 10, 10, 10])],
    { amount: 100, cadence: "monthly", from: "2024-01", to: "2024-04" });
  const [a, b] = r.assets;
  assert.strictEqual(a.units, 4.5); // 1 + 2 + 0.5 + 1
  assert.strictEqual(a.finalValue, 450);
  assert.strictEqual(a.multiple, 1.125);
  assertClose(a.averageCost, 400 / 4.5, 1e-9);
  assert.deepStrictEqual(a.maxDrawdown, { pct: -50, from: "2024-01", to: "2024-02" });
  assert.strictEqual(a.underwaterMonths, 1); // 150 against 200 in month 2 only
  assert.deepStrictEqual([b.multiple, b.underwaterMonths, b.maxDrawdown.pct], [1, 0, 0], "a flat price breaks even and is never underwater");
  assert.deepStrictEqual(r.ranking, ["a", "b"]);
  // Lump sum: the same 400 at the first price. a ends where it started, so 400; DCA made 450.
  assert.deepStrictEqual(a.lumpSum, { month: "2024-01", finalValue: 400, roiPct: 0, ahead: 50, aheadPct: 12.5 });
  assert.deepStrictEqual([b.lumpSum.finalValue, b.lumpSum.ahead, b.lumpSum.aheadPct], [400, 0, 0], "a flat price: no difference");
  // The number of underwater months does not depend on the amount: here a 0.1% loss in month 2.
  for (const amount of [1, 100, 1e6]) {
    const small = compareEngine.compareAssets([monthly("a", "2024-01", [100, 99.8, 120]), monthly("b", "2024-01", [10, 10, 10])],
      { amount, cadence: "monthly", from: "2024-01", to: "2024-03" });
    assert.deepStrictEqual(small.assets.map((x) => x.underwaterMonths), [1, 0], `amount ${amount}`);
  }
});

test("Compare: an asset with a later start moves the window for everyone, with a badge", () => {
  const { Compare, data } = loadDemoCompare();
  const all = Compare.compareDemoView(data, { ...COMPARE_FORM, window: "covid" });
  assert(all.ok);
  assert.strictEqual(all.result.from, "2020-05", "SOL's first full month");
  assert.strictEqual(all.result.to, "2020-12");
  for (const a of all.result.assets) assert.deepStrictEqual([a.points[0].month, a.points.length], ["2020-05", 8], `${a.id} uses the common window`);
  assert.strictEqual(all.view.notices.length, 1);
  assert.strictEqual(all.view.notices[0].badge, "SOL data starts May 2020: misses the March 2020 crash");
  assert(/every asset starts there instead of Jan 2020/.test(all.view.notices[0].text) && /leave out SOL/.test(all.view.notices[0].text));
  assert(all.view.card.includes("SOL data starts May 2020: misses the March 2020 crash"), "the card carries the badge");
  assert(all.view.card.includes("DCA after the March 2020 crash") && !all.view.card.includes("through the 2020 COVID shock"), "the card does not claim a crash it leaves out");

  const without = Compare.compareDemoView(data, { ...COMPARE_FORM, window: "covid", assets: ["btc", "sp500"] });
  assert.strictEqual(without.result.from, "2020-01");
  assert.deepStrictEqual(plain(without.view.notices), []);
  assert(without.view.card.includes("DCA through the 2020 COVID shock"));
  // Windows that start after SOL existed need no badge.
  for (const window of ["bear", "cycle"]) assert.deepStrictEqual(plain(Compare.compareDemoView(data, { ...COMPARE_FORM, window }).view.notices), [], window);

  // Too little history: the asset is left out rather than shrinking the comparison to a month or two.
  const long = monthly("a", "2020-01", Array(12).fill(5));
  const other = monthly("b", "2020-01", Array(12).fill(5));
  const late = monthly("c", "2020-11", [5, 5]);
  const window = { from: "2020-01", to: "2020-12" };
  const r = compareEngine.compareAssets([long, late, other], { amount: 1, cadence: "monthly", ...window });
  assert.deepStrictEqual([r.from, r.assets.map((a) => a.id), r.alignment.excluded], ["2020-01", ["a", "b"], [{ id: "c", starts: "2020-11", ends: "2020-12" }]]);
  assert(!compareEngine.compareAssets([long, late], { amount: 1, cadence: "monthly", ...window }).ok, "one asset is not a comparison");
  // A series that ends early shortens the window at the other end.
  assert.strictEqual(compareEngine.alignWindow([long, monthly("d", "2020-01", Array(6).fill(5))], window).to, "2020-06");
});

test("Compare: every asset gets the same buys and the same money, in every window and cadence", () => {
  const { Compare, data } = loadDemoCompare();
  const buys = { covid: [35, 8], bear: [61, 14], cycle: [261, 60], custom: [260, 60] };
  for (const [window, [weekly, monthlyBuys]] of Object.entries(buys)) {
    for (const [cadence, count] of [["weekly", weekly], ["monthly", monthlyBuys]]) {
      const r = Compare.compareDemoView(data, { ...Compare.DEFAULT_FORM, window, cadence, amount: "33.33" });
      assert(r.ok, window);
      assert.strictEqual(r.result.buys, count, `${window} ${cadence}`);
      assert.strictEqual(r.result.assets.length, 4);
      for (const a of r.result.assets) {
        assert.strictEqual(a.contributed, r.result.assets[0].contributed, `${window} ${cadence} ${a.id}`);
        assertClose(a.contributed, count * 33.33, 1e-6);
        assert.deepStrictEqual(plain(a.points.map((p) => p.contributed)), plain(r.result.assets[0].points.map((p) => p.contributed)), "same money at every step");
      }
      assert.strictEqual(new Set(r.view.rows.map((x) => x.invested)).size, 1);
    }
  }
});

test("Compare: the 2022 bear market, pinned results", () => {
  const { Compare, data } = loadDemoCompare();
  const { view } = Compare.compareDemoView(data, COMPARE_FORM);
  assert.deepStrictEqual(plain(view.rows.map((r) => [r.rank, r.label, r.invested, r.finalValue, r.multiple, r.maxDrawdown, r.underwater, r.averageCost])), [
    [1, "S&P 500", "$6,100", "$5,734", "0.94×", "−20.3%", "12 of 14 months", "4,162"],
    [2, "ETH", "$6,100", "$3,902", "0.64×", "−72.2%", "13 of 14 months", "$1,933"],
    [3, "BTC", "$6,100", "$3,771", "0.62×", "−72.1%", "13 of 14 months", "$27,397"],
    [4, "SOL", "$6,100", "$1,808", "0.30×", "−94.4%", "13 of 14 months", "$42.09"]
  ]);
  assert.deepStrictEqual(plain(view.rows.map((r) => [r.label, r.lumpSum, r.lumpSumRoi, r.vsLumpSum, r.vsLumpSumPct])), [
    ["S&P 500", "$5,113", "−16.2%", "+$621", "+12.1%"],
    ["ETH", "$1,697", "−72.2%", "+$2,204", "+129.9%"],
    ["BTC", "$1,703", "−72.1%", "+$2,069", "+121.5%"],
    ["SOL", "$340", "−94.4%", "+$1,468", "+431.4%"]
  ]);
  const lines = view.csv.trimEnd().split("\r\n");
  assert.strictEqual(lines.length, 5);
  assert(lines[0].startsWith("rank,asset,scenario,from,to,cadence,contribution_usd,buys,total_invested_usd,final_value_usd,multiple,"));
  assert(lines[4].startsWith("4,SOL,bear,2021-11,2022-12,weekly,100.00,61,6100.00,1808.13,0.2964,"));
  assert(lines[4].includes('"Coin Metrics Community Data (Coin Metrics, Inc.)",CC BY-NC 4.0'), "source and license travel with the CSV");
  assert(lines[0].endsWith(",source,license,lump_sum_final_value_usd,lump_sum_gain_pct,dca_minus_lump_sum_usd,dca_minus_lump_sum_pct"), "new columns come last");
});

test("Compare custom shock: crash shapes match the 2022 data and the result is labelled illustrative", () => {
  const { Compare, data } = loadDemoCompare();
  // Recompute CRASH_REGIMES from the datasets: high, low, and the way back.
  for (const [id, regime] of Object.entries(compareEngine.CRASH_REGIMES)) {
    const prices = data[id].prices;
    const month = (i) => compareEngine.monthIndex(prices[i][0]);
    const inBear = prices.map((_, i) => i).filter((i) => prices[i][0] >= "2021-10" && prices[i][0] <= "2023-03");
    const high = inBear.reduce((a, b) => (prices[b][1] > prices[a][1] ? b : a));
    const low = inBear.filter((i) => i > high).reduce((a, b) => (prices[b][1] < prices[a][1] ? b : a));
    assertClose((1 - prices[low][1] / prices[high][1]) * 100, regime.dropPct, 0.05, `${id} drop`);
    assert.strictEqual(month(low) - month(high), regime.fallMonths, `${id} fall`);
    const back = prices.findIndex((p, i) => i > low && p[1] >= prices[high][1]);
    assert.strictEqual(back >= 0, regime.recoveredPct === 100, `${id} regained its high`);
    if (back >= 0) assert.strictEqual(month(back) - month(low), regime.recoveryMonths, `${id} recovery`);
    else assertClose((prices[low + regime.recoveryMonths][1] / prices[high][1]) * 100, regime.recoveredPct, 0.05, `${id} level after ${regime.recoveryMonths} months`);
  }
  for (const id of ["btc", "eth", "sol", "sp500"]) {
    assertClose(compareEngine.scaledDropPct(id, 20.3), compareEngine.CRASH_REGIMES[id].dropPct, 1e-9, "a 2022-sized shock gives the 2022 drops");
    assert(compareEngine.scaledDropPct(id, 60) < 100);
  }
  const r = Compare.compareDemoView(data, { ...Compare.DEFAULT_FORM, window: "custom" });
  assert(r.view.card.includes("Illustrative, not a prediction") && !r.view.card.includes("Historical"));
  assert(r.view.card.includes("Made-up prices"));
  assert(/illustrative custom shock,none/.test(r.view.csv) && !/Coin Metrics/.test(r.view.csv), "assumed prices are not credited to a data source");
  const custom = (extra) => Compare.compareDemoView(data, { ...Compare.DEFAULT_FORM, window: "custom", ...extra }).view;
  // A plan that stops during the crash says so, and does not claim a recovery.
  assert.deepStrictEqual(plain(r.view.notices), []);
  const cut = custom({ crashYear: "4" });
  assert.strictEqual(cut.notices[0].badge, "Plan ends before BTC, ETH and SOL hit their lows");
  assert(cut.card.includes(cut.notices[0].badge) && cut.card.includes("The plan ends during the crash.") && !cut.card.includes("then recovers"));
  assert.deepStrictEqual(plain(custom({ crashYear: "4", assets: ["btc", "sp500"] }).notices.map((n) => n.badge)), ["Plan ends before BTC hits its low"]);
  // Extreme shocks: a fall is never shown as a total loss, and big gains stay short enough for the card and the axis.
  const deep = custom({ years: "10", crashYear: "0", drop: "60", growth: "30" });
  assert(/SOL −99\.999%/.test(deep.drops) && !/−100(\.0+)?%/.test(deep.card + deep.drops + JSON.stringify(deep.rows)));
  assert.strictEqual(deep.rows[0].multiple, "2,381×");
  assert(deep.card.includes(">+237,976%<") && deep.chart.yTicks.every((t) => t.label.length <= 6), "compact labels");
  const errors = (extra) => Object.keys(Compare.compareDemoView(data, { ...Compare.DEFAULT_FORM, window: "custom", ...extra }).errors || {});
  assert.deepStrictEqual(errors({ crashYear: "5" }), ["crashYear"], "the crash has to start inside the plan");
  assert.deepStrictEqual(errors({ years: "2.5" }), ["years"]);
  assert.deepStrictEqual(errors({ drop: "90" }), ["drop"]);
  assert.deepStrictEqual(errors({ amount: "0" }), ["amount"]);
  assert.deepStrictEqual(errors({ assets: ["btc"] }), ["assets"]);
  assert.deepStrictEqual(errors({ assets: ["btc", "__proto__"] }), ["assets"]);
  assert.deepStrictEqual(errors({ window: "constructor" }), ["window"]);
});

test("Compare card: a self-contained SVG with the window, plan, curve, ranked outcomes and credits", () => {
  const { Compare, data } = loadDemoCompare();
  const { view } = Compare.compareDemoView(data, COMPARE_FORM);
  const svg = view.card;
  assert(/^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg" width="1200" height="675"/.test(svg) && svg.endsWith("</svg>\n"));
  for (const text of ["BTC vs ETH vs SOL vs S&amp;P 500", "DCA through the 2022 bear market · Nov 2021 – Dec 2022", "$100 every Monday into each · 61 buys · $6,100 put in per asset",
    "Historical, not a prediction", "0.94×", "0.64×", "0.62×", "0.30×", "Max drop −94.4%", "Coin Metrics, Inc.", "CC BY-NC 4.0", "Robert Shiller", "ODC-PDDL-1.0",
    "Price only", "Ranked by DCA final value", "vs lump sum $5,113: +$621 (+12.1%)", "Lump sum: the same $6,100 per asset, all bought in Nov 2021 at that month's average price",
    "waltermustang.github.io/dca-shock-bot/#compare"]) {
    assert(svg.includes(text), `card shows ${text}`);
  }
  assert(!/<script|href=|xlink|<image|url\(|@import/i.test(svg) && !/undefined|NaN/.test(svg), "no scripts, outside references or broken values");
  const lines = [...svg.matchAll(/<polyline points="([^"]+)"/g)].map((m) => m[1].split(" ").length);
  assert.deepStrictEqual(lines, [14, 14, 14, 14], "one curve per asset, one point per month");
  const order = ["S&amp;P 500", "ETH", "BTC", "SOL"].map((name) => svg.indexOf(`font-size="25" font-weight="700" fill="#16181d">${name}<`));
  assert(order.every((at, i) => at > 0 && (i === 0 || at > order[i - 1])), "outcomes run from best to worst");
  assert.strictEqual(Compare.compareDemoView(data, COMPARE_FORM).view.card, svg, "deterministic");
  assert.strictEqual(require("./src/compare/demo").compareDemoView(loadCompareData(), COMPARE_FORM).view.card, svg, "Node and the browser bundle make the same card");
  const two = Compare.compareDemoView(data, { ...COMPARE_FORM, assets: ["sp500", "sol"] }).view;
  assert.strictEqual(two.cardFile, "dca-compare-bear-sol-sp500.svg");
  assert.strictEqual((two.card.match(/<polyline/g) || []).length, 2);
  // Labels at the line ends never overlap, wherever the lines finish.
  const ys = Compare.spreadLabels([100, 101, 99, 300], 20, 0, 290);
  const sorted = [...ys].sort((a, b) => a - b);
  assert(sorted.every((y, i) => i === 0 || y - sorted[i - 1] >= 20) && sorted[3] <= 290 && sorted[0] >= 0);
});

test("Compare links: a shared link restores the exact comparison; damaged ones are refused", () => {
  const { Compare, data } = loadDemoCompare();
  const forms = [
    COMPARE_FORM,
    { window: "cycle", assets: ["btc", "sp500"], amount: "42.5", cadence: "monthly" },
    { window: "range", assets: ["btc", "eth", "sol", "sp500"], amount: "100", cadence: "weekly", from: "2020-06", to: "2023-06" },
    { window: "range", assets: ["btc", "sol"], amount: "75", cadence: "monthly", from: "2020-01", to: "2020-06" }, // starts later than asked: keeps the badge
    { window: "custom", assets: ["eth", "sol"], amount: "250", cadence: "weekly", years: "7", crashYear: "2", drop: "33.5", growth: "-4" }
  ];
  for (const form of forms) {
    const before = Compare.compareDemoView(data, form);
    const link = Compare.compareLink(before.values, PAGE);
    assert(link.startsWith(`https://example.test/dca-shock-bot/#compare=${form.window}&assets=`), "no query or old fragment gets in");
    for (const hash of [link.slice(link.indexOf("#")), link.slice(link.indexOf("#")).replace(/,/g, "%2C")]) {
      const restored = Compare.compareFromHash(hash, data);
      assert.deepStrictEqual(plain(restored), form);
      assert.deepStrictEqual(plain(Compare.compareDemoView(data, restored).view), plain(before.view), "same chart, table, card and CSV");
    }
  }
  // Values the form accepts but would refuse, or misread, if the link carried them as JavaScript prints them.
  for (const typed of [{ amount: "100.1250" }, { drop: "20.1250" }, { growth: "-1.1250" }, { growth: "0.0000001" }]) {
    const { values } = Compare.compareDemoView(data, { ...Compare.DEFAULT_FORM, window: "custom", ...typed });
    const link = Compare.compareLink(values, PAGE);
    const restored = Compare.compareFromHash(link.slice(link.indexOf("#")), data);
    assert(restored, `${JSON.stringify(typed)} survives the link`);
    assert.deepStrictEqual(plain(Compare.compareDemoView(data, restored).values), plain(values));
  }
  assert(Compare.compareLink(Compare.compareDemoView(data, COMPARE_FORM).values, { protocol: "file:", origin: "null", pathname: "/Users/someone/dist/index.html" })
    .startsWith("https://waltermustang.github.io/dca-shock-bot/#compare=bear&"), "a local file never leaks its path");
  const good = "#compare=bear&assets=btc,eth&amount=100&cadence=weekly";
  assert(Compare.compareFromHash(good, data));
  for (const bad of ["", "#compare", "#compare=", "#compare=bear", "#preset=bull", good.replace("bear", "nope"), good.replace("bear", "constructor"), good.replace("btc,eth", "btc"),
    good.replace("btc,eth", "btc,btc"), good.replace("btc,eth", "btc,doge"), good.replace("100", "0"), good.replace("100", "1e9"), good.replace("100", "<b>"), good.replace("weekly", "daily"),
    `${good}&from=2020-06&to=2023-06`, // dates belong to the custom range only
    `${good}&extra=1`, `${good}&__proto__=1`, `${good}&amount=5`, good.replace("bear", "custom"), `${good}${"0".repeat(300)}`]) {
    assert.strictEqual(Compare.compareFromHash(bad, data), null, bad);
  }
});

test("Compare custom dates: month limits, clear errors, and the same alignment rule and badge as the other windows", () => {
  const { Compare, data } = loadDemoCompare();
  const view = (extra) => Compare.compareDemoView(data, { ...Compare.DEFAULT_FORM, window: "range", ...extra });
  const errors = (extra) => plain(view(extra).errors || {});
  assert.deepStrictEqual(plain(Compare.windowOptions().map((w) => w.id)), ["covid", "bear", "cycle", "range", "custom"]);

  // The pickers offer the months every chosen asset has.
  const months = (assets) => { const m = Compare.monthOptions(data, assets); return [m.length, m[0].value, m[m.length - 1].value]; };
  assert.deepStrictEqual(months(["btc", "eth", "sol", "sp500"]), [68, "2020-05", "2025-12"]);
  assert.deepStrictEqual(months(["btc", "sp500"]), [72, "2020-01", "2025-12"]);
  assert.deepStrictEqual(plain(Compare.monthOptions(data, ["sol"])[0]), { value: "2020-05", label: "May 2020", year: "2020" });
  assert.deepStrictEqual(compareEngine.sharedMonths([monthly("a", "2024-01", [1, 1, 1]), monthly("b", "2024-03", [1, 1, 1])]), ["2024-03"]);
  assert.deepStrictEqual(compareEngine.sharedMonths([monthly("a", "2024-01", [1]), monthly("b", "2024-03", [1])]), [], "no overlap");

  // A plain range: exactly those months, nothing about a crash.
  const r = view({ from: "2020-06", to: "2023-06" });
  assert.deepStrictEqual([r.result.from, r.result.to, r.result.months.length, r.result.buys, r.view.notices.length], ["2020-06", "2023-06", 37, 161, 0]);
  assert.strictEqual(r.view.cardFile, "dca-compare-2020-06-to-2023-06-btc-eth-sol-sp500.svg");
  assert(r.view.card.includes("DCA over custom dates · Jun 2020 – Jun 2023") && r.view.card.includes("Historical, not a prediction") && !/undefined|NaN|crash/.test(r.view.card));
  assert(r.view.csv.split("\r\n")[1].startsWith("1,SOL,range,2020-06,2023-06,weekly,100.00,161,16100.00,"));
  // The same dates as a preset window give the same numbers.
  const bear = Compare.compareDemoView(data, COMPARE_FORM);
  assert.deepStrictEqual(plain(view({ from: "2021-11", to: "2022-12" }).view.rows), plain(bear.view.rows));

  // Two months are enough; one, a reversed range, an unknown month or a malformed one is not.
  const two = view({ from: "2025-11", to: "2025-12" });
  assert.deepStrictEqual([two.ok, two.result.months.length, two.result.assets.length], [true, 2, 4]);
  assert(!/undefined|NaN/.test(two.view.card));
  assert.deepStrictEqual(errors({ from: "2020-06", to: "2020-06" }), { to: "A range needs at least 2 months. Pick an end month after Jun 2020." });
  assert.deepStrictEqual(errors({ from: "2025-12", to: "2025-12" }), { from: "A range needs at least 2 months. Pick a start month before Dec 2025." }, "never asks for a month after the data ends");
  assert.deepStrictEqual(errors({ from: "2023-06", to: "2020-06" }), { to: "The range ends before it starts. Pick an end month after Jun 2023." });
  assert.deepStrictEqual(errors({ from: "2019-12", to: "2026-01" }), {
    from: "There are no prices for Dec 2019. Pick a month from Jan 2020 to Dec 2025.",
    to: "There are no prices for Jan 2026. Pick a month from Jan 2020 to Dec 2025."
  });
  for (const bad of ["", "2020", "2020-6", "2020-13", "2020-06-01", " 2020-06", "<b>", undefined, null, 202006, ["2020-06"]]) {
    assert.deepStrictEqual(errors({ from: bad, to: "2023-06" }), { from: "Pick a month, written like 2020-06." }, String(bad));
  }
  assert.deepStrictEqual(Object.keys(errors({ assets: ["btc"], from: "2023-06", to: "2020-06" })).sort(), ["assets", "to"], "every problem shows at once");

  // A range that starts before SOL does: the same start for everyone, with the badge.
  const late = view({ from: "2020-01", to: "2020-06" });
  assert.deepStrictEqual([late.result.from, late.result.to, late.result.assets.length], ["2020-05", "2020-06", 4], "every chosen asset stays in");
  assert.deepStrictEqual(plain(late.view.notices.map((n) => [n.badge, n.text])), [["SOL data starts May 2020", "SOL has no full month of prices before May 2020, so every asset starts there instead of Jan 2020."]]);
  assert(late.view.card.includes("SOL data starts May 2020"));
  assert.strictEqual(late.result.assets[0].lumpSum.month, "2020-05", "the lump sum moves with the start");
  // Fewer than 2 months with SOL in them: an error, not a made-up price or a dropped asset.
  assert.deepStrictEqual(errors({ from: "2020-01", to: "2020-05", assets: ["btc", "sol"] }), {
    to: "Fewer than 2 months from Jan 2020 to May 2020 have prices for BTC and SOL. Pick months from May 2020 to Dec 2025, or leave out SOL."
  });
  // The preset windows still leave out an asset with under 3 months.
  assert.deepStrictEqual(compareEngine.alignWindow([monthly("a", "2020-01", [5, 5, 5, 5]), monthly("b", "2020-03", [5, 5])], { from: "2020-01", to: "2020-04" }).excluded.map((e) => e.id), ["b"]);

  // Links that name a range the page could not have made are refused.
  const good = "#compare=range&assets=btc,eth&amount=100&cadence=weekly&from=2020-06&to=2023-06";
  assert(Compare.compareFromHash(good, data));
  for (const bad of [good.replace("&to=2023-06", ""), good.replace("&from=2020-06&to=2023-06", ""), good.replace("2023-06", "2020-06"), good.replace("2023-06", "2020-05"), good.replace("2020-06", "2019-06"),
    good.replace("2023-06", "2026-06"), good.replace("2020-06", "2020-6"), good.replace("2020-06", "June"), `${good}&from=2021-01`, `${good}&years=5`, good.replace("btc,eth", "btc,sol").replace("from=2020-06&to=2023-06", "from=2020-01&to=2020-04")]) {
    assert.strictEqual(Compare.compareFromHash(bad, data), null, bad);
  }
});

test("Compare lump sum: the same total at the first buy's price, in every window", () => {
  const { Compare, data } = loadDemoCompare();
  const forms = [{ window: "covid" }, { window: "bear" }, { window: "cycle" }, { window: "range", from: "2020-06", to: "2023-06" }, { window: "range", from: "2020-01", to: "2021-02" }];
  for (const form of forms) {
    for (const cadence of ["weekly", "monthly"]) {
      const { result, view } = Compare.compareDemoView(data, { ...Compare.DEFAULT_FORM, ...form, cadence, amount: "250" });
      for (const a of result.assets) {
        // Straight from the dataset, not from the engine's own points.
        const price = (month) => data[a.id].prices.find(([m]) => m === month)[1];
        const expected = (result.contributed * price(result.to)) / price(result.from);
        assertClose(a.lumpSum.finalValue, expected, 1e-6 * expected);
        assert.strictEqual(a.lumpSum.month, result.from);
        assertClose(a.lumpSum.ahead, a.finalValue - expected, 1e-6 * expected);
        assertClose(a.lumpSum.aheadPct, (a.finalValue / expected - 1) * 100, 1e-6);
      }
      assert(view.card.includes("vs lump sum $") && view.lumpSumNote.startsWith(`Lump sum: the same ${view.invested} per asset, all bought in ${Compare.formatMonth(result.from)} at that month's average price`));
    }
  }
  // Both ways round: buying in slowly wins through the fall and loses through the rise.
  const ahead = (form) => Compare.compareDemoView(data, { ...Compare.DEFAULT_FORM, ...form }).result.assets.map((a) => Math.sign(a.lumpSum.ahead));
  assert.deepStrictEqual(plain(ahead({ window: "bear" })), [1, 1, 1, 1]);
  assert.deepStrictEqual(plain(ahead({ window: "range", from: "2020-06", to: "2021-03" })), [-1, -1, -1, -1]);
  // The custom shock has one too, on its made-up prices.
  const shock = Compare.compareDemoView(data, { ...Compare.DEFAULT_FORM, window: "custom" });
  for (const a of shock.result.assets) assertClose(a.lumpSum.finalValue, (shock.result.contributed * a.points.at(-1).price) / 100, 1e-6);
  assert(shock.view.card.includes("all bought in month 1 at the starting price"));
  // Large amounts are shortened where room is short, and exact in the CSV.
  const big = Compare.compareDemoView(data, { ...COMPARE_FORM, amount: "1000000" }).view;
  assert.deepStrictEqual([big.rows[0].lumpSum, big.rows[0].lumpSumShort, big.rows[0].vsLumpSumShort], ["$51,132,519", "$51.13M", "+$6.21M"]);
  assert(big.card.includes("vs lump sum $51.13M: +$6.21M (+12.1%)"));
  // A difference under a dollar is shown in cents, not as none.
  const small = Compare.compareDemoView(data, { ...Compare.DEFAULT_FORM, window: "range", from: "2025-11", to: "2025-12", amount: "1", cadence: "monthly" }).view;
  assert(small.rows.every((row) => /^[+−]\$0\.\d\d$/.test(row.vsLumpSum)), JSON.stringify(small.rows.map((row) => row.vsLumpSum)));
});

test("Compare command line: the same numbers as the page, and clear errors", () => {
  const data = loadCompareData();
  const text = compareCli.run(["--window", "covid", "--assets", "btc,sol,sp500"], data);
  assert(/BTC vs SOL vs S&P 500 · 2020 COVID shock · May 2020 – Dec 2020/.test(text));
  assert(/! SOL has no full month of prices before May 2020/.test(text));
  const json = JSON.parse(compareCli.run(["--link", "https://x.test/#compare=bear&assets=btc,eth,sol,sp500&amount=100&cadence=weekly", "--json"], data));
  assert.deepStrictEqual([json.from, json.to, json.buys, json.contributed, json.rows.map((r) => r.id)], ["2021-11", "2022-12", 61, 6100, ["sp500", "eth", "btc", "sol"]]);
  assert.throws(() => compareCli.run(["--assets", "btc,doge"], data), /Unknown asset "doge"/);
  assert.throws(() => compareCli.run(["--window", "nope"], data), /Pick a window/);
  assert.throws(() => compareCli.run(["--constructor", "1"], data), /Unknown option/);
  assert.throws(() => compareCli.run(["--link", "#compare=bear"], data), /not a complete comparison link/);
  // Custom dates, with the lump sum next to the DCA result.
  const range = compareCli.run(["--from", "2020-06", "--to", "2023-06", "--assets", "btc,sp500"], data);
  assert(/BTC vs S&P 500 · Custom dates · Jun 2020 – Jun 2023/.test(range) && /Lump sum: the same \$16,100 per asset, all bought in Jun 2020/.test(range));
  assert(/DCA final value +Multiple +Lump sum +DCA vs lump sum/.test(range) && /1\. BTC .*\$18,876 +1\.17× +\$47,153 \(\+192\.9%\) +−\$28,277 \(−60\.0%\)/.test(range));
  assert(range.includes("#compare=range&assets=btc,sp500&amount=100&cadence=weekly&from=2020-06&to=2023-06"));
  const link = range.trimEnd().split("\n").pop();
  assert.strictEqual(compareCli.run(["--link", link], data), range, "its own link gives the same output");
  assert.strictEqual(compareCli.run(["--window", "range", "--from", "2020-06", "--to", "2023-06", "--assets", "btc,sp500"], data), range);
  assert.throws(() => compareCli.run(["--from", "2020-06"], data), /need --from and --to/);
  assert.throws(() => compareCli.run(["--window", "range"], data), /need --from and --to/);
  assert.throws(() => compareCli.run(["--window", "bear", "--from", "2020-06", "--to", "2021-06"], data), /only work with --window range/);
  assert.throws(() => compareCli.run(["--from", "2023-06", "--to", "2020-06"], data), /to: The range ends before it starts/);
  assert.throws(() => compareCli.run(["--from", "2018-01", "--to", "2020-06"], data), /from: There are no prices for Jan 2018/);
});

// ─────────────────────────────────────────────────────────────────────────────
// Compare tab: two contribution plans (plansDemoView in src/sim/demo.js, demo/compare.js)
// ─────────────────────────────────────────────────────────────────────────────

const PLAN_FORM = {
  amountA: "100", amountB: "150", cadence: "weekly", years: "10", returnPct: "7", feePct: "0",
  crash: true, crashSize: "30", crashYear: "3", currency: "usd"
};

/** A plan as the Simulator tab reads it: the shared settings with that plan's amount. */
const asSimulatorForm = (form, key) => ({ ...form, amount: form[`amount${key}`], inflationPct: "3" });

/** "+CHF 1,234" or "−$56" back to an exact integer, to add up what is on screen. */
const planUnits = (text) => {
  const digits = text.replace(/[^\d]/g, "");
  assert(/^[+−]?(\$|€|CHF )[\d,]+$/.test(text), `money text: ${text}`);
  return text.startsWith("−") ? -BigInt(digits) : BigInt(digits);
};

/** Every sum on screen adds up, and both plans match the Simulator tab for the same inputs. */
function assertPlansReconcile(Sim, form) {
  const r = Sim.plansDemoView(form);
  const label = JSON.stringify(form);
  assert(r.ok, `${label} ${JSON.stringify(r.errors)}`);
  const v = r.view;
  for (const [key, side] of [["A", v.a], ["B", v.b]]) {
    const sim = Sim.simulatorDemoView(asSimulatorForm(form, key));
    assert.strictEqual(side.contributed, sim.view.contributed, `${key} contributed ${label}`);
    assert.strictEqual(side.ending.replace("−", "-"), sim.view.ending, `${key} ending ${label}`);
    assert.strictEqual(planUnits(side.contributed) + planUnits(side.growth), planUnits(side.ending), `${key} adds up ${label}`);
  }
  for (const k of ["contributed", "growth", "ending"]) {
    assert.strictEqual(planUnits(v.b[k]) - planUnits(v.a[k]), planUnits(v.diff[k]), `${k} difference ${label}`);
  }
  assert.strictEqual(planUnits(v.diff.contributed) + planUnits(v.diff.growth), planUnits(v.diff.ending), `split adds up ${label}`);
  for (const year of v.years) {
    assert.strictEqual(planUnits(year.b) - planUnits(year.a), planUnits(year.difference), `year ${year.year} ${label}`);
  }
  if (v.years.length > 0) {
    const last = v.years[v.years.length - 1];
    assert.deepStrictEqual([last.a, last.b, last.difference], [v.a.ending, v.b.ending, v.diff.ending], `last year ${label}`);
  }
  // The only simulator input that differs is the contribution.
  const { weeklyAmount: amountA, ...sharedA } = r.plans.A.params;
  const { weeklyAmount: amountB, ...sharedB } = r.plans.B.params;
  assert.deepStrictEqual({ ...sharedA }, { ...sharedB }, `shared settings ${label}`);
  return r;
}

test("Contribution plans: $100 against $150 a week for 10 years, split into contributions and growth", () => {
  const Sim = loadDemoSimulator();
  const { view } = assertPlansReconcile(Sim, PLAN_FORM);
  assert.deepStrictEqual({ ...view.a }, { contributed: "$52,000", growth: "$14,043", ending: "$66,043" });
  assert.deepStrictEqual({ ...view.b }, { contributed: "$78,000", growth: "$21,064", ending: "$99,064" });
  assert.deepStrictEqual({ ...view.diff }, { contributed: "+$26,000", growth: "+$7,021", ending: "+$33,021" });
  assert.strictEqual(view.headline, "Plan B ends $33,021 higher than plan A.");
  assert.strictEqual(view.contributedLabel, "Added contributions");
  assert.strictEqual(view.years.length, 10);
  assert.deepStrictEqual({ ...view.years[0] }, { year: 1, partial: false, a: "$5,383", b: "$8,075", difference: "+$2,692" });
  assert.strictEqual(view.assumptions, "Same for both: 520 weekly contributions over 10 years, 7% a year assumed return, 0% annual fee, a 30% crash in year 3, no starting balance, USD as a label only. Nominal values, no taxes.");
});

test("Contribution plans: equal plans have no difference", () => {
  const Sim = loadDemoSimulator();
  for (const change of [{}, { cadence: "monthly" }, { crash: false, returnPct: "-12", feePct: "1" }, { amountA: "0", amountB: "0" }]) {
    const { view } = assertPlansReconcile(Sim, { ...PLAN_FORM, amountB: "100", ...change });
    assert.deepStrictEqual({ ...view.diff }, { contributed: "$0", growth: "$0", ending: "$0" });
    assert.deepStrictEqual({ ...view.a }, { ...view.b });
    assert(view.years.every((y) => y.difference === "$0"));
    assert(view.headline.startsWith("Both plans are the same"), view.headline);
  }
  // Different amounts that the whole units cannot tell apart are not called the same plan.
  const close = assertPlansReconcile(Sim, { ...PLAN_FORM, amountB: "100.01", years: "0.02", crash: false });
  assert.strictEqual(close.view.diff.ending, "$0");
  assert.strictEqual(close.view.headline, "Both plans end at the same balance, to the whole unit.");
});

test("Contribution plans: zero rate, negative return, crash and lower plan B", () => {
  const Sim = loadDemoSimulator();
  const flat = assertPlansReconcile(Sim, { ...PLAN_FORM, returnPct: "0", crash: false }).view;
  assert.deepStrictEqual({ ...flat.b }, { contributed: "$78,000", growth: "$0", ending: "$78,000" });
  assert.deepStrictEqual({ ...flat.diff }, { contributed: "+$26,000", growth: "$0", ending: "+$26,000" });

  const falling = assertPlansReconcile(Sim, { ...PLAN_FORM, returnPct: "-5" }).view;
  assert(falling.a.growth.startsWith("−$") && falling.diff.growth.startsWith("−$"), "a loss, and a larger one for the larger plan");
  assert(planUnits(falling.diff.ending) < planUnits(falling.diff.contributed));

  // The crash hits both plans at the same period, by the same share.
  const crash = assertPlansReconcile(Sim, PLAN_FORM);
  assert.strictEqual(crash.plans.A.sim.shockPeriod, 156);
  assert.strictEqual(crash.plans.B.sim.shockPeriod, 156);
  assertClose(crash.plans.B.sim.finalValue / crash.plans.A.sim.finalValue, 1.5, 1e-9);
  for (const [crashSize, words] of [["1", "a 1%"], ["8", "an 8%"], ["11", "an 11%"], ["18", "an 18%"], ["30", "a 30%"], ["80", "an 80%"]]) {
    const { assumptions } = Sim.plansDemoView({ ...PLAN_FORM, crashSize }).view;
    assert(assumptions.includes(`${words} crash in year 3`), assumptions);
  }

  const lower = assertPlansReconcile(Sim, { ...PLAN_FORM, amountB: "40" }).view;
  assert.strictEqual(lower.contributedLabel, "Difference in contributions");
  assert.strictEqual(lower.diff.contributed, "−$31,200");
  assert(/^Plan B ends \$[\d,]+ lower than plan A\.$/.test(lower.headline), lower.headline);

  const lost = assertPlansReconcile(Sim, { ...PLAN_FORM, returnPct: "-100", currency: "eur" }).view;
  assert.deepStrictEqual({ ...lost.b }, { contributed: "€78,000", growth: "−€78,000", ending: "€0" });
});

test("Contribution plans: monthly cadence, partial and empty horizons, and a zero contribution", () => {
  const Sim = loadDemoSimulator();
  const monthly = assertPlansReconcile(Sim, { ...PLAN_FORM, cadence: "monthly", amountA: "400", amountB: "650", currency: "chf" });
  assert.deepStrictEqual([monthly.view.cadence, monthly.view.a.contributed, monthly.view.b.contributed], ["month", "CHF 48,000", "CHF 78,000"]);
  assert.strictEqual(monthly.plans.B.sim.series.length, 120);

  const partial = assertPlansReconcile(Sim, { ...PLAN_FORM, years: "2.5" }).view;
  assert.deepStrictEqual(Array.from(partial.years, (y) => [y.year, y.partial]), [[1, false], [2, false], [3, true]]);

  const none = assertPlansReconcile(Sim, { ...PLAN_FORM, years: "0" }).view;
  assert.strictEqual(none.years.length, 0);
  assert.strictEqual(none.diff.ending, "$0");

  const zero = assertPlansReconcile(Sim, { ...PLAN_FORM, amountA: "0" }).view;
  assert.deepStrictEqual({ ...zero.a }, { contributed: "$0", growth: "$0", ending: "$0" });
  assert.deepStrictEqual({ ...zero.diff }, { ...zero.b, contributed: "+$78,000", growth: "+$21,064", ending: "+$99,064" });

  const cents = assertPlansReconcile(Sim, { ...PLAN_FORM, amountA: "10.25", amountB: "10,75" });
  assert.deepStrictEqual([cents.view.amountA, cents.view.amountB], ["$10.25", "$10.75"]);
  assert.strictEqual(cents.notes.amountB, "Read as 10.75");
});

test("Contribution plans: the sums add up to the shown unit, at any size", () => {
  const Sim = loadDemoSimulator();
  for (const amountA of ["0.5", "1.49", "33.33", "999999"]) {
    for (const amountB of ["0.51", "7", "1000000"]) {
      for (const change of [{}, { cadence: "monthly", years: "1" }, { years: "50", returnPct: "200", crash: false }, { years: "50", returnPct: "31", feePct: "5", crashSize: "95", crashYear: "49.5" }]) {
        assertPlansReconcile(Sim, { ...PLAN_FORM, amountA, amountB, ...change });
      }
    }
  }
});

test("Contribution plans: invalid input is refused on its own field, and limits are the Simulator's", () => {
  const Sim = loadDemoSimulator();
  for (const [field, text] of [["amountA", ""], ["amountA", "-5"], ["amountB", "1,000"], ["amountB", "abc"], ["years", ""], ["returnPct", "7%"], ["feePct", "1e2"], ["crashSize", "x"], ["crashYear", "three"]]) {
    const r = Sim.plansDemoView({ ...PLAN_FORM, [field]: text });
    assert.strictEqual(r.ok, false, `${field} ${text}`);
    assert.deepStrictEqual(Object.keys(r.errors), [field], `${field} ${text}`);
    assert.strictEqual(r.view, undefined);
  }
  assert.deepStrictEqual(Object.keys(Sim.plansDemoView(null).errors).sort(), ["amountA", "amountB", "feePct", "returnPct", "years"]);

  const limited = Sim.plansDemoView({ ...PLAN_FORM, amountB: "5000000", years: "90", crashYear: "3" });
  assert(limited.ok);
  assert.strictEqual(limited.plans.B.params.weeklyAmount, LIMITS.weeklyAmount.max);
  assert.strictEqual(limited.plans.A.params.years, LIMITS.years.max);
  assert(/^Limited to 1000000/.test(limited.notes.amountB) && !limited.notes.amountA);
  assert(/^Limited to 50/.test(limited.notes.years));

  // Crash fields are only read while the crash is on.
  assert(Sim.plansDemoView({ ...PLAN_FORM, crash: false, crashSize: "x", crashYear: "" }).ok);
  assert.strictEqual(Sim.plansDemoView({ ...PLAN_FORM, currency: "__proto__" }).view.a.contributed, "$52,000");
});

test("Demo page: contribution plans are a second Compare mode; the asset comparison stays the default", () => {
  const html = demoFs.readFileSync("./demo/index.html", "utf8");
  const panel = html.slice(html.indexOf('id="panel-compare"'), html.indexOf("site-footer"));
  assert(/name="cmp-mode" value="assets"[^>]* checked>/.test(panel) && !/name="cmp-mode" value="plans"[^>]* checked/.test(panel));
  assert(/<div id="cmp-mode-plans" hidden>/.test(panel));
  const assets = panel.slice(0, panel.indexOf('id="cmp-mode-plans"'));
  const plans = panel.slice(panel.indexOf('id="cmp-mode-plans"'));
  for (const id of ["cmp-form", "cmp-output", "cmp-card", "cmp-license-note"]) assert(assets.includes(`id="${id}"`) && !plans.includes(`id="${id}"`), id);
  assert(!/Illustrative/.test(assets), "the asset comparison is historical unless the custom shock is picked");
  assert(/Illustrative comparison <span class="muted">· not a prediction<\/span>/.test(plans));
  assert(/not an expected return, a prediction or financial advice/.test(plans));
  // Otherwise a browser can bring back a control's old value after the results were already drawn.
  for (const tag of plans.match(/<(input|select)\b[^>]*>/g)) assert(tag.includes('autocomplete="off"'), tag);

  const js = demoFs.readFileSync("./demo/compare.js", "utf8");
  assert(!/fetch\(|XMLHttpRequest|sendBeacon|localStorage|sessionStorage|indexedDB|document\.cookie/.test(js), "no uploads or saved plans");
});

// ─────────────────────────────────────────────────────────────────────────────
// Simulator contribution schedule (scheduleDemoView, scheduleImage in src/sim/demo.js)
// ─────────────────────────────────────────────────────────────────────────────

/** The README example: the Base preset, paused in months 13–18, then $150 a week from month 25. */
const SCHEDULE_FORM = {
  amount: "100", cadence: "weekly", years: "10", returnPct: "7", feePct: "0", inflationPct: "3",
  crash: true, crashSize: "30", crashYear: "3", currency: "usd",
  pauseFrom: "13", pauseTo: "18", changeMonth: "25", changeAmount: "150", goal: ""
};
const NO_EVENTS = { pauseFrom: "", pauseTo: "", changeMonth: "", changeAmount: "", goal: "" };

function scheduleFor(changes) {
  const Sim = loadDemoSimulator();
  const result = Sim.scheduleDemoView({ ...SCHEDULE_FORM, ...changes });
  assert(result.ok, `${JSON.stringify(changes)} ${JSON.stringify(result.errors)}`);
  return result;
}

/** The plan worked out week by week here, without the simulator, to check it against. */
function byHand(amountAt, { periods = 520, perYear = 52, annualPct = 7, crashPct = -30, crashPeriod = 156 } = {}) {
  let balance = 0, contributed = 0;
  for (let period = 1; period <= periods; period++) {
    balance += amountAt(period);
    contributed += amountAt(period);
    balance *= Math.pow(1 + annualPct / 100, 1 / perYear);
    if (period === crashPeriod) balance *= 1 + crashPct / 100;
  }
  return { balance, contributed };
}

const addedIn = (sim, period) => sim.contributedSeries[period - 1] - (period > 1 ? sim.contributedSeries[period - 2] : 0);
const addedPeriods = (sim) => Array.from(sim.contributedSeries, (_, i) => addedIn(sim, i + 1));

test("Schedule: an empty or unchanging schedule is exactly the flat plan, for the existing fixtures", () => {
  const Sim = loadDemoSimulator();
  const forms = [...SIM_PARITY_CASES.map((c) => c.form), ...["base", "bull", "pain"].map((k) => ({ crashSize: "30", crashYear: "3", ...Sim.presetForm(k) }))];
  for (const form of forms) {
    const flat = Sim.simulatorDemoView(form);
    for (const events of [NO_EVENTS, { ...NO_EVENTS, changeMonth: "25", changeAmount: form.amount }]) {
      const r = Sim.scheduleDemoView({ ...form, ...events });
      assert(r.ok, JSON.stringify(r.errors));
      assert.deepStrictEqual(simNumbers(r.sim), simNumbers(flat.sim), "same floats, not just close ones");
      assert.deepStrictEqual(plain(r.sim.contributedSeries), plain(flat.sim.contributedSeries));
      assert.deepStrictEqual(simNumbers(r.flat.sim), simNumbers(flat.sim));
      assert.deepStrictEqual(plain(r.view.schedule), plain(r.view.flat));
      assert.deepStrictEqual(plain(r.view.diff), { contributed: "$0", growth: "$0", ending: "$0" });
      assert.strictEqual(r.view.headline, "The schedule changes no contribution, so both plans are the same.");
    }
  }
  // The published Base figures, and the bot's own result for the same command.
  const base = scheduleFor(NO_EVENTS);
  assert.deepStrictEqual(plain(base.view.flat), { contributed: "$52,000", growth: "$14,043", ending: "$66,043" });
  assert.deepStrictEqual(simNumbers(base.sim), simNumbers(bot.simulateDCA(bot.parseDcaCommand("/dca 100 10 7 shock -30 at 3"))));
});

test("Schedule: pause in months 13–18 and $150 a week from month 25, against the flat plan and a goal", () => {
  const r = scheduleFor({ goal: "100000" });
  const amountAt = (w) => (w >= 53 && w <= 78 ? 0 : w >= 105 ? 150 : 100);
  assert.deepStrictEqual(addedPeriods(r.sim), Array.from({ length: 520 }, (_, i) => amountAt(i + 1)));
  const hand = byHand(amountAt);
  assert.strictEqual(r.sim.contributed, hand.contributed);
  assertClose(r.sim.finalValue, hand.balance, 1e-6);

  const v = r.view;
  assert.deepStrictEqual(plain(v.flat), { contributed: "$52,000", growth: "$14,043", ending: "$66,043" });
  assert.deepStrictEqual(plain(v.schedule), { contributed: "$70,200", growth: "$18,870", ending: "$89,070" });
  assert.deepStrictEqual(plain(v.diff), { contributed: "+$18,200", growth: "+$4,827", ending: "+$23,027" });
  assert.deepStrictEqual(plain(v.goal), { target: "$100,000", flat: "$33,957 short", schedule: "$10,930 short", difference: "+$23,027" });
  assert.strictEqual(v.headline, "With your schedule the plan ends $23,027 higher than the flat plan.");

  const timing = v.timing.join("\n");
  assert(timing.includes("one at the start of each week: 52 a year, 520 in all"), timing);
  assert(timing.includes("Pause, months 13–18 = weeks 53–78: 26 contributions skipped."), timing);
  assert(timing.includes("From month 25 (week 105): $150 a week instead of $100."), timing);
  assert(timing.includes("30% crash, once, at the end of week 156 (year 3)") && !timing.includes("inside the pause"), timing);

  assert.strictEqual(v.years.length, 10);
  assert.deepStrictEqual(plain(v.years.slice(0, 3)), [
    { year: 1, partial: false, notes: [], added: "$5,200", ending: "$5,383", flat: "$5,383" },
    { year: 2, partial: false, notes: ["Paused 26 of 52 weeks"], added: "$2,600", ending: "$8,406", flat: "$11,144" },
    { year: 3, partial: false, notes: ["$150 from week 105", "Crash, week 156"], added: "$7,800", ending: "$11,949", flat: "$12,115" }
  ]);
  assert.strictEqual(v.years[9].ending, v.schedule.ending);
  assert.strictEqual(v.years[9].flat, v.flat.ending);
  assert.strictEqual(v.years.reduce((sum, y) => sum + Number(y.added.replace(/\D/g, "")), 0), 70200);

  // Same return, fee and crash for both: only the amounts differ.
  assert.deepStrictEqual(plain(r.sim.params), plain(r.flat.sim.params));
  assert.strictEqual(r.sim.shockPeriod, r.flat.sim.shockPeriod);
});

test("Schedule: months map to whole weeks at every boundary, and to single months in a monthly plan", () => {
  const Sim = loadDemoSimulator();
  const skippedWeeks = (from, to, changes) => {
    const r = Sim.scheduleDemoView({ ...SCHEDULE_FORM, ...NO_EVENTS, ...changes, pauseFrom: String(from), pauseTo: String(to) });
    assert(r.ok, `${from}-${to} ${JSON.stringify(r.errors)}`);
    return addedPeriods(r.sim).flatMap((amount, i) => (amount === 0 ? [i + 1] : []));
  };
  // Every month alone: 4 or 5 weeks, with no week missed or counted twice over the whole plan.
  const all = [];
  for (let month = 1; month <= 120; month++) {
    const weeks = skippedWeeks(month, month);
    assert(weeks.length === 4 || weeks.length === 5, `month ${month}: ${weeks}`);
    all.push(...weeks);
  }
  assert.deepStrictEqual(all, Array.from({ length: 520 }, (_, i) => i + 1));
  assert.deepStrictEqual(skippedWeeks(1, 1), [1, 2, 3, 4, 5]);
  assert.deepStrictEqual(skippedWeeks(120, 120), [517, 518, 519, 520]);
  assert.strictEqual(skippedWeeks(1, 120).length, 520);
  for (const month of [1, 13, 120]) assert.deepStrictEqual(skippedWeeks(month, month, { cadence: "monthly" }), [month]);

  // A change in month 2 or in the last month, in both cadences.
  for (const [cadence, month, first] of [["weekly", 2, 6], ["weekly", 120, 517], ["monthly", 2, 2], ["monthly", 120, 120]]) {
    const { sim } = scheduleFor({ ...NO_EVENTS, cadence, changeMonth: String(month), changeAmount: "150" });
    assert.strictEqual(addedIn(sim, first - 1), 100, `${cadence} ${month}`);
    assert.strictEqual(addedIn(sim, first), 150, `${cadence} ${month}`);
  }

  // A part year: 2.3 years is 119 weeks, ending inside month 28.
  assert.deepStrictEqual(skippedWeeks(28, 28, { years: "2.3", crash: false }), [118, 119]);
  const part = scheduleFor({ ...NO_EVENTS, years: "2.3", pauseFrom: "28", pauseTo: "28" }).view.years.at(-1);
  assert.deepStrictEqual(plain([part.year, part.partial, part.notes[0]]), [3, true, "Paused 2 of 15 weeks"]);

  // A change right after the pause starts the new amount when contributions resume.
  const resumed = scheduleFor({ changeMonth: "19" }).sim;
  assert.deepStrictEqual([addedIn(resumed, 78), addedIn(resumed, 79)], [0, 150]);
  // A change before the pause: it stops the new amount too, which then resumes.
  const early = scheduleFor({ changeMonth: "7" }).sim;
  assert.deepStrictEqual([26, 27, 52, 53, 78, 79].map((w) => addedIn(early, w)), [100, 150, 150, 0, 0, 150]);
});

test("Schedule: zero contributions, from a full pause, a zero amount or a zero base", () => {
  const paused = scheduleFor({ ...NO_EVENTS, pauseFrom: "1", pauseTo: "120" });
  assert.deepStrictEqual(plain(paused.view.schedule), { contributed: "$0", growth: "$0", ending: "$0" });
  assert.deepStrictEqual(plain(paused.view.diff), { contributed: "−$52,000", growth: "−$14,043", ending: "−$66,043" });
  assert(paused.view.years.every((y) => y.added === "$0" && y.ending === "$0"));

  const stopped = scheduleFor({ ...NO_EVENTS, changeMonth: "25", changeAmount: "0" });
  assert.strictEqual(stopped.view.schedule.contributed, "$10,400");
  assert(stopped.view.timing.join("\n").includes("$0 a week instead of $100"));

  const started = scheduleFor({ amount: "0", pauseFrom: "", pauseTo: "", goal: "5" });
  assert.deepStrictEqual(plain(started.view.flat), { contributed: "$0", growth: "$0", ending: "$0" });
  assert.strictEqual(started.view.schedule.contributed, "$62,400");
  assert.strictEqual(started.view.goal.flat, "$5 short");

  const nothing = scheduleFor({ ...NO_EVENTS, amount: "0" });
  const Sim = loadDemoSimulator();
  assert.deepStrictEqual(plain(nothing.view.diff), { contributed: "$0", growth: "$0", ending: "$0" });
  assert(/above 0/.test(Sim.scheduleImage(nothing).error));
});

test("Schedule: invalid and overlapping months are refused on their own field", () => {
  const Sim = loadDemoSimulator();
  const errorsFor = (changes) => Sim.scheduleDemoView({ ...SCHEDULE_FORM, ...changes });
  for (const [changes, field, words] of [
    [{ pauseFrom: "18", pauseTo: "13" }, "pauseTo", "ends before it starts"],
    [{ pauseTo: "121" }, "pauseTo", "ends in month 120"],
    [{ pauseFrom: "0" }, "pauseFrom", "month 1 or later"],
    [{ pauseFrom: "13.5" }, "pauseFrom", "whole month"],
    [{ pauseFrom: "-3" }, "pauseFrom", "whole month"],
    [{ pauseFrom: "" }, "pauseFrom", "whole month"],
    [{ pauseTo: "" }, "pauseTo", "whole month"],
    [{ changeMonth: "1" }, "changeMonth", "month 2 or later"],
    [{ changeMonth: "121" }, "changeMonth", "ends in month 120"],
    [{ changeMonth: "" }, "changeMonth", "whole month"],
    [{ changeAmount: "" }, "changeAmount", "Enter a number"],
    [{ changeAmount: "-150" }, "changeAmount", "Enter a number"],
    [{ changeAmount: "1,000" }, "changeAmount", "unclear"],
    [{ changeMonth: "13" }, "changeMonth", "inside the pause"],
    [{ changeMonth: "18" }, "changeMonth", "Use month 19 or later, or before month 13."],
    [{ goal: "0" }, "goal", "Enter $1 to"],
    [{ goal: "abc" }, "goal", "Enter a number"],
    [{ years: "0", crash: false }, "plan", "nothing to schedule"],
    [{ years: "0.05", pauseFrom: "1", pauseTo: "1", changeMonth: "2" }, "changeMonth", "too short"]
  ]) {
    const r = errorsFor(changes);
    assert.strictEqual(r.ok, false, JSON.stringify(changes));
    assert.deepStrictEqual(Object.keys(r.errors), [field], JSON.stringify([changes, r.errors]));
    assert(r.errors[field].includes(words), r.errors[field]);
    assert.strictEqual(r.view, undefined);
  }
  assert(errorsFor({ changeMonth: "12" }).ok && errorsFor({ changeMonth: "19" }).ok, "right next to the pause is fine");
  // A broken flat plan is reported by its own fields, not twice.
  assert.deepStrictEqual(plain(errorsFor({ amount: "abc" })), { ok: false, errors: {}, notes: {} });
  // The bot's limit applies to the new amount too, and says so.
  const limited = errorsFor({ changeAmount: "5000000" });
  assert(limited.ok && /^Limited to 1000000/.test(limited.notes.changeAmount), JSON.stringify(limited.notes));
  assert.strictEqual(limited.events.change.amount, LIMITS.weeklyAmount.max);
});

test("Schedule: a crash inside the pause hits the balance with no contribution that period", () => {
  // Year 1.4 is week 72, inside weeks 53–78.
  const r = scheduleFor({ crashYear: "1.4" });
  assert.strictEqual(r.sim.shockPeriod, 72);
  assert.strictEqual(r.flat.sim.shockPeriod, 72);
  assert.strictEqual(addedIn(r.sim, 72), 0);
  assertClose(r.sim.finalValue, byHand((w) => (w >= 53 && w <= 78 ? 0 : w >= 105 ? 150 : 100), { crashPeriod: 72 }).balance, 1e-6);
  assert(r.view.timing.at(-1).includes("It falls inside the pause, so there is no contribution that week."), r.view.timing.at(-1));
  assert.deepStrictEqual(plain(r.view.years[1].notes), ["Paused 26 of 52 weeks", "Crash, week 72"]);

  // Monthly: the crash in year 1.5 is the pause's last month.
  const monthlyPlan = scheduleFor({ cadence: "monthly", amount: "400", changeAmount: "600", crashYear: "1.5" });
  assert.strictEqual(monthlyPlan.sim.shockPeriod, 18);
  // 18 months at 400 (24 less the 6 paused), then 96 at 600.
  assert.strictEqual(monthlyPlan.view.schedule.contributed, "$64,800");
  assert(monthlyPlan.view.timing.join("\n").includes("Pause, months 13–18: 6 contributions skipped."));
  assert(monthlyPlan.view.timing.at(-1).includes("no contribution that month"));
});

test("Schedule: the figures add up and a goal is judged on the unrounded balance", () => {
  for (const changes of [{}, { amount: "33.33", changeAmount: "10.75", currency: "chf" }, { returnPct: "-20", feePct: "2" }, { years: "50", returnPct: "200", amount: "999999", changeAmount: "1" }]) {
    const { view } = scheduleFor(changes);
    const n = (text) => planUnits(text);
    for (const side of [view.flat, view.schedule]) assert.strictEqual(n(side.contributed) + n(side.growth), n(side.ending), JSON.stringify(changes));
    for (const k of ["contributed", "growth", "ending"]) assert.strictEqual(n(view.schedule[k]) - n(view.flat[k]), n(view.diff[k]), k);
  }
  // No return, so the flat plan ends on exactly 52,000.
  const flat = { returnPct: "0", crash: false };
  assert.strictEqual(scheduleFor({ ...flat, goal: "52000" }).view.goal.flat, "On goal");
  assert.strictEqual(scheduleFor({ ...flat, goal: "52000.4" }).view.goal.flat, "Under $1 short");
  assert.strictEqual(scheduleFor({ ...flat, goal: "50000" }).view.goal.flat, "$2,000 above");
  assert.strictEqual(scheduleFor(flat).view.goal, null, "no goal, no goal figures");
});

test("Schedule image: private by default, with the pause and change marked; amounts and goal only on opt-in", () => {
  const Sim = loadDemoSimulator();
  const form = { ...SCHEDULE_FORM, amount: "137.50", changeAmount: "206.25", goal: "123456" };
  const make = (changes, options) => {
    const image = Sim.scheduleImage(Sim.scheduleDemoView({ ...form, ...changes }), options);
    assert(image.ok, image.error);
    return image;
  };
  const off = make();
  const text = svgTexts(off.svg).join("\n");
  assert.strictEqual(off.amounts, false);
  assert.strictEqual(off.fileName, "dca-simulator-schedule-private.png");
  assert(!/[$€£¥]|CHF|USD|EUR|[Gg]oal/.test(text), text);
  assert(!/\d{1,3}(,\d{3})+/.test(text) && !/\d{4,}/.test(text), text);
  assert(!/137|206|123456/.test(off.svg), "no contribution or goal anywhere in the file");
  assert(!/<metadata|<desc|<script|<image|href=|data-|<style|\sstyle=/.test(off.svg));
  assert(/Illustrative, not a prediction/.test(text) && /Exact amounts hidden/.test(text));
  assert(text.includes("Paused in months 13–18 · higher contribution from month 25") && /−30% crash/.test(text), text);
  assert.strictEqual((off.svg.match(/<polyline/g) || []).length, 3);
  assert(off.svg.includes('fill="#eef0f4"'), "the pause is shaded");
  assert.deepStrictEqual(plain([off.model.pause.from, off.model.pause.to, off.model.change.year]), [1, 1.5, 2], "events at their weeks");
  assert.deepStrictEqual(plain(off.model.stats.map((s) => s.value.slice(0, 3))), ["100", "135", "127", "171"]);
  assert.strictEqual(make({ amount: "5", changeAmount: "7.5", currency: "chf", goal: "" }).svg, off.svg, "the image cannot reveal amounts");

  const on = make({}, { amounts: true });
  const shown = svgTexts(on.svg).join("\n");
  assert.strictEqual(on.fileName, "dca-simulator-schedule-amounts.png");
  assert(shown.includes("$137.50 every week") && shown.includes("a week from month 25") && /Goal \$123,456/.test(shown), shown);
  assert.strictEqual(on.model.stats[0].value, "$71,500");

  // A flat plan that puts in nothing is indexed on the schedule instead.
  const zeroBase = make({ amount: "0", pauseFrom: "", pauseTo: "" });
  assert.deepStrictEqual(plain(zeroBase.model.stats.map((s) => s.value)).slice(0, 2), ["0.0", "100.0"]);
  assert(/all the money the schedule puts in = 100/.test(svgTexts(zeroBase.svg).join("\n")));

  assert.strictEqual(Sim.scheduleImage(Sim.scheduleDemoView({ ...form, pauseTo: "1" })).ok, false);
  assert.strictEqual(Sim.scheduleImage(null).ok, false);
});

test("Schedule: amounts keep their cents and currency code in the image; partial years read right", () => {
  const Sim = loadDemoSimulator();
  const result = scheduleFor({ currency: "chf", amount: "10.50", changeAmount: "0.40", returnPct: "0", crash: false, goal: "1" });
  const image = Sim.scheduleImage(result, { amounts: true });
  assert(image.model.subhead.includes("CHF 0.40 a week from month 25"), image.model.subhead);
  assert(/Flat plan: CHF [\d,]+ above\./.test(image.model.footer.at(-1)), image.model.footer.at(-1));

  assert.strictEqual(Sim.scheduleImage(result).indexedOn, "the flat plan");
  assert.strictEqual(Sim.scheduleImage(scheduleFor({ amount: "0" })).indexedOn, "the schedule");

  const short = scheduleFor({ ...NO_EVENTS, cadence: "monthly", years: "1.1", crash: false, pauseFrom: "13", pauseTo: "13" });
  assert.strictEqual(short.view.years.at(-1).notes[0], "Paused 1 of 1 month");

  // A crash at the very end is labelled left of its line, not off the image.
  assert(/text-anchor="end">−30% crash</.test(Sim.scheduleImage(scheduleFor({ crashYear: "10" })).svg));
  assert(!/text-anchor="end">−30% crash</.test(Sim.scheduleImage(scheduleFor({})).svg));
});

test("Image axis labels stay short at any size, so they fit the left margin", () => {
  const { compactMoney } = require("./src/ui/svg");
  assert.deepStrictEqual(
    [25000, 1.5e6, 2e9, 999e9, 1e12, 2.5e12, 1.25e21].map((v) => compactMoney(v, "$")),
    ["$25k", "$1.5M", "$2B", "$999B", "$1T", "$2.5T", "$1.25e21"]
  );
  const huge = { currency: "chf", amount: "1000000", years: "50", returnPct: "200", crash: false };
  const Sim = loadDemoSimulator();
  for (const amounts of [false, true]) for (const image of [Sim.scheduleImage(scheduleFor(huge), { amounts }), imageFor({ ...IMG_FORM, ...huge }, { amounts }).image]) {
    // The labels end at x=108; 11 characters at 17px is about what fits before it.
    const labels = [...image.svg.matchAll(/<text x="108"[^>]*>([^<]*)</g)].map((m) => m[1]);
    assert(labels.length > 2 && labels.every((label) => label.length <= 11), labels.join(" | "));
  }
});

test("Schedule page: off by default, prefilled with the README example, and labelled illustrative", () => {
  const html = demoFs.readFileSync("./demo/index.html", "utf8");
  assert(/<input id="sim-schedule" name="schedule" type="checkbox" role="switch" autocomplete="off">/.test(html));
  assert(/id="sim-schedule-fields" hidden/.test(html) && /id="sim-schedule-results" hidden/.test(html));
  for (const field of ["pauseFrom", "pauseTo", "changeMonth", "changeAmount"]) {
    assert(new RegExp(`id="sim-${field}"[^>]* value="${SCHEDULE_FORM[field]}"`).test(html), field);
  }
  assert(!/id="sim-goal"[^>]* value=/.test(html), "no goal until the visitor types one");

  const page = loadSimulatorPage("", fakeClipboard());
  assert.strictEqual(page.el("sim-schedule-results").hidden, true);
  for (const [field, value] of Object.entries(SCHEDULE_FORM)) if (/^(pause|change)/.test(field)) page.el(`sim-${field}`).value = value;
  page.el("sim-schedule").checked = true;
  page.edit("goal", "");
  assert.strictEqual(page.el("sim-schedule-results").hidden, false);
  assert.strictEqual(page.el("sim-diff-ending").textContent, "+$23,027");
  assert.strictEqual(page.el("sim-goal-row").hidden, true);
  assert.strictEqual(page.el("sim-ending").textContent, "$66,043", "the flat results keep the flat plan");
  page.edit("changeMonth", "15");
  assert(/inside the pause/.test(page.el("sim-changeMonth-error").textContent));
  assert.strictEqual(page.el("sim-schedule-output").hidden, true);
  assert.strictEqual(page.el("sim-output").hidden, false);
  page.el("sim-schedule").checked = false;
  page.edit("changeMonth", "25");
  assert.strictEqual(page.el("sim-schedule-results").hidden, true);
});

test("README contribution schedule example matches the simulation", () => {
  const readme = demoFs.readFileSync(require.resolve("./README.md"), "utf8");
  const section = readme.split("#### Change the contribution schedule")[1].split(/^#/m)[0];
  const { view } = scheduleFor({ goal: "100000" });
  for (const [label, key] of [["Money contributed", "contributed"], ["Projected growth", "growth"], ["Projected ending value", "ending"]]) {
    assert(section.includes(`| ${label} | ${view.flat[key]} | ${view.schedule[key]} | ${view.diff[key]} |`), label);
  }
  assert(section.includes(`| Against a $100,000 goal | ${view.goal.flat} | ${view.goal.schedule} | ${view.goal.difference} |`), "goal row");
  for (const words of ["months 13–18", "weeks 53–78", "26 contributions", "month 25", "week 105", "week 156"]) assert(section.includes(words), words);
});

// ─────────────────────────────────────────────────────────────────────────────

const localReplay = require("./scripts/import-replay");
const fictionalMeta = {
  name: "Orb", unit: "ORB", currency: "USD", frequency: "weekly", calendar: "24/7",
  priceType: "price-only", measure: "close", from: "2024-01-01", to: "2024-01-08",
  dateColumn: "day", priceColumn: "value", currencyColumn: "quote",
  source: "Observatory", url: "https://example.invalid", file: "sample.csv", revision: "v1",
  license: "unknown", licenseUrl: "unknown", attribution: "Observatory"
};
const fictionalCsv = "day,value,quote\n2024-01-01,10,USD\n2024-01-08,12.50,USD";

test("Local Replay: equivalent CSV, complete daily sampling and restricted provenance", () => {
  const convert = (csv, changes) => localReplay.importReplay(csv, { ...fictionalMeta, ...changes });
  const ds = convert(fictionalCsv);
  assert.strictEqual(ds.publication, "restricted");
  assert.strictEqual(convert(fictionalCsv, { license: "CC BY-NC" }).publication, "restricted");
  assert.strictEqual(formatDataset(ds), formatDataset(convert(
    '\uFEFFquote,day,value\r\nUSD,"2024-01-01",10.0\r\nUSD,2024-01-08,12.5\r\n')));
  const daily = "day,value,quote\n" + Array.from({ length: 8 }, (_, i) =>
    replayAddDays(fictionalMeta.from, i) + ",1,USD").join("\n");
  assert.deepStrictEqual(convert(daily, { frequency: "daily" }).prices, [["2024-01-01", 1], ["2024-01-08", 1]]);
  assert.throws(() => convert(fictionalCsv, { frequency: "daily" }), /2024-01-02/);
  for (const changes of [{ source: "" }, { license: null }, { calendar: "NYSE" }, { measure: "average" },
    { to: "2024-01-15" }, { from: "2024-01-02" }, { priceColumn: "day" }]) {
    assert.throws(() => convert(fictionalCsv, changes));
  }
});

test("Local Replay: reject malformed, ambiguous or conflicting rows", () => {
  for (const value of ["0", "-1", "", "Infinity", "0x10", "1e309", "1,2", '"1']) {
    assert.throws(() => localReplay.importReplay(fictionalCsv.replace("10", value), fictionalMeta));
  }
  for (const date of ["2024-02-30", "2024-01-08T00:00:00", "2024-01-08T23:00:00-05:00",
    "2024-01-01", "2023-12-25", "2024-01-09"]) {
    assert.throws(() => localReplay.importReplay(fictionalCsv.replace("2024-01-08", date), fictionalMeta));
  }
  assert.throws(() => localReplay.importReplay(fictionalCsv.replace("USD", "EUR"), fictionalMeta), /currency/);
});

test("Local Replay CLI: dry run, failures and exclusive writes", () => {
  const fs = require("node:fs");
  const dir = fs.mkdtempSync(require("node:path").join(require("node:os").tmpdir(), "orb-"));
  const input = dir + "/in.csv", meta = dir + "/meta.json", out = dir + "/out.json";
  const write = () => localReplay.run([input, meta, "--out", out]);
  try {
    assert.match(localReplay.run(["--help"]), /--out/);
    fs.writeFileSync(meta, JSON.stringify(fictionalMeta));
    fs.writeFileSync(input, fictionalCsv.replace("10", "-1"));
    assert.throws(write, /price/);
    fs.writeFileSync(input, fictionalCsv);
    assert.match(localReplay.run([input, meta]), /Dry run/);
    assert(!fs.existsSync(out));
    assert.throws(() => localReplay.run([input, meta, "--out", meta]), /EEXIST/);
    assert.strictEqual(fs.readFileSync(meta, "utf8"), JSON.stringify(fictionalMeta));
    write();
    assert.strictEqual(fs.readFileSync(out, "utf8"), formatDataset(localReplay.importReplay(fictionalCsv, fictionalMeta)));
    assert.throws(write, /EEXIST/);
    const cli = require("./scripts/replay-quality");
    assert.match(cli.run(["--help"]).text, /--json/);
    assert.match(cli.run([out]).text, /Monday UTC close/);
    const report = cli.run([out, "--json"]);
    assert.strictEqual(report.status, 0);
    assert.deepStrictEqual(JSON.parse(report.text).weeklyBuyDates, ["2024-01-01", "2024-01-08"]);
    assert.deepStrictEqual(cli.run([out, "--json"]), report);
    assert.strictEqual(fs.readFileSync(out, "utf8"), formatDataset(localReplay.importReplay(fictionalCsv, fictionalMeta)));
  } finally {
    fs.rmSync(dir, { recursive: true });
  }
});

const historicalQuality = require("./scripts/replay-quality");

test("Quality: report all problems without repairing the series", () => {
  const ds = localReplay.importReplay(fictionalCsv, fictionalMeta);
  ds.source.to = "2024-02-05";
  ds.prices = [["2024-01-22", 2], ["2024-01-01", 1], ["2024-01-22", 3],
    ["2024-01-29", 0], ["2024-02-30", 4], null];
  const before = JSON.stringify(ds);
  const r = historicalQuality.quality(ds);
  assert.deepStrictEqual([r.expected, r.rows, r.observed, r.usable, r.invalidPrices, r.missing], [6, 6, 3, 1, 2, 3]);
  assert.deepStrictEqual(r.gaps.map(g => g.length), [2, 1]);
  assert.deepStrictEqual(r.weeklyBuyDates, ["2024-01-01"]);
  assert(r.duplicates[0].conflict);
  assert(r.issues.some(issue => issue.includes("out of order")));
  assert.strictEqual(JSON.stringify(ds), before);
});

test("Quality: monthly averages cover every Monday including holidays", () => {
  const r = historicalQuality.quality({ interval: "monthly", observation: "monthly average",
    source: { name: "Orb" }, currency: "usd", priceType: "price-only", prices: [["2024-01", 11]] });
  assert.deepStrictEqual(r.issues, []);
  assert.match(r.convention, /no Monday closes/);
  const close = historicalQuality.quality({ interval: "monthly", observation: "Month-end close",
    source: { name: "Orb" }, currency: "usd", priceType: "price-only", prices: [["2024-01", 11]] });
  assert.deepStrictEqual(close.weeklyBuyDates, []);
  assert.match(close.issues.join(), /requires a declared monthly average/);
  assert(historicalQuality.quality({ interval: "monthly", prices: [[{ toString: null }, 11]] })
    .issues.includes("Row 1: invalid date"));
  assert.deepStrictEqual(r.weeklyBuyDates, ["2024-01-01", "2024-01-08", "2024-01-15", "2024-01-22", "2024-01-29"]);
});

// ─────────────────────────────────────────────────────────────────────────────
// Start-date challenge (sweepStarts in src/compare/compare.js, startsDemoView, demo #compare)
// ─────────────────────────────────────────────────────────────────────────────

const sweep = (datasets, months, amount = 100) => compareEngine.sweepStarts(datasets, { amount, months });
/** [from, to, value of the k-th asset] for every window. */
const sweptValues = (r, k = 0) => r.windows.map((w) => [w.from, w.to, w.assets[k].finalValue]);
const windowsOf = (result) => result.windows.map((w) => `${w.from}..${w.to}`);

test("Start dates: every window of a tiny series, worked out by hand, oldest to newest", () => {
  // 100 a month: Jan+Feb buy 10 + 5 units, worth 15 × 20 = 300; Feb+Mar 5 + 10, worth 150; Mar+Apr 10 + 2.5, worth 500.
  const a = monthly("a", "2024-01", [10, 20, 10, 40]);
  const r = sweep([a], 2);
  assert(r.ok, r.error);
  assert.deepStrictEqual(sweptValues(r), [["2024-01", "2024-02", 300], ["2024-02", "2024-03", 150], ["2024-03", "2024-04", 500]]);
  assert.deepStrictEqual([r.contributed, r.shared, r.separate, r.omitted], [200, { from: "2024-01", to: "2024-04", months: 4 }, 2, []]);
  assert.deepStrictEqual(r.windows.map((w) => w.assets[0].multiple), [1.5, 0.75, 2.5]);
  const [s] = r.stats;
  assert.deepStrictEqual(s.best, { finalValue: 500, multiple: 2.5, windows: [{ from: "2024-03", to: "2024-04" }] });
  assert.deepStrictEqual(s.worst, { finalValue: 150, multiple: 0.75, windows: [{ from: "2024-02", to: "2024-03" }] });
  assert.deepStrictEqual(s.median, { finalValue: 300, multiple: 1.5 }, "the middle of three, with no window attached");
  assert.strictEqual(s.below, 1);
  // Ranges: under 0.5, 0.5, 0.75, 1, 1.25, 1.5, 2, 3, 5 and 10 or more.
  assert.deepStrictEqual(s.bands, [0, 0, 1, 0, 0, 1, 1, 0, 0, 0]);

  // An even number of windows: 250 and 700 give a median of 475, a result no window had.
  const even = sweep([a], 3).stats[0];
  assert.deepStrictEqual([even.worst.finalValue, even.median.finalValue, even.best.finalValue, even.below], [250, 475, 700, 1]);
  assertClose(even.median.multiple, 475 / 300, 1e-12);
  // The whole series is one window: best, median and worst are that result.
  const whole = sweep([a], 4);
  assert.deepStrictEqual(sweptValues(whole), [["2024-01", "2024-04", 1100]]);
  assert.deepStrictEqual([whole.stats[0].best.finalValue, whole.stats[0].median.finalValue, whole.stats[0].worst.finalValue, whole.separate], [1100, 1100, 1100, 1]);
});

test("Start dates: tied windows are all listed, and flat prices end where the money went in", () => {
  const tied = sweep([monthly("a", "2024-01", [10, 20, 10, 20])], 2).stats[0];
  assert.deepStrictEqual(tied.best.windows, [{ from: "2024-01", to: "2024-02" }, { from: "2024-03", to: "2024-04" }], "oldest first");
  assert.deepStrictEqual([tied.best.finalValue, tied.median.finalValue, tied.worst.finalValue], [300, 300, 150]);

  // 100 a month at 3, 6, 7 and at 21, 42, 49 is worth 450 both times, but not to the last decimal.
  const rounded = sweep([monthly("a", "2024-01", [3, 6, 7, 21, 42, 49])], 3);
  const ends = rounded.windows.map((w) => w.assets[0].finalValue);
  assert.notStrictEqual(ends[0], ends[3], "the arithmetic differs");
  assert.deepStrictEqual(rounded.stats[0].worst.windows, [{ from: "2024-01", to: "2024-03" }, { from: "2024-04", to: "2024-06" }], "still a tie");
  assertClose(rounded.stats[0].median.finalValue, 600, 1e-9);

  // At a price of 3 the units do not add up to an exact number: rounding alone is not a loss.
  const flat = sweep([monthly("a", "2024-01", Array(14).fill(3))], 12);
  const [s] = flat.stats;
  assert.strictEqual(flat.windows.length, 3);
  for (const w of flat.windows) assertClose(w.assets[0].multiple, 1, 1e-12);
  assert.deepStrictEqual([s.below, s.best.windows.length, s.worst.windows.length], [0, 3, 3]);
  assert.deepStrictEqual(s.bands, [0, 0, 0, 3, 0, 0, 0, 0, 0, 0], "1× belongs to 1× to 1.25×");
});

test("Start dates: only windows every asset has prices for, the rest named and never filled", () => {
  const a = monthly("a", "2024-01", [10, 10, 10, 20, 20, 40]); // Jan to Jun
  const b = monthly("b", "2024-03", [5, 10, 5]); // Mar to May
  const r = sweep([a, b], 2);
  assert.deepStrictEqual(windowsOf(r), ["2024-03..2024-04", "2024-04..2024-05"], "from the later first price to the earlier last one");
  assert.deepStrictEqual(sweptValues(r, 0).map((w) => w[2]), [300, 200]);
  assert.deepStrictEqual(sweptValues(r, 1).map((w) => w[2]), [300, 150]);
  assert.deepStrictEqual(r.omitted.map((w) => [w.from, w.to, w.missing]), [
    ["2024-01", "2024-02", ["b"]], ["2024-02", "2024-03", ["b"]], ["2024-05", "2024-06", ["b"]]
  ]);
  assert.deepStrictEqual(r.shared, { from: "2024-03", to: "2024-05", months: 3 });
  // Both sides can be the short one, and no window starts before or ends after every price.
  const both = sweep([monthly("a", "2024-01", [1, 1, 1, 1]), monthly("b", "2024-03", [1, 1, 1, 1])], 2);
  assert.deepStrictEqual(windowsOf(both), ["2024-03..2024-04"]);
  assert.deepStrictEqual(both.omitted.map((w) => [w.from, w.missing]), [["2024-01", ["b"]], ["2024-02", ["b"]], ["2024-04", ["a"]], ["2024-05", ["a"]]]);
  // A hole in a series is refused, not bridged.
  const holed = { id: "a", prices: [["2024-01", 1], ["2024-02", 1], ["2024-04", 1]] };
  assert(/Gaps are not filled in/.test(sweep([holed], 2).error));
});

test("Start dates: unsupported durations and bad input are refused; the same input gives the same result", () => {
  const a = monthly("a", "2024-01", [10, 20, 10, 40]);
  for (const months of [1, 0, -2, 2.5, NaN, Infinity, "2", undefined]) assert.strictEqual(sweep([a], months).ok, false, String(months));
  const long = sweep([a], 5);
  assert(!long.ok && /they share 4/.test(long.error) && long.shared.length === 4);
  assert.strictEqual(sweep([a, monthly("b", "2024-03", [1, 1, 1])], 3).ok, false, "two shared months cannot hold three");
  assert.strictEqual(sweep([a, monthly("b", "2025-01", [1, 1, 1])], 2).ok, false, "no shared month at all");
  for (const amount of [0, -1, NaN, "100"]) assert.strictEqual(compareEngine.sweepStarts([a], { amount, months: 2 }).ok, false, String(amount));
  assert.strictEqual(compareEngine.sweepStarts([], { amount: 1, months: 2 }).ok, false);
  const before = JSON.stringify(a);
  assert.deepStrictEqual(sweep([a], 2), sweep([a], 2));
  assert.strictEqual(JSON.stringify(a), before, "the dataset is not touched");
});

test("Start dates: every window of the real data equals Compare's own calculation, with the same money in each", () => {
  const data = loadCompareData();
  for (const [ids, longest] of [[["btc", "eth", "sol", "sp500"], 68], [["btc", "sp500"], 72], [["sol"], 68], [["sp500"], 72]]) {
    const datasets = ids.map((id) => data[id]);
    // Compare needs two assets, so a single one is checked next to another that covers its months.
    const pair = ids.length > 1 ? datasets : [datasets[0], data[ids[0] === "btc" ? "eth" : "btc"]];
    for (let months = 2; months <= longest; months++) {
      const r = sweep(datasets, months, 33.33);
      assert(r.ok, `${ids} ${months}`);
      assert.strictEqual(r.windows.length, longest - months + 1, `${ids} ${months}: every start month`);
      for (const w of r.windows) {
        const same = compareEngine.compareAssets(pair, { amount: 33.33, cadence: "monthly", from: w.from, to: w.to, minMonths: 2 });
        assert.deepStrictEqual([same.from, same.to, same.buys, same.contributed], [w.from, w.to, months, r.contributed], `${ids} ${w.from} ${months}`);
        for (const asset of w.assets) {
          const full = same.assets.find((x) => x.id === asset.id);
          assert.deepStrictEqual([asset.finalValue, asset.multiple], [full.finalValue, full.multiple], `${ids} ${asset.id} ${w.from} ${months}`);
        }
      }
    }
    assert.strictEqual(sweep(datasets, longest + 1).ok, false, `${ids}: longer than the data`);
  }
});

test("Start dates view: 12 months across the four assets, pinned from the monthly data", () => {
  const { Compare, data } = loadDemoCompare();
  const { view, result } = Compare.startsDemoView(data, Compare.STARTS_DEFAULT_FORM);
  assert.strictEqual(view.count, "57 windows of 12 months");
  assert.strictEqual(view.plan, "$100 a month into each · 12 buys · $1,200 put in per asset, the same in every window");
  assert.strictEqual(view.coverage, "One start every month from May 2020 to Jan 2025. The oldest window is May 2020 – Apr 2021, the newest Jan 2025 – Dec 2025.");
  assert.deepStrictEqual(plain(view.omitted), ["4 windows left out (starting Jan 2020 to Apr 2020): SOL has no price for every month of them, so no asset is shown there."]);
  const outcome = (o) => [o.multiple, o.value, o.label];
  assert.deepStrictEqual(plain(view.rows.map((r) => [r.label, outcome(r.best), [r.median.multiple, r.median.value], outcome(r.worst), r.below])), [
    ["BTC", ["3.68×", "$4,414", "May 2020 – Apr 2021"], ["1.27×", "$1,521"], ["0.56×", "$675", "Aug 2021 – Jul 2022"], "15 of 57 windows ended below the money put in."],
    ["ETH", ["5.86×", "$7,038", "Jun 2020 – May 2021"], ["1.12×", "$1,342"], ["0.50×", "$601", "Jul 2021 – Jun 2022"], "17 of 57 windows ended below the money put in."],
    ["SOL", ["27.72×", "$33,267", "Oct 2020 – Sep 2021"], ["1.33×", "$1,593"], ["0.34×", "$413", "Jan 2022 – Dec 2022"], "20 of 57 windows ended below the money put in."],
    ["S&P 500", ["1.18×", "$1,421", "May 2020 – Apr 2021"], ["1.09×", "$1,304"], ["0.89×", "$1,064", "Nov 2021 – Oct 2022"], "13 of 57 windows ended below the money put in."]
  ]);
  assert.deepStrictEqual(plain(view.rows[0].median).note, "The middle of the 57 results: a statistic, so it has no dates");
  assert(!("href" in view.rows[0].median) && !("label" in view.rows[0].median), "the median is not a window");
  assert.strictEqual(view.bands.reduce((n, band) => n + band.cells[0].count, 0), 57, "every window is in one range");
  assert.strictEqual(result.separate, 5);
  assert.strictEqual(view.credit, "Coin Metrics, Inc. (BTC, ETH, SOL; CC BY-NC 4.0). Robert Shiller, via DataHub (S&P 500; ODC-PDDL-1.0)");
  assert.deepStrictEqual(plain(view.sources.map((s) => s.license)), ["CC BY-NC 4.0", "CC BY-NC 4.0", "CC BY-NC 4.0", "ODC-PDDL-1.0"]);

  // BTC alone has four more windows, so its best start differs.
  const btc = Compare.startsDemoView(data, { ...Compare.STARTS_DEFAULT_FORM, assets: ["btc"] }).view;
  assert.deepStrictEqual([btc.count, ...outcome(btc.rows[0].best), btc.rows[0].median.value, btc.rows[0].worst.value, btc.omitted.length],
    ["61 windows of 12 months", "4.09×", "$4,911", "Apr 2020 – Mar 2021", "$1,552", "$675", 0]);
  assert.strictEqual(Compare.startsDemoView(data, Compare.STARTS_DEFAULT_FORM).view.notes.join(), view.notes.join(), "repeatable");
});

test("Start dates view: each window's link opens Compare on the same figures", () => {
  const { Compare, data } = loadDemoCompare();
  const forms = [
    {}, { months: "36", amount: "33.33" }, { months: "68" }, { assets: ["btc"] }, { assets: ["sol"], months: "24" },
    { assets: ["sp500"], amount: "1.125" }, { assets: ["eth", "sp500"], months: "2", amount: "1000.5" }
  ];
  for (const extra of forms) {
    // "1.125" reads as unclear in the form, so it is typed with a fourth decimal there.
    const form = { ...Compare.STARTS_DEFAULT_FORM, ...extra, ...(extra.amount === "1.125" ? { amount: "1.1250" } : {}) };
    const r = Compare.startsDemoView(data, form);
    assert(r.ok, JSON.stringify([extra, r.errors]));
    r.view.windows.forEach((w, i) => {
      const shared = Compare.compareFromHash(w.href, data);
      assert(shared, `Compare accepts ${w.href}`);
      assert.deepStrictEqual([shared.window, shared.cadence, shared.from, shared.to], ["range", "monthly", w.from, w.to]);
      const opened = Compare.compareDemoView(data, shared);
      assert.deepStrictEqual([opened.result.from, opened.result.to, opened.result.buys], [w.from, w.to, r.values.months]);
      w.values.forEach((value, k) => {
        const row = opened.view.rows.find((x) => x.id === value.id);
        assert.deepStrictEqual([row.multiple, row.finalValue], [value.multiple, value.value], `${w.href} ${value.id}`);
        assert.strictEqual(opened.result.assets.find((x) => x.id === value.id).finalValue, r.result.windows[i].assets[k].finalValue);
      });
    });
  }
  // One asset needs company in Compare; the page says which. Two or more open as picked.
  const one = (id) => Compare.startsDemoView(data, { ...Compare.STARTS_DEFAULT_FORM, assets: [id] }).view.windows[0];
  assert.deepStrictEqual([one("btc").companion, one("eth").companion, one("sol").companion, one("sp500").companion], ["ETH", "BTC", "BTC", "BTC"]);
  assert(one("btc").href.includes("&assets=btc,eth&") && one("sp500").href.includes("&assets=btc,sp500&"));
  assert.strictEqual(Compare.startsDemoView(data, Compare.STARTS_DEFAULT_FORM).view.windows[0].companion, null);
  // With no other asset to put next to it, there is no link rather than a wrong one.
  const only = require("./src/compare/demo").startsDemoView({ btc: data.btc }, { assets: ["btc"], amount: "100", months: "12" });
  assert.deepStrictEqual([only.view.windows[0].href, only.view.rows[0].best.href], [null, null]);
});

test("Start dates view: clear errors for assets, amount and unsupported durations", () => {
  const { Compare, data } = loadDemoCompare();
  const errors = (extra) => plain(Compare.startsDemoView(data, { ...Compare.STARTS_DEFAULT_FORM, ...extra }).errors || {});
  assert.deepStrictEqual(errors({ assets: [] }), { assets: "Pick at least one asset." });
  assert.deepStrictEqual(errors({ assets: ["doge", "__proto__"] }), { assets: "Pick at least one asset." });
  assert.deepStrictEqual(errors({ amount: "0" }), { amount: "Use an amount from 1 to 1000000." });
  assert(errors({ amount: "1,5,0" }).amount);
  assert.deepStrictEqual(errors({ months: "70" }), { months: "Use whole months from 2 to 68: the prices for BTC, ETH, SOL and S&P 500 cover 68 months (May 2020 – Dec 2025). To hold 70 months, leave out SOL." });
  assert.deepStrictEqual(errors({ months: "73", assets: ["btc"] }), { months: "Use whole months from 2 to 72: the prices for BTC cover 72 months (Jan 2020 – Dec 2025)." });
  for (const months of ["", "1", "0", "-12", "2.5", "twelve", "1e3", "999999"]) assert(errors({ months }).months, months);
  assert.strictEqual(errors({ months: "70", assets: ["btc", "eth", "sp500"] }).months, undefined);
  // The limits themselves work: 2 months, and every month there is.
  for (const [months, count] of [["2", "67 windows of 2 months"], ["68", "1 window of 68 months"]]) {
    assert.strictEqual(Compare.startsDemoView(data, { ...Compare.STARTS_DEFAULT_FORM, months }).view.count, count);
  }
  const one = Compare.startsDemoView(data, { ...Compare.STARTS_DEFAULT_FORM, months: "68" }).view;
  assert(/no other start dates/.test(one.coverage) && /in the only window/.test(one.rows[0].range));
  assert(one.bandCaption.startsWith("Where the only window ended"), one.bandCaption);
  assert.strictEqual(one.rows[0].median.note, "The only window");
  // Results that differ only in the cents are not worded as a range from a figure to itself.
  const tiny = Compare.startsDemoView(data, { assets: ["sp500"], amount: "1", months: "2" }).view;
  assert.strictEqual(tiny.rows[0].range, "The same $2 ended at about $2 in every window.");
  assert.deepStrictEqual(plain(Compare.startsDemoView(data, { ...Compare.STARTS_DEFAULT_FORM, assets: ["btc", "eth"], amount: "33.33" }).view.invested), "$399.96", "exact contributions, cents and all");
});

test("Start dates view: says what it measures, and never calls a count of the past a chance", () => {
  const { Compare, data } = loadDemoCompare();
  const { view } = Compare.startsDemoView(data, Compare.STARTS_DEFAULT_FORM);
  const notes = view.notes.join(" ");
  for (const said of ["Monthly average prices", "Monthly buys only", "$1,200 per asset: 12 buys of $100", "no dividends, fees", "picked with hindsight",
    "from May 2020 – Dec 2025", "share 11 of their 12 months", "only 5 could fit side by side", "Nothing is filled in or extended", "not advice"]) {
    assert(notes.includes(said), said);
  }
  const html = demoFs.readFileSync("./demo/index.html", "utf8");
  const page = html.slice(html.indexOf('id="cmp-mode-starts"'), html.indexOf("site-footer"));
  const text = `${page} ${JSON.stringify(view)}`;
  assert(!/probabilit|\bchance|\bodds\b|likel|expected return|recommend|you should|forecast/i.test(text), "no probability or advice wording");
});

test("Start dates chart: every result fits the scale, 1× included, doubling only when they are far apart", () => {
  const { Compare, data } = loadDemoCompare();
  const chart = (extra) => Compare.startsDemoView(data, { ...Compare.STARTS_DEFAULT_FORM, ...extra }).view.chart;
  for (const extra of [{}, { assets: ["btc"] }, { assets: ["sp500"] }, { months: "2" }, { months: "48" }, { months: "68" }, { assets: ["sp500"], months: "72" }]) {
    const c = chart(extra);
    const values = c.series.flatMap((s) => s.values);
    assert(c.min <= Math.min(1, ...values) + 1e-9 && c.max >= Math.max(1, ...values) - 1e-9 && c.max > c.min, JSON.stringify([extra, c.min, c.max]));
    assert.strictEqual(c.count, c.series[0].values.length);
    assert(c.yTicks.length >= 2 && c.yTicks.length <= 10, `${c.yTicks.length} lines`);
  }
  // No tick close enough to the first one for their labels to overlap, at any holding period.
  for (let months = 2; months <= 68; months++) {
    const c = chart({ months: String(months) });
    for (const t of c.xTicks.slice(1)) assert(t.index / (c.count - 1) > 0.24, `${months} months: ${t.label}`);
  }
  assert.deepStrictEqual([chart({}).log, chart({ assets: ["btc"] }).log], [true, false]);
  assert.deepStrictEqual(plain(chart({}).yTicks.map((t) => t.label)), ["0.25×", "0.5×", "1×", "2×", "4×", "8×", "16×", "32×"]);
});

test("Compare chart: month labels leave room after the first one, in every custom range", () => {
  const { Compare, data } = loadDemoCompare();
  const months = Compare.monthOptions(data, ["btc", "sp500"]).map((m) => m.value);
  // Twelve starting months cover every place in the calendar a range can begin.
  for (const from of months.slice(0, 12)) {
    for (const to of months.filter((m) => m > from)) {
      const form = { ...Compare.DEFAULT_FORM, window: "range", assets: ["btc", "sp500"], cadence: "monthly", from, to };
      const c = Compare.compareDemoView(data, form).view.chart;
      const clear = c.xTicks[0].label.length > 4 ? 0.24 : 0.17;
      for (const t of c.xTicks.slice(1)) assert(t.index / (c.count - 1) > clear, `${from}..${to}: ${t.label}`);
    }
  }
  // A year label is narrow, so the 2021–2025 window keeps every year.
  const cycle = Compare.compareDemoView(data, { ...Compare.DEFAULT_FORM, window: "cycle" }).view.chart;
  assert.deepStrictEqual(plain(cycle.xTicks.map((t) => t.label)), ["2021", "2022", "2023", "2024", "2025"]);
  // The card is wider, so it keeps a label the page leaves out.
  const { view } = Compare.compareDemoView(data, { ...Compare.DEFAULT_FORM, window: "range", from: "2020-05", to: "2023-07" });
  assert(!view.chart.xTicks.some((t) => t.label === "2021") && view.card.includes(">2021</text>"));
});

test("README start-date challenge example matches the monthly data", () => {
  const { Compare, data } = loadDemoCompare();
  const readme = demoFs.readFileSync(require.resolve("./README.md"), "utf8");
  const section = readme.split("#### Historical Start-Date Challenge")[1].split(/^####/m)[0];
  const { view, result } = Compare.startsDemoView(data, Compare.STARTS_DEFAULT_FORM);
  for (const row of view.rows) {
    const below = row.below.split(" ended")[0].replace(" windows", "");
    assert(section.includes(`| ${row.label} | ${row.best.value} (${row.best.label}) | ${row.median.value} | ${row.worst.value} (${row.worst.label}) | ${below} |`), row.label);
  }
  for (const words of [view.count.split(" of ")[0], "May 2020 – Apr 2021", "Jan 2025 – Dec 2025", view.invested, `only ${result.separate} of the ${result.windows.length}`]) assert(section.includes(words), words);
  const btc = Compare.startsDemoView(data, { ...Compare.STARTS_DEFAULT_FORM, assets: ["btc"] }).view;
  assert(section.includes(`${btc.windows.length} windows`) && section.includes(`(${btc.rows[0].best.label}, ${btc.rows[0].best.value})`));
});

test("Demo page: Start dates is a third Compare mode, hidden until chosen and labelled historical", () => {
  const html = demoFs.readFileSync("./demo/index.html", "utf8");
  const panel = html.slice(html.indexOf('id="panel-compare"'), html.indexOf("site-footer"));
  assert(/name="cmp-mode" value="starts" autocomplete="off">/.test(panel), "not chosen at first");
  assert(/<div id="cmp-mode-starts" hidden>/.test(panel));
  const starts = panel.slice(panel.indexOf('id="cmp-mode-starts"'));
  assert(/Historical Start-Date Challenge/.test(starts) && /Historical results <span class="muted">· not a prediction<\/span>/.test(starts) && !/Illustrative/.test(starts));
  assert(/not MIT licensed/.test(starts) && /non-commercial use, with attribution/.test(starts));
  for (const tag of starts.match(/<(input|select)\b[^>]*>/g)) assert(tag.includes('autocomplete="off"'), tag);
});

// ─────────────────────────────────────────────────────────────────────────────
// Summary
// ─────────────────────────────────────────────────────────────────────────────

console.log("\n" + "─".repeat(60));
console.log(`Tests: ${passed} passed, ${failed} failed`);
console.log("─".repeat(60));

process.exit(failed > 0 ? 1 : 0);

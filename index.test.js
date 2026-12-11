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
  keyboardFor,
  buildMixControlsKeyboard,
  HELP_QUICK_ETF_TEXT,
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
  simCallbackData,
  normalizeMixAllocations,
  resolveBotToken,
  redactSecrets,
  rememberCardOwner,
  callbackDecision,
  rememberShareSnapshot,
  getShareSnapshot,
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
  if (Math.abs(actual - expected) > tolerance) {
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

test("simCallbackData matches the sim action pattern and fits in 64 bytes", () => {
  const simPattern = /^sim:(\d+):(\d+(?:\.\d+)?):(-?\d+(?:\.\d+)?)$/;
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
  assert.strictEqual(simCallbackData(429.3, 20, 7.5), "sim:429:20:7.5");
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
// Summary
// ─────────────────────────────────────────────────────────────────────────────

console.log("\n" + "─".repeat(60));
console.log(`Tests: ${passed} passed, ${failed} failed`);
console.log("─".repeat(60));

process.exit(failed > 0 ? 1 : 0);

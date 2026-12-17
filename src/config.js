// Shared constants for the bot and the browser demo. No Node or Telegram APIs here:
// scripts/build-demo.js bundles this file for the browser.

// /base, /bull and /pain in Telegram, and the Simulator presets in the browser demo.
const PRESETS = {
  base: { weeklyAmount: 100, years: 10, annualReturnPct: 7, annualFeePct: 0, shockPct: -30, shockYear: 3 },
  bull: { weeklyAmount: 100, years: 10, annualReturnPct: 12, annualFeePct: 0, shockPct: null, shockYear: null },
  pain: { weeklyAmount: 100, years: 10, annualReturnPct: 7, annualFeePct: 0, shockPct: -50, shockYear: 2 }
};

const DEFAULTS = {
  weeklyAmount: 100,
  years: 10,
  annualReturnPct: 7,
  annualFeePct: 0,
  shockPct: null,
  shockYear: null,
  frequency: "weekly",  // "weekly" or "monthly"
  inflationPct: 3,      // for real return calculation
  currency: "usd"       // "usd", "eur", or "chf"
};

const LIMITS = {
  weeklyAmount: { min: 0, max: 1_000_000 },
  years: { min: 0, max: 50 },
  annualReturnPct: { min: -100, max: 200 },
  annualFeePct: { min: 0, max: 5 },
  shockPct: { min: -95, max: 0 },
  inflationPct: { min: 0, max: 20 }
};

// Currency support
const CURRENCIES = {
  usd: { symbol: "$", name: "US Dollar", code: "USD" },
  eur: { symbol: "€", name: "Euro", code: "EUR" },
  chf: { symbol: "CHF ", name: "Swiss Franc", code: "CHF" }
};

const GOAL_LIMITS = {
  target: { min: 1, max: 1_000_000_000_000 },
  years: { min: 1, max: LIMITS.years.max },
  annualReturnPct: { min: -99, max: LIMITS.annualReturnPct.max }
};

// DCA Coach: fixed, illustrative assumptions. Not predictions.
const COACH = {
  baselineReturnPct: DEFAULTS.annualReturnPct,
  lowerReturnPct: 4,
  crashPct: -30,
  crashYear: 3
};

// Accepted answers. Deadline is in years; the target is whole units.
const COACH_LIMITS = {
  target: GOAL_LIMITS.target,
  monthly: LIMITS.weeklyAmount,
  deadline: GOAL_LIMITS.years
};

// What "Change assumptions" can set (#69). The baseline stays above the fixed lower-return
// scenario, and positive, so a longer timeline always helps. The crash size stays fixed.
const COACH_ASSUMPTION_LIMITS = {
  baselineReturnPct: { min: COACH.lowerReturnPct + 1, max: 15 },
  crashYear: { min: 1, max: LIMITS.years.max }
};

// The public demo (GitHub Pages). Printed on downloadable charts.
const DEMO_URL = "https://waltermustang.github.io/dca-shock-bot/";

module.exports = {
  DEMO_URL,
  PRESETS,
  DEFAULTS,
  LIMITS,
  CURRENCIES,
  GOAL_LIMITS,
  COACH,
  COACH_LIMITS,
  COACH_ASSUMPTION_LIMITS
};

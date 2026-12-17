// DCA Coach core shared by the Telegram bot and the browser demo.
//
// It binds the simulator, the answer parser and the formatting helpers to the shared
// constants in src/config.js. It must stay free of Node and Telegram APIs:
// scripts/build-demo.js bundles it, with only the src/ modules it requires, for the browser.

const config = require("../config");
const simulation = require("../sim/simulation");
const parsing = require("../parsing/commands");
const formatting = require("../ui/formatting");

const { DEFAULTS, LIMITS, CURRENCIES, COACH, COACH_LIMITS } = config;

function toNum(x, fallback) {
  const n = Number(x);
  return Number.isFinite(n) ? n : fallback;
}

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

function clampParams(p) {
  return simulation.clampParams(p, { DEFAULTS, LIMITS, toNum, clamp, CURRENCIES });
}

function simulateDCA(params) {
  return simulation.simulateDCA(params, {
    clampParams,
    weeklyRateFromAnnual: simulation.weeklyRateFromAnnual,
    weeklyFeeFactorFromAnnual: simulation.weeklyFeeFactorFromAnnual
  });
}

/**
 * @param {{target:number, monthly:number, months:number}} input Validated input
 * @param {{baselineReturnPct?:number, crashYear?:number}} [assumptions] Changed assumptions (#69);
 *   the rest stay as in COACH.
 */
function planCoach(input, assumptions = {}) {
  return simulation.planCoach(input, { simulateDCA, COACH: { ...COACH, ...assumptions }, LIMITS });
}

/** Validate one Coach answer exactly as the bot does. */
function parseCoachField(field, text) {
  return parsing.parseCoachField(field, text, { COACH_LIMITS, CURRENCIES });
}

const DEMO_FIELDS = ["target", "monthly", "deadline"];

/**
 * Browser demo result for the three Coach answers, as typed.
 *
 * The plan is the bot's own planCoach with its default assumptions; this only picks the
 * numbers the demo shows and formats them the way the Telegram reply does. Money is
 * formatted in en-US so every browser shows the same digits as the bot.
 *
 * @param {{target:string, monthly:string, deadline:string}} answers Raw text from the form
 * @param {{crash?:boolean, currency?:string}} [options]
 * @returns {{ok:false, errors:object}|{ok:true, plan:object, view:object}}
 */
function coachDemoView(answers, options = {}) {
  const src = answers && typeof answers === "object" ? answers : {};
  const curr = typeof options.currency === "string" && Object.prototype.hasOwnProperty.call(CURRENCIES, options.currency)
    ? options.currency
    : DEFAULTS.currency;

  const errors = {};
  const values = {};
  for (const field of DEMO_FIELDS) {
    const raw = Object.prototype.hasOwnProperty.call(src, field) ? src[field] : "";
    const parsed = parseCoachField(field, raw);
    if (parsed.ok) values[field] = parsed.value;
    else errors[field] = coachFieldError(field, parsed.reason, curr);
  }
  if (Object.keys(errors).length > 0) return { ok: false, errors };

  const input = { target: values.target, monthly: values.monthly, months: values.deadline };
  const plan = planCoach(input);
  const deps = { CURRENCIES, locale: "en-US" };
  const centsMode = formatting.coachCentsMode(plan);
  const money = (x) => centsMode ? formatting.formatMoneyCents(x, curr, deps) : formatting.formatMoney(x, curr, deps);
  const suggestedMoney = (x) => Number.isInteger(x) ? money(x) : formatting.formatMoneyCents(x, curr, deps);
  const a = plan.assumptions;

  const scenario = (label, assumption, o) => {
    const gapAmount = o.reached
      ? money(Math.max(0, o.finalValue - input.target))
      : (o.shortfall < 0.005 ? "less than one cent" : money(o.shortfall));
    return {
      label,
      assumption,
      reached: o.reached,
      balance: money(o.finalValue),
      gapAmount,
      // Worded as in the Telegram reply.
      gap: o.reached ? `${gapAmount} above goal` : `${gapAmount} short`
    };
  };

  const crashLabel = `${a.baselineReturnPct}%/yr, ${a.crashPct}% crash at year ${a.crashYear}`;
  const crash = plan.crash.status === "ok"
    ? { status: "ok", ...scenario("Baseline + crash", crashLabel, plan.crash) }
    : { status: "outside", label: "Baseline + crash", assumption: crashLabel,
      note: `Not run: the assumed crash at year ${a.crashYear} falls after your deadline (${formatting.formatCoachDuration(input.months)}), so it was not moved earlier.` };

  let topUp = null;
  if (plan.options) {
    const { morePerMonth } = plan.options;
    topUp = morePerMonth.status === "ok"
      ? { status: "ok", monthly: suggestedMoney(morePerMonth.monthly), extra: suggestedMoney(morePerMonth.extra), reaches: money(morePerMonth.finalValue) }
      : { status: "unreachable", max: money(LIMITS.weeklyAmount.max) };
  }

  return {
    ok: true,
    plan,
    view: {
      goal: money(input.target),
      monthly: money(input.monthly),
      duration: formatting.formatCoachDuration(input.months),
      contributed: money(plan.baseline.contributed),
      baseline: scenario("Baseline", `${a.baselineReturnPct}%/yr`, plan.baseline),
      crash: options.crash ? crash : null,
      topUp,
      baselineReturnPct: a.baselineReturnPct
    }
  };
}

function coachFieldError(field, reason, curr) {
  if (reason === "currency") return "Enter a plain number; leave out currency symbols and codes.";
  if (reason === "range") {
    const lim = COACH_LIMITS[field];
    const deps = { CURRENCIES, locale: "en-US" };
    return field === "deadline"
      ? `Enter ${lim.min} to ${lim.max} years.`
      : `Enter ${formatting.formatMoney(lim.min, curr, deps)} to ${formatting.formatMoney(lim.max, curr, deps)}.`;
  }
  return "Enter a plain number, like 50000.";
}

module.exports = {
  ...config,
  toNum,
  clamp,
  clampParams,
  simulateDCA,
  planCoach,
  parseCoachField,
  coachDemoView
};

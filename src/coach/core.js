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

/** contributionAt is only for the Simulator's contribution schedule; see simulation.simulateDCA. */
function simulateDCA(params, contributionAt) {
  return simulation.simulateDCA(params, {
    contributionAt,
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

/** The assumptions a Coach plan starts from, for the two that a card can change. */
function coachDefaultAssumptions() {
  return { baselineReturnPct: COACH.baselineReturnPct, crashYear: COACH.crashYear };
}

/**
 * One plan under the default and the changed assumptions (#86). Both sides use the same input, so
 * only the assumptions differ. Returns null when the assumptions are the defaults.
 *
 * `affected` lists the scenarios whose assumptions changed. `gapChange` is the change in
 * (goal - balance): negative means closer to, or further above, the goal. It is null when a side
 * was not run, because its crash falls after the deadline.
 *
 * @param {{target:number, monthly:number, months:number}} input
 * @param {{baselineReturnPct:number, crashYear:number}} assumptions
 */
function compareCoachAssumptions(input, assumptions) {
  const defaults = coachDefaultAssumptions();
  const returnChanged = assumptions.baselineReturnPct !== defaults.baselineReturnPct;
  if (!returnChanged && assumptions.crashYear === defaults.crashYear) return null;

  const original = planCoach(input, defaults);
  const adjusted = planCoach(input, assumptions);
  // The crash scenario starts from the baseline return, so both changes affect it.
  const affected = (returnChanged ? ["baseline", "crash"] : ["crash"]).map((key) => {
    const before = original[key];
    const after = adjusted[key];
    const ran = before.status !== "outside" && after.status !== "outside";
    return { key, before, after, gapChange: ran ? before.finalValue - after.finalValue : null };
  });
  return { original, adjusted, affected };
}

/** Validate one Coach answer exactly as the bot does. */
function parseCoachField(field, text) {
  return parsing.parseCoachField(field, text, { COACH_LIMITS, CURRENCIES });
}

const DEMO_FIELDS = ["target", "monthly", "deadline"];
const DEMO_AMOUNT_FIELDS = ["target", "monthly"];

/**
 * Read a demo amount typed on a phone keyboard, before the bot's own parser sees it.
 * Only forms with one possible reading are rewritten; Telegram's parser is not changed.
 *
 *   "500,50", "500,5"        comma decimal (a thousands group always has 3 digits) -> "500.50"
 *   "1’000", "1'000.50"      Swiss apostrophe grouping -> "1000", "1000.50"
 *   "1.000,50", "1.000.000"  dot grouping with a comma decimal, or several dot groups
 *
 * One comma or one dot followed by exactly three digits ("1,000", "1.000") could be a
 * thousands separator or a decimal point, so it is refused as ambiguous instead of guessed.
 * Anything else is passed on unchanged, for parseCoachField to accept or refuse.
 *
 * @param {string} text
 * @returns {{ok:true, text:string, normalized:boolean}|{ok:false, reason:"ambiguous"}}
 */
function normalizeDemoAmount(text) {
  const s = String(text == null ? "" : text).trim();
  if (/^\d{1,3}[.,]\d{3}$/.test(s)) return { ok: false, reason: "ambiguous" };
  let out = null;
  if (/^\d+,\d{1,2}$/.test(s)) out = s.replace(",", ".");
  else if (/^\d{1,3}(?:['’]\d{3})+(?:[.,]\d{1,2})?$/.test(s)) out = s.replace(/['’]/g, "").replace(",", ".");
  else if (/^\d{1,3}(?:\.\d{3})+,\d{1,2}$/.test(s)) out = s.replace(/\./g, "").replace(",", ".");
  else if (/^\d{1,3}(?:\.\d{3}){2,}$/.test(s)) out = s.replace(/\./g, "");
  return out === null ? { ok: true, text: s, normalized: false } : { ok: true, text: out, normalized: true };
}

/**
 * Browser demo result for the three Coach answers, as typed.
 *
 * The plan is the bot's own planCoach, with optional demo assumptions; this only picks the
 * numbers the demo shows and formats them the way the Telegram reply does. Money is
 * formatted in en-US so every browser shows the same digits as the bot.
 *
 * @param {{target:string, monthly:string, deadline:string}} answers Raw text from the form
 * @param {{crash?:boolean, currency?:string, assumptions?:{baselineReturnPct?:number, crashYear?:number}}} [options]
 * @returns {{ok:false, errors:object}|{ok:true, plan:object, view:object}}
 */
function coachDemoView(answers, options = {}) {
  const src = answers && typeof answers === "object" ? answers : {};
  const curr = typeof options.currency === "string" && Object.prototype.hasOwnProperty.call(CURRENCIES, options.currency)
    ? options.currency
    : DEFAULTS.currency;

  const errors = {};
  const values = {};
  // How a rewritten amount was read ("Read as 500.50"), so nothing changes silently.
  const readAs = {};
  for (const field of DEMO_FIELDS) {
    let raw = Object.prototype.hasOwnProperty.call(src, field) ? src[field] : "";
    if (DEMO_AMOUNT_FIELDS.includes(field)) {
      const amount = normalizeDemoAmount(raw);
      if (!amount.ok) {
        errors[field] = coachFieldError(field, amount.reason, curr, raw);
        continue;
      }
      raw = amount.text;
    }
    const parsed = parseCoachField(field, raw);
    if (parsed.ok && DEMO_AMOUNT_FIELDS.includes(field) && raw !== String(src[field]).trim()) {
      readAs[field] = `Read as ${parsed.value.toFixed(2)}`;
    }
    if (parsed.ok) values[field] = parsed.value;
    else errors[field] = coachFieldError(field, parsed.reason, curr, raw);
  }
  if (Object.keys(errors).length > 0) return { ok: false, errors, readAs };

  const input = { target: values.target, monthly: values.monthly, months: values.deadline };
  const plan = planCoach(input, options.assumptions);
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
    readAs,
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

function coachFieldError(field, reason, curr, raw) {
  if (reason === "ambiguous") {
    const s = String(raw).trim();
    // As a number, so "0.004" is offered as 4 or 0.004, never as "0004".
    const digits = Number(s.replace(/[.,]/, ""));
    const decimal = Number(s.replace(",", "."));
    return `"${s}" is unclear: it could mean ${digits} or ${decimal}. Type ${digits} without a separator, and use a dot only for cents.`;
  }
  if (reason === "currency") return "Enter a plain number; leave out currency symbols and codes.";
  if (reason === "range") {
    const lim = COACH_LIMITS[field];
    const deps = { CURRENCIES, locale: "en-US" };
    return field === "deadline"
      ? `Enter ${lim.min} to ${lim.max} years.`
      : `Enter ${formatting.formatMoney(lim.min, curr, deps)} to ${formatting.formatMoney(lim.max, curr, deps)}.`;
  }
  return DEMO_AMOUNT_FIELDS.includes(field)
    ? "Enter a plain number, with a dot for cents, like 1000.50."
    : "Enter a plain number of years, like 10 or 7.5.";
}

module.exports = {
  ...config,
  toNum,
  clamp,
  clampParams,
  simulateDCA,
  planCoach,
  coachDefaultAssumptions,
  compareCoachAssumptions,
  parseCoachField,
  normalizeDemoAmount,
  coachDemoView
};

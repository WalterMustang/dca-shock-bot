// Simulator tab of the browser demo: the browser version of Telegram's /dca.
//
// No second calculator: the form is turned into the same params object /dca builds, run
// through the bot's clampParams and simulateDCA, and formatted with the bot's formatMoney.
// Must stay free of Node and Telegram APIs: scripts/build-demo.js bundles it for the browser.

const { PRESETS, DEFAULTS, LIMITS, CURRENCIES } = require("../config");
const coachCore = require("../coach/core");
const parsing = require("../parsing/commands");
const formatting = require("../ui/formatting");

const hasOwn = (obj, key) => Object.prototype.hasOwnProperty.call(obj, key);
const CHART_POINTS = 120;

// Form field -> /dca param, how the form shows it, and whether a minus sign is allowed.
const FIELDS = {
  amount: { param: "weeklyAmount", signed: false },
  years: { param: "years", signed: false },
  returnPct: { param: "annualReturnPct", signed: true },
  feePct: { param: "annualFeePct", signed: false },
  inflationPct: { param: "inflationPct", signed: false },
  crashSize: { param: "shockPct", signed: true, crash: true, show: (v) => Math.abs(v) },
  crashYear: { param: "shockYear", signed: false, crash: true }
};

/**
 * Read one number typed in the form. Uses the demo's amount rules (dot for decimals;
 * unambiguous phone input such as "7,5" is read and reported; "1,000" is refused as
 * ambiguous) and the bot's strict number parser.
 * @returns {{ok:true, value:number, readAs?:string}|{ok:false, reason:"format"|"ambiguous"}}
 */
function parseSimNumber(text, signed) {
  let s = String(text == null ? "" : text).trim();
  let sign = 1;
  if (signed && /^[-−]/.test(s)) {
    sign = -1;
    s = s.slice(1).trim();
  }
  const amount = coachCore.normalizeDemoAmount(s);
  if (!amount.ok) return { ok: false, reason: amount.reason };
  const n = parsing.parseCoachAmount(amount.text);
  if (n === null) return { ok: false, reason: "format" };
  const value = n === 0 ? 0 : sign * n;
  return amount.normalized ? { ok: true, value, readAs: `Read as ${value}` } : { ok: true, value };
}

function fieldError(reason, raw) {
  if (reason === "ambiguous") {
    const s = String(raw).trim();
    return `"${s}" is unclear: it could mean ${s.replace(/[.,]/, "")} or ${Number(s.replace(",", "."))}. Use a dot only for decimals.`;
  }
  return "Enter a number, with a dot for decimals, like 7.5.";
}

function currencyOf(code) {
  return typeof code === "string" && hasOwn(CURRENCIES, code) ? code : DEFAULTS.currency;
}

/**
 * The form values for a Telegram preset (/base, /bull, /pain), after the same
 * clampParams the bot applies. Crash fields are left out when the preset has no crash,
 * so the form keeps whatever crash size and year it had.
 */
function presetForm(key) {
  const preset = hasOwn(PRESETS, key) ? PRESETS[key] : null;
  if (!preset) return null;
  const p = coachCore.clampParams(preset);
  const form = {
    amount: String(p.weeklyAmount),
    cadence: p.frequency,
    years: String(p.years),
    returnPct: String(p.annualReturnPct),
    feePct: String(p.annualFeePct),
    inflationPct: String(p.inflationPct),
    crash: p.shockPct !== null
  };
  if (form.crash) {
    form.crashSize = String(Math.abs(p.shockPct));
    form.crashYear = String(p.shockYear);
  }
  return form;
}

/**
 * Evenly spaced chart points. Always keeps the last period and, with a crash, the period
 * just before it and the crash period itself, so the drop is drawn where the simulation
 * applied it instead of being smoothed across skipped points.
 */
function chartData(sim, comparison) {
  const p = sim.params;
  const perYear = p.frequency === "monthly" ? 12 : 52;
  const n = sim.series.length;
  const step = Math.max(1, Math.ceil(n / CHART_POINTS));
  const keep = new Set();
  for (let i = step - 1; i < n; i += step) keep.add(i);
  if (n > 0) keep.add(n - 1);
  // series[i] is the balance at the end of period i + 1; index -1 is the starting point.
  const crashIndex = sim.shockPeriod ? sim.shockPeriod - 1 : null;
  if (crashIndex !== null && crashIndex < n) {
    keep.add(crashIndex);
    if (crashIndex >= 1) keep.add(crashIndex - 1);
  }
  const points = [{ year: 0, contributed: 0, balance: 0, noCrash: comparison ? 0 : null }];
  for (const i of [...keep].sort((a, b) => a - b)) points.push(point(i));
  function point(i) {
    return {
      year: (i + 1) / perYear,
      // simulateDCA adds the same contribution every period, starting from zero.
      contributed: p.weeklyAmount * (i + 1),
      balance: sim.series[i],
      noCrash: comparison ? comparison.series[i] : null
    };
  }
  const max = Math.max(1, ...points.map((pt) => Math.max(pt.contributed, pt.balance, pt.noCrash || 0)));
  // The marker sits at the simulated crash period, not at the typed year: a crash in
  // year 2.3 of a weekly plan lands in week 119, i.e. year 119 / 52.
  const crashYear = crashIndex !== null ? sim.shockPeriod / perYear : null;
  return { points, max, years: p.years, crashYear };
}

/**
 * The Simulator result for the form, as typed.
 *
 * @param {{amount:string, cadence:string, years:string, returnPct:string, feePct:string,
 *   inflationPct:string, crash:boolean, crashSize:string, crashYear:string, currency?:string}} form
 * @returns {{ok:false, errors:object, notes:object}|{ok:true, params:object, sim:object,
 *   comparison:null|{params:object, sim:object}, notes:object, view:object}}
 *   comparison is the same plan with only the crash removed (shockPct and shockYear null).
 */
function simulatorDemoView(form) {
  const src = form && typeof form === "object" ? form : {};
  const crashOn = src.crash === true;
  const errors = {};
  const notes = {};
  const raw = {};

  for (const [field, spec] of Object.entries(FIELDS)) {
    if (spec.crash && !crashOn) continue;
    const text = hasOwn(src, field) ? src[field] : "";
    const parsed = parseSimNumber(text, spec.signed);
    if (!parsed.ok) {
      errors[field] = fieldError(parsed.reason, text);
      continue;
    }
    if (parsed.readAs) notes[field] = parsed.readAs;
    // The crash is entered as a size ("30" = a 30% drop); /dca takes it as -30.
    raw[spec.param] = field === "crashSize" ? (parsed.value === 0 ? 0 : -Math.abs(parsed.value)) : parsed.value;
    if (field === "crashSize" && parsed.value < 0) notes[field] = `Read as a ${Math.abs(parsed.value)}% drop`;
  }
  if (Object.keys(errors).length > 0) return { ok: false, errors, notes };

  const curr = currencyOf(src.currency);
  const input = {
    ...raw,
    frequency: src.cadence === "monthly" ? "monthly" : "weekly",
    currency: curr,
    shockPct: crashOn ? raw.shockPct : null,
    shockYear: crashOn ? raw.shockYear : null
  };
  // The bot's own limits. Telegram clamps out-of-range values; the demo does the same,
  // and says so next to the field instead of changing the value silently.
  const params = coachCore.clampParams(input);
  for (const [field, spec] of Object.entries(FIELDS)) {
    if (!hasOwn(input, spec.param) || input[spec.param] === null) continue;
    if (params[spec.param] !== input[spec.param]) {
      const show = spec.show || ((v) => v);
      notes[field] = field === "crashYear"
        ? `Moved to year ${params.shockYear}, the end of the plan, as in Telegram`
        : `Limited to ${show(params[spec.param])}, the bot's ${limitText(spec.param)}`;
    }
  }

  const sim = coachCore.simulateDCA(params);
  let comparison = null;
  if (params.shockPct !== null) {
    const noCrashParams = { ...params, shockPct: null, shockYear: null };
    comparison = { params: noCrashParams, sim: coachCore.simulateDCA(noCrashParams) };
  }

  const deps = { CURRENCIES, locale: "en-US" };
  const money = (x) => formatting.formatMoney(x, curr, deps);
  const crashCost = comparison ? comparison.sim.finalValue - sim.finalValue : null;
  const view = {
    cadence: params.frequency === "monthly" ? "month" : "week",
    contribution: money(params.weeklyAmount),
    years: params.years,
    returnPct: params.annualReturnPct,
    feePct: params.annualFeePct,
    inflationPct: params.inflationPct,
    contributed: money(sim.contributed),
    ending: money(sim.finalValue),
    gains: money(sim.gains),
    inflationAdjusted: money(sim.inflationAdjusted),
    crash: comparison
      ? {
        sizePct: Math.abs(params.shockPct),
        year: params.shockYear,
        withoutCrash: money(comparison.sim.finalValue),
        cost: money(Math.abs(crashCost)),
        costPct: comparison.sim.finalValue > 0 ? Math.round((crashCost / comparison.sim.finalValue) * 1000) / 10 : 0,
        lower: crashCost > 0
      }
      : null,
    chart: chartData(sim, comparison ? comparison.sim : null),
    symbol: CURRENCIES[curr].symbol
  };

  return { ok: true, params, sim, comparison, notes, view };
}

function limitText(param) {
  const lim = param === "shockPct" ? { min: 0, max: -LIMITS.shockPct.min } : LIMITS[param];
  const unit = param === "years" ? " years" : param === "weeklyAmount" ? "" : "%";
  return `range of ${lim.min} to ${lim.max}${unit}`;
}

module.exports = {
  PRESETS,
  presetForm,
  parseSimNumber,
  simulatorDemoView
};

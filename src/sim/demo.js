// Simulator tab of the browser demo: the browser version of Telegram's /dca.
//
// No second calculator: the form is turned into the same params object /dca builds, run
// through the bot's clampParams and simulateDCA, and formatted with the bot's formatMoney.
// Must stay free of Node and Telegram APIs: scripts/build-demo.js bundles it for the browser.

const { PRESETS, DEFAULTS, LIMITS, CURRENCIES, GOAL_LIMITS, DEMO_URL } = require("../config");
const { renderSimulatorImageSvg } = require("./image");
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
    return `"${s}" is unclear: it could mean ${Number(s.replace(/[.,]/, ""))} or ${Number(s.replace(",", "."))}. Use a dot only for decimals.`;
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

const PLAN_PREFIX = "#plan=1:";
const MAX_PLAN_LENGTH = 1024;
const SCHEDULE_FIELDS = ["pauseFrom", "pauseTo", "changeMonth", "changeAmount", "goal"];

// Only active inputs travel. Empty schedule fields are explicit so a missing
// field can never pick up a sample value from the receiving page.
function planHash(form) {
  if (!form || !["weekly", "monthly"].includes(form.cadence) ||
      typeof form.currency !== "string" || !hasOwn(CURRENCIES, form.currency) ||
      typeof form.crash !== "boolean" || typeof form.schedule !== "boolean") return null;

  const { cadence, currency, crash, schedule } = form;
  const plan = { cadence, currency, crash, schedule };
  const fields = Object.keys(FIELDS).filter(key => crash || !FIELDS[key].crash);
  if (schedule) fields.push(...SCHEDULE_FIELDS);
  for (const key of fields) {
    const value = form[key];
    if (typeof value !== "string" || value.length > 64 || /[^0-9.,'’− -]/.test(value)) return null;
    plan[key] = value;
  }

  const result = schedule ? scheduleDemoView(plan) : simulatorDemoView(plan);
  if (!result.ok) return null;
  // The interactive form allows clamping. A shared link must be exact.
  const params = schedule ? result.flat.params : result.params;
  for (const [key, spec] of Object.entries(FIELDS)) {
    if (spec.crash && !crash) continue;
    const parsed = parseSimNumber(plan[key], spec.signed);
    const expected = key === "crashSize" ? -Math.abs(parsed.value) : parsed.value;
    if (expected !== params[spec.param]) return null;
  }
  if (schedule && result.events.change &&
      parseSimNumber(plan.changeAmount, false).value !== result.events.change.amount) return null;

  const hash = PLAN_PREFIX + encodeURIComponent(JSON.stringify(plan));
  return hash.length <= MAX_PLAN_LENGTH ? hash : null;
}

function planLink(form, page) {
  const hash = planHash(form);
  return hash && pageBase(page) + hash;
}

function planFromHash(hash) {
  if (typeof hash !== "string" || hash.length > MAX_PLAN_LENGTH || !hash.startsWith(PLAN_PREFIX)) return null;
  try {
    const plan = JSON.parse(decodeURIComponent(hash.slice(PLAN_PREFIX.length)));
    // Require the exact v1 encoding, rejecting duplicate, unknown and inactive keys.
    return planHash(plan) === hash ? plan : null;
  } catch {
    return null;
  }
}

const PRESET_HASH = "#preset=";

/** The preset ID in a "#preset=bull" address, or null when it is missing or not a built-in preset. */
function presetFromHash(hash) {
  const text = String(hash || "");
  const key = text.startsWith(PRESET_HASH) ? text.slice(PRESET_HASH.length) : "";
  return hasOwn(PRESETS, key) ? key : null;
}

/** The page's address without its query and fragment, for links to share (Simulator and Compare). */
function pageBase(page) {
  return /^https?:$/.test(page.protocol) ? page.origin + page.pathname : DEMO_URL;
}

/**
 * A link that opens the Simulator with a built-in preset. The preset ID is all it carries: only the
 * page's origin and path are kept, so no form value, query or fragment gets in. A page opened from
 * a file links to the public demo instead, since its path could name the visitor's folders.
 * @param {string} key Preset ID
 * @param {{protocol:string, origin:string, pathname:string}} page window.location
 * @returns {string|null}
 */
function presetLink(key, page) {
  if (!hasOwn(PRESETS, key)) return null;
  return pageBase(page) + PRESET_HASH + key;
}

/**
 * Evenly spaced chart points. Always keeps the last period and, with a crash, the period
 * just before it and the crash period itself, so the drop is drawn where the simulation
 * applied it instead of being smoothed across skipped points.
 *
 * A contribution schedule passes its own money-put-in series and the periods where the
 * contribution changes, so those corners are drawn where they happen too.
 */
function chartData(sim, comparison, schedule) {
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
  for (const period of schedule ? schedule.keep : []) if (period >= 1 && period <= n) keep.add(period - 1);
  const points = [{ year: 0, contributed: 0, balance: 0, noCrash: comparison ? 0 : null }];
  for (const i of [...keep].sort((a, b) => a - b)) points.push(point(i));
  function point(i) {
    return {
      year: (i + 1) / perYear,
      // Without a schedule, simulateDCA adds the same contribution every period, starting from zero.
      contributed: schedule ? sim.contributedSeries[i] : p.weeklyAmount * (i + 1),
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

function yearBreakdown(sim, money) {
  const perYear = sim.params.frequency === "monthly" ? 12 : 52;
  const totalPeriods = sim.series.length;
  const rows = [];
  for (let year = 1; (year - 1) * perYear < totalPeriods; year++) {
    const period = Math.min(year * perYear, totalPeriods);
    const ending = sim.series[period - 1];
    // Contributions are fixed each period. Use the simulator's totals on the
    // final row so it rounds exactly like the summary, even with fractional inputs.
    const contributed = period === totalPeriods ? sim.contributed : sim.params.weeklyAmount * period;
    rows.push({
      year,
      partial: period < year * perYear,
      contributed: money(contributed),
      gains: money(ending - contributed),
      ending: money(ending)
    });
  }
  return rows;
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
    yearBreakdown: yearBreakdown(sim, money),
    symbol: CURRENCIES[curr].symbol
  };

  return { ok: true, params, sim, comparison, notes, view };
}

const formatMoney = (x, code) => formatting.formatMoney(x, code, { CURRENCIES, locale: "en-US" });
/** A typed amount (a contribution or goal): whole units, but one with cents keeps its cents. */
const amountText = (x, code) => (Number.isInteger(x)
  ? formatMoney(x, code)
  : formatting.formatMoneyCents(x, code, { CURRENCIES, locale: "en-US" }));
const contributionText = (result) => amountText(result.params.weeklyAmount, result.params.currency);
const minus = (text) => String(text).replace("-", "−");
const plural = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;

/**
 * The image behind "Download image" for the plan in `result` (a simulatorDemoView result).
 *
 * By default it is private: the chart is indexed (money put in by the end = 100) and nothing
 * in it, text or metadata, is a contribution, balance or other monetary amount. `amounts: true` is the
 * visitor's explicit opt-in to monetary amounts (totals rounded to whole currency units). The no-crash line and its stats appear only
 * when the plan has a crash.
 *
 * @param {object} result From simulatorDemoView
 * @param {{amounts?:boolean}} [options]
 * @returns {{ok:false, error:string}|{ok:true, amounts:boolean, fileName:string, svg:string, model:object}}
 */
function simulatorImage(result, options = {}) {
  if (!result || !result.ok) return { ok: false, error: "Fix the highlighted value to make an image." };
  const amounts = options.amounts === true;
  const { view, params, sim, comparison } = result;
  const pts = view.chart.points;
  const base = pts[pts.length - 1].contributed;
  if (!(base > 0) || !(sim.contributed > 0)) return { ok: false, error: "Add a contribution above 0 to make an image." };

  // Indexed: every value divided by the money put in by the end, times 100.
  const k = amounts ? 1 : 100 / base;
  const idx = (v) => (Math.round((v / sim.contributed) * 1000) / 10).toFixed(1);
  const pct = (ratio) => `${ratio < 0 ? "−" : "+"}${(Math.abs(Math.round(ratio * 1000) / 10)).toFixed(1)}%`;
  const crash = view.crash;
  const url = DEMO_URL.replace(/^https:\/\//, "") + "#simulator";

  const assumptions = [`${minus(view.returnPct)}%/yr return`];
  if (view.feePct > 0) assumptions.push(`${view.feePct}%/yr fee`);
  assumptions.push(crash ? `${minus(-crash.sizePct)}% crash in year ${crash.year}` : "no crash");
  const plan = amounts
    ? `${contributionText(result)} every ${view.cadence} for ${plural(view.years, "year")}`
    : `${view.cadence === "month" ? "Monthly" : "Weekly"} contributions for ${plural(view.years, "year")}`;

  let stats;
  if (amounts) {
    stats = [{ label: "Money put in", value: view.contributed }, { label: "Ending balance", value: view.ending }];
    if (crash) {
      stats.push({ label: "Same plan, no crash", value: crash.withoutCrash });
      stats.push({ label: "Crash effect", value: `${crash.lower ? "−" : "+"}${crash.cost} (${pct(crash.lower ? -crash.costPct / 100 : crash.costPct / 100)})` });
    } else {
      stats.push({ label: "Gain on money put in", value: `${sim.gains < 0 ? "−" : "+"}${formatMoney(Math.abs(sim.gains), params.currency)}` });
    }
  } else {
    stats = [{ label: "Money put in (index)", value: "100.0" }, { label: "Ending balance (index)", value: idx(sim.finalValue) }];
    if (crash) {
      stats.push({ label: "Same plan, no crash (index)", value: idx(comparison.sim.finalValue) });
      stats.push({ label: "Crash effect on the ending balance", value: pct(crash.lower ? -crash.costPct / 100 : crash.costPct / 100) });
    } else {
      stats.push({ label: "Growth on money put in", value: pct(sim.finalValue / sim.contributed - 1) });
    }
  }

  const model = {
    title: "My hypothetical DCA plan",
    label: "Illustrative, not a prediction",
    note: amounts ? "" : "Exact amounts hidden · values are indexed",
    headline: `${plan} · ${assumptions.join(" · ")}`,
    axisCaption: amounts ? `Amounts in ${params.currency.toUpperCase()}, a label only: nothing is converted` : "Index: money put in by the end = 100",
    symbol: amounts ? view.symbol : null,
    years: view.chart.years,
    crashYear: crash ? view.chart.crashYear : null,
    crashLabel: crash ? `−${crash.sizePct}% crash` : null,
    points: pts.map((p) => ({
      year: p.year,
      contributed: p.contributed * k,
      balance: p.balance * k,
      noCrash: p.noCrash === null ? null : p.noCrash * k
    })),
    legend: { balance: "Projected balance", contributed: "Money put in", noCrash: crash ? "Same plan without the crash" : null },
    stats,
    footer: [
      "Illustrative, not a prediction. A constant assumed return, compounded each " + view.cadence + "; no taxes; balances are nominal.",
      amounts ? "Monetary amounts are shown because the sharer chose to show them; totals are rounded to whole currency units." : "Amounts are hidden: every value is indexed so the money put in by the end is 100."
    ],
    url
  };
  return { ok: true, amounts, fileName: amounts ? "dca-simulator-plan-amounts.png" : "dca-simulator-plan-private.png", svg: renderSimulatorImageSvg(model), model };
}

/**
 * The CSV behind "Download CSV": the whole simulated series, one row per contribution period.
 *
 * Units are in the header, since a comment line would break many readers: the period column is
 * period_week or period_month, and amounts name their currency. Amounts are nominal, with two
 * decimals and no grouping; year_fraction has six. The no-crash column appears only when the plan
 * has a crash. Lines end in CRLF (RFC 4180).
 *
 * @param {object} result From simulatorDemoView
 * @returns {{ok:false, error:string}|{ok:true, fileName:string, csv:string, rows:number}}
 */
function simulatorCsv(result) {
  if (!result || !result.ok) return { ok: false, error: "Fix the highlighted value to make a CSV." };
  const { sim, comparison, params } = result;
  if (sim.series.length === 0) return { ok: false, error: "The plan has no completed contribution periods." };

  const monthly = params.frequency === "monthly";
  const perYear = monthly ? 12 : 52;
  // Not toFixed: it switches to exponents from 1e21, which a 50-year plan at 200%/yr exceeds.
  const format = new Intl.NumberFormat("en-US", { useGrouping: false, minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const amount = (x) => format.format(x);

  const header = [`period_${monthly ? "month" : "week"}`, "year_fraction", `contributed_${params.currency}`, `ending_balance_nominal_${params.currency}`];
  if (comparison) header.push(`no_crash_balance_nominal_${params.currency}`);
  const lines = [header.join(",")];
  let contributed = 0;
  sim.series.forEach((balance, i) => {
    contributed += params.weeklyAmount; // summed as simulateDCA does, so the last row is its total
    const row = [String(i + 1), ((i + 1) / perYear).toFixed(6), amount(contributed), amount(balance)];
    if (comparison) row.push(amount(comparison.sim.series[i]));
    lines.push(row.join(","));
  });
  return { ok: true, fileName: "dca-simulator-plan-amounts.csv", csv: lines.join("\r\n") + "\r\n", rows: sim.series.length };
}

// ── Contribution plans (Compare tab): the same plan with two regular contributions ──

// Everything both plans take from the form. Only the amount is read per plan.
const SHARED_FIELDS = ["cadence", "years", "returnPct", "feePct", "crash", "crashSize", "crashYear", "currency"];

/**
 * The whole units formatMoney prints, as an exact integer. Growth and differences are worked out
 * between these, so every sum on screen adds up, also where a float no longer holds single units.
 */
const shownUnits = (x) => BigInt(x.toLocaleString("en-US", { maximumFractionDigits: 0 }).replace(/,/g, ""));

/** Money text and totals in whole shown units, for two plans side by side in one currency. */
function sideBySide(currency) {
  // Not a 0n literal: a browser without BigInt could not then parse the bundle, for any tab.
  const zero = BigInt(0);
  // The minus sign goes before the symbol: "−$56".
  const units = (n) => `${n < zero ? "−" : ""}${formatMoney(n < zero ? -n : n, currency)}`;
  return {
    zero,
    units,
    change: (n) => `${n > zero ? "+" : ""}${units(n)}`,
    totals: (sim) => {
      const contributed = shownUnits(sim.contributed);
      const ending = shownUnits(sim.finalValue);
      return { contributed, growth: ending - contributed, ending };
    },
    format: (values, text) => ({ contributed: text(values.contributed), growth: text(values.growth), ending: text(values.ending) })
  };
}

/**
 * Two plans that differ only in the regular contribution. Each is run by simulatorDemoView, so it
 * has the Simulator's own limits, contribution schedule and rounding.
 *
 * The simulator has no starting balance: projected growth is the ending balance minus the money put
 * in. Inflation is left out, since it only changes the Simulator's "today's money" figure.
 *
 * @param {{amountA:string, amountB:string, cadence:string, years:string, returnPct:string,
 *   feePct:string, crash:boolean, crashSize:string, crashYear:string, currency?:string}} form
 * @returns {{ok:false, errors:object, notes:object}|{ok:true, plans:{A:object, B:object},
 *   notes:object, view:object}} plans holds each simulatorDemoView result.
 */
function plansDemoView(form) {
  const src = form && typeof form === "object" ? form : {};
  const shared = { inflationPct: String(DEFAULTS.inflationPct) };
  for (const field of SHARED_FIELDS) if (hasOwn(src, field)) shared[field] = src[field];

  const errors = {};
  const notes = {};
  const plans = {};
  for (const key of ["A", "B"]) {
    const own = `amount${key}`;
    const result = simulatorDemoView({ ...shared, amount: hasOwn(src, own) ? src[own] : "" });
    for (const [from, to] of [[result.errors || {}, errors], [result.notes, notes]]) {
      for (const [field, text] of Object.entries(from)) to[field === "amount" ? own : field] = text;
    }
    plans[key] = result;
  }
  if (!plans.A.ok || !plans.B.ok) return { ok: false, errors, notes };

  const { params, sim } = plans.A;
  const { zero, units, change, totals, format } = sideBySide(params.currency);
  const a = totals(plans.A.sim);
  const b = totals(plans.B.sim);
  const diff = { contributed: b.contributed - a.contributed, growth: b.growth - a.growth, ending: b.ending - a.ending };

  const perYear = params.frequency === "monthly" ? 12 : 52;
  const years = plans.A.view.yearBreakdown.map(({ year, partial }) => {
    const i = Math.min(year * perYear, sim.series.length) - 1;
    const endingA = shownUnits(sim.series[i]);
    const endingB = shownUnits(plans.B.sim.series[i]);
    return { year, partial, a: units(endingA), b: units(endingB), difference: change(endingB - endingA) };
  });

  const samePlan = params.weeklyAmount === plans.B.params.weeklyAmount;
  let headline = `Plan B ends ${units(diff.ending < zero ? -diff.ending : diff.ending)} ${diff.ending < zero ? "lower" : "higher"} than plan A.`;
  if (samePlan) headline = "Both plans are the same, so there is no difference. Change plan B's contribution.";
  else if (diff.ending === zero) headline = "Both plans end at the same balance, to the whole unit.";

  const cadence = params.frequency === "monthly" ? "monthly" : "weekly";
  // "an 8%", "an 11%", "an 80%": the article follows how the number is said.
  const article = /^(8|1[18](\.|$))/.test(String(Math.abs(params.shockPct))) ? "an" : "a";
  const assumptions = [
    `${plural(sim.series.length, `${cadence} contribution`)} over ${plural(params.years, "year")}`,
    `${minus(params.annualReturnPct)}% a year assumed return`,
    `${params.annualFeePct}% annual fee`,
    params.shockPct === null ? "no crash" : `${article} ${Math.abs(params.shockPct)}% crash in year ${params.shockYear}`,
    "no starting balance",
    `${CURRENCIES[params.currency].code} as a label only`
  ].join(", ");

  return {
    ok: true,
    plans: { A: plans.A, B: plans.B },
    notes,
    view: {
      cadence: plans.A.view.cadence,
      amountA: contributionText(plans.A),
      amountB: contributionText(plans.B),
      a: format(a, units),
      b: format(b, units),
      diff: format(diff, change),
      // "Added" would be wrong when plan B puts in less, and the minus sign already says which way.
      contributedLabel: diff.contributed < zero ? "Difference in contributions" : "Added contributions",
      headline,
      assumptions: `Same for both: ${assumptions}. Nominal values, no taxes.`,
      years
    }
  };
}

// ── Contribution schedule (Simulator): a pause and one later change, against the flat plan ──

// Months are counted from the start of the plan. A period belongs to the month it starts in:
// with 52 weeks to 12 months, a month holds 4 or 5 weekly contributions.
const monthOf = (period, perYear) => Math.floor(((period - 1) * 12) / perYear) + 1;
const firstPeriodOf = (month, perYear) => Math.ceil(((month - 1) * perYear) / 12) + 1;
const lastPeriodOf = (month, perYear) => Math.ceil((month * perYear) / 12);

/** One month number typed in the schedule, from `min` to the plan's last month. */
function parseMonth(text, min, lastMonth) {
  const s = String(text == null ? "" : text).trim();
  if (!/^\d+$/.test(s)) return { ok: false, error: "Enter a whole month number, like 13." };
  const month = Number(s);
  if (month > lastMonth) return { ok: false, error: `The plan ends in month ${lastMonth}.` };
  if (month < min) return { ok: false, error: `Use month ${min} or later.` };
  return { ok: true, month };
}

const isBlank = (text) => String(text == null ? "" : text).trim() === "";

/**
 * The pause, the contribution change and the goal from the form. Each pair of fields is one
 * event: both empty leaves it out, one empty is an error.
 */
function readSchedule(src, lastMonth) {
  const errors = {};
  const notes = {};
  let pause = null;
  let change = null;
  let goal = null;

  if (!isBlank(src.pauseFrom) || !isBlank(src.pauseTo)) {
    const from = parseMonth(src.pauseFrom, 1, lastMonth);
    const to = parseMonth(src.pauseTo, 1, lastMonth);
    if (!from.ok) errors.pauseFrom = from.error;
    if (!to.ok) errors.pauseTo = to.error;
    if (from.ok && to.ok) {
      if (to.month < from.month) errors.pauseTo = `The pause ends before it starts: use month ${from.month} or later.`;
      else pause = { from: from.month, to: to.month };
    }
  }

  if (!isBlank(src.changeMonth) || !isBlank(src.changeAmount)) {
    // Month 1 would not be a later change: it is the contribution field above.
    const month = lastMonth < 2
      ? { ok: false, error: "The plan is too short for a later change." }
      : parseMonth(src.changeMonth, 2, lastMonth);
    const amount = parseSimNumber(src.changeAmount, false);
    if (!month.ok) errors.changeMonth = month.error;
    if (!amount.ok) errors.changeAmount = fieldError(amount.reason, src.changeAmount);
    if (month.ok && pause && month.month >= pause.from && month.month <= pause.to) {
      const after = pause.to < lastMonth ? `month ${pause.to + 1} or later` : "";
      const before = pause.from > 2 ? `before month ${pause.from}` : "";
      const choices = [after, before].filter(Boolean).join(", or ");
      errors.changeMonth = `Month ${month.month} is inside the pause (months ${pause.from}–${pause.to}).${choices ? ` Use ${choices}.` : ""}`;
    } else if (month.ok && amount.ok) {
      const value = Math.min(amount.value, LIMITS.weeklyAmount.max);
      if (amount.readAs) notes.changeAmount = amount.readAs;
      if (value !== amount.value) notes.changeAmount = `Limited to ${value}, the bot's ${limitText("weeklyAmount")}`;
      change = { month: month.month, amount: value };
    }
  }

  if (!isBlank(src.goal)) {
    const parsed = parseSimNumber(src.goal, false);
    const { min, max } = GOAL_LIMITS.target;
    if (!parsed.ok) errors.goal = fieldError(parsed.reason, src.goal);
    else if (parsed.value < min || parsed.value > max) errors.goal = `Enter ${formatMoney(min, src.currency)} to ${formatMoney(max, src.currency)}, or leave it empty.`;
    else {
      goal = parsed.value;
      if (parsed.readAs) notes.goal = parsed.readAs;
    }
  }

  return { errors, notes, pause, change, goal };
}

/**
 * The Simulator plan with a contribution schedule, next to the same plan without it (the flat
 * plan). Both run the bot's own simulation with the same return, fee and crash; only the amount
 * added in each period differs. A pause adds nothing, and afterwards the regular amount is
 * whatever it is by then. A change month inside the pause is refused, not guessed.
 *
 * @param {object} form The simulatorDemoView form, plus {pauseFrom, pauseTo, changeMonth,
 *   changeAmount, goal} as typed
 * @returns {{ok:false, errors:object, notes:object}|{ok:true, flat:object, sim:object,
 *   events:object, goal:number|null, notes:object, view:object}} errors holds only the
 *   schedule's own fields, and `flat` is the flat plan's simulatorDemoView result.
 */
function scheduleDemoView(form) {
  const src = form && typeof form === "object" ? form : {};
  const flat = simulatorDemoView(src);
  // The flat plan's own fields say what is wrong with it.
  if (!flat.ok) return { ok: false, errors: {}, notes: {} };

  const { params } = flat;
  const monthly = params.frequency === "monthly";
  const perYear = monthly ? 12 : 52;
  const total = flat.sim.series.length;
  if (total === 0) return { ok: false, errors: { plan: "The plan has no completed contribution periods, so there is nothing to schedule." }, notes: {} };
  const lastMonth = monthOf(total, perYear);
  const { errors, notes, pause, change, goal } = readSchedule({ ...src, currency: params.currency }, lastMonth);
  if (Object.keys(errors).length > 0) return { ok: false, errors, notes };

  const events = {
    lastMonth,
    pause: pause && { ...pause, firstPeriod: firstPeriodOf(pause.from, perYear), lastPeriod: Math.min(total, lastPeriodOf(pause.to, perYear)) },
    change: change && { ...change, firstPeriod: firstPeriodOf(change.month, perYear) }
  };
  const paused = (period) => Boolean(events.pause) && period >= events.pause.firstPeriod && period <= events.pause.lastPeriod;
  const amountAt = (period) => {
    if (paused(period)) return 0;
    return events.change && period >= events.change.firstPeriod ? events.change.amount : params.weeklyAmount;
  };
  const sim = coachCore.simulateDCA(params, amountAt);

  return {
    ok: true,
    flat,
    sim,
    events,
    goal,
    notes,
    view: scheduleView({ params, flat: flat.sim, sim, events, goal, perYear, paused, amountAt })
  };
}

/** The words and figures the page and the image show for a schedule. */
function scheduleView({ params, flat, sim, events, goal, perYear, paused, amountAt }) {
  const { zero, units, change: signed, totals, format } = sideBySide(params.currency);
  const monthly = perYear === 12;
  const unit = monthly ? "month" : "week";
  const total = sim.series.length;
  const money = (x) => amountText(x, params.currency);

  const a = totals(flat);
  const b = totals(sim);
  const diff = { contributed: b.contributed - a.contributed, growth: b.growth - a.growth, ending: b.ending - a.ending };

  let goalView = null;
  if (goal !== null) {
    const target = shownUnits(goal);
    // Whether the goal is met is decided on the unrounded balance, as in Coach.
    const side = (value) => {
      const gap = shownUnits(value) - target;
      if (value >= goal) return gap > zero ? `${units(gap)} above` : "On goal";
      return gap < zero ? `${units(-gap)} short` : `Under ${formatMoney(1, params.currency)} short`;
    };
    goalView = { target: money(goal), flat: side(flat.finalValue), schedule: side(sim.finalValue), difference: signed(diff.ending) };
  }

  const span = (first, last) => (first === last ? `${unit} ${first}` : `${unit}s ${first}–${last}`);
  const months = (from, to) => (from === to ? `month ${from}` : `months ${from}–${to}`);
  const skipped = events.pause ? events.pause.lastPeriod - events.pause.firstPeriod + 1 : 0;
  const changeText = events.change && `${money(events.change.amount)} a ${unit}` +
    (events.change.amount === params.weeklyAmount ? ", the same as before" : ` instead of ${money(params.weeklyAmount)}`);

  const timing = [
    `${monthly ? "Monthly" : "Weekly"} contributions, one at the start of each ${unit}: ${perYear} a year, ${total} in all. Each then gets that ${unit}'s return and fee.`,
    monthly
      ? "Months are counted from the start of the plan, not the calendar."
      : "Months are counted from the start of the plan, not the calendar. A week belongs to the month it starts in, so a month has 4 or 5 weekly contributions."
  ];
  if (events.pause) {
    const { from, to, firstPeriod, lastPeriod } = events.pause;
    const where = monthly ? months(from, to) : `${months(from, to)} = ${span(firstPeriod, lastPeriod)}`;
    timing.push(`Pause, ${where}: ${plural(skipped, "contribution")} skipped. The balance stays invested.`);
  }
  if (events.change) {
    const { month, firstPeriod } = events.change;
    timing.push(`From month ${month}${monthly ? "" : ` (week ${firstPeriod})`}: ${changeText}.`);
  }
  if (!events.pause && !events.change) timing.push("No pause or change yet, so this is the flat plan.");
  if (sim.shockPeriod !== null) {
    timing.push(`${Math.abs(params.shockPct)}% crash, once, at the end of ${unit} ${sim.shockPeriod} (year ${params.shockYear}), after that ${unit}'s contribution and return` +
      `${paused(sim.shockPeriod) ? ". It falls inside the pause, so there is no contribution that " + unit : ""}. Both plans get the same crash.`);
  }

  const years = [];
  for (let year = 1; (year - 1) * perYear < total; year++) {
    const first = (year - 1) * perYear + 1;
    const last = Math.min(year * perYear, total);
    const notesForYear = [];
    let skippedInYear = 0;
    for (let period = first; period <= last; period++) if (paused(period)) skippedInYear++;
    if (skippedInYear > 0) notesForYear.push(`Paused ${skippedInYear} of ${plural(last - first + 1, unit)}`);
    const start = events.change ? events.change.firstPeriod : 0;
    if (start >= first && start <= last) notesForYear.push(`${money(events.change.amount)} from ${unit} ${start}`);
    if (sim.shockPeriod !== null && sim.shockPeriod >= first && sim.shockPeriod <= last) notesForYear.push(`Crash, ${unit} ${sim.shockPeriod}`);
    years.push({
      year,
      partial: last < year * perYear,
      notes: notesForYear,
      added: units(shownUnits(sim.contributedSeries[last - 1]) - (first > 1 ? shownUnits(sim.contributedSeries[first - 2]) : zero)),
      ending: units(shownUnits(sim.series[last - 1])),
      flat: units(shownUnits(flat.series[last - 1]))
    });
  }

  const unchanged = Array.from({ length: total }, (_, i) => i + 1).every((period) => amountAt(period) === params.weeklyAmount);
  let headline = `With your schedule the plan ends ${units(diff.ending < zero ? -diff.ending : diff.ending)} ${diff.ending < zero ? "lower" : "higher"} than the flat plan.`;
  if (unchanged) headline = "The schedule changes no contribution, so both plans are the same.";
  else if (diff.ending === zero) headline = "Both plans end at the same balance, to the whole unit.";

  return {
    cadence: unit,
    flat: format(a, units),
    schedule: format(b, units),
    diff: format(diff, signed),
    goal: goalView,
    headline,
    timing,
    years
  };
}

/**
 * The image behind the schedule's "Download image". Private by default, like simulatorImage: the
 * chart is indexed (money the flat plan puts in by the end = 100) and nothing in it is a
 * contribution, goal, balance or other amount. `amounts: true` is the visitor's opt-in.
 *
 * @param {object} result From scheduleDemoView
 * @param {{amounts?:boolean}} [options]
 * @returns {{ok:false, error:string}|{ok:true, amounts:boolean, indexedOn:string, fileName:string,
 *   svg:string, model:object}} indexedOn names the plan whose money put in is 100 in a private image.
 */
function scheduleImage(result, options = {}) {
  if (!result || !result.ok) return { ok: false, error: "Fix the highlighted value to make an image." };
  const amounts = options.amounts === true;
  const { flat: flatResult, sim, events, view } = result;
  const { params } = flatResult;
  const flat = flatResult.sim;
  // A flat plan of 0 has nothing to index on; the schedule's own money put in stands in.
  const base = flat.contributed > 0 ? flat.contributed : sim.contributed;
  if (!(base > 0)) return { ok: false, error: "Add a contribution above 0 to make an image." };
  const baseName = flat.contributed > 0 ? "the flat plan" : "the schedule";

  const perYear = params.frequency === "monthly" ? 12 : 52;
  const keep = [];
  if (events.pause) keep.push(events.pause.firstPeriod - 1, events.pause.lastPeriod);
  if (events.change) keep.push(events.change.firstPeriod - 1);
  const chart = chartData(sim, flat, { keep });

  const k = amounts ? 1 : 100 / base;
  const idx = (v) => (Math.round((v / base) * 1000) / 10).toFixed(1);
  const unit = view.cadence;

  const eventText = [];
  if (events.pause) {
    const { from, to } = events.pause;
    eventText.push(from === to ? `Paused in month ${from}` : `Paused in months ${from}–${to}`);
  }
  if (events.change) {
    const { amount, month } = events.change;
    const changeWord = amount === params.weeklyAmount ? "Same contribution" : amount === 0 ? "Contributions stop" : amount > params.weeklyAmount ? "Higher contribution" : "Lower contribution";
    eventText.push(amounts
      ? `${amountText(amount, params.currency)} a ${unit} from month ${month}`
      : `${changeWord.toLowerCase()} from month ${month}`);
  }

  const assumptions = [`${minus(params.annualReturnPct)}%/yr return`];
  if (params.annualFeePct > 0) assumptions.push(`${params.annualFeePct}%/yr fee`);
  assumptions.push(params.shockPct === null ? "no crash" : `${minus(params.shockPct)}% crash in year ${params.shockYear}`);
  const cadence = params.frequency === "monthly" ? "Monthly" : "Weekly";
  const plan = amounts
    ? `${contributionText(flatResult)} every ${unit} for ${plural(params.years, "year")}`
    : `${cadence} contributions for ${plural(params.years, "year")}`;

  const money = (x) => formatMoney(x, params.currency);
  const figure = amounts ? money : idx;
  const suffix = amounts ? "" : " (index)";
  const stats = [
    { label: `Flat: money put in${suffix}`, value: figure(flat.contributed) },
    { label: `Schedule: money put in${suffix}`, value: figure(sim.contributed) },
    { label: `Flat: ending${suffix}`, value: figure(flat.finalValue) },
    { label: `Schedule: ending${suffix}`, value: figure(sim.finalValue) }
  ];

  const footer = [
    `Illustrative, not a prediction. A constant assumed return, compounded each ${unit}; no taxes; balances are nominal. Months count from the plan's start.`,
    amounts
      ? "Monetary amounts are shown because the sharer chose to show them; totals are rounded to whole currency units."
      : `Amounts are hidden: every value is indexed so the money ${baseName} puts in by the end is 100.`
  ];
  // A goal is an amount too, so it is only in the image the visitor opted into.
  // Only the first word goes to lower case: a currency code such as CHF stays as it is.
  const inline = (status) => status.replace(/^(On|Under)\b/, (word) => word.toLowerCase());
  if (amounts && view.goal) footer.push(`Goal ${view.goal.target}. Flat plan: ${inline(view.goal.flat)}. With the schedule: ${inline(view.goal.schedule)}.`);

  const model = {
    title: "My contribution schedule",
    label: "Illustrative, not a prediction",
    note: amounts ? "" : "Exact amounts hidden · values are indexed",
    headline: `${plan} · ${assumptions.join(" · ")}`,
    subhead: eventText.length > 0 ? eventText.join(" · ").replace(/^./, (c) => c.toUpperCase()) : "No pause or change",
    axisCaption: amounts ? `Amounts in ${params.currency.toUpperCase()}, a label only: nothing is converted` : `Index: all the money ${baseName} puts in = 100`,
    symbol: amounts ? CURRENCIES[params.currency].symbol : null,
    years: chart.years,
    crashYear: params.shockPct !== null ? chart.crashYear : null,
    crashLabel: params.shockPct !== null ? `−${Math.abs(params.shockPct)}% crash` : null,
    pause: events.pause ? { from: (events.pause.firstPeriod - 1) / perYear, to: events.pause.lastPeriod / perYear, label: "Pause" } : null,
    change: events.change ? { year: (events.change.firstPeriod - 1) / perYear, label: "Change" } : null,
    points: chart.points.map((pt) => ({ year: pt.year, contributed: pt.contributed * k, balance: pt.balance * k, noCrash: pt.noCrash * k })),
    legend: { balance: "With your schedule", contributed: "Money put in (schedule)", noCrash: "Original flat plan" },
    stats,
    footer,
    url: DEMO_URL.replace(/^https:\/\//, "") + "#simulator"
  };
  return { ok: true, amounts, indexedOn: baseName, fileName: amounts ? "dca-simulator-schedule-amounts.png" : "dca-simulator-schedule-private.png", svg: renderSimulatorImageSvg(model), model };
}

function limitText(param) {
  const lim = param === "shockPct" ? { min: 0, max: -LIMITS.shockPct.min } : LIMITS[param];
  const unit = param === "years" ? " years" : param === "weeklyAmount" ? "" : "%";
  return `range of ${lim.min} to ${lim.max}${unit}`;
}

module.exports = {
  PRESETS,
  pageBase,
  presetForm,
  presetFromHash,
  presetLink,
  planLink,
  planFromHash,
  parseSimNumber,
  fieldError,
  simulatorDemoView,
  simulatorImage,
  simulatorCsv,
  plansDemoView,
  scheduleDemoView,
  scheduleImage
};

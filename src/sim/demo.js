// Simulator tab of the browser demo: the browser version of Telegram's /dca.
//
// No second calculator: the form is turned into the same params object /dca builds, run
// through the bot's clampParams and simulateDCA, and formatted with the bot's formatMoney.
// Must stay free of Node and Telegram APIs: scripts/build-demo.js bundles it for the browser.

const { PRESETS, DEFAULTS, LIMITS, CURRENCIES, DEMO_URL } = require("../config");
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
/** The contribution as the page shows it, but one with cents keeps its cents. */
const contributionText = (result) => (Number.isInteger(result.params.weeklyAmount)
  ? result.view.contribution
  : formatting.formatMoneyCents(result.params.weeklyAmount, result.params.currency, { CURRENCIES, locale: "en-US" }));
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
  // Not a 0n literal: a browser without BigInt could not then parse the bundle, for any tab.
  const zero = BigInt(0);
  // The minus sign goes before the symbol: "−$56".
  const units = (n) => `${n < zero ? "−" : ""}${formatMoney(n < zero ? -n : n, params.currency)}`;
  const change = (n) => `${n > zero ? "+" : ""}${units(n)}`;
  const totals = (result) => {
    const contributed = shownUnits(result.sim.contributed);
    const ending = shownUnits(result.sim.finalValue);
    return { contributed, growth: ending - contributed, ending };
  };
  const a = totals(plans.A);
  const b = totals(plans.B);
  const diff = { contributed: b.contributed - a.contributed, growth: b.growth - a.growth, ending: b.ending - a.ending };
  const format = (values, text) => ({ contributed: text(values.contributed), growth: text(values.growth), ending: text(values.ending) });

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
  parseSimNumber,
  fieldError,
  simulatorDemoView,
  simulatorImage,
  simulatorCsv,
  plansDemoView
};

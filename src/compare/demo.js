// Compare tab of the browser demo, and scripts/compare-assets.js: form values in, everything
// shown out (chart, table, card, CSV, link). The numbers come from ./compare.js.
// No Node or Telegram APIs: scripts/build-demo.js bundles it for the browser.

const { CURRENCIES, DEMO_URL, LIMITS } = require("../config");
const { WINDOWS, MIN_ASSETS, monthIndex, compareAssets, compareShock, scaledDropPct } = require("./compare");
const { renderCompareCardSvg, spreadLabels } = require("./card");
const { niceStep } = require("../ui/svg");
const { parseSimNumber, fieldError, pageBase } = require("../sim/demo");
const formatting = require("../ui/formatting");

const hasOwn = (obj, key) => Object.prototype.hasOwnProperty.call(obj, key);
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const ASSET_IDS = ["btc", "eth", "sol", "sp500"];
const CUSTOM = "custom";

// The custom shock's inputs. `whole` fields take whole years only.
const SHOCK_FIELDS = {
  years: { min: 1, max: 10, whole: true, what: "whole years" },
  crashYear: { min: 0, max: 9, whole: true, what: "whole years" },
  drop: { min: 5, max: 60, what: "percent" },
  growth: { min: -10, max: 30, signed: true, what: "percent" }
};
const AMOUNT = { min: 1, max: LIMITS.weeklyAmount.max };

const DEFAULT_FORM = {
  window: "bear", assets: ASSET_IDS, amount: "100", cadence: "weekly",
  years: "5", crashYear: "1", drop: "20", growth: "7"
};

const money = (x) => formatting.formatMoney(x, "usd", { CURRENCIES, locale: "en-US" });
const cents = (x) => formatting.formatMoneyCents(x, "usd", { CURRENCIES, locale: "en-US" });
/** Prices: cents below 1,000, whole dollars above. */
const priceText = (x) => (x < 1000 ? cents(x) : money(x));
/** "+12.3%" or "−4.0%": a real minus sign, and never "−0.0%". */
function signedPct(x, digits = 1) {
  const fixed = Math.abs(x).toFixed(digits);
  return `${Number(fixed) === 0 ? "" : x < 0 ? "−" : "+"}${fixed}%`;
}
const formatMonth = (m) => `${MONTHS[Number(m.slice(5, 7)) - 1]} ${m.slice(0, 4)}`;
const listOf = (items) => (items.length < 2 ? items.join("") : `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`);

/** The form as numbers, or an error per field. */
function readForm(form, data) {
  const errors = {};
  const src = form && typeof form === "object" ? form : {};
  const custom = src.window === CUSTOM;
  if (!custom && !hasOwn(WINDOWS, src.window)) errors.window = "Pick a window from the list.";
  const picked = Array.isArray(src.assets) ? src.assets : [];
  const assets = ASSET_IDS.filter((id) => picked.includes(id) && hasOwn(data, id));
  if (assets.length < MIN_ASSETS) errors.assets = "Pick at least two assets to compare.";
  const number = (field, spec) => {
    const parsed = parseSimNumber(src[field], spec.signed);
    if (!parsed.ok) errors[field] = fieldError(parsed.reason, src[field]);
    else if (parsed.value < spec.min || parsed.value > spec.max || (spec.whole && !Number.isInteger(parsed.value))) {
      errors[field] = `Use ${spec.what} from ${spec.min} to ${spec.max}.`.replace("-", "−");
    }
    return parsed.value;
  };
  const values = { window: src.window, custom, assets, cadence: src.cadence === "monthly" ? "monthly" : "weekly" };
  values.amount = number("amount", { ...AMOUNT, what: "an amount" });
  if (custom) {
    for (const [field, spec] of Object.entries(SHOCK_FIELDS)) values[field] = number(field, spec);
    if (!errors.years && !errors.crashYear && values.crashYear >= values.years) errors.crashYear = "The crash has to start before the plan ends.";
  }
  return { ok: Object.keys(errors).length === 0, errors, values };
}

// ── Link ("#compare=bear&assets=btc,eth&amount=100&cadence=weekly") ──────────

const COMPARE_HASH = "#compare=";

/**
 * A link that restores this exact comparison. Unlike the Simulator's preset links it has to carry
 * the plan (amount and cadence), so the page says so next to the button. Nothing else goes in:
 * only the page's origin and path are kept, and a page opened from a file links to the public demo.
 */
function compareLink(values, page) {
  const parts = [`${values.window}`, `assets=${values.assets.join(",")}`, `amount=${values.amount}`, `cadence=${values.cadence}`];
  if (values.custom) for (const field of Object.keys(SHOCK_FIELDS)) parts.push(`${field}=${values[field]}`);
  return pageBase(page) + COMPARE_HASH + parts.join("&");
}

/**
 * The form in a comparison link, or null unless every part is present, known and in range: a
 * damaged link opens the default comparison instead of a plan nobody shared.
 */
function compareFromHash(hash, data) {
  // Some apps percent-encode the commas when a link is shared.
  const text = String(hash || "").replace(/%2C/gi, ",");
  if (!text.startsWith(COMPARE_HASH) || text.length > 300) return null;
  const [window, ...pairs] = text.slice(COMPARE_HASH.length).split("&");
  const form = Object.create(null); // so "__proto__" is an unknown key like any other
  form.window = window;
  for (const pair of pairs) {
    const [key, value, extra] = pair.split("=");
    if (extra !== undefined || value === undefined || hasOwn(form, key)) return null;
    form[key] = value;
  }
  const expected = ["window", "assets", "amount", "cadence", ...(window === CUSTOM ? Object.keys(SHOCK_FIELDS) : [])];
  if (Object.keys(form).sort().join() !== [...expected].sort().join()) return null;
  if (form.cadence !== "weekly" && form.cadence !== "monthly") return null;
  if (expected.slice(4).concat("amount").some((field) => !/^-?\d+(\.\d+)?$/.test(form[field]))) return null;
  form.assets = form.assets.split(",");
  const read = readForm(form, data);
  return read.ok && read.values.assets.length === form.assets.length ? { ...form } : null;
}

// ── View ─────────────────────────────────────────────────────────────────────

function notices(alignment, window, label) {
  const out = [];
  for (const e of alignment.excluded) {
    out.push({ id: e.id, badge: `${label(e.id)} left out`, text: `${label(e.id)} is left out: its price history starts in ${formatMonth(e.starts)} and ends in ${formatMonth(e.ends)}.` });
  }
  const late = alignment.late.filter((l) => l.starts === alignment.from);
  if (late.length > 0) {
    const names = listOf(late.map((l) => label(l.id)));
    const { crash } = window;
    const missesAll = alignment.from > crash.low;
    const missesPart = alignment.from > crash.high;
    out.push({
      id: late[0].id,
      badge: `${names} data starts ${formatMonth(alignment.from)}${missesAll ? `: misses the ${crash.name}` : ""}`,
      text: `${names} has no full month of prices before ${formatMonth(alignment.from)}, so every asset starts there instead of ${formatMonth(window.from)}.` +
        (missesAll ? ` The ${crash.name} is not in this comparison; leave out ${names} to include it.`
          : missesPart ? ` The start of the ${crash.name} is not in this comparison.` : "")
    });
  }
  const early = alignment.early.filter((e) => e.ends === alignment.to);
  if (early.length > 0) {
    const names = listOf(early.map((e) => label(e.id)));
    out.push({ id: early[0].id, badge: `${names} data ends ${formatMonth(alignment.to)}`, text: `${names} has no prices after ${formatMonth(alignment.to)}, so every asset ends there.` });
  }
  return out;
}

function chartModel(result, label, custom) {
  const values = result.assets.flatMap((a) => a.points.map((p) => p.roiPct));
  const lo = Math.min(0, ...values);
  const hi = Math.max(0, ...values);
  const step = niceStep(Math.max(hi - lo, 1), 5);
  // A line that pokes a hair past a gridline does not need another whole step.
  const min = Math.floor(lo / step + 0.05) * step;
  const max = Math.max(Math.ceil(hi / step - 0.05) * step, min + step);
  const yTicks = [];
  for (let k = Math.round(min / step); k <= Math.round(max / step); k++) {
    const value = k * step;
    yTicks.push({ value, label: value === 0 ? "0%" : `${value < 0 ? "−" : "+"}${Math.abs(Math.round(value * 10) / 10)}%` });
  }
  const count = result.months.length;
  // January and July for short windows, Januaries for long ones; always the first month.
  const xTicks = [];
  result.months.forEach((m, i) => {
    const month = Number(m.slice(5, 7));
    const year = Number(m.slice(0, 4));
    if (custom) {
      if (month === 1 && (count <= 72 || year % 2 === 1)) xTicks.push({ index: i, label: `Yr ${year}` });
    } else if (i === 0 || (count > 30 ? month === 1 : count > 14 ? month % 6 === 1 : month % 3 === 1)) {
      xTicks.push({ index: i, label: count > 30 && month === 1 ? String(year) : `${MONTHS[month - 1]} ${String(year).slice(2)}` });
    }
  });
  // Drop a tick that would sit on top of the first one.
  const ticks = xTicks.filter((t, k) => k === 0 || (t.index - xTicks[0].index) / count > 0.17);
  return {
    caption: "Gain or loss on the money put in so far",
    count, min, max, yTicks, xTicks: ticks,
    months: result.months.map((m) => (custom ? `Year ${Number(m.slice(0, 4))}, month ${Number(m.slice(5, 7))}` : formatMonth(m))),
    series: result.assets.map((a) => ({ id: a.id, label: label(a.id), values: a.points.map((p) => p.roiPct), money: a.points.map((p) => money(p.value)) }))
  };
}

const sourceNote = (ds) => ({
  assets: ds.label, name: ds.source.name, url: ds.source.url,
  version: ds.source.commit ? `Commit ${ds.source.commit.slice(0, 7)}` : `Downloaded ${ds.source.retrieved}`,
  attribution: ds.license.attribution, license: ds.license.name, licenseUrl: ds.license.url, changes: ds.license.changes
});

/** "Coin Metrics, Inc. (BTC, ETH, SOL; CC BY-NC 4.0). Robert Shiller, via DataHub (S&P 500; …)" */
function creditLine(sources) {
  const groups = new Map();
  for (const s of sources) {
    const key = `${s.attribution}|${s.license}`;
    groups.set(key, { ...s, assets: groups.has(key) ? `${groups.get(key).assets}, ${s.assets}` : s.assets });
  }
  return [...groups.values()].map((g) => `${g.attribution} (${g.assets}; ${g.license})`).join(". ");
}

/**
 * Everything the Compare tab, the card and the CLI show for one form.
 *
 * @param {object} data Datasets by asset ID, from data/replay/monthly/
 * @param {{window:string, assets:string[], amount:string, cadence:string, years?:string,
 *   crashYear?:string, drop?:string, growth?:string}} form As typed
 * @returns {{ok:false, errors:object}|{ok:true, values:object, result:object, view:object}}
 */
function compareDemoView(data, form) {
  const read = readForm(form, data);
  if (!read.ok) return { ok: false, errors: read.errors };
  const { values } = read;
  const { custom, amount, cadence } = values;
  const datasets = values.assets.map((id) => data[id]);
  const label = (id) => data[id].label;
  const window = custom ? null : WINDOWS[values.window];
  const result = custom
    ? compareShock(datasets, { amount, cadence }, { years: values.years, crashYear: values.crashYear, marketDropPct: values.drop, growthPct: values.growth })
    : compareAssets(datasets, { amount, cadence, from: window.from, to: window.to });
  if (!result.ok) return { ok: false, errors: { assets: result.error } };

  const compared = datasets.filter((ds) => result.alignment.included.includes(ds.id));
  const byId = Object.fromEntries(result.assets.map((a) => [a.id, a]));
  const total = result.months.length;
  const plural = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;
  const contribution = Number.isInteger(amount) ? money(amount) : cents(amount);
  const rows = result.ranking.map((id, i) => {
    const a = byId[id];
    const dd = a.maxDrawdown;
    return {
      rank: i + 1,
      id,
      label: label(id),
      name: data[id].name,
      invested: money(a.contributed),
      finalValue: money(a.finalValue),
      multiple: `${a.multiple.toFixed(2)}×`,
      roi: signedPct(a.roiPct),
      gained: a.finalValue >= a.contributed,
      maxDrawdown: signedPct(dd.pct),
      drawdownDates: custom || !dd.from ? "" : `${formatMonth(dd.from)} to ${formatMonth(dd.to)}`,
      underwater: `${a.underwaterMonths} of ${total} months`,
      underwaterShort: `${a.underwaterMonths}/${total}`,
      averageCost: custom || id === "sp500" ? priceText(a.averageCost).replace("$", "") : priceText(a.averageCost),
      averageCostUnit: custom ? "start = 100" : id === "sp500" ? "index pts" : `per ${data[id].unit}`
    };
  });

  const labels = compared.map((ds) => ds.label);
  const range = custom ? plural(values.years, "year") : `${formatMonth(result.from)} – ${formatMonth(result.to)}`;
  const every = cadence === "weekly" ? (custom ? "every week" : "every Monday") : "every month";
  const found = custom ? [] : notices(result.alignment, window, label);
  // Never "through" a crash the aligned dates do not contain.
  const through = custom || result.from <= window.crash.low;
  const sources = compared.map(sourceNote);
  const drops = custom ? compared.map((ds) => `${ds.label} ${signedPct(-scaledDropPct(ds.id, values.drop), 0)}`).join(", ") : "";
  const view = {
    title: labels.join(" vs "),
    windowName: custom ? "Custom shock" : window.name,
    range,
    plan: `${contribution} ${every} into each · ${plural(result.buys, "buy")} · ${money(result.contributed)} put in per asset`,
    kind: custom ? "Illustrative, not a prediction" : "Historical, not a prediction",
    custom,
    invested: money(result.contributed),
    rows,
    notices: found,
    drops,
    sources,
    credit: creditLine(sources),
    through,
    chart: chartModel(result, label, custom)
  };
  view.card = renderCompareCardSvg({
    title: view.title,
    subtitle: custom
      ? `Custom shock: S&P 500 −${values.drop}% after year ${values.crashYear} · ${range}`
      : `${through ? "DCA through the" : "DCA after the"} ${through ? window.name : window.crash.name} · ${range}`,
    plan: view.plan,
    label: view.kind,
    badge: found.map((n) => n.badge).join(" · "),
    chart: view.chart,
    ranked: rows.map((r) => ({ id: r.id, label: r.label, multiple: r.multiple, roi: r.roi, detail: `Max drop ${r.maxDrawdown} · underwater ${r.underwater.replace(" months", "")} mo` })),
    footer: custom
      ? [
        `Made-up prices: every asset grows ${`${values.growth}`.replace("-", "−")}% a year, falls once (${drops}), then recovers.`,
        "Falls and recoveries are scaled from what each asset did after its 2021 high. The next crash may not recover like that one.",
        "Not a prediction or financial advice. Underwater: months when the holding was worth less than the money put in."
      ]
      : [
        `Prices: ${creditLine(sources)}. Monthly averages.`,
        "Same buys on the same dates, at each month's average price. Price only: no dividends, fees, spreads or taxes.",
        "Not a prediction or financial advice. Max drop: between monthly averages. Underwater: months worth less than the money put in."
      ],
    url: `${DEMO_URL.replace(/^https:\/\//, "")}#compare`
  });
  view.cardFile = `dca-compare-${values.window}-${result.assets.map((a) => a.id).join("-")}.svg`;
  view.csvFile = view.cardFile.replace(/\.svg$/, ".csv");
  view.csv = compareCsv(values, result, data);
  return { ok: true, values, result, view };
}

/** The comparison summary: one row per asset, best final value first, units in the header. */
function compareCsv(values, result, data) {
  const cell = (v) => (/[",\r\n]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : String(v));
  const header = ["rank", "asset", "scenario", "from", "to", "cadence", "contribution_usd", "buys", "total_invested_usd", "final_value_usd",
    "multiple", "gain_pct", "max_drawdown_pct", "underwater_months", "months", "average_cost", "average_cost_unit", "price_basis", "source", "license"];
  const byId = Object.fromEntries(result.assets.map((a) => [a.id, a]));
  const lines = result.ranking.map((id, i) => {
    const a = byId[id];
    const ds = data[id];
    return [i + 1, ds.label, values.window, values.custom ? "month 1" : result.from, values.custom ? `month ${result.months.length}` : result.to, values.cadence, values.amount.toFixed(2), result.buys,
      a.contributed.toFixed(2), a.finalValue.toFixed(2), a.multiple.toFixed(4), a.roiPct.toFixed(2), a.maxDrawdown.pct.toFixed(2),
      a.underwaterMonths, result.months.length, a.averageCost.toFixed(2),
      values.custom ? "start price = 100" : id === "sp500" ? "index points" : `usd per ${ds.unit}`,
      values.custom ? "illustrative custom shock" : "historical monthly average, price only",
      values.custom ? "none (assumed prices)" : `${ds.source.name} (${ds.license.attribution})`,
      values.custom ? "none" : ds.license.name].map(cell).join(",");
  });
  return [header.join(","), ...lines].join("\r\n") + "\r\n";
}

const windowOptions = () => [
  ...Object.entries(WINDOWS).map(([id, w]) => ({ id, name: w.name, range: `${formatMonth(w.from)} – ${formatMonth(w.to)}`, months: monthIndex(w.to) - monthIndex(w.from) + 1 })),
  { id: CUSTOM, name: "Custom shock", range: "Illustrative", months: null }
];

module.exports = { ASSET_IDS, DEFAULT_FORM, windowOptions, compareDemoView, compareLink, compareFromHash, formatMonth, spreadLabels };

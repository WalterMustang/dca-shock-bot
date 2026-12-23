// Compare tab of the browser demo, and scripts/compare-assets.js: form values in, everything
// shown out (chart, table, card, CSV, link). The numbers come from ./compare.js.
// No Node or Telegram APIs: scripts/build-demo.js bundles it for the browser.

const { CURRENCIES, DEMO_URL, LIMITS } = require("../config");
const { WINDOWS, CRASH_REGIMES, MIN_ASSETS, monthIndex, alignWindow, sharedMonths, compareAssets, compareShock, scaledDropPct } = require("./compare");
const { renderCompareCardSvg, spreadLabels } = require("./card");
const { niceStep } = require("../ui/svg");
const { parseSimNumber, fieldError, pageBase } = require("../sim/demo");
const formatting = require("../ui/formatting");

const hasOwn = (obj, key) => Object.prototype.hasOwnProperty.call(obj, key);
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const ASSET_IDS = ["btc", "eth", "sol", "sp500"];
const CUSTOM = "custom"; // the illustrative shock
const RANGE = "range"; // historical, with the visitor's own dates
const RANGE_MIN_MONTHS = 2;

// The custom shock's inputs. `whole` fields take whole years only.
const SHOCK_FIELDS = {
  years: { min: 1, max: 10, whole: true, what: "whole years" },
  crashYear: { min: 0, max: 9, whole: true, what: "whole years" },
  drop: { min: 5, max: 60, what: "percent" },
  growth: { min: -10, max: 30, signed: true, what: "percent" }
};
const AMOUNT = { min: 1, max: LIMITS.weeklyAmount.max };
// What a comparison link carries on top of the window, assets, amount and cadence.
const LINK_FIELDS = { [CUSTOM]: Object.keys(SHOCK_FIELDS), [RANGE]: ["from", "to"] };
const linkFields = (window) => (hasOwn(LINK_FIELDS, window) ? LINK_FIELDS[window] : []);

const DEFAULT_FORM = {
  window: "bear", assets: ASSET_IDS, amount: "100", cadence: "weekly",
  from: "2020-06", to: "2023-06",
  years: "5", crashYear: "1", drop: "20", growth: "7"
};

const money = (x) => formatting.formatMoney(x, "usd", { CURRENCIES, locale: "en-US" });
const cents = (x) => formatting.formatMoneyCents(x, "usd", { CURRENCIES, locale: "en-US" });
/** Prices: cents below 1,000, whole dollars above. */
const priceText = (x) => (x < 1000 ? cents(x) : money(x));
/**
 * "+12.3%" or "−4.0%": a real minus sign, and never "−0.0%". A loss short of everything gets more
 * decimals instead of rounding to "−100%".
 */
function signedPct(x, digits = 1) {
  let fixed = Math.abs(x).toFixed(digits);
  for (let d = digits + 1; x > -100 && x < 0 && Number(fixed) === 100 && d <= 8; d++) fixed = Math.abs(x).toFixed(d);
  return `${Number(fixed) === 0 ? "" : x < 0 ? "−" : "+"}${fixed}%`;
}
/** "+$1,234" or "−$56": cents below a dollar, so a small difference is not shown as none. */
const signedMoney = (x) => {
  const size = Math.abs(x);
  if (size < 0.005) return "$0";
  return `${x < 0 ? "−" : "+"}${size < 1 ? cents(size) : money(size)}`;
};
/** "2.77×", or "2,381×" from 100 up, so a huge multiple still fits its column. */
const multipleText = (x) => `${x < 99.995 ? x.toFixed(2) : x.toLocaleString("en-US", { maximumFractionDigits: 0 })}×`;
/** The gain on the card, which has less room than the table: whole percents from +100% up. */
const cardPct = (x) => (x < 100 ? signedPct(x) : `+${x.toLocaleString("en-US", { maximumFractionDigits: 0 })}%`);
/** Gains in the table: whole percents with separators from +1,000% up. */
const tablePct = (x) => (x < 1000 ? signedPct(x) : cardPct(x));
/** Money where room is short (the card, a phone's table): "$1.23M" from a million up. */
const shortMoney = (x) => (x < 999999.5 ? money(x) : `$${x.toLocaleString("en-US", { notation: "compact", maximumFractionDigits: 2 })}`);
const shortSignedMoney = (x) => (Math.abs(x) < 999999.5 ? signedMoney(x) : `${x < 0 ? "−" : "+"}${shortMoney(Math.abs(x))}`);
const formatMonth = (m) => `${MONTHS[Number(m.slice(5, 7)) - 1]} ${m.slice(0, 4)}`;
const listOf = (items) => (items.length < 2 ? items.join("") : `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`);

/** The months a custom date range can pick from: the ones every chosen asset has prices for. */
function monthOptions(data, assets) {
  const chosen = ASSET_IDS.filter((id) => assets.includes(id));
  return sharedMonths((chosen.length > 0 ? chosen : ASSET_IDS).map((id) => data[id]))
    .map((month) => ({ value: month, label: formatMonth(month), year: month.slice(0, 4) }));
}

/**
 * What is wrong with a custom date range, per field. A start before one asset's first month is
 * fine as long as 2 shared months are left: the comparison then starts later for everyone, with
 * the same badge as in the other windows. A month none of the assets has a price for is not.
 */
function rangeErrors(from, to, datasets) {
  const errors = {};
  const first = datasets.map((ds) => ds.prices[0][0]).sort()[0];
  const last = datasets.map((ds) => ds.prices[ds.prices.length - 1][0]).sort().pop();
  for (const [field, month] of [["from", from], ["to", to]]) {
    if (typeof month !== "string" || !/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) errors[field] = "Pick a month, written like 2020-06.";
    else if (month < first || month > last) errors[field] = `There are no prices for ${formatMonth(month)}. Pick a month from ${formatMonth(first)} to ${formatMonth(last)}.`;
  }
  if (errors.from || errors.to) return errors;
  if (from === last) return { from: `A range needs at least ${RANGE_MIN_MONTHS} months. Pick a start month before ${formatMonth(last)}.` };
  if (to < from) return { to: `The range ends before it starts. Pick an end month after ${formatMonth(from)}.` };
  if (to === from) return { to: `A range needs at least ${RANGE_MIN_MONTHS} months. Pick an end month after ${formatMonth(from)}.` };
  const shared = sharedMonths(datasets);
  if (shared.length < RANGE_MIN_MONTHS) return { from: "These assets have no months in common. Pick other assets." };
  if (shared.filter((month) => month >= from && month <= to).length < RANGE_MIN_MONTHS) {
    const out = alignWindow(datasets, { from, to, minMonths: RANGE_MIN_MONTHS }).excluded.map((e) => datasets.find((ds) => ds.id === e.id).label);
    return {
      [shared[0] > from ? "to" : "from"]: `Fewer than ${RANGE_MIN_MONTHS} months from ${formatMonth(from)} to ${formatMonth(to)} have prices for ${listOf(datasets.map((ds) => ds.label))}. ` +
        `Pick months from ${formatMonth(shared[0])} to ${formatMonth(shared[shared.length - 1])}${out.length > 0 ? `, or leave out ${listOf(out)}` : ""}.`
    };
  }
  return {};
}

/** The form as numbers, or an error per field. */
function readForm(form, data) {
  const errors = {};
  const src = form && typeof form === "object" ? form : {};
  const custom = src.window === CUSTOM;
  if (!custom && src.window !== RANGE && !hasOwn(WINDOWS, src.window)) errors.window = "Pick a window from the list.";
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
  if (src.window === RANGE) {
    Object.assign(values, { from: src.from, to: src.to });
    Object.assign(errors, rangeErrors(src.from, src.to, (assets.length > 0 ? assets : ASSET_IDS).map((id) => data[id])));
  }
  return { ok: Object.keys(errors).length === 0, errors, values };
}

// ── Link ("#compare=bear&assets=btc,eth&amount=100&cadence=weekly") ──────────
// Custom dates add "&from=2020-06&to=2023-06", the custom shock its four numbers.

const COMPARE_HASH = "#compare=";

/**
 * A number as compareFromHash reads it back: no exponent ("1e-7"), and no lone group of three
 * decimals ("1.125"), which the form refuses as a possible thousands separator.
 */
function linkNumber(value) {
  const text = String(value);
  const plain = text.includes("e") ? value.toFixed(20).replace(/\.?0+$/, "") : text;
  return /^-?\d{1,3}\.\d{3}$/.test(plain) ? `${plain}0` : plain;
}

/**
 * A link that restores this exact comparison. Unlike the Simulator's preset links it has to carry
 * the plan (amount and cadence), so the page says so next to the button. Nothing else goes in:
 * only the page's origin and path are kept, and a page opened from a file links to the public demo.
 */
function compareLink(values, page) {
  const parts = [`${values.window}`, `assets=${values.assets.join(",")}`, `amount=${linkNumber(values.amount)}`, `cadence=${values.cadence}`];
  for (const field of linkFields(values.window)) parts.push(`${field}=${values.custom ? linkNumber(values[field]) : values[field]}`);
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
  const extras = linkFields(window);
  const expected = ["window", "assets", "amount", "cadence", ...extras];
  if (Object.keys(form).sort().join() !== [...expected].sort().join()) return null;
  if (form.cadence !== "weekly" && form.cadence !== "monthly") return null;
  if (["amount", ...(window === CUSTOM ? extras : [])].some((field) => !/^-?\d+(\.\d+)?$/.test(form[field]))) return null;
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
    const { crash } = window; // custom dates have none to miss
    const missesAll = Boolean(crash) && alignment.from > crash.low;
    const missesPart = Boolean(crash) && alignment.from > crash.high;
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

/** The custom shock's notice when the plan stops before every asset has reached its low. */
function shockNotices(assets, { years, crashYear }) {
  const months = (years - crashYear) * 12 - 1; // from the high to the plan's last month
  const cut = assets.filter((ds) => CRASH_REGIMES[ds.id].fallMonths > months);
  if (cut.length === 0) return [];
  const names = listOf(cut.map((ds) => ds.label));
  return [{
    id: cut[0].id,
    badge: `Plan ends before ${names} ${cut.length === 1 ? "hits its low" : "hit their lows"}`,
    text: `The plan ends ${months} months into the crash, before ${names} ${cut.length === 1 ? "reaches its" : "reach their"} full fall, so the results leave out the rest of it and the recovery.`
  }];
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
  // "+60k%" from 10,000% up: longer labels run off the left edge.
  const tickText = (v) => `${Math.round((max >= 10000 ? v / 1000 : v) * 10) / 10}${max >= 10000 ? "k" : ""}`;
  for (let k = Math.round(min / step); k <= Math.round(max / step); k++) {
    const value = k * step;
    yTicks.push({ value, label: value === 0 ? "0%" : `${value < 0 ? "−" : "+"}${tickText(Math.abs(value))}%` });
  }
  const count = result.months.length;
  // Every month up to 5, January and July for short windows, Januaries for long ones; always the first month.
  const xTicks = [];
  result.months.forEach((m, i) => {
    const month = Number(m.slice(5, 7));
    const year = Number(m.slice(0, 4));
    if (custom) {
      if (month === 1 && (count <= 72 || year % 2 === 1)) xTicks.push({ index: i, label: `Yr ${year}` });
    } else if (i === 0 || (count > 30 ? month === 1 : count > 14 ? month % 6 === 1 : count > 5 ? month % 3 === 1 : true)) {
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
 * @param {{window:string, assets:string[], amount:string, cadence:string, from?:string, to?:string,
 *   years?:string, crashYear?:string, drop?:string, growth?:string}} form As typed
 * @returns {{ok:false, errors:object}|{ok:true, values:object, result:object, view:object}}
 */
function compareDemoView(data, form) {
  const read = readForm(form, data);
  if (!read.ok) return { ok: false, errors: read.errors };
  const { values } = read;
  const { custom, amount, cadence } = values;
  const datasets = values.assets.map((id) => data[id]);
  const label = (id) => data[id].label;
  const picked = values.window === RANGE;
  const window = custom ? null : picked ? { name: "Custom dates", from: values.from, to: values.to, minMonths: RANGE_MIN_MONTHS } : WINDOWS[values.window];
  const result = custom
    ? compareShock(datasets, { amount, cadence }, { years: values.years, crashYear: values.crashYear, marketDropPct: values.drop, growthPct: values.growth })
    : compareAssets(datasets, { amount, cadence, from: window.from, to: window.to, minMonths: window.minMonths });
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
      multiple: multipleText(a.multiple),
      roi: tablePct(a.roiPct),
      gained: a.finalValue >= a.contributed,
      lumpSum: money(a.lumpSum.finalValue),
      lumpSumShort: shortMoney(a.lumpSum.finalValue),
      lumpSumRoi: tablePct(a.lumpSum.roiPct),
      vsLumpSum: signedMoney(a.lumpSum.ahead),
      vsLumpSumShort: shortSignedMoney(a.lumpSum.ahead),
      vsLumpSumPct: tablePct(a.lumpSum.aheadPct),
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
  const found = custom ? shockNotices(compared, values) : notices(result.alignment, window, label);
  // Never "through" a crash the aligned dates do not contain.
  const through = !window || !window.crash || result.from <= window.crash.low;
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
    lumpSumNote: `Lump sum: the same ${money(result.contributed)} per asset, all bought ${custom ? "in month 1 at the starting price" : `in ${formatMonth(result.from)} at that month's average price`}, then held.`,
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
      : picked ? `DCA over custom dates · ${range}`
        : `${through ? "DCA through the" : "DCA after the"} ${through ? window.name : window.crash.name} · ${range}`,
    plan: view.plan,
    label: view.kind,
    badge: found.map((n) => n.badge).join(" · "),
    chart: view.chart,
    ranked: rows.map((r) => ({ id: r.id, label: r.label, multiple: r.multiple, roi: cardPct(byId[r.id].roiPct), detail: `Max drop ${r.maxDrawdown} · underwater ${r.underwater.replace(" months", "")} mo`,
      benchmark: `vs lump sum ${r.lumpSumShort}: ${r.vsLumpSumShort} (${cardPct(byId[r.id].lumpSum.aheadPct)})` })),
    footer: custom
      ? [
        `Made-up prices: every asset grows ${`${values.growth}`.replace("-", "−")}% a year, ${found.length > 0 ? `then falls (${drops} in full). The plan ends during the crash.` : `falls once (${drops}), then recovers.`}`,
        "Falls and recoveries are scaled from what each asset did after its 2021 high. The next crash may not recover like that one.",
        `${view.lumpSumNote} Price only: no dividends or fees.`,
        "Not a prediction or financial advice. Underwater: months when the holding was worth less than the money put in."
      ]
      : [
        `Prices: ${creditLine(sources)}. Monthly averages.`,
        "Same buys on the same dates, at each month's average price. Price only: no dividends, fees, spreads or taxes.",
        view.lumpSumNote,
        "Not a prediction or financial advice. Max drop: between monthly averages. Underwater: months worth less than the money put in."
      ],
    url: `${DEMO_URL.replace(/^https:\/\//, "")}#compare`
  });
  view.cardFile = `dca-compare-${picked ? `${result.from}-to-${result.to}` : values.window}-${result.assets.map((a) => a.id).join("-")}.svg`;
  view.csvFile = view.cardFile.replace(/\.svg$/, ".csv");
  view.csv = compareCsv(values, result, data);
  return { ok: true, values, result, view };
}

/**
 * The comparison summary: one row per asset, best final value first, units in the header. The
 * lump-sum columns come last, so the columns before them stay where they were.
 */
function compareCsv(values, result, data) {
  const csvNumber = (x) => x.toFixed(2).replace(/^-(0\.00)$/, "$1"); // never "-0.00"
  const cell = (v) => (/[",\r\n]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : String(v));
  const header = ["rank", "asset", "scenario", "from", "to", "cadence", "contribution_usd", "buys", "total_invested_usd", "final_value_usd",
    "multiple", "gain_pct", "max_drawdown_pct", "underwater_months", "months", "average_cost", "average_cost_unit", "price_basis", "source", "license",
    "lump_sum_final_value_usd", "lump_sum_gain_pct", "dca_minus_lump_sum_usd", "dca_minus_lump_sum_pct"];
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
      values.custom ? "none" : ds.license.name,
      a.lumpSum.finalValue.toFixed(2), a.lumpSum.roiPct.toFixed(2), csvNumber(a.lumpSum.ahead), csvNumber(a.lumpSum.aheadPct)].map(cell).join(",");
  });
  return [header.join(","), ...lines].join("\r\n") + "\r\n";
}

const windowOptions = () => [
  ...Object.entries(WINDOWS).map(([id, w]) => ({ id, name: w.name, range: `${formatMonth(w.from)} – ${formatMonth(w.to)}`, months: monthIndex(w.to) - monthIndex(w.from) + 1 })),
  { id: RANGE, name: "Custom dates", range: "Pick the months", months: null },
  { id: CUSTOM, name: "Custom shock", range: "Illustrative", months: null }
];

module.exports = { ASSET_IDS, DEFAULT_FORM, windowOptions, monthOptions, compareDemoView, compareLink, compareFromHash, formatMonth, spreadLabels };

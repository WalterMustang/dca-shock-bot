// Compare tab of the browser demo, and scripts/compare-assets.js: form values in, everything
// shown out (chart, table, card, CSV, link, and the Start dates mode). The numbers come from
// ./compare.js.
// No Node or Telegram APIs: scripts/build-demo.js bundles it for the browser.

const { CURRENCIES, DEMO_URL, LIMITS } = require("../config");
const { WINDOWS, CRASH_REGIMES, MIN_ASSETS, SWEEP_MIN_MONTHS, SWEEP_BANDS, monthIndex, alignWindow, sharedMonths, compareAssets, compareShock, scaledDropPct, sweepStarts } = require("./compare");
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

/** A form field as a number within `spec`; a problem goes into `errors[field]`. */
function readNumber(src, errors, field, spec) {
  const parsed = parseSimNumber(src[field], spec.signed);
  if (!parsed.ok) errors[field] = fieldError(parsed.reason, src[field]);
  else if (parsed.value < spec.min || parsed.value > spec.max || (spec.whole && !Number.isInteger(parsed.value))) {
    errors[field] = `Use ${spec.what} from ${spec.min} to ${spec.max}.`.replace("-", "−");
  }
  return parsed.value;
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
  const number = (field, spec) => readNumber(src, errors, field, spec);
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

/** X-axis ticks for a run of months, oldest first. `custom`: the shock's placeholder calendar. */
function monthTicks(months, custom) {
  const count = months.length;
  // Every month up to 5, January and July for short windows, Januaries for long ones; always the first month.
  const xTicks = [];
  months.forEach((m, i) => {
    const month = Number(m.slice(5, 7));
    const year = Number(m.slice(0, 4));
    if (custom) {
      if (month === 1 && (count <= 72 || year % 2 === 1)) xTicks.push({ index: i, label: `Yr ${year}` });
    } else if (i === 0 || (count > 30 ? month === 1 : count > 14 ? month % 6 === 1 : count > 5 ? month % 3 === 1 : true)) {
      xTicks.push({ index: i, label: count > 30 && month === 1 ? String(year) : `${MONTHS[month - 1]} ${String(year).slice(2)}` });
    }
  });
  // Drop a tick that would sit on top of the first one.
  return xTicks.filter((t, k) => k === 0 || (t.index - xTicks[0].index) / count > 0.17);
}

/**
 * Month labels on the page: its charts are narrower than the card and keep room for end labels.
 * After a wide first label like "May 20", the next needs more room than after "2021" or "Yr 1".
 */
const pageTicks = (ticks, count) => (ticks[0].label.length <= 4 ? ticks : ticks.filter((t) => t.index === 0 || t.index / (count - 1) > 0.24));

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
  const ticks = monthTicks(result.months, custom);
  return {
    caption: "Gain or loss on the money put in so far",
    count, min, max, yTicks, xTicks: pageTicks(ticks, count),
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
    chart: { ...view.chart, xTicks: monthTicks(result.months, custom) },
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

// ── Start dates ──────────────────────────────────────────────────────────────
// Compare's third mode: the same monthly plan started in every month the prices allow (sweepStarts).

const STARTS_DEFAULT_FORM = { assets: ASSET_IDS, amount: "100", months: "12" };
/** Holding periods offered as buttons. Any other whole number the prices cover can be typed. */
const STARTS_DURATIONS = [12, 24, 36, 48, 60];

const span = (from, to) => `${formatMonth(from)} – ${formatMonth(to)}`;
const count = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;

/** The longest holding period these assets allow, or an error naming what limits it. */
function monthsError(typed, assets, data) {
  const datasets = assets.map((id) => data[id]);
  const shared = sharedMonths(datasets);
  const parsed = parseSimNumber(typed);
  if (!parsed.ok) return { value: null, error: fieldError(parsed.reason, typed) };
  const value = parsed.value;
  if (Number.isInteger(value) && value >= SWEEP_MIN_MONTHS && value <= shared.length) return { value, error: "" };
  const names = listOf(datasets.map((ds) => ds.label));
  let error = `Use whole months from ${SWEEP_MIN_MONTHS} to ${shared.length}: the prices for ${names} cover ${shared.length} months (${span(shared[0], shared[shared.length - 1])}).`;
  // One asset with a shorter history can be all that stands in the way.
  if (Number.isInteger(value) && value > shared.length && assets.length > 1) {
    const out = assets.find((id) => sharedMonths(assets.filter((other) => other !== id).map((other) => data[other])).length >= value);
    if (out) error += ` To hold ${value} months, leave out ${data[out].label}.`;
  }
  return { value, error };
}

/**
 * The link to one window in Compare's asset comparison ("#compare=range&…"). Compare needs two
 * assets, so for one asset the first other with prices for the whole window goes next to it: the
 * window, the buys and the chosen asset's figures are the same either way.
 */
function startHref(data, values, window) {
  const { from, to } = window;
  const covers = (id) => from >= data[id].prices[0][0] && to <= data[id].prices[data[id].prices.length - 1][0];
  let { assets } = values;
  let companion = null;
  if (assets.length < MIN_ASSETS) {
    companion = ASSET_IDS.find((id) => hasOwn(data, id) && !assets.includes(id) && covers(id));
    if (!companion) return { href: null, companion: null };
    assets = ASSET_IDS.filter((id) => id === companion || assets.includes(id));
  }
  const link = compareLink({ window: RANGE, assets, amount: values.amount, cadence: "monthly", from, to, custom: false }, { protocol: "file:" });
  return { href: link.slice(link.indexOf("#")), companion: companion && data[companion].label };
}

/**
 * The chart of every window's result by its start month. A linear scale, unless the results are so
 * far apart (the largest over 8 times the smallest) that most of them would lie flat: then doubling
 * steps. Both include 1×, the money put in.
 */
function startsChart(result, label) {
  const all = result.windows.flatMap((w) => w.assets.map((a) => a.multiple));
  let lo = Math.min(1, ...all);
  let hi = Math.max(1, ...all);
  const log = hi / lo > 8;
  const tick = (value) => ({ value, label: `${Math.round(value * 1000) / 1000}×` });
  const yTicks = [];
  let min;
  let max;
  if (log) {
    const low = Math.floor(Math.log2(lo));
    const high = Math.ceil(Math.log2(hi));
    const step = Math.max(1, Math.ceil((high - low) / 7));
    // Counted from 1× (2 to the 0), so it is always one of the lines.
    const first = Math.floor(low / step) * step;
    const top = Math.ceil(high / step) * step;
    for (let k = first; k <= top; k += step) yTicks.push(tick(Math.pow(2, k)));
    min = yTicks[0].value;
    max = yTicks[yTicks.length - 1].value;
  } else {
    // Results that barely differ still get a readable scale.
    if (hi - lo < 0.2) { lo -= 0.1; hi += 0.1; }
    const step = niceStep(hi - lo, 4);
    const first = Math.floor(lo / step + 1e-9);
    const top = Math.ceil(hi / step - 1e-9);
    for (let k = first; k <= top; k++) yTicks.push(tick(k * step));
    min = first * step;
    max = top * step;
  }
  const starts = result.windows.map((w) => w.from);
  return {
    caption: `Ending value ÷ money put in, by start month${log ? " (doubling scale)" : ""}`,
    count: starts.length, log, min, max, yTicks, xTicks: pageTicks(monthTicks(starts, false), starts.length),
    series: result.stats.map((s, k) => ({ id: s.id, label: label(s.id), values: result.windows.map((w) => w.assets[k].multiple) }))
  };
}

const bandLabel = (i) => {
  if (i === 0) return `Under ${SWEEP_BANDS[0]}×`;
  if (i === SWEEP_BANDS.length) return `${SWEEP_BANDS[i - 1]}× or more`;
  return `${SWEEP_BANDS[i - 1]}× to ${SWEEP_BANDS[i]}×`;
};

/** How many windows ended in each band, from the lowest band any asset reached to the highest. */
function bandRows(result) {
  const used = result.stats.flatMap((s) => s.bands.map((n, i) => (n > 0 ? i : -1)).filter((i) => i >= 0));
  const low = Math.min(...used);
  return Array.from({ length: Math.max(...used) - low + 1 }, (_, k) => ({
    label: bandLabel(low + k),
    cells: result.stats.map((s) => ({ id: s.id, count: s.bands[low + k], share: s.bands[low + k] / result.windows.length }))
  }));
}

/** The windows that could not be used, as runs with the same missing assets. */
function omittedNotes(omitted, label) {
  const runs = [];
  for (const w of omitted) {
    const key = w.missing.join();
    const last = runs[runs.length - 1];
    if (last && last.key === key && monthIndex(w.from) === monthIndex(last.to) + 1) Object.assign(last, { to: w.from, count: last.count + 1 });
    else runs.push({ key, missing: w.missing, from: w.from, to: w.from, count: 1 });
  }
  return runs.map((r) => {
    const names = listOf(r.missing.map(label));
    const starting = r.count === 1 ? `starting ${formatMonth(r.from)}` : `starting ${formatMonth(r.from)} to ${formatMonth(r.to)}`;
    return `${count(r.count, "window")} left out (${starting}): ${names} ${r.missing.length === 1 ? "has" : "have"} no price for every month of ${r.count === 1 ? "it" : "them"}, so no asset is shown there.`;
  });
}

/**
 * Everything Compare's "Start dates" mode shows for one form.
 *
 * @param {object} data Datasets by asset ID, from data/replay/monthly/
 * @param {{assets:string[], amount:string, months:string}} form As typed
 * @returns {{ok:false, errors:object}|{ok:true, values:object, result:object, view:object}}
 */
function startsDemoView(data, form) {
  const src = form && typeof form === "object" ? form : {};
  const errors = {};
  const picked = Array.isArray(src.assets) ? src.assets : [];
  const assets = ASSET_IDS.filter((id) => picked.includes(id) && hasOwn(data, id));
  if (assets.length === 0) errors.assets = "Pick at least one asset.";
  const amount = readNumber(src, errors, "amount", { ...AMOUNT, what: "an amount" });
  const held = monthsError(src.months, assets.length > 0 ? assets : ASSET_IDS.filter((id) => hasOwn(data, id)), data);
  if (held.error) errors.months = held.error;
  if (Object.keys(errors).length > 0) return { ok: false, errors };

  const values = { assets, amount, months: held.value };
  const result = sweepStarts(assets.map((id) => data[id]), values);
  if (!result.ok) return { ok: false, errors: { months: result.error } };

  const label = (id) => data[id].label;
  const { months, contributed, windows, shared } = result;
  const total = windows.length;
  const oldest = windows[0];
  const newest = windows[total - 1];
  const contribution = Number.isInteger(amount) ? money(amount) : cents(amount);
  // Cents when there are any: every window puts in exactly this.
  const invested = Math.abs(contributed - Math.round(contributed)) < 1e-6 ? money(contributed) : cents(contributed);
  const linked = windows.map((w) => ({ ...startHref(data, values, w), from: w.from, to: w.to, label: span(w.from, w.to) }));
  const linkFor = (window) => linked[monthIndex(window.from) - monthIndex(oldest.from)];
  const figures = (r) => ({ multiple: multipleText(r.multiple), value: money(r.finalValue) });
  const outcome = (r) => ({
    ...figures(r),
    ...linkFor(r.windows[0]),
    more: r.windows.length === 1 ? "" : r.windows.length === total ? `Every window ended the same.`
      : `The oldest of ${r.windows.length} windows with this result.`
  });
  const middle = total === 1 ? "The only window"
    : total % 2 === 1 ? `The middle of the ${total} results: a statistic, so it has no dates`
      : `Halfway between the two middle results of ${total}: not any one window`;
  const spread = (s) => {
    if (total === 1) return `The same ${invested} ended at ${money(s.best.finalValue)} in the only window.`;
    if (s.best.windows.length === total) return `The same ${invested} ended at ${money(s.best.finalValue)} in every window.`;
    const [low, high] = [money(s.worst.finalValue), money(s.best.finalValue)];
    // A tiny plan can differ only in the cents, which whole dollars do not show.
    if (low === high) return `The same ${invested} ended at about ${high} in every window.`;
    return `The same ${invested} ended between ${low} and ${high}, depending on the start month.`;
  };

  const view = {
    title: `${listOf(assets.map(label))} · ${months}-month plans`,
    count: `${count(total, "window")} of ${months} months`,
    invested,
    plan: `${contribution} a month into each · ${months} buys · ${invested} put in per asset, the same in every window`,
    coverage: total === 1
      ? `Only one window fits, ${span(oldest.from, oldest.to)}, so there are no other start dates to compare it with.`
      : `One start every month from ${formatMonth(oldest.from)} to ${formatMonth(newest.from)}. The oldest window is ${span(oldest.from, oldest.to)}, the newest ${span(newest.from, newest.to)}.`,
    omitted: omittedNotes(result.omitted, label),
    rows: result.stats.map((s) => ({
      id: s.id,
      label: label(s.id),
      range: spread(s),
      best: outcome(s.best),
      median: { ...figures(s.median), note: middle },
      worst: outcome(s.worst),
      below: `${s.below} of ${count(total, "window")} ended below the money put in.`
    })),
    windows: linked.map((w, i) => ({
      ...w,
      values: windows[i].assets.map((a) => ({ id: a.id, label: label(a.id), multiple: multipleText(a.multiple), value: money(a.finalValue) }))
    })),
    chart: startsChart(result, label),
    bandCaption: `${total === 1 ? "Where the only window ended, by range" : `How many of the ${total} windows ended in each range`} of ending value ÷ money put in. A range includes its lower figure: exactly 1× counts in 1× to 1.25×.`,
    bands: bandRows(result),
    notes: [
      "Monthly average prices: each buy, and the value at the end, use that month's average. Nobody could count on trading at exactly these prices.",
      "Monthly buys only. A weekly plan with one buy every Monday would put in more in some windows than in others, because a month has 4 or 5 Mondays.",
      `Every window puts in ${invested} per asset: ${months} buys of ${contribution}. Price only: no dividends, fees, spreads, taxes or currency conversion. Leaving out dividends understates the S&P 500.`,
      total === 1
        ? "This history holds only one window of this length."
        : `Neighboring windows share ${months - 1} of their ${months} months, so these are not ${total} separate tries: only ${result.separate} could fit side by side without sharing a month.`,
      `BTC, ETH, SOL and the S&P 500 were picked with hindsight: assets that collapsed or vanished are not offered. Every price used here is from ${span(shared.from, shared.to)}, ${assets.length === 1 ? `the months of ${label(assets[0])} data` : "the months all chosen assets have"}, so earlier markets are not tested.`,
      `No window starts after ${formatMonth(newest.from)}: it would run past ${formatMonth(shared.to)}, the last month with prices. Nothing is filled in or extended.`,
      "These are counts of what happened in past windows. They say nothing about how a future one will go, and they are not advice."
    ],
    sources: assets.map((id) => sourceNote(data[id]))
  };
  view.credit = creditLine(view.sources);
  return { ok: true, values, result, view };
}

const windowOptions = () => [
  ...Object.entries(WINDOWS).map(([id, w]) => ({ id, name: w.name, range: `${formatMonth(w.from)} – ${formatMonth(w.to)}`, months: monthIndex(w.to) - monthIndex(w.from) + 1 })),
  { id: RANGE, name: "Custom dates", range: "Pick the months", months: null },
  { id: CUSTOM, name: "Custom shock", range: "Illustrative", months: null }
];

module.exports = { ASSET_IDS, DEFAULT_FORM, STARTS_DEFAULT_FORM, STARTS_DURATIONS, windowOptions, monthOptions, compareDemoView, compareLink, compareFromHash, startsDemoView, formatMonth, spreadLabels };

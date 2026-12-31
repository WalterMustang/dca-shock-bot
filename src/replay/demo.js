// Replay tab of the browser demo: runs src/replay/replay.js on the data in data/replay/ (weekly)
// and data/replay/monthly/, and formats the result, the exact inputs, the downloadable chart and
// the share link of the "What if I had DCA'd?" calculator.
// No Node or Telegram APIs: scripts/build-demo.js bundles it for the browser.

const { DEMO_URL, CURRENCIES, LIMITS } = require("../config");
const { MIN_MONTHS, replayWeekly, replayMonthly } = require("./replay");
const { renderReplayChartSvg } = require("./chart");
const { ASSET_IDS, formatMonth } = require("../compare/demo");
const { parseSimNumber, fieldError, pageBase } = require("../sim/demo");
const formatting = require("../ui/formatting");

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

/** "4 Jan 2021": the same in every locale. */
function formatDate(iso) {
  return `${Number(iso.slice(8, 10))} ${MONTHS[Number(iso.slice(5, 7)) - 1]} ${iso.slice(0, 4)}`;
}

function weekdayOf(iso) {
  return WEEKDAYS[new Date(`${iso}T00:00:00Z`).getUTCDay()];
}

const hasOwn = (o, k) => Object.prototype.hasOwnProperty.call(o, k);

/** File name of an example's downloadable chart. */
function chartFileName(example) {
  return `replay-${example.id}.svg`;
}

/** Units with 4 decimals, more for a small holding so it never reads as zero, fewer for a huge one. */
function unitsText(units) {
  const digits = units >= 10000 ? 0 : units >= 0.1 ? 4 : Math.min(10, 3 - Math.floor(Math.log10(units)));
  return units.toLocaleString("en-US", { minimumFractionDigits: digits, maximumFractionDigits: digits });
}

/** "+116.3%" or "−4.0%", and never "−0.0%". */
function gainPctText(pct) {
  const text = Math.abs(pct).toLocaleString("en-US", { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  return `${text === "0.0" ? "" : pct < 0 ? "−" : "+"}${text}%`;
}

/**
 * Everything the Replay tab and the downloadable chart show for one result.
 * @param {object} dataset Weekly (data/replay/) or monthly (data/replay/monthly/)
 * @param {number} amount Per buy
 * @param {object} result From replayWeekly or replayMonthly
 * @param {string} chartFile
 */
function buildView(dataset, amount, result, chartFile) {
  const monthly = dataset.interval === "monthly";
  const curr = hasOwn(CURRENCIES, dataset.currency) ? dataset.currency : "usd";
  const deps = { CURRENCIES, locale: "en-US" };
  const cents = (x) => formatting.formatMoneyCents(x, curr, deps);
  // Whole dollars would hide the result of a small plan.
  const money = result.contributed < 1000 ? cents : (x) => formatting.formatMoney(x, curr, deps);
  const contribution = Number.isInteger(amount) ? formatting.formatMoney(amount, curr, deps) : cents(amount);
  const when = monthly ? formatMonth : formatDate;
  const url = `${DEMO_URL}#replay`;
  const weekday = monthly ? null : weekdayOf(result.from);
  const every = monthly ? "every month" : `every ${weekday}`;
  const index = dataset.unit === "index";
  const asset = dataset.label || dataset.unit;
  const pair = dataset.pair || (index ? dataset.label : `${asset}/${curr.toUpperCase()}`);
  // An index level is points, not dollars.
  const price = (x) => (index ? `${cents(x).replace("$", "")} index points` : cents(x));
  const src = dataset.source;
  const version = src.commit ? `Commit ${src.commit}` : `Downloaded ${src.retrieved}`;
  const shortVersion = src.commit ? `@ ${src.commit.slice(0, 7)}` : `(downloaded ${src.retrieved})`;
  const repo = src.url.replace(/^https:\/\//, "").replace(/\/$/, "");
  const gainSign = result.gain >= 0 ? "+" : "−";
  const gainPct = gainPctText(result.gainPct);
  const dd = result.priceDrawdown;

  const view = {
    title: `Historical replay: ${pair}`,
    subtitle: `${contribution} ${every} · ${when(result.from)} – ${when(result.to)} · ${result.buys} ${monthly ? "monthly" : "weekly"} buys`,
    monthly,
    asset,
    pair,
    amount: contribution,
    weekday,
    every,
    from: when(result.from),
    to: when(result.to),
    fromIso: result.from,
    toIso: result.to,
    buys: result.buys,
    contributed: money(result.contributed),
    endingValue: money(result.endingValue),
    gain: `${gainSign}${money(Math.abs(result.gain))}`,
    gainPct,
    gained: result.gain >= 0,
    units: `${unitsText(result.units)} ${index ? "units" : dataset.unit}`,
    averageCost: index ? price(result.averageCost) : `${price(result.averageCost)} per ${dataset.unit}`,
    endPrice: price(result.endPrice),
    drawdown: {
      pct: `${dd.pct.toFixed(1)}%`.replace("-", "−"),
      from: dd.peakDate ? when(dd.peakDate) : null,
      to: dd.troughDate ? when(dd.troughDate) : null
    },
    source: {
      text: `${src.name}${src.file ? `, ${src.file}` : ""} (${src.column})`,
      url: src.url,
      version,
      observation: dataset.observation
    },
    license: dataset.license,
    priceType: dataset.priceType,
    url,
    chartFile
  };

  view.chartSvg = renderReplayChartSvg({
    title: view.title,
    subtitle: view.subtitle,
    symbol: CURRENCIES[curr].symbol.trim(),
    weeks: result.weeks,
    valueLabel: index ? `Value of the ${dataset.label} units bought` : `Value of the ${dataset.unit} bought`,
    contributedLabel: "Money put in",
    stats: [
      { label: "Put in", value: view.contributed },
      { label: `Value ${monthly ? "in" : "on"} ${view.to}`, value: view.endingValue },
      { label: `Gain (${gainPct})`, value: view.gain },
      { label: `${asset} bought`, value: view.units }
    ],
    footer: [
      `Data: ${src.name}, ${monthly ? "monthly average prices" : `daily ${src.column} on each ${weekday} (UTC date)`}, ${repo} ${shortVersion}. ${dataset.license.name}, ${dataset.license.attribution}`,
      `Historical, not a prediction. Price only; no ${monthly ? "dividends, " : ""}fees, spreads or taxes. Value at the ${when(result.to)} ${monthly ? "average " : ""}price (${view.endPrice}).`
    ],
    url: url.replace(/^https:\/\//, "")
  });
  return view;
}

/**
 * One fixed example from data/replay/examples.json; the build renders its chart file from this.
 * @param {{datasets:object, examples:object[]}} data From data/replay/
 * @param {string} exampleId
 */
function replayExampleView(data, exampleId) {
  const examples = (data && Array.isArray(data.examples)) ? data.examples : [];
  const example = examples.find((e) => e && e.id === exampleId);
  if (!example) return { ok: false, error: `No replay example "${exampleId}".` };
  const dataset = data.datasets && hasOwn(data.datasets, example.dataset) ? data.datasets[example.dataset] : null;
  if (!dataset) return { ok: false, error: `No dataset "${example.dataset}".` };

  const result = replayWeekly(dataset, { amount: example.amount, from: example.from, to: example.to });
  if (!result.ok) return { ok: false, error: result.error };
  return { ok: true, example, dataset: { id: dataset.id, pair: dataset.pair }, result, view: buildView(dataset, example.amount, result, chartFileName(example)) };
}

// ── What if I had DCA'd? ─────────────────────────────────────────────────────
// One asset, one amount, a start month, up to the last price in the data. `data` below is
// { weekly: { datasets, examples } from data/replay/, monthly: datasets by asset ID }.

// Assets with weekly prices. Every asset has monthly ones.
const WEEKLY_DATASETS = { btc: "btc-usd" };
const AMOUNT = { min: 1, max: LIMITS.weeklyAmount.max };
/** The fixed example (examples.json), as form values. */
const WHATIF_DEFAULT_FORM = { asset: "btc", amount: "100", freq: "weekly", from: "2021-01" };

/** The start months to offer: every month any dataset has a price for, whatever the asset. */
function whatIfMonths(data) {
  const months = new Set(ASSET_IDS.flatMap((id) => data.monthly[id].prices.map(([month]) => month)));
  return [...months].sort().map((month) => ({ value: month, label: formatMonth(month), year: month.slice(0, 4) }));
}

/** What is wrong with a start month, or "". */
function startError(from, dataset, asset, freq) {
  if (typeof from !== "string" || !/^\d{4}-(0[1-9]|1[0-2])$/.test(from)) return "Pick a start month.";
  const months = [...new Set(dataset.prices.map(([date]) => date.slice(0, 7)))];
  const latest = months[months.length - MIN_MONTHS];
  if (from < months[0]) {
    return `${freq === "weekly" ? "Weekly " : ""}${asset} prices begin in ${formatMonth(months[0])}. Start then or later${freq === "weekly" ? ", or switch to monthly" : ""}.`;
  }
  if (from > latest) return `Too close to the end of the data (${formatMonth(months[months.length - 1])}). Start in ${formatMonth(latest)} or earlier.`;
  return "";
}

/** The form as values, its dataset, and an error per field. */
function readWhatIf(data, form) {
  const src = form && typeof form === "object" ? form : {};
  const errors = {};
  const { asset, freq, from } = src;
  const parsed = parseSimNumber(src.amount);
  if (!parsed.ok) errors.amount = fieldError(parsed.reason, src.amount);
  else if (parsed.value < AMOUNT.min || parsed.value > AMOUNT.max) {
    errors.amount = `Use an amount from $${AMOUNT.min} to $${AMOUNT.max.toLocaleString("en-US")}.`;
  }
  let dataset = null;
  if (!ASSET_IDS.includes(asset)) errors.asset = "Pick an asset from the list.";
  else if (freq !== "weekly" && freq !== "monthly") errors.freq = "Pick weekly or monthly.";
  else if (freq === "weekly" && !hasOwn(WEEKLY_DATASETS, asset)) errors.freq = "Weekly prices are available for BTC only. Pick monthly.";
  else if (freq === "weekly" && !hasOwn(data.weekly.datasets, WEEKLY_DATASETS[asset])) errors.freq = "This copy has no weekly prices. Pick monthly.";
  else {
    dataset = freq === "weekly" ? data.weekly.datasets[WEEKLY_DATASETS[asset]] : data.monthly[asset];
    const error = startError(from, dataset, data.monthly[asset].label, freq);
    if (error) errors.from = error;
  }
  return { ok: Object.keys(errors).length === 0, errors, dataset, values: { asset, amount: parsed.value, freq, from } };
}

/**
 * Everything the calculator shows for one form. A weekly plan starts on the first Monday of its
 * start month.
 * @returns {{ok:false, errors:object}|{ok:true, values:object, result:object, view:object}}
 */
function whatIfView(data, form) {
  const read = readWhatIf(data, form);
  if (!read.ok) return { ok: false, errors: read.errors };
  const { dataset, values } = read;
  const { asset, amount, freq, from } = values;
  let result;
  if (freq === "weekly") {
    const first = dataset.prices.find(([date]) => date.startsWith(from))[0];
    result = replayWeekly(dataset, { amount, from: first, to: dataset.prices[dataset.prices.length - 1][0] });
  } else {
    result = replayMonthly(dataset, { amount, from });
  }
  if (!result.ok) return { ok: false, errors: { from: result.error } };
  // The fixed example keeps the file name it has always had.
  const example = data.weekly.examples.find((e) => e.dataset === dataset.id && e.amount === amount && e.from === result.from && e.to === result.to);
  const chartFile = example ? chartFileName(example) : `replay-${asset}-${freq}-from-${from}.svg`;
  return { ok: true, values, result, view: buildView(dataset, amount, result, chartFile) };
}

// Link: "#replay=whatif&asset=eth&amount=100&freq=monthly&from=2020-03".
const WHATIF_HASH = "#replay=whatif&";
const LINK_FIELDS = ["asset", "amount", "freq", "from"];

/**
 * A link that restores this exact calculation, amount included; the page says so next to the
 * button. Only the page's origin and path are kept besides, as in Compare's links.
 */
function whatIfLink(values, page) {
  // The form refuses a lone group of three decimals ("1.125") as a possible thousands separator.
  const amount = String(values.amount).replace(/^(\d{1,3}\.\d{3})$/, "$10");
  return pageBase(page) + WHATIF_HASH + LINK_FIELDS.map((field) => `${field}=${field === "amount" ? amount : values[field]}`).join("&");
}

/** The form in a link, or null unless every part is present once, known and in range. */
function whatIfFromHash(hash, data) {
  const text = String(hash || "");
  if (!text.startsWith(WHATIF_HASH) || text.length > 200) return null;
  const form = Object.create(null); // so "__proto__" is an unknown key like any other
  for (const pair of text.slice(WHATIF_HASH.length).split("&")) {
    const [key, value, extra] = pair.split("=");
    if (extra !== undefined || value === undefined || !LINK_FIELDS.includes(key) || hasOwn(form, key)) return null;
    form[key] = value;
  }
  if (!/^\d+(\.\d+)?$/.test(form.amount)) return null;
  return readWhatIf(data, form).ok ? { ...form } : null;
}

module.exports = { ASSET_IDS, WEEKLY_DATASETS, WHATIF_DEFAULT_FORM, replayExampleView, whatIfMonths, whatIfView, whatIfLink, whatIfFromHash };

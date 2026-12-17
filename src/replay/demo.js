// Replay tab of the browser demo: runs src/replay/replay.js on a dataset from data/replay/
// and formats the result, the exact inputs and the downloadable chart.
// No Node or Telegram APIs: scripts/build-demo.js bundles it for the browser.

const { DEMO_URL, CURRENCIES } = require("../config");
const { replayWeekly } = require("./replay");
const { renderReplayChartSvg } = require("./chart");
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

/**
 * Everything the Replay tab and the downloadable chart show for one example.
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

  const curr = hasOwn(CURRENCIES, dataset.currency) ? dataset.currency : "usd";
  const deps = { CURRENCIES, locale: "en-US" };
  const money = (x) => formatting.formatMoney(x, curr, deps);
  const cents = (x) => formatting.formatMoneyCents(x, curr, deps);
  const url = `${DEMO_URL}#replay`;
  const weekday = weekdayOf(example.from);
  const src = dataset.source;
  const shortCommit = src.commit.slice(0, 7);
  const gainSign = result.gain >= 0 ? "+" : "−";
  const gainPct = `${gainSign}${Math.abs(result.gainPct).toFixed(1)}%`;

  const view = {
    title: `Historical replay: ${dataset.pair}`,
    subtitle: `${money(example.amount)} every ${weekday} · ${formatDate(result.from)} – ${formatDate(result.to)} · ${result.buys} weekly buys`,
    amount: money(example.amount),
    weekday,
    from: formatDate(result.from),
    to: formatDate(result.to),
    fromIso: result.from,
    toIso: result.to,
    buys: result.buys,
    contributed: money(result.contributed),
    endingValue: money(result.endingValue),
    gain: `${gainSign}${money(Math.abs(result.gain))}`,
    gainPct,
    units: `${result.units.toFixed(4)} ${dataset.unit}`,
    averageCost: cents(result.averageCost),
    endPrice: cents(result.endPrice),
    drawdown: {
      pct: `${result.priceDrawdown.pct.toFixed(1)}%`.replace("-", "−"),
      from: result.priceDrawdown.peakDate ? formatDate(result.priceDrawdown.peakDate) : null,
      to: result.priceDrawdown.troughDate ? formatDate(result.priceDrawdown.troughDate) : null
    },
    source: {
      name: src.name,
      url: src.url,
      file: src.file,
      column: src.column,
      commit: src.commit,
      shortCommit,
      observation: dataset.observation
    },
    license: dataset.license,
    priceType: dataset.priceType,
    url,
    chartFile: chartFileName(example)
  };

  view.chartSvg = renderReplayChartSvg({
    title: view.title,
    subtitle: view.subtitle,
    symbol: CURRENCIES[curr].symbol.trim(),
    weeks: result.weeks,
    valueLabel: `Value of the ${dataset.unit} bought`,
    contributedLabel: "Money put in",
    stats: [
      { label: "Put in", value: view.contributed },
      { label: `Value on ${view.to}`, value: view.endingValue },
      { label: `Gain (${gainPct})`, value: view.gain },
      { label: `${dataset.unit} bought`, value: view.units }
    ],
    footer: [
      `Data: ${src.name}, daily ${src.column} on each ${weekday} (UTC date), github.com/coinmetrics/data @ ${shortCommit}. ${dataset.license.name}, ${dataset.license.attribution}`,
      `Historical, not a prediction. Price only; no fees, spreads or taxes. Value at the ${formatDate(result.to)} price (${view.endPrice}).`
    ],
    url: url.replace(/^https:\/\//, "")
  });

  return { ok: true, example, dataset: { id: dataset.id, pair: dataset.pair }, result, view };
}

module.exports = { replayExampleView, chartFileName, formatDate };

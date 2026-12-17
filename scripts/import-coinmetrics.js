// Turn a Coin Metrics community CSV (github.com/coinmetrics/data, csv/<asset>.csv) into a
// weekly replay dataset in data/replay/. Run it once per data update; the demo build only
// reads the JSON it writes.
//
//   node scripts/import-coinmetrics.js <btc.csv> --commit <sha> --from 2021-01-04 --to 2025-12-29 \
//     > data/replay/btc-usd.json
//
// Keeps the PriceUSD value of every 7th day from --from through --to, unchanged. A missing
// or non-positive price is an error: nothing is filled in or substituted.

const fs = require("fs");

const ASSETS = {
  btc: { id: "btc-usd", name: "Bitcoin", pair: "BTC/USD", unit: "BTC", currency: "usd" }
};

/**
 * @param {string} csvText Coin Metrics CSV (header row with "time" and the price column)
 * @param {{asset:string, commit:string, from:string, to:string, column?:string}} options
 * @returns {object} The dataset object written to data/replay/<id>.json
 */
function importCoinMetrics(csvText, options) {
  const { asset, commit, from, to } = options;
  const column = options.column || "PriceUSD";
  const meta = Object.prototype.hasOwnProperty.call(ASSETS, asset) ? ASSETS[asset] : null;
  if (!meta) throw new Error(`Unknown asset "${asset}"`);
  if (!/^[0-9a-f]{40}$/.test(String(commit))) throw new Error("--commit must be the full 40-character commit SHA of coinmetrics/data");
  if (!isIsoDate(from) || !isIsoDate(to) || from > to) throw new Error("--from and --to must be ISO dates (YYYY-MM-DD), from <= to");

  const lines = String(csvText).split(/\r?\n/).filter((l) => l.length > 0);
  const header = lines[0].split(",");
  const timeIdx = header.indexOf("time");
  const priceIdx = header.indexOf(column);
  if (timeIdx < 0 || priceIdx < 0) throw new Error(`CSV needs "time" and "${column}" columns`);
  const byDate = new Map();
  for (const line of lines.slice(1)) {
    const cells = line.split(",");
    byDate.set(cells[timeIdx], cells[priceIdx]);
  }

  const prices = [];
  for (let date = from; date <= to; date = addDays(date, 7)) {
    const raw = byDate.get(date);
    const price = raw === undefined || raw === "" ? NaN : Number(raw);
    if (!Number.isFinite(price) || price <= 0) throw new Error(`No usable ${column} for ${date}; nothing is filled in`);
    prices.push([date, price]);
  }
  if (prices[prices.length - 1][0] !== to) throw new Error(`--to ${to} is not a whole number of weeks after --from ${from}`);

  return {
    id: meta.id,
    name: meta.name,
    pair: meta.pair,
    unit: meta.unit,
    currency: meta.currency,
    priceType: "price-only",
    interval: "weekly",
    observation: `Coin Metrics daily ${column} for each listed date (UTC), every 7 days`,
    source: {
      name: "Coin Metrics Community Data",
      url: "https://github.com/coinmetrics/data",
      file: `csv/${asset}.csv`,
      column,
      commit
    },
    license: {
      name: "CC BY-NC 4.0",
      url: "https://creativecommons.org/licenses/by-nc/4.0/",
      attribution: "Coin Metrics, Inc.",
      changes: `Kept the ${column} value of every 7th day from ${from} to ${to}; values unchanged.`
    },
    prices
  };
}

function isIsoDate(s) {
  return typeof s === "string" && /^\d{4}-\d{2}-\d{2}$/.test(s) && new Date(`${s}T00:00:00Z`).toISOString().slice(0, 10) === s;
}

function addDays(iso, days) {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** JSON with one price per line, so data updates diff cleanly. */
function formatDataset(dataset) {
  const { prices, ...rest } = dataset;
  const head = JSON.stringify(rest, null, 2).replace(/\n}$/, "");
  const rows = prices.map((p) => `    ${JSON.stringify(p)}`).join(",\n");
  return `${head},\n  "prices": [\n${rows}\n  ]\n}\n`;
}

if (require.main === module) {
  const args = process.argv.slice(2);
  const file = args.find((a) => !a.startsWith("--") && !args[args.indexOf(a) - 1]?.startsWith("--"));
  const opt = (name) => { const i = args.indexOf(`--${name}`); return i >= 0 ? args[i + 1] : undefined; };
  if (!file) {
    process.stderr.write("Usage: node scripts/import-coinmetrics.js <btc.csv> --commit <sha> --from YYYY-MM-DD --to YYYY-MM-DD [--asset btc]\n");
    process.exit(2);
  }
  const dataset = importCoinMetrics(fs.readFileSync(file, "utf8"), {
    asset: opt("asset") || "btc",
    commit: opt("commit"),
    from: opt("from"),
    to: opt("to")
  });
  process.stdout.write(formatDataset(dataset));
}

module.exports = { importCoinMetrics, formatDataset, addDays };

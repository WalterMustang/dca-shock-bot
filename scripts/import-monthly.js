// Turn a public price CSV into a monthly dataset for the Compare tab (data/replay/monthly/).
// Run it once per data update; the demo build and the CLI only read the JSON it writes.
//
//   node scripts/import-monthly.js btc <btc.csv> --commit <sha> --from 2020-01 --to 2025-12 \
//     > data/replay/monthly/btc.json
//   node scripts/import-monthly.js sol <sol.csv> --retrieved 2026-12-23 --from 2020-05 --to 2025-12 \
//     > data/replay/monthly/sol.json
//
// A file from a repository is pinned by --commit. SOL is not in the Coin Metrics repository, so it
// comes from the same publisher's API: the query, the --retrieved date and the file's SHA-256 are
// recorded instead.
//
// Every asset gets the same convention: the average of its daily prices in each month. Daily
// sources are averaged here and need a price for every day. The S&P 500 source already
// publishes that average. A missing or non-positive price is an error: nothing is filled in.

const fs = require("fs");
const crypto = require("crypto");
const { checkMonthlySeries, addMonths } = require("../src/compare/compare");

const COIN_METRICS = {
  source: { name: "Coin Metrics Community Data", url: "https://github.com/coinmetrics/data" },
  license: { name: "CC BY-NC 4.0", url: "https://creativecommons.org/licenses/by-nc/4.0/", attribution: "Coin Metrics, Inc." }
};

const ASSETS = {
  btc: { name: "Bitcoin", label: "BTC", unit: "BTC", every: "day", dateColumn: "time", column: "PriceUSD", file: "csv/btc.csv", ...COIN_METRICS },
  eth: { name: "Ethereum", label: "ETH", unit: "ETH", every: "day", dateColumn: "time", column: "PriceUSD", file: "csv/eth.csv", ...COIN_METRICS },
  sol: {
    name: "Solana", label: "SOL", unit: "SOL", every: "day", dateColumn: "time", column: "PriceUSD",
    query: "https://community-api.coinmetrics.io/v4/timeseries/asset-metrics?assets=sol&metrics=PriceUSD&frequency=1d&start_time=2020-05-01&end_time=2025-12-31&page_size=10000&paging_from=start&format=csv",
    ...COIN_METRICS,
    source: { name: "Coin Metrics Community Data", url: "https://docs.coinmetrics.io/" }
  },
  sp500: {
    name: "S&P 500 index", label: "S&P 500", unit: "index", every: "month", dateColumn: "Date", column: "SP500", file: "data/data.csv",
    source: { name: "DataHub S&P 500 dataset", url: "https://github.com/datasets/s-and-p-500" },
    license: { name: "ODC-PDDL-1.0", url: "https://opendatacommons.org/licenses/pddl/", attribution: "Robert Shiller, via DataHub" }
  }
};

const daysInMonth = (month) => new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0)).getUTCDate();

/**
 * @param {string} csvText Source CSV with a header row
 * @param {{asset:string, commit?:string, retrieved?:string, from:string, to:string}} options Months as YYYY-MM, inclusive
 * @returns {object} The dataset object written to data/replay/monthly/<asset>.json
 */
function importMonthly(csvText, { asset, commit, retrieved, from, to }) {
  const meta = Object.prototype.hasOwnProperty.call(ASSETS, asset) ? ASSETS[asset] : null;
  if (!meta) throw new Error(`Unknown asset "${asset}"`);
  if (meta.query) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(retrieved))) throw new Error("--retrieved must be the date of the API download (YYYY-MM-DD)");
  } else if (!/^[0-9a-f]{40}$/.test(String(commit))) throw new Error("--commit must be the full 40-character commit SHA of the source repository");
  const isMonth = (m) => /^\d{4}-(0[1-9]|1[0-2])$/.test(String(m));
  if (!isMonth(from) || !isMonth(to) || from > to) throw new Error("--from and --to must be months (YYYY-MM), from <= to");

  const lines = String(csvText).split(/\r?\n/).filter((l) => l.length > 0);
  const header = lines[0].split(",");
  const dateIdx = header.indexOf(meta.dateColumn);
  const priceIdx = header.indexOf(meta.column);
  if (dateIdx < 0 || priceIdx < 0) throw new Error(`CSV needs "${meta.dateColumn}" and "${meta.column}" columns`);
  const byDate = new Map();
  for (const line of lines.slice(1)) {
    const cells = line.split(",");
    byDate.set(cells[dateIdx].slice(0, 10), cells[priceIdx]);
  }
  const priceOn = (date) => {
    const raw = byDate.get(date);
    const price = raw === undefined || raw === "" ? NaN : Number(raw);
    if (!Number.isFinite(price) || price <= 0) throw new Error(`No usable ${meta.column} for ${date}; nothing is filled in`);
    return price;
  };

  const prices = [];
  for (let month = from; month <= to; month = addMonths(month, 1)) {
    const days = meta.every === "month" ? 1 : daysInMonth(month);
    let sum = 0;
    for (let d = 1; d <= days; d++) sum += priceOn(`${month}-${String(d).padStart(2, "0")}`);
    prices.push([month, Math.round((sum / days) * 1e4) / 1e4]);
  }
  const checked = checkMonthlySeries(prices);
  if (!checked.ok) throw new Error(checked.error);

  const what = meta.every === "month" ? "Monthly average of daily closes" : `Monthly average of the daily ${meta.column} (UTC)`;
  return {
    id: asset,
    name: meta.name,
    label: meta.label,
    unit: meta.unit,
    currency: "usd",
    priceType: "price-only",
    interval: "monthly",
    observation: `${what}, one value per calendar month`,
    source: meta.query
      ? { ...meta.source, query: meta.query, column: meta.column, retrieved, sha256: crypto.createHash("sha256").update(csvText).digest("hex") }
      : { ...meta.source, file: meta.file, column: meta.column, commit },
    license: {
      ...meta.license,
      changes: `${meta.every === "month" ? `Kept the ${meta.column} column` : `Averaged ${meta.column} over every day of each month`} from ${from} to ${to}; rounded to 4 decimals.`
    },
    prices
  };
}

if (require.main === module) {
  const [asset, file, ...rest] = process.argv.slice(2);
  const opt = (name) => { const i = rest.indexOf(`--${name}`); return i >= 0 ? rest[i + 1] : undefined; };
  if (!asset || !file) {
    process.stderr.write(`Usage: node scripts/import-monthly.js <${Object.keys(ASSETS).join("|")}> <file.csv> (--commit <sha> | --retrieved YYYY-MM-DD) --from YYYY-MM --to YYYY-MM\n`);
    process.exit(2);
  }
  const { formatDataset } = require("./import-coinmetrics");
  process.stdout.write(formatDataset(importMonthly(fs.readFileSync(file, "utf8"), { asset, commit: opt("commit"), retrieved: opt("retrieved"), from: opt("from"), to: opt("to") })));
}

module.exports = { importMonthly };

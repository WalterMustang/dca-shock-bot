const fs = require("node:fs");
const path = require("node:path");
const { randomUUID } = require("node:crypto");
const { addDays, formatDataset } = require("./import-coinmetrics");
const { checkWeeklySeries } = require("../src/replay/replay");

const usage = "node scripts/import-replay.js INPUT.csv META.json [--out NEW.json]\nDry run unless --out is supplied. Restricted local use only. See docs/historical.md.";

function requireValue(condition, message) {
  if (!condition) throw new Error(message);
}

function validDate(date) {
  return checkWeeklySeries([[date, 1]]).ok;
}

function importReplay(csv, meta) {
  const required = ["name", "unit", "currency", "frequency", "calendar", "priceType", "measure",
    "from", "to", "dateColumn", "priceColumn", "source", "url", "file", "revision",
    "license", "licenseUrl", "attribution"];
  const optional = ["currencyColumn", "unitColumn"];
  for (const key of new Set([...required, ...Object.keys(meta)])) {
    requireValue(required.includes(key) || optional.includes(key), "Unknown metadata field: " + key);
    const value = meta[key];
    requireValue(typeof value === "string" && value.trim() && value === value.trim() && !/[\x00-\x1f]/.test(value),
      "Missing or invalid metadata: " + key);
  }
  const { name, unit, currency, frequency, calendar, priceType, measure, from, to,
    dateColumn, priceColumn, currencyColumn, unitColumn } = meta;
  requireValue(/^[A-Z0-9]{1,16}$/.test(unit) && currency === "USD", "Expected uppercase asset and USD quote");
  requireValue(calendar === "24/7" && ["weekly", "daily"].includes(frequency), "Unsupported calendar or frequency");
  requireValue(priceType === "price-only" && ["close", "reference"].includes(measure), "Unsupported price convention");
  requireValue(validDate(from) && validDate(to) && from <= to &&
    [from, to].every(date => new Date(date).getUTCDay() === 1), "Expected ordered UTC Monday bounds");

  // A narrow dialect prevents ignored columns from concealing a second date or currency.
  const lines = csv.replace(/^\uFEFF/, "").replace(/\r\n/g, "\n").replace(/\n$/, "").split("\n");
  function fields(line, row) {
    return line.split(",").map(cell => {
      requireValue(/^(?:[^"\r\n]+|"[^"\r\n]+")$/.test(cell), "Malformed CSV row " + row);
      return cell.replace(/^"|"$/g, "");
    });
  }
  const header = fields(lines[0], 1);
  const columns = [dateColumn, priceColumn, currencyColumn, unitColumn].filter(Boolean);
  requireValue(header.length === columns.length && new Set(columns).size === columns.length &&
    columns.every(key => header.includes(key)), "Expected exactly the mapped CSV columns");
  const prices = [];
  let expected = from;
  let previous;
  const seen = new Map();
  for (let i = 1; i < lines.length; i++) {
    const cells = fields(lines[i], i + 1);
    const at = key => cells[header.indexOf(key)];
    const date = at(dateColumn);
    const raw = at(priceColumn);
    const row = "CSV row " + (i + 1) + ": ";
    requireValue(cells.length === header.length, row + "wrong field count");
    requireValue(validDate(date), row + "expected UTC YYYY-MM-DD");
    requireValue(!currencyColumn || at(currencyColumn) === currency, row + "currency mismatch");
    requireValue(!unitColumn || at(unitColumn) === unit, row + "asset mismatch");
    const price = Number(raw);
    requireValue(/^\d+(?:\.\d+)?$/.test(raw) && Number.isFinite(price) && price > 0, row + "invalid price");
    if (seen.has(date)) throw new Error(row + (seen.get(date) === price ? "duplicate " : "conflicting duplicate ") + date);
    requireValue(!previous || date > previous, row + "out of order");
    requireValue(date <= to && date === expected, row + "unexpected date " + date + ", expected " + expected);
    seen.set(date, price);
    previous = date;
    if (new Date(date).getUTCDay() === 1) prices.push([date, price]);
    expected = addDays(date, frequency === "daily" ? 1 : 7);
  }
  requireValue(previous === to, "Missing observation " + expected);
  const checked = checkWeeklySeries(prices);
  requireValue(checked.ok, checked.error);
  return {
    id: unit.toLowerCase() + "-usd", name, pair: unit + "/" + currency, unit, currency: "usd",
    priceType, interval: "weekly", observation: "Monday UTC " + measure,
    source: { name: meta.source, url: meta.url, file: meta.file, revision: meta.revision,
      dateColumn, column: priceColumn, currencyColumn, unitColumn, frequency, calendar, from, to },
    license: { name: meta.license, url: meta.licenseUrl, attribution: meta.attribution,
      changes: "Selected UTC Mondays from " + frequency + " observations." },
    publication: "restricted", prices
  };
}

function writeNew(file, data) {
  const dir = fs.realpathSync(path.dirname(file));
  const base = path.basename(file);
  requireValue(/^[a-zA-Z0-9_-]+\.json$/.test(base), "Expected a simple .json filename");
  for (const folder of ["data", "demo", ".git"]) {
    const relative = path.relative(path.resolve(__dirname, "..", folder), dir);
    requireValue(path.isAbsolute(relative) || relative === ".." || relative.startsWith(".." + path.sep),
      "Keep local output outside " + folder);
  }
  // Link a complete file exclusively. Never truncate an existing target or follow its symlink.
  const temp = path.join(dir, "." + randomUUID());
  const fd = fs.openSync(temp, "wx", 0o600);
  try {
    try { fs.writeFileSync(fd, data); } finally { fs.closeSync(fd); }
    fs.linkSync(temp, path.join(dir, base));
  } finally {
    fs.unlinkSync(temp);
  }
}

function run(args) {
  if (args.length === 1 && args[0] === "--help") return usage;
  const [input, metadata, flag, out] = args;
  requireValue(args.length === 2 || (args.length === 4 && flag === "--out" && out), usage);
  const read = file => new TextDecoder("utf-8", { fatal: true }).decode(fs.readFileSync(file));
  const result = importReplay(read(input), JSON.parse(read(metadata)));
  if (out) writeNew(out, formatDataset(result));
  return (out ? "Written" : "Dry run") + ": " + result.prices.length + " weekly observations (restricted)";
}

if (require.main === module) {
  try { console.log(run(process.argv.slice(2))); }
  catch (error) { console.error(error.message); process.exitCode = 1; }
}
module.exports = { importReplay, run };

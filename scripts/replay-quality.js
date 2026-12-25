const fs = require("node:fs");
const { checkWeeklySeries } = require("../src/replay/replay");
const { addMonths, checkMonthlySeries, monthIndex, mondaysIn } = require("../src/compare/compare");
const { addDays } = require("./import-coinmetrics");

const usage = "node scripts/replay-quality.js DATASET.json [--json]\nRead-only weekly Replay or monthly Compare check. See docs/historical.md.";

function compareMondays(month) {
  const start = month + "-01";
  const offset = (8 - new Date(start).getUTCDay()) % 7;
  return Array.from({ length: mondaysIn(month) }, (_, i) => addDays(start, offset + 7 * i));
}

function quality(dataset) {
  const { interval, prices, source, observation, license } = dataset;
  if (!["weekly", "monthly"].includes(interval) || !Array.isArray(prices)) {
    throw new Error("Expected weekly or monthly dataset with prices array");
  }
  const monthly = interval === "monthly";
  const validate = monthly ? checkMonthlySeries : checkWeeklySeries;
  const valid = date => typeof date === "string" && validate([[date, 1]]).ok;
  const issues = [];
  const duplicates = [];
  const byDate = new Map();
  let previous;
  let invalidPrices = 0;
  for (const [index, row] of prices.entries()) {
    const [date, price] = Array.isArray(row) ? row : [];
    const label = "Row " + (index + 1);
    const positive = Number.isFinite(price) && price > 0;
    if (!positive) {
      invalidPrices++;
      issues.push(label + ": invalid price");
    }
    if (!valid(date)) {
      issues.push(label + ": invalid date");
      continue;
    }
    if (row.length !== 2) issues.push(label + ": unexpected fields");
    if (date < previous) issues.push(label + ": out of order " + date);
    previous = date;
    if (byDate.has(date)) {
      const first = byDate.get(date);
      const conflict = first.price !== price;
      duplicates.push({ date, row: index + 1, conflict });
      issues.push(label + (conflict ? ": conflicting duplicate " : ": duplicate ") + date);
      first.usable = false;
    } else {
      byDate.set(date, { price, usable: positive && row.length === 2 });
    }
  }

  // Sort date keys for coverage only, after checking original row order.
  const dates = [...byDate.keys()].sort();
  const first = dates[0] ?? null;
  const last = dates.at(-1) ?? null;
  const from = source?.from ?? first;
  const to = source?.to ?? last;
  const gaps = [];
  const usable = [];
  let expected = 0;
  let missing = 0;
  if (!valid(from) || !valid(to) || from > to) {
    issues.push("No valid coverage window");
  } else {
    const distance = monthly ? date => monthIndex(date) - monthIndex(from)
      : date => (Date.parse(date) - Date.parse(from)) / 604800000;
    expected = Math.floor(distance(to)) + 1;
    if (!Number.isInteger(distance(to))) issues.push("End outside weekly cadence");
    let next = 0;
    function recordGap(end) {
      if (end <= next) return;
      const at = i => monthly ? addMonths(from, i) : addDays(from, 7 * i);
      gaps.push({ from: at(next), to: at(end - 1), length: end - next });
      missing += end - next;
    }
    for (const date of dates) {
      const position = distance(date);
      if (!Number.isInteger(position) || date < from || date > to) {
        issues.push("Outside schedule: " + date);
        continue;
      }
      recordGap(position);
      next = position + 1;
      if (byDate.get(date).usable) usable.push(date);
    }
    recordGap(expected);
    if (missing) issues.push("Missing periods: " + missing);
  }
  // The monthly engine coerces date keys. Never pass malformed objects into it.
  if (prices.every(row => Array.isArray(row) && valid(row[0]))) {
    const runtime = validate(prices);
    if (!runtime.ok) issues.push(runtime.error);
  }
  const average = typeof observation === "string" && /^monthly average\b/i.test(observation);
  if (monthly && !average) issues.push("Compare requires a declared monthly average");
  if (!source?.name) issues.push("Missing source label");
  if (!observation) issues.push("Missing observation convention");
  if (dataset.currency !== "usd" || dataset.priceType !== "price-only") issues.push("Expected price-only USD");
  return {
    source: source?.name ?? null, interval, observation: observation ?? null,
    license: license?.name ?? "unknown", rights: "unverified",
    rows: prices.length, first, last, from, to, expected, observed: dates.length,
    usable: usable.length, firstUsable: usable[0] ?? null, lastUsable: usable.at(-1) ?? null,
    missing, gaps, invalidPrices, duplicates, issues,
    convention: monthly && !average ? "Unknown monthly convention, buy dates withheld"
      : monthly ? "Compare: monthly average assigned to Mondays, no Monday closes"
      : "Replay: actual observation dates, see source convention",
    periods: usable, weeklyBuyDates: monthly && !average ? [] : monthly ? usable.flatMap(compareMondays) : usable
  };
}

function readable(report) {
  const r = report;
  const lines = [
    JSON.stringify(r.source) + " / " + r.interval + " / " + JSON.stringify(r.observation),
    "License " + JSON.stringify(r.license) + " (rights unverified)",
    "Coverage " + r.first + " to " + r.last + ", usable " + r.firstUsable + " to " + r.lastUsable,
    "Window " + r.from + " to " + r.to + " | rows " + r.rows + " | expected " + r.expected +
      " | observed " + r.observed + " | usable " + r.usable + " | missing " + r.missing,
    "Invalid prices " + r.invalidPrices + " | duplicates " + r.duplicates.length +
      " | conflicts " + r.duplicates.filter(d => d.conflict).length,
    ...r.gaps.map(g => "Gap " + g.from + " to " + g.to + " (" + g.length + ")"),
    "Issues " + r.issues.length, ...r.issues.map(issue => "  " + issue),
    r.convention
  ];
  function list(label, dates) {
    lines.push(label);
    for (let i = 0; i < dates.length; i += 6) lines.push("  " + dates.slice(i, i + 6).join("  "));
  }
  if (r.interval === "monthly") list("Usable months", r.periods);
  list("Weekly buy dates", r.weeklyBuyDates);
  return lines.join("\n");
}

function run(args) {
  if (args.length === 1 && args[0] === "--help") return { text: usage, status: 0 };
  if (!(args.length === 1 || (args.length === 2 && args[1] === "--json"))) throw new Error(usage);
  const report = quality(JSON.parse(fs.readFileSync(args[0], "utf8")));
  return { text: args.length === 2 ? JSON.stringify(report, null, 2) : readable(report),
    status: report.issues.length ? 1 : 0 };
}

if (require.main === module) {
  try {
    const { text, status } = run(process.argv.slice(2));
    console.log(text);
    process.exitCode = status;
  } catch (error) {
    console.error(error.message);
    process.exitCode = 2;
  }
}
module.exports = { quality, run };

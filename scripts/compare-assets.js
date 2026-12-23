// Compare the same DCA plan across assets from the command line, on the data the demo uses.
//
//   npm run compare -- --window bear --assets btc,eth,sol,sp500 --amount 100 --cadence weekly
//   npm run compare -- --from 2020-06 --to 2023-06 --assets btc,sp500
//   npm run compare -- --window custom --years 5 --crash-year 1 --drop 20 --growth 7
//   npm run compare -- --link "https://…/dca-shock-bot/#compare=bear&assets=btc,sp500&amount=100&cadence=weekly"
//
// Windows: covid, bear, cycle, range (your own dates, --from and --to), custom (illustrative shock). --svg <file> writes the shareable card, --csv <file> the
// summary, --json prints the numbers instead of the table.

const fs = require("fs");
const { DEFAULT_FORM, compareDemoView, compareFromHash, compareLink } = require("../src/compare/demo");
const { loadCompareData } = require("./build-demo");

const OPTIONS = {
  window: "window", assets: "assets", amount: "amount", cadence: "cadence", from: "from", to: "to",
  years: "years", "crash-year": "crashYear", drop: "drop", growth: "growth",
  link: "link", svg: "svg", csv: "csv"
};

function parseArgs(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i++) {
    const name = argv[i].replace(/^--/, "");
    if (argv[i] === "--json") { out.json = true; continue; }
    if (!argv[i].startsWith("--") || !Object.prototype.hasOwnProperty.call(OPTIONS, name)) throw new Error(`Unknown option "${argv[i]}"`);
    const value = argv[++i];
    if (value === undefined) throw new Error(`--${name} needs a value`);
    out[OPTIONS[name]] = value;
  }
  return out;
}

/** Run the comparison for command-line arguments. Returns the text to print; writes --svg and --csv. */
function run(argv, data = loadCompareData()) {
  const { link, svg, csv, json, assets, ...fields } = parseArgs(argv);
  if (fields.from !== undefined || fields.to !== undefined || fields.window === "range") {
    if (fields.from === undefined || fields.to === undefined) throw new Error("Custom dates need --from and --to, like --from 2020-06 --to 2023-06");
    if (fields.window !== undefined && fields.window !== "range") throw new Error("--from and --to only work with --window range");
    fields.window = "range";
  }
  let form = { ...DEFAULT_FORM, ...fields };
  if (assets !== undefined) form.assets = assets.split(",").map((a) => a.trim().toLowerCase());
  const unknown = form.assets.filter((a) => !Object.prototype.hasOwnProperty.call(data, a));
  if (unknown.length > 0) throw new Error(`Unknown asset "${unknown[0]}". Use ${Object.keys(data).join(", ")}.`);
  if (form.cadence !== "weekly" && form.cadence !== "monthly") throw new Error("--cadence must be weekly or monthly");
  if (link !== undefined) {
    form = compareFromHash(link.includes("#") ? link.slice(link.indexOf("#")) : link, data);
    if (!form) throw new Error("--link is not a complete comparison link");
  }
  const r = compareDemoView(data, form);
  if (!r.ok) throw new Error(Object.entries(r.errors).map(([field, error]) => `${field}: ${error}`).join("\n"));
  const v = r.view;
  if (svg) fs.writeFileSync(svg, v.card);
  if (csv) fs.writeFileSync(csv, v.csv);
  if (json) return JSON.stringify({ window: r.values.window, from: r.result.from, to: r.result.to, buys: r.result.buys, contributed: r.result.contributed, notices: v.notices.map((n) => n.text), rows: v.rows }, null, 2) + "\n";

  const columns = [["", (x) => `${x.rank}. ${x.label}`], ["Invested", (x) => x.invested], ["DCA final value", (x) => x.finalValue], ["Multiple", (x) => x.multiple],
    ["Lump sum", (x) => `${x.lumpSum} (${x.lumpSumRoi})`], ["DCA vs lump sum", (x) => `${x.vsLumpSum} (${x.vsLumpSumPct})`],
    ["Max drawdown", (x) => x.maxDrawdown], ["Underwater", (x) => x.underwater], ["Average cost", (x) => `${x.averageCost} (${x.averageCostUnit})`]];
  const table = [columns.map(([h]) => h), ...v.rows.map((row) => columns.map(([, get]) => get(row)))];
  const widths = columns.map((_, i) => Math.max(...table.map((line) => line[i].length)));
  return [
    `${v.title} · ${v.windowName} · ${v.range}`,
    v.plan,
    `${v.kind}. Price only; no dividends, fees or taxes.`,
    v.lumpSumNote,
    ...v.notices.map((n) => `! ${n.text}`),
    "",
    ...table.map((line) => line.map((text, i) => text.padEnd(widths[i])).join("  ").trimEnd()),
    "",
    ...(v.custom ? [`Assumed drops: ${v.drops}`] : [`Data: ${v.credit}`]),
    compareLink(r.values, { protocol: "file:" })
  ].join("\n") + "\n";
}

if (require.main === module) {
  try {
    process.stdout.write(run(process.argv.slice(2)));
  } catch (error) {
    process.stderr.write(`${error.message}\n`);
    process.exit(1);
  }
}

module.exports = { run };

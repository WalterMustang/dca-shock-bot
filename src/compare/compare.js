// Side-by-side DCA comparison: the same buys, on the same dates, into 2 to 4 assets.
// Pure logic on monthly price series (see data/replay/README.md for the format). Historical
// windows use real prices; the custom shock builds a documented, illustrative price path and
// runs it through the same engine.
// No Node or Telegram APIs: scripts/build-demo.js bundles it for the browser.

const MIN_ASSETS = 2;
// An asset with fewer months than this inside the window is left out instead of cutting
// everyone else's comparison down to almost nothing.
const MIN_MONTHS = 3;

// Historical windows, inclusive. A comparison that starts after `crash.high`, the month prices fell
// from, misses part of the crash; one that starts after `crash.low` misses all of it. Both say so.
const WINDOWS = {
  covid: { name: "2020 COVID shock", from: "2020-01", to: "2020-12", crash: { name: "March 2020 crash", high: "2020-02", low: "2020-03" } },
  bear: { name: "2022 bear market", from: "2021-11", to: "2022-12", crash: { name: "fall from the November 2021 high", high: "2021-11", low: "2022-12" } },
  cycle: { name: "2021–2025 cycle", from: "2021-01", to: "2025-12", crash: { name: "2022 bear market", high: "2021-11", low: "2022-12" } }
};

const monthIndex = (month) => Number(month.slice(0, 4)) * 12 + Number(month.slice(5, 7)) - 1;

function addMonths(month, n) {
  const i = monthIndex(month) + n;
  return `${String(Math.floor(i / 12)).padStart(4, "0")}-${String((i % 12) + 1).padStart(2, "0")}`;
}

/**
 * Check a monthly series: valid months, in order, none missing, positive prices.
 * @returns {{ok:true}|{ok:false, error:string}}
 */
function checkMonthlySeries(prices) {
  if (!Array.isArray(prices) || prices.length === 0) return { ok: false, error: "The dataset has no prices." };
  for (let i = 0; i < prices.length; i++) {
    const [month, price] = Array.isArray(prices[i]) ? prices[i] : [];
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(String(month))) return { ok: false, error: `Row ${i + 1} has no valid month.` };
    if (typeof price !== "number" || !Number.isFinite(price) || price <= 0) return { ok: false, error: `No usable price for ${month}.` };
    if (i > 0 && monthIndex(month) !== monthIndex(prices[i - 1][0]) + 1) {
      return { ok: false, error: `${month} does not follow ${prices[i - 1][0]}. Gaps are not filled in.` };
    }
  }
  return { ok: true };
}

/** How many Mondays a calendar month has: the number of weekly buys in it. */
function mondaysIn(month) {
  const year = Number(month.slice(0, 4));
  const m = Number(month.slice(5, 7));
  const days = new Date(Date.UTC(year, m, 0)).getUTCDate();
  const firstMonday = 1 + ((8 - new Date(Date.UTC(year, m - 1, 1)).getUTCDay()) % 7);
  return Math.floor((days - firstMonday) / 7) + 1;
}

/**
 * The window every chosen asset has prices for. The latest first month and the earliest last
 * month win, so all assets are bought on the same dates.
 *
 * @param {Array<{id:string, prices:Array<[string, number]>}>} datasets
 * @param {{from:string, to:string, minMonths?:number}} window Months, inclusive. An asset with
 *   fewer than `minMonths` of them is left out.
 * @returns {{from:string|null, to:string|null, included:string[],
 *   late:Array<{id:string, starts:string}>, early:Array<{id:string, ends:string}>,
 *   excluded:Array<{id:string, starts:string, ends:string}>}}
 */
function alignWindow(datasets, window) {
  const out = { from: null, to: null, included: [], late: [], early: [], excluded: [] };
  const minMonths = window.minMonths || MIN_MONTHS;
  for (const ds of datasets) {
    const starts = ds.prices[0][0];
    const ends = ds.prices[ds.prices.length - 1][0];
    const from = starts > window.from ? starts : window.from;
    const to = ends < window.to ? ends : window.to;
    if (monthIndex(to) - monthIndex(from) + 1 < minMonths) {
      out.excluded.push({ id: ds.id, starts, ends });
      continue;
    }
    out.included.push(ds.id);
    if (starts > window.from) out.late.push({ id: ds.id, starts });
    if (ends < window.to) out.early.push({ id: ds.id, ends });
    if (out.from === null || from > out.from) out.from = from;
    if (out.to === null || to < out.to) out.to = to;
  }
  return out;
}

/**
 * The months every one of these assets has prices for, first to last: what a custom date range can
 * pick from.
 * @param {Array<{prices:Array<[string, number]>}>} datasets At least one
 * @returns {string[]}
 */
function sharedMonths(datasets) {
  const from = datasets.map((ds) => ds.prices[0][0]).reduce((a, b) => (b > a ? b : a));
  const to = datasets.map((ds) => ds.prices[ds.prices.length - 1][0]).reduce((a, b) => (b < a ? b : a));
  return Array.from({ length: Math.max(0, monthIndex(to) - monthIndex(from) + 1) }, (_, i) => addMonths(from, i));
}

/**
 * One asset's DCA over the aligned months: `buys[i]` buys of `amount` at `prices[i]`. `lumpSum` is
 * the same total put in at once, on the first buy date and at the price of that first buy;
 * `ahead` is how far the DCA ended above it (negative: below), in money and as a share of the lump
 * sum's final value.
 */
function dcaOver(prices, buys, amount) {
  let units = 0;
  let contributed = 0;
  let peak = prices[0];
  let underwaterMonths = 0;
  const maxDrawdown = { pct: 0, from: null, to: null };
  const points = prices.map(([month, price], i) => {
    units += (buys[i] * amount) / price;
    contributed += buys[i] * amount;
    const value = units * price;
    // Relative tolerance: rounding alone never counts as a loss, and the count is the same for any amount.
    if (value < contributed * (1 - 1e-9)) underwaterMonths++;
    if (price > peak[1]) peak = [month, price];
    const pct = (price / peak[1] - 1) * 100;
    if (pct < maxDrawdown.pct) Object.assign(maxDrawdown, { pct, from: peak[0], to: month });
    return { month, price, contributed, value, roiPct: (value / contributed - 1) * 100 };
  });
  const last = points[points.length - 1];
  const lumpSumValue = (contributed / prices[0][1]) * last.price;
  return {
    contributed,
    units,
    finalValue: last.value,
    multiple: last.value / contributed,
    roiPct: last.roiPct,
    averageCost: contributed / units,
    maxDrawdown,
    underwaterMonths,
    lumpSum: {
      month: prices[0][0],
      finalValue: lumpSumValue,
      roiPct: (lumpSumValue / contributed - 1) * 100,
      ahead: last.value - lumpSumValue,
      aheadPct: (last.value / lumpSumValue - 1) * 100
    },
    points
  };
}

/** One asset's DCA over `buys.length` months from `from`, a window it must have prices for. */
function dcaFrom(ds, from, buys, amount) {
  const start = monthIndex(from) - monthIndex(ds.prices[0][0]);
  return dcaOver(ds.prices.slice(start, start + buys.length), buys, amount);
}

/**
 * Compare the same DCA plan across assets.
 *
 * Buys happen once a month, or once for every Monday in the month (`weekly`), always at that
 * month's price, so each asset gets the same number of buys and the same money.
 *
 * @param {Array<{id:string, prices:Array<[string, number]>}>} datasets The chosen assets, in order
 * @param {{amount:number, cadence:"weekly"|"monthly", from:string, to:string, minMonths?:number, buysIn?:(month:string, index:number) => number}} plan
 * @returns {{ok:false, error:string, alignment?:object}|{ok:true, from:string, to:string, months:string[],
 *   buys:number, contributed:number, alignment:object, assets:object[], ranking:string[]}}
 */
function compareAssets(datasets, plan) {
  const { amount, cadence, from, to, minMonths = MIN_MONTHS } = plan || {};
  if (!Array.isArray(datasets) || datasets.length < MIN_ASSETS) return { ok: false, error: "Pick at least two assets to compare." };
  if (typeof amount !== "number" || !Number.isFinite(amount) || amount <= 0) return { ok: false, error: "The amount must be a positive number." };
  if (cadence !== "weekly" && cadence !== "monthly") return { ok: false, error: "The cadence must be weekly or monthly." };
  for (const ds of datasets) {
    const checked = checkMonthlySeries(ds && ds.prices);
    if (!checked.ok) return { ok: false, error: `${ds && ds.id}: ${checked.error}` };
  }
  const alignment = alignWindow(datasets, { from, to, minMonths });
  if (alignment.included.length < MIN_ASSETS) return { ok: false, error: "Fewer than two of these assets have prices in this window.", alignment };
  const count = monthIndex(alignment.to) - monthIndex(alignment.from) + 1;
  if (count < minMonths) return { ok: false, error: "These assets share too few months in this window.", alignment };

  const months = Array.from({ length: count }, (_, i) => addMonths(alignment.from, i));
  const buysIn = plan.buysIn || (cadence === "weekly" ? mondaysIn : () => 1);
  const buys = months.map(buysIn);
  const assets = datasets.filter((ds) => alignment.included.includes(ds.id))
    .map((ds) => ({ id: ds.id, ...dcaFrom(ds, alignment.from, buys, amount) }));
  return {
    ok: true,
    from: alignment.from,
    to: alignment.to,
    months,
    buys: buys.reduce((a, b) => a + b, 0),
    contributed: assets[0].contributed,
    alignment,
    assets,
    ranking: assets.map((a, i) => [a, i]).sort((a, b) => b[0].finalValue - a[0].finalValue || a[1] - b[1]).map(([a]) => a.id)
  };
}

// ── Start dates ──────────────────────────────────────────────────────────────
// The same plan started in every month that leaves a full holding period.

// A one-month plan ends at the price it bought at, so it says nothing about the start date.
const SWEEP_MIN_MONTHS = 2;
// Ending value ÷ money put in. A band takes its lower edge, so exactly 1× is in "1× to 1.25×".
const SWEEP_BANDS = [0.5, 0.75, 1, 1.25, 1.5, 2, 3, 5, 10];
// Results this close count as equal: rounding alone never breaks a tie or misses a band's edge.
const SAME = 1e-9;

/** The middle value. For an even count, halfway between the two middle ones. */
function median(values) {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

/**
 * The same monthly plan in every window of `months` months, for one asset or several. Every window
 * has `months` buys of `amount`, one a month, so each puts in the same money. (Weekly buys would not:
 * a month has 4 or 5 Mondays.) A window counts only when every asset has a price for each of its
 * months, so all assets are measured on the same windows; the others come back in `omitted`, naming
 * the assets without prices. No price is filled in, and no window starts before the first price or
 * ends after the last one.
 *
 * @param {Array<{id:string, prices:Array<[string, number]>}>} datasets At least one
 * @param {{amount:number, months:number}} plan
 * @returns {{ok:false, error:string, shared?:string[]}|{ok:true, months:number, contributed:number,
 *   shared:{from:string, to:string, months:number}, separate:number,
 *   windows:Array<{from:string, to:string, assets:Array<{id:string, finalValue:number, multiple:number}>}>,
 *   omitted:Array<{from:string, to:string, missing:string[]}>,
 *   stats:Array<{id:string, best:object, median:object, worst:object, below:number, bands:number[]}>}}
 *   `windows` run from the oldest to the newest. `separate` is how many of them could sit side by
 *   side without sharing a month. `best` and `worst` list every window that ties for them; `median`
 *   is a statistic of the results, not a window.
 */
function sweepStarts(datasets, plan) {
  const { amount, months } = plan || {};
  if (!Array.isArray(datasets) || datasets.length === 0) return { ok: false, error: "Pick at least one asset." };
  if (typeof amount !== "number" || !Number.isFinite(amount) || amount <= 0) return { ok: false, error: "The amount must be a positive number." };
  if (!Number.isInteger(months) || months < SWEEP_MIN_MONTHS) return { ok: false, error: `The holding period must be ${SWEEP_MIN_MONTHS} months or more, in whole months.` };
  for (const ds of datasets) {
    const checked = checkMonthlySeries(ds && ds.prices);
    if (!checked.ok) return { ok: false, error: `${ds && ds.id}: ${checked.error}` };
  }
  const shared = sharedMonths(datasets);
  if (months > shared.length) return { ok: false, error: `No window of ${months} months has prices for every asset: they share ${shared.length}.`, shared };

  const covers = (ds, from, to) => from >= ds.prices[0][0] && to <= ds.prices[ds.prices.length - 1][0];
  const first = datasets.map((ds) => ds.prices[0][0]).sort()[0];
  const last = datasets.map((ds) => ds.prices[ds.prices.length - 1][0]).sort().pop();
  const buys = Array(months).fill(1);
  const windows = [];
  const omitted = [];
  let contributed = 0;
  for (let from = first; monthIndex(from) + months - 1 <= monthIndex(last); from = addMonths(from, 1)) {
    const to = addMonths(from, months - 1);
    const missing = datasets.filter((ds) => !covers(ds, from, to)).map((ds) => ds.id);
    if (missing.length > 0) {
      omitted.push({ from, to, missing });
      continue;
    }
    const assets = datasets.map((ds) => {
      const result = dcaFrom(ds, from, buys, amount);
      contributed = result.contributed;
      return { id: ds.id, finalValue: result.finalValue, multiple: result.multiple };
    });
    windows.push({ from, to, assets });
  }

  const stats = datasets.map((ds, k) => {
    const values = windows.map((w) => w.assets[k].finalValue);
    const result = (finalValue) => ({ finalValue, multiple: finalValue / contributed });
    const tied = (value) => ({
      ...result(value),
      windows: windows.filter((w) => Math.abs(w.assets[k].finalValue - value) <= value * SAME).map(({ from, to }) => ({ from, to }))
    });
    const bands = Array(SWEEP_BANDS.length + 1).fill(0);
    for (const value of values) bands[SWEEP_BANDS.filter((edge) => value / contributed >= edge * (1 - SAME)).length]++;
    return {
      id: ds.id,
      best: tied(Math.max(...values)),
      median: result(median(values)),
      worst: tied(Math.min(...values)),
      below: values.filter((value) => value < contributed * (1 - SAME)).length,
      bands
    };
  });

  return {
    ok: true,
    months,
    contributed,
    shared: { from: shared[0], to: shared[shared.length - 1], months: shared.length },
    separate: Math.floor(shared.length / months),
    windows,
    omitted,
    stats
  };
}

// The custom shock's crash shapes, measured on the monthly prices in data/replay/monthly/ (a test
// recomputes them): the 2022 fall from each asset's high to its low, then the months until the price
// was back at that high. ETH and SOL never got back there, so theirs is where the price stood 36
// months after the low, in December 2025: 67.9% and 57.7% of the high.
const CRASH_REGIMES = {
  btc: { dropPct: 72.1, fallMonths: 13, recoveryMonths: 15, recoveredPct: 100 },
  eth: { dropPct: 72.2, fallMonths: 13, recoveryMonths: 36, recoveredPct: 67.9 },
  sol: { dropPct: 94.4, fallMonths: 13, recoveryMonths: 36, recoveredPct: 57.7 },
  sp500: { dropPct: 20.3, fallMonths: 10, recoveryMonths: 14, recoveredPct: 100 }
};

/** How much bigger this shock is than 2022, in log terms: scaling this way never goes past -100%. */
const shockScale = (marketDropPct) => Math.log(1 - marketDropPct / 100) / Math.log(1 - CRASH_REGIMES.sp500.dropPct / 100);

/** An asset's drop when the S&P 500 falls `marketDropPct`. */
function scaledDropPct(id, marketDropPct) {
  return (1 - Math.pow(1 - CRASH_REGIMES[id].dropPct / 100, shockScale(marketDropPct))) * 100;
}

/**
 * Illustrative price paths for the custom shock, starting at 100. Every asset grows at the same
 * assumed rate; only the crash differs. From the end of `crashYear` the price falls to its scaled
 * drop, recovers as far as it did after 2022 (scaled the same way), then grows again.
 *
 * @param {Array<{id:string}>} assets
 * @param {{years:number, crashYear:number, marketDropPct:number, growthPct:number}} shock Whole years
 * @returns {Array<object>} Datasets for compareAssets, on placeholder months from 0001-01
 */
function shockDatasets(assets, { years, crashYear, marketDropPct, growthPct }) {
  const growth = (months) => Math.pow(1 + growthPct / 100, months / 12);
  const high = crashYear * 12;
  return assets.map((asset) => {
    const { fallMonths, recoveryMonths, recoveredPct } = CRASH_REGIMES[asset.id];
    const left = 1 - scaledDropPct(asset.id, marketDropPct) / 100;
    const back = Math.pow(recoveredPct / 100, shockScale(marketDropPct));
    const top = 100 * growth(high);
    const priceAt = (t) => {
      if (t <= high) return 100 * growth(t);
      const since = t - high;
      if (since <= fallMonths) return top * Math.pow(left, since / fallMonths);
      if (since <= fallMonths + recoveryMonths) return top * left * Math.pow(back / left, (since - fallMonths) / recoveryMonths);
      return top * back * growth(since - fallMonths - recoveryMonths);
    };
    const prices = Array.from({ length: years * 12 }, (_, t) => [addMonths(SHOCK_START, t), priceAt(t)]);
    return { ...asset, prices };
  });
}

// Placeholder calendar for the custom shock: "0001-01" is the first month of year 1.
const SHOCK_START = "0001-01";

/** compareAssets for a custom shock. Weekly means 52 buys a year, spread over the 12 months. */
function compareShock(assets, plan, shock) {
  const buysIn = plan.cadence === "weekly" ? (_, i) => Math.floor(((i + 1) * 52) / 12) - Math.floor((i * 52) / 12) : () => 1;
  return compareAssets(shockDatasets(assets, shock), {
    ...plan, buysIn, from: SHOCK_START, to: addMonths(SHOCK_START, shock.years * 12 - 1)
  });
}

module.exports = { WINDOWS, CRASH_REGIMES, scaledDropPct, compareShock, MIN_ASSETS, SWEEP_MIN_MONTHS, SWEEP_BANDS, addMonths, monthIndex, checkMonthlySeries, mondaysIn, alignWindow, sharedMonths, compareAssets, sweepStarts };

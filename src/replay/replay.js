// Historical replay: buy a fixed amount at every observation in a dataset window.
// Pure logic, independent of any dataset (see data/replay/README.md for the format).
// No Node or Telegram APIs: scripts/build-demo.js bundles it for the browser.

const { compareAssets } = require("../compare/compare");

const DAY_MS = 86400000;
const MIN_MONTHS = 2; // a one-month plan ends at the price it bought at

function dayNumber(iso) {
  if (typeof iso !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(iso)) return NaN;
  const t = Date.UTC(Number(iso.slice(0, 4)), Number(iso.slice(5, 7)) - 1, Number(iso.slice(8, 10)));
  return new Date(t).toISOString().slice(0, 10) === iso ? t / DAY_MS : NaN;
}

/**
 * Check a weekly price series: dates in order, exactly 7 days apart, positive prices.
 * @returns {{ok:true}|{ok:false, error:string}}
 */
function checkWeeklySeries(prices) {
  if (!Array.isArray(prices) || prices.length === 0) return { ok: false, error: "The dataset has no prices." };
  for (let i = 0; i < prices.length; i++) {
    const row = prices[i];
    const [date, price] = Array.isArray(row) ? row : [];
    if (!Number.isFinite(dayNumber(date))) return { ok: false, error: `Row ${i + 1} has no valid date.` };
    if (typeof price !== "number" || !Number.isFinite(price) || price <= 0) return { ok: false, error: `No usable price for ${date}.` };
    if (i > 0) {
      const gap = dayNumber(date) - dayNumber(prices[i - 1][0]);
      if (gap !== 7) {
        return { ok: false, error: gap > 7
          ? `Missing week after ${prices[i - 1][0]}: the next price is ${date}. Gaps are not filled in.`
          : `${date} is not 7 days after ${prices[i - 1][0]}.` };
      }
    }
  }
  return { ok: true };
}

/**
 * Replay a weekly purchase of `amount` at every observation from `from` to `to`, inclusive.
 * Each buy gets amount / price units at that date's price; no fees, spreads or taxes.
 * The ending value uses the price on `to`, the date of the last buy.
 *
 * @param {{prices:Array<[string, number]>}} dataset
 * @param {{amount:number, from:string, to:string}} plan
 * @returns {{ok:false, error:string}|{ok:true, from:string, to:string, buys:number,
 *   contributed:number, units:number, endPrice:number, endingValue:number, gain:number,
 *   gainPct:number, averageCost:number, priceDrawdown:{pct:number, peakDate:string, troughDate:string},
 *   weeks:Array<{date:string, price:number, contributed:number, units:number, value:number}>}}
 */
function replayWeekly(dataset, plan) {
  const prices = dataset && dataset.prices;
  const checked = checkWeeklySeries(prices);
  if (!checked.ok) return checked;
  const { amount, from, to } = plan || {};
  if (typeof amount !== "number" || !Number.isFinite(amount) || amount <= 0) return { ok: false, error: "The weekly amount must be a positive number." };
  if (!Number.isFinite(dayNumber(from)) || !Number.isFinite(dayNumber(to)) || from > to) return { ok: false, error: "The window needs a start and an end date, in order." };

  const start = prices.findIndex((p) => p[0] === from);
  const end = prices.findIndex((p) => p[0] === to);
  if (start < 0) return { ok: false, error: `The dataset has no price for the start date ${from}.` };
  if (end < 0) return { ok: false, error: `The dataset has no price for the end date ${to}.` };

  const weeks = [];
  let units = 0;
  let contributed = 0;
  let peak = { price: -Infinity, date: null };
  let drawdown = { pct: 0, peakDate: null, troughDate: null };
  for (let i = start; i <= end; i++) {
    const [date, price] = prices[i];
    units += amount / price;
    contributed += amount;
    weeks.push({ date, price, contributed, units, value: units * price });
    if (price > peak.price) peak = { price, date };
    const dd = (price / peak.price - 1) * 100;
    if (dd < drawdown.pct) drawdown = { pct: dd, peakDate: peak.date, troughDate: date };
  }

  const last = weeks[weeks.length - 1];
  return {
    ok: true,
    from,
    to,
    buys: weeks.length,
    contributed,
    units,
    endPrice: last.price,
    endingValue: last.value,
    gain: last.value - contributed,
    gainPct: ((last.value - contributed) / contributed) * 100,
    averageCost: contributed / units,
    priceDrawdown: drawdown,
    weeks
  };
}

/**
 * Replay one buy a month from `from` to the dataset's last month, with Compare's own calculation.
 * compareAssets takes two or more assets, so the same dataset goes in twice and one copy is read.
 *
 * @param {{prices:Array<[string, number]>}} dataset From data/replay/monthly/
 * @param {{amount:number, from:string}} plan `from` is a month the dataset has a price for
 * @returns {object} The same shape as replayWeekly, with months ("2020-03") as dates
 */
function replayMonthly(dataset, plan) {
  const prices = dataset && Array.isArray(dataset.prices) ? dataset.prices : [];
  const { amount, from } = plan || {};
  // compareAssets would move an earlier start to the first price instead of refusing it.
  const start = prices.findIndex((p) => p[0] === from);
  if (start < 0) return { ok: false, error: `The dataset has no price for the start month ${from}.` };
  if (prices.length - start < MIN_MONTHS) return { ok: false, error: `The window needs at least ${MIN_MONTHS} months.` };
  const r = compareAssets([dataset, dataset], { amount, cadence: "monthly", from, to: prices[prices.length - 1][0], minMonths: MIN_MONTHS });
  if (!r.ok) return { ok: false, error: r.error };

  const a = r.assets[0];
  return {
    ok: true,
    from: r.from,
    to: r.to,
    buys: r.buys,
    contributed: a.contributed,
    units: a.units,
    endPrice: a.points[a.points.length - 1].price,
    endingValue: a.finalValue,
    gain: a.finalValue - a.contributed,
    gainPct: a.roiPct,
    averageCost: a.averageCost,
    priceDrawdown: { pct: a.maxDrawdown.pct, peakDate: a.maxDrawdown.from, troughDate: a.maxDrawdown.to },
    weeks: a.points.map((p) => ({ date: p.month, price: p.price, contributed: p.contributed, value: p.value }))
  };
}

module.exports = { MIN_MONTHS, checkWeeklySeries, replayWeekly, replayMonthly };

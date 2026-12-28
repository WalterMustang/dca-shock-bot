function weeklyRateFromAnnual(annualPct) {
  const a = annualPct / 100;
  if (a <= -1) return -1;
  return Math.pow(1 + a, 1 / 52) - 1;
}

function weeklyFeeFactorFromAnnual(feePct) {
  const f = feePct / 100;
  if (f <= 0) return 1;
  if (f >= 1) return 0;
  return Math.pow(1 - f, 1 / 52);
}

function ownOr(src, key, fallback) {
  return Object.prototype.hasOwnProperty.call(src, key) ? src[key] : fallback;
}

function allowedCurrency(code, currencies) {
  if (typeof code !== "string") return false;
  const key = code.toLowerCase();
  if (currencies && typeof currencies === "object") {
    return Object.prototype.hasOwnProperty.call(currencies, key);
  }
  return key === "usd" || key === "eur" || key === "chf";
}

/**
 * Copy only known simulation fields. User-controlled objects must not be able
 * to smuggle extra keys (including "__proto__") into state or the result.
 */
function clampParams(p, deps) {
  const { DEFAULTS, LIMITS, toNum, clamp } = deps;
  const src = p && typeof p === "object" ? p : {};
  const out = { ...DEFAULTS };

  out.weeklyAmount = clamp(toNum(ownOr(src, "weeklyAmount", DEFAULTS.weeklyAmount), DEFAULTS.weeklyAmount), LIMITS.weeklyAmount.min, LIMITS.weeklyAmount.max);
  out.years = clamp(toNum(ownOr(src, "years", DEFAULTS.years), DEFAULTS.years), LIMITS.years.min, LIMITS.years.max);
  out.annualReturnPct = clamp(toNum(ownOr(src, "annualReturnPct", DEFAULTS.annualReturnPct), DEFAULTS.annualReturnPct), LIMITS.annualReturnPct.min, LIMITS.annualReturnPct.max);
  out.annualFeePct = clamp(toNum(ownOr(src, "annualFeePct", DEFAULTS.annualFeePct), DEFAULTS.annualFeePct), LIMITS.annualFeePct.min, LIMITS.annualFeePct.max);
  const rawInflation = ownOr(src, "inflationPct", DEFAULTS.inflationPct);
  const inflationInput = rawInflation == null ? DEFAULTS.inflationPct : rawInflation;
  out.inflationPct = clamp(toNum(inflationInput, DEFAULTS.inflationPct), LIMITS.inflationPct.min, LIMITS.inflationPct.max);

  const rawFrequency = ownOr(src, "frequency", DEFAULTS.frequency);
  const frequency = typeof rawFrequency === "string" ? rawFrequency.toLowerCase() : "";
  out.frequency = frequency === "weekly" || frequency === "monthly" ? frequency : DEFAULTS.frequency;

  const rawCurrency = ownOr(src, "currency", DEFAULTS.currency);
  out.currency = allowedCurrency(rawCurrency, deps.CURRENCIES)
    ? String(rawCurrency).toLowerCase()
    : DEFAULTS.currency;

  const shockPct = ownOr(src, "shockPct", null);
  const shockYear = ownOr(src, "shockYear", null);
  const shockOn = shockPct !== null && shockYear !== null;
  if (!shockOn) {
    out.shockPct = null;
    out.shockYear = null;
  } else {
    out.shockPct = clamp(toNum(shockPct, -30), LIMITS.shockPct.min, LIMITS.shockPct.max);
    out.shockYear = clamp(toNum(shockYear, 3), 0, out.years);
  }

  return out;
}

/**
 * @param {object} params Simulation input, copied through clampParams
 * @param {object} deps clampParams and the rate helpers. An optional
 *   contributionAt(period, clampedParams) gives the amount added in that 1-based period (the
 *   Simulator's contribution schedule); without it every period adds params.weeklyAmount.
 */
function simulateDCA(params, deps) {
  const { clampParams: clampParamsFn, weeklyRateFromAnnual: weeklyRateFn, weeklyFeeFactorFromAnnual: weeklyFeeFn, contributionAt } = deps;
  const p = clampParamsFn(params);

  const isMonthly = p.frequency === "monthly";
  const periodsPerYear = isMonthly ? 12 : 52;
  const totalPeriods = Math.max(0, Math.floor(p.years * periodsPerYear));

  const rPeriod = isMonthly
    ? Math.pow(1 + p.annualReturnPct / 100, 1 / 12) - 1
    : weeklyRateFn(p.annualReturnPct);
  const feeFactor = isMonthly
    ? Math.pow(1 - p.annualFeePct / 100, 1 / 12)
    : weeklyFeeFn(p.annualFeePct);

  let portfolio = 0;
  let contributed = 0;

  let peak = 0;
  let maxDrawdown = 0;

  const series = [];
  const contributedSeries = [];
  const milestones = {};

  let shockPeriod = null;
  if (p.shockPct !== null && p.shockYear !== null) {
    shockPeriod = Math.min(totalPeriods, Math.max(1, Math.floor(p.shockYear * periodsPerYear)));
  }

  let preShockPeak = null;
  let recoveryPeriods = null;

  for (let period = 1; period <= totalPeriods; period++) {
    const amount = contributionAt ? contributionAt(period, p) : p.weeklyAmount;
    portfolio += amount;
    contributed += amount;

    portfolio *= 1 + rPeriod;
    if (feeFactor < 1) portfolio *= feeFactor;

    if (shockPeriod !== null && period === shockPeriod) {
      peak = Math.max(peak, portfolio);
      preShockPeak = peak;
      portfolio *= 1 + p.shockPct / 100;
    }

    if (portfolio > peak) peak = portfolio;

    if (peak > 0) {
      const dd = (portfolio - peak) / peak;
      if (dd < maxDrawdown) maxDrawdown = dd;
    }

    if (preShockPeak !== null && recoveryPeriods === null && portfolio >= preShockPeak) {
      recoveryPeriods = period - shockPeriod;
    }

    series.push(portfolio);
    contributedSeries.push(contributed);

    const year = Math.floor(period / periodsPerYear);
    if (period === year * periodsPerYear && year > 0) {
      milestones[year] = portfolio;
    }
  }

  if (p.years > 0) {
    milestones[p.years] = portfolio;
  }

  const inflationPct = Number.isFinite(p.inflationPct) ? p.inflationPct : 3;
  const inflationFactor = Math.pow(1 + inflationPct / 100, p.years);
  const inflationAdjusted = portfolio / inflationFactor;

  const recoveryWeeks = recoveryPeriods !== null
    ? (isMonthly ? recoveryPeriods * 4 : recoveryPeriods)
    : null;

  return {
    params: p,
    // The 1-based period the crash was applied in (series[shockPeriod - 1] is just after
    // it), or null. Reported for charts; the calculation above is unchanged.
    shockPeriod,
    contributed,
    finalValue: portfolio,
    gains: portfolio - contributed,
    maxDrawdownPct: maxDrawdown * 100,
    recoveryWeeks,
    series,
    // Money put in by the end of each period, summed as `contributed` is.
    contributedSeries,
    milestones,
    inflationAdjusted
  };
}

/**
 * DCA Coach plan: run the existing monthly simulator for a savings target.
 *
 * Scenarios (all illustrative, never predictions): baseline, lower return, and
 * baseline with a one-time crash. A crash that falls after the deadline is
 * reported as "outside", never moved onto the timeline. When the baseline
 * falls short, two options are computed with the baseline assumptions: a larger
 * monthly contribution for the same deadline, or a longer timeline at the same
 * contribution. Both options say so when they exceed the supported limits.
 *
 * @param {{target:number, monthly:number, months:number}} input Validated input (months = deadline)
 * @param {{simulateDCA:Function, COACH:object, LIMITS:object}} deps
 */
function planCoach(input, deps) {
  const { simulateDCA: simulate, COACH, LIMITS } = deps;
  const { target, monthly, months } = input;
  const maxMonths = LIMITS.years.max * 12;
  const maxMonthly = LIMITS.weeklyAmount.max;

  const run = (amount, totalMonths, returnPct, shock) => simulate({
    weeklyAmount: amount,
    years: totalMonths / 12,
    annualReturnPct: returnPct,
    annualFeePct: 0,
    frequency: "monthly",
    shockPct: shock ? shock.pct : null,
    shockYear: shock ? shock.year : null
  });
  // Compare the unrounded balance: a projection below the target is a miss,
  // even when it rounds up to the target when displayed.
  const meets = (value) => value >= target;
  const outcome = (sim) => ({
    finalValue: sim.finalValue,
    contributed: sim.contributed,
    reached: meets(sim.finalValue),
    shortfall: Math.max(0, target - sim.finalValue)
  });

  const baseline = outcome(run(monthly, months, COACH.baselineReturnPct));
  const lowerReturn = outcome(run(monthly, months, COACH.lowerReturnPct));

  const crashMonth = Math.floor(COACH.crashYear * 12);
  const crash = crashMonth <= months
    ? { status: "ok", ...outcome(run(monthly, months, COACH.baselineReturnPct, { pct: COACH.crashPct, year: COACH.crashYear })) }
    : { status: "outside" };

  let options = null;
  if (!baseline.reached) {
    // No starting balance, so the final value scales linearly with the contribution.
    // Search in whole cents for the smallest amount that reaches the target; the
    // estimate is only a starting point, since the simulator's arithmetic may not
    // be exactly linear.
    const reachesWithCents = (cents) => meets(run(cents / 100, months, COACH.baselineReturnPct).finalValue);
    const maxCents = Math.round(maxMonthly * 100);
    const unitValue = run(1, months, COACH.baselineReturnPct).finalValue;
    let cents = Math.min(maxCents + 1, Math.max(1, Math.ceil((target / unitValue) * 100)));
    while (cents <= maxCents && !reachesWithCents(cents)) cents++;
    while (cents > 1 && cents <= maxCents && reachesWithCents(cents - 1)) cents--;
    const morePerMonth = cents > maxCents
      ? { status: "unreachable", reason: "limit" }
      : {
        status: "ok",
        monthly: cents / 100,
        extra: (cents - Math.round(monthly * 100)) / 100,
        finalValue: run(cents / 100, months, COACH.baselineReturnPct).finalValue
      };

    let longer;
    if (monthly <= 0) {
      longer = { status: "unreachable", reason: "zero" };
    } else if (!meets(run(monthly, maxMonths, COACH.baselineReturnPct).finalValue)) {
      longer = { status: "unreachable", reason: "limit" };
    } else {
      // Value only grows with time for a positive contribution and return.
      let lo = months + 1;
      let hi = maxMonths;
      while (lo < hi) {
        const mid = Math.floor((lo + hi) / 2);
        if (meets(run(monthly, mid, COACH.baselineReturnPct).finalValue)) hi = mid;
        else lo = mid + 1;
      }
      const sim = run(monthly, lo, COACH.baselineReturnPct);
      longer = { status: "ok", months: lo, extraMonths: lo - months, finalValue: sim.finalValue, contributed: sim.contributed };
    }
    options = { morePerMonth, longer };
  }

  return {
    input: { target, monthly, months },
    assumptions: {
      baselineReturnPct: COACH.baselineReturnPct,
      lowerReturnPct: COACH.lowerReturnPct,
      crashPct: COACH.crashPct,
      crashYear: COACH.crashYear
    },
    baseline,
    lowerReturn,
    crash,
    options
  };
}

module.exports = {
  weeklyRateFromAnnual,
  weeklyFeeFactorFromAnnual,
  clampParams,
  simulateDCA,
  planCoach
};

function parseDcaCommand(text, deps) {
  const { DEFAULTS, toNum, clampParams } = deps;
  const parts = String(text || "").trim().split(/\s+/);

  let weeklyAmount = DEFAULTS.weeklyAmount;
  let years = DEFAULTS.years;
  let annualReturnPct = DEFAULTS.annualReturnPct;
  let annualFeePct = DEFAULTS.annualFeePct;
  let frequency = DEFAULTS.frequency;

  let shockPct = null;
  let shockYear = null;

  if (parts.length >= 2) weeklyAmount = toNum(parts[1], DEFAULTS.weeklyAmount);
  if (parts.length >= 3) years = toNum(parts[2], DEFAULTS.years);
  if (parts.length >= 4) annualReturnPct = toNum(parts[3], DEFAULTS.annualReturnPct);

  for (let i = 4; i < parts.length; i++) {
    const p = parts[i] && parts[i].toLowerCase();

    if (p === "monthly" || p === "weekly") {
      frequency = p;
      continue;
    }

    if (p === "fee" && i + 1 < parts.length) {
      annualFeePct = toNum(parts[i + 1], 0);
      i += 1;
      continue;
    }

    if (p === "shock" && i + 3 < parts.length) {
      const sPct = toNum(parts[i + 1], null);
      const at = parts[i + 2] && parts[i + 2].toLowerCase();
      const sYear = toNum(parts[i + 3], null);
      if (sPct !== null && at === "at" && sYear !== null) {
        shockPct = sPct;
        shockYear = sYear;
        i += 3;
        continue;
      }
    }
  }

  return clampParams({ weeklyAmount, years, annualReturnPct, annualFeePct, frequency, shockPct, shockYear });
}

function buildDcaCommand(params) {
  const p = params || {};
  const frequencyPart = p.frequency === "monthly" ? " monthly" : p.frequency === "weekly" ? " weekly" : "";
  const feePart = p.annualFeePct > 0 ? ` fee ${p.annualFeePct}` : "";
  const shockPart = p.shockPct !== null && p.shockYear !== null ? ` shock ${p.shockPct} at ${p.shockYear}` : "";
  return `/dca ${p.weeklyAmount} ${p.years} ${p.annualReturnPct}${frequencyPart}${feePart}${shockPart}`;
}

function parseCompareCommand(text, deps) {
  const { DEFAULTS, toNum, clampParams } = deps;
  const raw = String(text || "").trim();
  const parts = raw.split(/\s+/);

  // "vs" in any case (vs, VS, Vs) separates two scenarios.
  const vsIndex = parts.findIndex((p) => p.toLowerCase() === "vs");

  if (parts.length >= 3 && vsIndex === -1) {
    return {
      kind: "etf",
      etf1: String(parts[1] || "voo").toLowerCase(),
      etf2: String(parts[2] || "qqq").toLowerCase()
    };
  }

  if (vsIndex <= 1 || vsIndex >= parts.length - 1) {
    return { kind: "invalid" };
  }

  const leftArgs = parts.slice(1, vsIndex);
  const rightArgs = parts.slice(vsIndex + 1);

  if (leftArgs.length < 3 || rightArgs.length < 3) {
    return { kind: "invalid" };
  }

  const left = clampParams({
    weeklyAmount: toNum(leftArgs[0], DEFAULTS.weeklyAmount),
    years: toNum(leftArgs[1], DEFAULTS.years),
    annualReturnPct: toNum(leftArgs[2], DEFAULTS.annualReturnPct)
  });
  const right = clampParams({
    weeklyAmount: toNum(rightArgs[0], DEFAULTS.weeklyAmount),
    years: toNum(rightArgs[1], DEFAULTS.years),
    annualReturnPct: toNum(rightArgs[2], DEFAULTS.annualReturnPct)
  });

  return { kind: "scenario", left, right };
}

function hasOwnKey(obj, key) {
  return obj != null && typeof key === "string" && Object.prototype.hasOwnProperty.call(obj, key);
}

/**
 * Validate and normalize mix allocations:
 * - drops entries with unknown ETFs (own keys only, no prototype lookups) or non-positive/non-finite pct
 * - merges duplicate ETFs
 * - rescales to exactly 100% using largest-remainder rounding
 * The number of distinct ETFs is bounded by ETF_PRESETS, which keeps callback_data short.
 */
function normalizeMixAllocations(allocations, deps) {
  const { ETF_PRESETS } = deps;
  if (!Array.isArray(allocations)) return [];

  const merged = new Map();
  for (const a of allocations) {
    const name = a && String(a.name || "").toLowerCase();
    const pct = Number(a && a.pct);
    if (!hasOwnKey(ETF_PRESETS, name)) continue;
    if (!Number.isFinite(pct) || pct <= 0) continue;
    merged.set(name, (merged.get(name) || 0) + pct);
  }

  const total = [...merged.values()].reduce((sum, pct) => sum + pct, 0);
  if (merged.size === 0 || !Number.isFinite(total) || total <= 0) return [];

  const scaled = [...merged.entries()].map(([name, pct]) => {
    const exact = (pct / total) * 100;
    return { name, floor: Math.floor(exact), rem: exact - Math.floor(exact) };
  });
  let remaining = 100 - scaled.reduce((sum, s) => sum + s.floor, 0);
  const byRemainder = [...scaled].sort((a, b) => b.rem - a.rem);
  for (let i = 0; remaining > 0 && i < byRemainder.length; i++, remaining--) {
    byRemainder[i].floor += 1;
  }

  return scaled
    .filter((s) => s.floor > 0)
    .map((s) => ({ pct: s.floor, etf: ETF_PRESETS[s.name], name: s.name }));
}

function parseMixShortAllocations(mixShort, deps) {
  const parts = String(mixShort || "").split("-");
  const allocations = [];

  for (const part of parts) {
    const match = part.match(/^(\d+)(\w+)$/);
    if (!match) continue;
    allocations.push({ pct: Number(match[1]), name: match[2] });
  }

  return normalizeMixAllocations(allocations, deps);
}

function buildMixSimulationState(allocations, baseState, deps) {
  const { simulateDCA } = deps;
  if (!Array.isArray(allocations) || allocations.length === 0) return null;

  let blendedReturn = 0;
  let blendedFee = 0;
  let blendedShock = 0;

  allocations.forEach((a) => {
    const weight = a.pct / 100;
    blendedReturn += a.etf.annualReturnPct * weight;
    blendedFee += a.etf.annualFeePct * weight;
    blendedShock += a.etf.typicalShock * weight;
  });

  blendedReturn = Math.round(blendedReturn * 10) / 10;
  blendedFee = Math.round(blendedFee * 100) / 100;
  blendedShock = Math.round(blendedShock);

  const mixName = allocations.map((a) => `${a.pct}% ${a.etf.name}`).join(" + ");
  const mixShort = allocations.map((a) => `${a.pct}${a.name}`).join("-");

  const sim = simulateDCA({
    ...(baseState || {}),
    annualReturnPct: blendedReturn,
    annualFeePct: blendedFee,
    shockPct: blendedShock,
    shockYear: Math.min((baseState && baseState.years) || 10, 3)
  });

  const roi = sim.contributed > 0 ? ((sim.gains / sim.contributed) * 100).toFixed(1) : "0";

  return {
    blendedReturn,
    blendedFee,
    blendedShock,
    mixName,
    mixShort,
    sim,
    roi
  };
}

/**
 * Strict amount parser for DCA Coach answers: plain digits, optional decimals
 * and optional "1,234" grouping. Anything else (currency marks, words,
 * exponents, hex, negatives, "Infinity") is rejected.
 * @returns {number|null}
 */
function parseCoachAmount(text) {
  const cleaned = String(text == null ? "" : text).trim();
  if (!/^(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d+)?$/.test(cleaned)) return null;
  const n = Number(cleaned.replace(/,/g, ""));
  return Number.isFinite(n) ? n : null;
}

/**
 * True when the text carries a currency symbol or code ("$50", "CHF50000",
 * "300 eur"). Coach amounts are always in the user's selected display
 * currency, so these are refused instead of being relabelled.
 */
function hasCurrencyMarker(text, currencies) {
  const s = String(text == null ? "" : text);
  const symbols = ["$", "€", "£", "¥"];
  const codes = ["usd", "eur", "chf", "gbp", "jpy"];
  if (currencies && typeof currencies === "object") {
    for (const [key, c] of Object.entries(currencies)) {
      codes.push(key.toLowerCase());
      if (c && typeof c.symbol === "string" && c.symbol.trim()) symbols.push(c.symbol.trim());
    }
  }
  if (symbols.some((sym) => s.includes(sym))) return true;
  return codes.some((code) => new RegExp(`(?<![a-z])${code}(?![a-z])`, "i").test(s));
}

/**
 * Validate one DCA Coach answer. Out-of-range input is rejected, not clamped,
 * so a savings target is never silently changed.
 * @param {"target"|"monthly"|"deadline"} field
 * @param {string} text
 * @param {{COACH_LIMITS: object, CURRENCIES?: object}} deps Deadline limits are in years
 * @returns {{ok:true, value:number}|{ok:false, reason:"format"|"range"|"currency"}}
 *   value: target (cents), monthly (cents), deadline (whole months)
 */
function parseCoachField(field, text, deps) {
  const { COACH_LIMITS, CURRENCIES } = deps;
  if (!hasOwnKey(COACH_LIMITS, field)) return { ok: false, reason: "format" };
  if (hasCurrencyMarker(text, CURRENCIES)) return { ok: false, reason: "currency" };
  const raw = field === "deadline"
    ? String(text == null ? "" : text).trim().replace(/\s*(?:years?|yrs?|y)$/i, "")
    : text;
  const n = parseCoachAmount(raw);
  if (n === null) return { ok: false, reason: "format" };
  const { min, max } = COACH_LIMITS[field];
  if (n < min || n > max) return { ok: false, reason: "range" };
  if (field === "target") return { ok: true, value: Math.round(n * 100) / 100 };
  if (field === "monthly") return { ok: true, value: Math.round(n * 100) / 100 };
  return { ok: true, value: Math.round(n * 12) };
}

module.exports = {
  hasOwnKey,
  parseCoachAmount,
  parseCoachField,
  normalizeMixAllocations,
  parseDcaCommand,
  buildDcaCommand,
  parseCompareCommand,
  parseMixShortAllocations,
  buildMixSimulationState
};

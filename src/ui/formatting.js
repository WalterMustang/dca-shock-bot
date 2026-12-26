function formatMoney(x, currencyCode, deps) {
  const { CURRENCIES } = deps;
  // A BigInt is already exact whole units; Number() would round a very large one.
  const n = typeof x === "bigint" ? x : Number(x);
  if (typeof n !== "bigint" && !Number.isFinite(n)) return "0";
  // deps.locale pins the digit grouping (the browser demo uses "en-US"); the bot uses the default.
  const formatted = n.toLocaleString(deps.locale, { maximumFractionDigits: 0 });
  const known = typeof currencyCode === "string" && Object.prototype.hasOwnProperty.call(CURRENCIES, currencyCode);
  const currency = known ? CURRENCIES[currencyCode] : CURRENCIES.usd;
  return `${currency.symbol}${formatted}`;
}

function formatMixMessage(mixState, displayState, deps) {
  const { formatMoney } = deps;
  const escHtml = deps.escHtml || ((value) => String(value));
  const curr = (displayState && displayState.currency) || "usd";
  const years = (displayState && displayState.years) || 10;
  // 0 is a valid contribution, so only a missing amount falls back to the default.
  const weeklyAmount = Number.isFinite(displayState && displayState.weeklyAmount) ? displayState.weeklyAmount : 100;
  const interval = displayState && displayState.frequency === "monthly" ? "mo" : "wk";

  return (
    `🎨 <b>Portfolio Mix</b>\n\n` +
    `<b>${escHtml(mixState.mixName)}</b>\n\n` +
    escHtml(`📊 Blended return: ${mixState.blendedReturn}%\n`) +
    escHtml(`💰 Blended fee: ${mixState.blendedFee}%\n`) +
    escHtml(`📉 Blended crash: ${mixState.blendedShock}%\n\n`) +
    `<b>${escHtml(`Simulation (${years} years, ${formatMoney(weeklyAmount, curr)}/${interval}):`)}</b>\n` +
    escHtml(`💵 Contributed: ${formatMoney(mixState.sim.contributed, curr)}\n`) +
    escHtml(`📈 Final: ${formatMoney(mixState.sim.finalValue, curr)}\n`) +
    escHtml(`✅ Gains: ${formatMoney(mixState.sim.gains, curr)} (${mixState.roi}% ROI)\n`) +
    escHtml(`📉 Max drawdown: ${mixState.sim.maxDrawdownPct.toFixed(1)}%`)
  );
}

function buildMixControlsKeyboard(mixShort, options, deps) {
  const { Markup } = deps;
  const opts = options || {};
  const amountButtonsWithDollar = opts.amountButtonsWithDollar !== false;
  // The amount is per contribution, so monthly mode labels it per month.
  const interval = opts.frequency === "monthly" ? "mo" : "wk";
  const minusLabel = `${amountButtonsWithDollar ? "$" : ""}-50/${interval}`;
  const plusLabel = `${amountButtonsWithDollar ? "$" : ""}+50/${interval}`;

  return Markup.inlineKeyboard([
    [
      Markup.button.callback(minusLabel, `mix:amt:-50:${mixShort}`),
      Markup.button.callback(plusLabel, `mix:amt:+50:${mixShort}`)
    ],
    [
      Markup.button.callback("Yrs -1", `mix:yrs:-1:${mixShort}`),
      Markup.button.callback("Yrs +1", `mix:yrs:+1:${mixShort}`)
    ],
    [Markup.button.callback("▶️ Full simulation", `mix:run:${mixShort}`)],
    [
      Markup.button.callback("60/40 VOO/BND", "mix:60voo-40bnd"),
      Markup.button.callback("80/20 VOO/BND", "mix:80voo-20bnd")
    ],
    [
      Markup.button.callback("70/30 VTI/VXUS", "mix:70vti-30vxus"),
      Markup.button.callback("50/50 VOO/QQQ", "mix:50voo-50qqq")
    ],
    [Markup.button.callback("🏠 Menu", "home")]
  ]);
}

function keyboardFor(p, options, deps) {
  const { Markup } = deps;
  const opts = options || {};
  const shockOn = p.shockPct !== null && p.shockYear !== null;
  const { cta, hasSaved } = opts;
  const shareAction = typeof opts.shareAction === "string" && opts.shareAction
    ? opts.shareAction
    : "share";
  const currency = deps.CURRENCIES[p.currency] || deps.CURRENCIES.usd;
  const currencyPrefix = opts.amountButtonsWithDollar === false ? "" : currency.symbol;
  const interval = p.frequency === "monthly" ? "mo" : "wk";

  const journeyRows = [];
  if (cta && cta.label && cta.action) {
    journeyRows.push([Markup.button.callback(cta.label, cta.action)]);
  }
  journeyRows.push([
    Markup.button.callback("💾 Save (session)", "save"),
    ...(hasSaved ? [Markup.button.callback("▶️ Run Saved (temp)", "runsaved")] : [])
  ]);

  return Markup.inlineKeyboard([
    [
      Markup.button.callback(`${currencyPrefix}-50/${interval}`, "amt:-50"),
      Markup.button.callback(`${currencyPrefix}+50/${interval}`, "amt:+50")
    ],
    [
      Markup.button.callback("Yrs -1", "years:-1"),
      Markup.button.callback("Yrs +1", "years:+1")
    ],
    [
      Markup.button.callback("-2%", "ret:-2"),
      Markup.button.callback("+2%", "ret:+2")
    ],
    [
      Markup.button.callback(shockOn ? `${p.shockPct}%` : "Shock", "shock:toggle"),
      Markup.button.callback(shockOn ? "Worse" : "--", shockOn ? "shockpct:-10" : "noop")
    ],
    [
      Markup.button.callback("VOO", "etf:voo"),
      Markup.button.callback("QQQ", "etf:qqq")
    ],
    [
      Markup.button.callback("VTI", "etf:vti"),
      Markup.button.callback("BTC", "etf:btc")
    ],
    [
      Markup.button.callback("Base", "preset:base"),
      Markup.button.callback("Bull", "preset:bull")
    ],
    [
      Markup.button.callback("Pain", "preset:pain"),
      Markup.button.callback("Share", shareAction)
    ],
    ...journeyRows,
    [
      Markup.button.callback("📚 ETFs", "showetf"),
      Markup.button.callback("❓ Help", "showhelp")
    ],
    [Markup.button.callback("✕ Close", "close")]
  ]);
}

function buildCaption(sim, deps) {
  const { escHtml, formatMoney } = deps;
  const p = sim.params;
  const curr = p.currency || "usd";

  const header = `<b>📈 DCA Shock Bot</b>`;
  const freqLabel = p.frequency === "monthly" ? "Monthly" : "Weekly";
  const line1 = escHtml(`${freqLabel}: ${formatMoney(p.weeklyAmount, curr)} | Years: ${p.years} | Return: ${p.annualReturnPct}%`);

  const meta = [];
  if (p.annualFeePct > 0) meta.push(`Fee: ${p.annualFeePct}%`);
  if (p.shockPct !== null && p.shockYear !== null) meta.push(`Shock: ${p.shockPct}% @ year ${p.shockYear}`);
  if (meta.length === 0) meta.push("Shock: off");
  const line2 = escHtml(meta.join(" | "));

  const roi = sim.contributed > 0 ? ((sim.gains / sim.contributed) * 100).toFixed(1) : "0.0";
  const inflationPct = Number.isFinite(p.inflationPct) ? p.inflationPct : 3;

  const stats = [
    `💰 Contributed: ${formatMoney(sim.contributed, curr)}`,
    `📈 Final: ${formatMoney(sim.finalValue, curr)}`,
    `✅ Gains: ${formatMoney(sim.gains, curr)} (${roi}% ROI)`,
    `📉 Max drawdown: ${sim.maxDrawdownPct.toFixed(1)}%`
  ];

  if (sim.inflationAdjusted) {
    stats.push(`💵 After ${inflationPct}% inflation: ${formatMoney(sim.inflationAdjusted, curr)}`);
  }

  if (p.shockPct !== null && p.shockYear !== null) {
    const rec = sim.recoveryWeeks === null
      ? "not reached"
      : `${p.frequency === "monthly" ? "about " : ""}${sim.recoveryWeeks} weeks`;
    stats.push(`🔄 Recovery: ${rec}`);
  }

  if (sim.milestones && Object.keys(sim.milestones).length > 0) {
    const years = Object.keys(sim.milestones).map(Number).sort((a, b) => a - b);
    const keyYears = [];
    if (years.length <= 3) {
      keyYears.push.apply(keyYears, years);
    } else {
      keyYears.push(years[0]);
      keyYears.push(years[Math.floor(years.length / 2)]);
      keyYears.push(years[years.length - 1]);
    }
    const milestonesStr = keyYears
      .map((y) => `Yr${y}: ${formatMoney(sim.milestones[y], curr)}`)
      .join(" → ");
    stats.push(`📅 ${milestonesStr}`);
  }

  const assumptions = [
    "🧾 Assumptions: constant return, no taxes, fees as shown.",
    "⚠️ Education only — not financial advice."
  ];

  return [header, line1, line2, "", escHtml(stats.join("\n")), "", escHtml(assumptions.join("\n"))].join("\n");
}

function buildScenarioSummary(sim, curr, freqLabel, deps) {
  const { formatMoney } = deps;
  return `TL;DR: ${formatMoney(sim.params.weeklyAmount, curr)}/${freqLabel} for ${sim.params.years}y → ${formatMoney(sim.finalValue, curr)}.`;
}

/** "7 years 4 months", "1 year", "5 months". */
function formatCoachDuration(totalMonths) {
  const m = Math.max(0, Math.round(Number(totalMonths) || 0));
  const years = Math.floor(m / 12);
  const months = m % 12;
  const parts = [];
  if (years > 0) parts.push(`${years} ${years === 1 ? "year" : "years"}`);
  if (months > 0) parts.push(`${months} ${months === 1 ? "month" : "months"}`);
  return parts.length > 0 ? parts.join(" ") : "0 months";
}

/** Like formatMoney, but always with cents: "$12.57". */
function formatMoneyCents(x, currencyCode, deps) {
  const { CURRENCIES } = deps;
  const n = Number(x);
  if (!Number.isFinite(n)) return "0.00";
  const formatted = n.toLocaleString(deps.locale, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const known = typeof currencyCode === "string" && Object.prototype.hasOwnProperty.call(CURRENCIES, currencyCode);
  const currency = known ? CURRENCIES[currencyCode] : CURRENCIES.usd;
  return `${currency.symbol}${formatted}`;
}

function coachCurrencyCode(curr, CURRENCIES) {
  const known = typeof curr === "string" && Object.prototype.hasOwnProperty.call(CURRENCIES, curr);
  return (known ? CURRENCIES[curr] : CURRENCIES.usd).code;
}

/**
 * Shown when a coach answer carries a currency symbol or code. No conversion:
 * the amount is never relabelled, the user is told which currency is selected.
 * @param {string} curr Currency display key
 * @param {{CURRENCIES:object}} deps
 * @param {boolean} [editing] Editing a card, which keeps its own currency whatever /currency says
 */
function buildCoachCurrencyNotice(curr, deps, editing = false) {
  const code = coachCurrencyCode(curr, deps.CURRENCIES);
  const unsupported = `⚠️ Currency symbols and codes aren't supported in DCA Coach v1. `;
  if (editing) return `${unsupported}This plan is in <b>${code}</b>. Send a plain number. Nothing is converted.`;
  return (
    unsupported +
    `Amounts are in <b>${code}</b>, your selected currency. ` +
    `Send plain numbers, or use /currency to change it first. Nothing is converted.`
  );
}

const COACH_STEP_TEXT = {
  target: "What savings <b>target</b> do you want to reach? Send a number, for example <code>50000</code>.",
  monthly: "How much can you put in <b>each month</b>? For example <code>300</code>. Send <code>0</code> if you can't contribute yet.",
  deadline: "In how many <b>years</b> do you need it? For example <code>10</code> or <code>7.5</code>."
};

const COACH_EDIT_LABEL = { target: "goal", monthly: "monthly amount", deadline: "deadline" };

/**
 * Prompt for one DCA Coach step, echoing earlier answers. When `draft.edit` holds a card's plan
 * (#88), it asks for that one value and shows the plan being edited instead.
 * @param {"target"|"monthly"|"deadline"} step
 * @param {{target?:number, monthly?:number, edit?:{input:object, assumptions:object}}} draft Answers so far
 * @param {string} curr Currency display key
 * @param {"format"|"range"|null} error Why the last answer was refused
 * @param {{escHtml:Function, formatMoney:Function, COACH_LIMITS:object}} deps
 */
function buildCoachPrompt(step, draft, curr, error, deps) {
  const { escHtml, formatMoney, COACH_LIMITS, CURRENCIES } = deps;
  const order = ["target", "monthly", "deadline"];
  const lim = COACH_LIMITS[step];
  const range = step === "deadline"
    ? `${lim.min} to ${lim.max} years`
    : `${formatMoney(lim.min, curr)} to ${formatMoney(lim.max, curr)}`;

  const edit = draft && draft.edit;
  // An answer with cents is echoed with cents, not rounded to "$12".
  const answer = (x) => escHtml(Number.isInteger(x) ? formatMoney(x, curr) : formatMoneyCents(x, curr, { CURRENCIES }));
  let msg = `🧭 <b>DCA Coach</b> · ${edit ? `edit ${COACH_EDIT_LABEL[step]}` : `step ${order.indexOf(step) + 1} of 3`}\n\n`;
  if (edit) {
    msg +=
      `Goal: <b>${answer(edit.input.target)}</b> in <b>${escHtml(formatCoachDuration(edit.input.months))}</b>\n` +
      `Saving: <b>${answer(edit.input.monthly)}</b>/month\n` +
      escHtml(`Assumptions: baseline ${edit.assumptions.baselineReturnPct}%/yr, crash at year ${edit.assumptions.crashYear}`) + "\n" +
      `Only the ${COACH_EDIT_LABEL[step]} changes. This plan's card stays as it is.\n\n`;
  }
  if (draft && draft.target !== undefined) msg += `Target: <b>${answer(draft.target)}</b>\n`;
  if (draft && draft.monthly !== undefined) msg += `Monthly: <b>${answer(draft.monthly)}</b>\n`;
  if (draft && (draft.target !== undefined || draft.monthly !== undefined)) msg += "\n";
  if (error === "range") msg += `⚠️ That is outside the supported range (${escHtml(range)}).\n\n`;
  else if (error === "currency") msg += `${buildCoachCurrencyNotice(curr, { CURRENCIES }, Boolean(edit))}\n\n`;
  else if (error === "format") msg += "⚠️ Please send a plain number, like 50000.\n\n";
  msg += COACH_STEP_TEXT[step];
  msg += `\n<i>Supported: ${escHtml(range)}. Amounts are in ${coachCurrencyCode(curr, CURRENCIES)} (${edit ? "this plan's currency" : "your /currency setting"}); nothing is converted.</i>`;
  return msg;
}

/**
 * True when a Coach result shows cents. Whole units hide small differences
 * ("$12.57" vs a "$13" goal), so cents are shown for a fractional target or
 * contribution, or when a scenario lands within COACH_CENTS_GAP of the target.
 * A target with cents ("12.49") keeps them everywhere, so every scenario and
 * both options are measured against the same displayed goal.
 * @param {object} plan Result of planCoach
 */
function coachCentsMode(plan) {
  const COACH_CENTS_GAP = 100;
  const { target, monthly } = plan.input;
  const scenarios = [plan.baseline, plan.lowerReturn, ...(plan.crash.status === "ok" ? [plan.crash] : [])];
  return !Number.isInteger(target) || !Number.isInteger(monthly) ||
    scenarios.some((o) => {
      const gap = Math.abs(o.finalValue - target);
      return gap > 0 && gap < COACH_CENTS_GAP;
    });
}

/**
 * True when a card with changed assumptions shows cents: either plan needs them, or whole units
 * would hide a change. The comparison and the plan below it both use this, so they agree.
 * @param {object} comparison Result of compareCoachAssumptions
 */
function coachComparisonCentsMode({ original, adjusted, affected }) {
  return coachCentsMode(original) || coachCentsMode(adjusted) ||
    affected.some(({ before, after, gapChange }) =>
      Boolean(gapChange) && Math.round(before.finalValue) === Math.round(after.finalValue));
}

/** "$1,946 short", "$600 above goal". */
function coachGapText(o, target, money) {
  if (o.reached) return `${money(Math.max(0, o.finalValue - target))} above goal`;
  return `${o.shortfall < 0.005 ? "less than one cent" : money(o.shortfall)} short`;
}

/**
 * Original vs adjusted projections, for the scenarios that changed assumptions affect (#86).
 * @param {object|null} comparison Result of compareCoachAssumptions
 * @param {string} curr Currency display key
 * @param {{escHtml:Function, formatMoney:Function, CURRENCIES:object}} deps
 * @returns {string} HTML block, or "" when nothing was changed
 */
function buildCoachComparison(comparison, curr, deps) {
  if (!comparison) return "";
  const { escHtml, formatMoney, CURRENCIES } = deps;
  const { original, adjusted, affected } = comparison;
  const { target } = adjusted.input;
  const from = original.assumptions;
  const to = adjusted.assumptions;

  const centsMode = coachComparisonCentsMode(comparison);
  const money = (x) => escHtml(centsMode ? formatMoneyCents(x, curr, { CURRENCIES }) : formatMoney(x, curr));
  // Subtract the balances as displayed, so the numbers on the card add up.
  const shown = (x) => centsMode ? Math.round(x * 100) / 100 : Math.round(x);
  const change = (before, after) => {
    if (before === after) return "none";
    const diff = shown(before) - shown(after);
    if (diff === 0) return `less than one cent ${after > before ? "smaller" : "larger"}`;
    return `${diff < 0 ? "−" : "+"}${money(Math.abs(diff))}`;
  };
  const step = (before, after, unit) => before === after ? unit(before) : `${unit(before)} → ${unit(after)}`;
  const returns = step(from.baselineReturnPct, to.baselineReturnPct, (n) => `${n}%/yr`);
  const crashYears = step(from.crashYear, to.crashYear, (n) => `year ${n}`);
  const names = {
    baseline: `<b>Baseline</b> (${escHtml(returns)})`,
    crash: `<b>Baseline + crash</b> (${escHtml(`${returns}, crash at ${crashYears}`)})`
  };

  let msg = `🔁 <b>Original vs adjusted assumptions</b> (same goal, saving and deadline)\n`;
  for (const { key, before, after, gapChange } of affected) {
    const side = (o) => o.status === "outside" ? "not run" : `${money(o.finalValue)} (${coachGapText(o, target, money)})`;
    msg += `${names[key]}\n`;
    if (before.status === "outside" && after.status === "outside") {
      msg += `   Not run in either: the crash falls after your deadline.\n`;
      continue;
    }
    msg += `   Original: ${side(before)}\n   Adjusted: ${side(after)}\n`;
    msg += gapChange === null
      ? `   Gap change: not available; a crash after your deadline is not run.\n`
      : `   Gap change: <b>${change(before.finalValue, after.finalValue)}</b>\n`;
  }
  msg += affected.some(({ key }) => key === "baseline")
    ? `Not affected: Lower return.\n`
    : `Not affected: Baseline (no crash) and Lower return.\n`;
  msg += `<i>`;
  if (affected.some(({ gapChange }) => gapChange !== null)) msg += `Gap = goal minus balance; a minus change is better. `;
  msg += `Illustrative, not predictions.</i>\n\n`;
  return msg;
}

/**
 * DCA Coach result message: three illustrative scenarios and, if the baseline
 * falls short, two ways to close the gap.
 * @param {object} plan Result of planCoach
 * @param {string} curr Currency display key
 * @param {{escHtml:Function, formatMoney:Function, LIMITS:object}} deps
 * @param {boolean} [centsMode] Show cents; by default the plan decides
 */
function buildCoachMessage(plan, curr, deps, centsMode = coachCentsMode(plan)) {
  const { escHtml, formatMoney, LIMITS, CURRENCIES } = deps;
  const { target, monthly, months } = plan.input;
  const a = plan.assumptions;

  const money = (x) => escHtml(centsMode ? formatMoneyCents(x, curr, { CURRENCIES }) : formatMoney(x, curr));
  // The suggested top-up is found to the cent, so it keeps its cents even when
  // the rest of the message shows whole units.
  const suggestedMoney = (x) => Number.isInteger(x) ? money(x) : escHtml(formatMoneyCents(x, curr, { CURRENCIES }));
  const total = (months) => escHtml(formatCoachDuration(months));
  const pct = (n) => `${n}%`;

  const line = (label, assumption, o) => {
    const icon = o.reached ? "✅" : "⚠️";
    const share = Math.floor((o.finalValue / target) * 100);
    const shareText = share < 1 && o.finalValue > 0 ? "under 1%" : `${share}%`;
    const gap = coachGapText(o, target, money) + (o.reached ? "" : ` (${shareText} of goal)`);
    return `${icon} <b>${label}</b> (${escHtml(assumption)})\n   ${money(o.finalValue)} · ${gap}\n`;
  };

  let msg =
    `🧭 <b>DCA Coach</b>\n\n` +
    `Goal: <b>${money(target)}</b> in <b>${total(months)}</b>\n` +
    `Saving: <b>${money(monthly)}</b>/month (${money(plan.baseline.contributed)} contributed)\n\n` +
    `<b>Three illustrative scenarios</b>\n` +
    line("Baseline", `${pct(a.baselineReturnPct)}/yr`, plan.baseline) +
    line("Lower return", `${pct(a.lowerReturnPct)}/yr`, plan.lowerReturn);

  const crashLabel = `${pct(a.baselineReturnPct)}/yr, ${pct(a.crashPct)} crash at year ${a.crashYear}`;
  if (plan.crash.status === "ok") {
    msg += line("Baseline + crash", crashLabel, plan.crash);
  } else {
    msg +=
      `ℹ️ <b>Baseline + crash</b> (${escHtml(crashLabel)})\n` +
      `   Not run: the assumed crash at year ${a.crashYear} falls after your deadline (${total(months)}), ` +
      `so it was not moved earlier.\n`;
  }

  msg += `\n<i>Rates and crash timing are illustrative assumptions, not predictions.</i>\n`;

  if (plan.options) {
    const { morePerMonth, longer } = plan.options;
    msg += `\n<b>Ways to close the gap</b> (baseline ${escHtml(pct(a.baselineReturnPct))}/yr)\n`;

    if (morePerMonth.status === "ok") {
      msg +=
        `1️⃣ Contribute more: <b>${suggestedMoney(morePerMonth.monthly)}/month</b> ` +
        `(+${suggestedMoney(morePerMonth.extra)}) reaches ${money(morePerMonth.finalValue)} by the same deadline.\n`;
    } else {
      msg +=
        `1️⃣ Contribute more: not reachable. It would need more than the supported maximum of ` +
        `${money(LIMITS.weeklyAmount.max)}/month.\n`;
    }

    if (longer.status === "ok") {
      msg +=
        `2️⃣ Take longer: keep ${money(monthly)}/month for <b>${total(longer.months)}</b> ` +
        `(+${total(longer.extraMonths)}) to reach ${money(longer.finalValue)}.\n`;
    } else if (longer.reason === "zero") {
      msg += `2️⃣ Take longer: not reachable. A ${money(0)} contribution never grows.\n`;
    } else {
      msg += `2️⃣ Take longer: not reachable within the supported ${LIMITS.years.max}-year limit.\n`;
    }

    if (morePerMonth.status !== "ok" && longer.status !== "ok") {
      msg += `\n❌ This goal cannot be reached within the supported limits. Try a smaller target.\n`;
    }
  }

  msg += `\n<i>Nominal values: no inflation, fees or taxes. Currency is a display setting, not a conversion.</i>`;
  return msg;
}

module.exports = {
  formatMoney,
  formatMoneyCents,
  formatCoachDuration,
  coachCentsMode,
  buildCoachCurrencyNotice,
  buildCoachPrompt,
  coachComparisonCentsMode,
  buildCoachComparison,
  buildCoachMessage,
  formatMixMessage,
  buildMixControlsKeyboard,
  keyboardFor,
  buildCaption,
  buildScenarioSummary
};

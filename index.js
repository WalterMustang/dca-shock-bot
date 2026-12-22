// index.js (CommonJS, Railway-friendly, interactive buttons, Apple-ish chart, with fallbacks)

const { Telegraf, Markup } = require("telegraf");
const { randomUUID } = require("crypto");
const simulationModule = require("./src/sim/simulation");
const parsingModule = require("./src/parsing/commands");
const formattingModule = require("./src/ui/formatting");
const coachCore = require("./src/coach/core");
const {
  PRESETS,
  DEFAULTS,
  LIMITS,
  CURRENCIES,
  GOAL_LIMITS,
  COACH,
  COACH_LIMITS,
  COACH_ASSUMPTION_LIMITS
} = require("./src/config");

// Export core functions for testing (when required as module)
const isTestMode = process.env.NODE_ENV === "test";

// Telegram bot tokens look like "123456789:AA...". Anything else is refused
// before it can be sent to Telegram or written to a log.
const BOT_TOKEN_PATTERN = /^\d{6,}:[A-Za-z0-9_-]{20,}$/;

/**
 * Resolve the bot token. Tests always use a dummy value, even if a real
 * BOT_TOKEN is present in the environment. The thrown error never includes
 * the supplied value.
 * @param {NodeJS.ProcessEnv} env
 * @param {boolean} testMode
 * @returns {string}
 */
function resolveBotToken(env, testMode) {
  if (testMode) return "test-token";
  const raw = env && env.BOT_TOKEN;
  const token = typeof raw === "string" ? raw.trim() : "";
  if (!BOT_TOKEN_PATTERN.test(token)) {
    throw new Error("Missing or invalid BOT_TOKEN env var");
  }
  return token;
}

const token = resolveBotToken(process.env, isTestMode);

const bot = new Telegraf(token);

// ─────────────────────────────────────────────────────────────────────────────
// Constants & Presets
// ─────────────────────────────────────────────────────────────────────────────

// ETF presets with historical average returns (based on long-term data)
const ETF_PRESETS = {
  voo: {
    name: "VOO",
    fullName: "S&P 500 ETF (Vanguard)",
    annualReturnPct: 10.5,
    annualFeePct: 0.03,
    description: "Top 500 US companies (Apple, Microsoft, Amazon...). Most popular for passive investing.",
    typicalShock: -35  // 2008 crisis, 2020 COVID
  },
  qqq: {
    name: "QQQ",
    fullName: "Nasdaq 100 ETF",
    annualReturnPct: 14,
    annualFeePct: 0.2,
    description: "Top 100 tech companies. Higher returns but more volatile (dot-com crash was -80%).",
    typicalShock: -50  // 2000 dot-com, 2022 tech crash
  },
  vti: {
    name: "VTI",
    fullName: "Total US Stock Market",
    annualReturnPct: 10,
    annualFeePct: 0.03,
    description: "All ~4000 US stocks (large + mid + small cap). Maximum diversification.",
    typicalShock: -35
  },
  vxus: {
    name: "VXUS",
    fullName: "International Stocks",
    annualReturnPct: 5,
    annualFeePct: 0.08,
    description: "Stocks outside USA (Europe, Asia, emerging markets). Diversifies away from US.",
    typicalShock: -40
  },
  bnd: {
    name: "BND",
    fullName: "US Bond Fund",
    annualReturnPct: 4,
    annualFeePct: 0.03,
    description: "US government & corporate bonds. Low risk, low return. Good for stability.",
    typicalShock: -10
  },
  btc: {
    name: "BTC",
    fullName: "Bitcoin",
    annualReturnPct: 20,
    annualFeePct: 0,
    description: "Cryptocurrency. Still volatile but maturing as an asset. Higher risk than stocks.",
    typicalShock: -50
  }
};

const HELP_QUICK_ETF_TEXT =
  `/voo - S&P 500 (10.5% avg)\n` +
  `/qqq - Nasdaq Tech (14% avg)\n` +
  `/btc - Bitcoin (${ETF_PRESETS.btc.annualReturnPct}% avg, high volatility)\n\n`;

const HELP_ETF_RETURNS_TEXT =
  `VOO 10.5% | QQQ 14% | VTI 10% | BTC ${ETF_PRESETS.btc.annualReturnPct}%`;

const RATE_LIMIT = {
  command: 900,
  button: 350,
  cleanupInterval: 60_000,
  maxAge: 300_000
};

// Per-user flood guard applied to every update (commands, buttons, free text).
// Complements the per-handler cooldowns above and bounds outbound Telegram/QuickChart traffic.
const FLOOD_LIMIT = {
  windowMs: 10_000,
  maxUpdates: 20
};

// ─────────────────────────────────────────────────────────────────────────────
// State Management
// ─────────────────────────────────────────────────────────────────────────────

/** @type {Map<number, object>} In-memory state per user */
const userState = new Map();

/** @type {Map<number, number>} Last call timestamp per user for rate limiting */
const lastCall = new Map();

/**
 * Check if user is rate limited and update their last call timestamp
 * @param {number} userId - Telegram user ID
 * @param {number} ms - Minimum milliseconds between calls
 * @returns {boolean} True if rate limited
 */
function isRateLimited(userId, ms = RATE_LIMIT.command) {
  const now = Date.now();
  const last = lastCall.get(userId) || 0;
  if (now - last < ms) return true;
  lastCall.set(userId, now);
  return false;
}

/** @type {Map<number, {windowStart:number, count:number, lastSeen:number}>} Flood-guard window + last activity per user */
const floodState = new Map();

/**
 * Fixed-window flood check. Also records the user's last activity time,
 * which drives session expiry in cleanupStaleSessions.
 * @param {number} userId - Telegram user ID
 * @param {number} now - Current timestamp (injectable for tests)
 * @returns {boolean} True if the user exceeded FLOOD_LIMIT in the current window
 */
function isFlooding(userId, now = Date.now()) {
  const entry = floodState.get(userId);
  if (!entry || now - entry.windowStart >= FLOOD_LIMIT.windowMs) {
    floodState.set(userId, { windowStart: now, count: 1, lastSeen: now });
    return false;
  }
  entry.count += 1;
  entry.lastSeen = now;
  return entry.count > FLOOD_LIMIT.maxUpdates;
}

/**
 * Periodically clean up stale entries from Maps to prevent memory leaks.
 * Every userState entry expires based on the user's last activity, including
 * users who only ever used handlers without a per-handler cooldown.
 * @param {number} now - Current timestamp (injectable for tests)
 * @returns {number} Number of user sessions removed
 */
function cleanupStaleSessions(now = Date.now()) {
  let cleaned = 0;

  for (const userId of userState.keys()) {
    const lastSeen = Math.max(floodState.get(userId)?.lastSeen || 0, lastCall.get(userId) || 0);
    if (now - lastSeen > RATE_LIMIT.maxAge) {
      userState.delete(userId);
      cleaned++;
    }
  }

  for (const [userId, timestamp] of lastCall.entries()) {
    if (now - timestamp > RATE_LIMIT.maxAge) lastCall.delete(userId);
  }

  for (const [userId, entry] of floodState.entries()) {
    if (now - entry.lastSeen > RATE_LIMIT.maxAge) floodState.delete(userId);
  }

  for (const [key, entry] of cardOwners.entries()) {
    if (now - entry.lastSeen > RATE_LIMIT.maxAge) cardOwners.delete(key);
  }

  cleanupShareSnapshots(now);

  if (cleaned > 0) {
    console.log(`Cleaned up ${cleaned} stale session(s)`);
  }
  return cleaned;
}

/** @type {Map<string, {userId:number, lastSeen:number}>} Group card opener, keyed by chatId:messageId */
const cardOwners = new Map();

// Each result card receives an immutable, short-lived share snapshot. The map
// is bounded so old cards cannot retain unbounded per-user state.
const SHARE_SNAPSHOT_TTL_MS = RATE_LIMIT.maxAge;
const MAX_SHARE_SNAPSHOTS = 1000;
const shareSnapshots = new Map();

function cleanupShareSnapshots(now = Date.now()) {
  for (const [id, entry] of shareSnapshots.entries()) {
    if (now - entry.createdAt > SHARE_SNAPSHOT_TTL_MS) shareSnapshots.delete(id);
  }
  while (shareSnapshots.size > MAX_SHARE_SNAPSHOTS) {
    const oldestId = shareSnapshots.keys().next().value;
    if (oldestId === undefined) break;
    shareSnapshots.delete(oldestId);
  }
}

function rememberShareSnapshot(userId, params, now = Date.now()) {
  cleanupShareSnapshots(now);
  let id = randomUUID().replace(/-/g, "");
  while (shareSnapshots.has(id)) id = randomUUID().replace(/-/g, "");
  shareSnapshots.set(id, {
    userId,
    params: Object.freeze({ ...params }),
    createdAt: now
  });
  cleanupShareSnapshots(now);
  return id;
}

function getShareSnapshot(id, userId, now = Date.now()) {
  const entry = shareSnapshots.get(id);
  if (!entry || now - entry.createdAt > SHARE_SNAPSHOT_TTL_MS) {
    if (entry) shareSnapshots.delete(id);
    return { status: "expired" };
  }
  if (entry.userId !== userId) return { status: "forbidden" };
  return { status: "ok", params: { ...entry.params } };
}

function cardKey(chatId, messageId) {
  return `${chatId}:${messageId}`;
}

/**
 * Remember who caused a group message with buttons to be sent.
 * @param {number} chatId
 * @param {number} messageId
 * @param {number} userId
 * @param {number} now
 */
function rememberCardOwner(chatId, messageId, userId, now = Date.now()) {
  if (chatId == null || messageId == null || userId == null) return;
  cardOwners.set(cardKey(chatId, messageId), { userId, lastSeen: now });
}

/**
 * Decide whether a callback may run.
 * Private chats have a single person, so they are allowed.
 * Group, supergroup, and channel buttons work only for the opener, and only
 * while that card is still inside the session lifetime.
 * @returns {"ok"|"forbidden"|"expired"}
 */
function callbackDecision(chatType, chatId, messageId, userId, now = Date.now()) {
  if (chatType === "private") return "ok";
  if (!userId || chatId == null || messageId == null) return "forbidden";

  const key = cardKey(chatId, messageId);
  const entry = cardOwners.get(key);
  if (!entry || now - entry.lastSeen > RATE_LIMIT.maxAge) {
    if (entry) cardOwners.delete(key);
    return "expired";
  }
  if (entry.userId !== userId) return "forbidden";
  entry.lastSeen = now;
  return "ok";
}

function replyHasKeyboard(args) {
  const extra = args[args.length - 1];
  return Boolean(extra && typeof extra === "object" && extra.reply_markup);
}

function rememberReplyOwner(chatId, userId, args, result) {
  const messageId = result && result.message_id;
  if (replyHasKeyboard(args) && messageId != null) {
    rememberCardOwner(chatId, messageId, userId);
  }
  return result;
}

/**
 * In group chats, record the opener of any new message that carries buttons.
 * Edits keep the same message id, so the original opener stays in charge.
 * @param {object} ctx
 */
function trackOwnedReplies(ctx) {
  const userId = ctx.from?.id;
  const chatId = ctx.chat?.id;
  const chatType = ctx.chat?.type;
  if (!userId || chatId == null || !chatType || chatType === "private") return;

  for (const method of ["reply", "replyWithPhoto"]) {
    const original = ctx[method];
    if (typeof original !== "function" || original.__cardTracked) continue;
    const wrapped = function trackedReply(...args) {
      const result = original.apply(ctx, args);
      if (result && typeof result.then === "function") {
        return result.then((message) => rememberReplyOwner(chatId, userId, args, message));
      }
      return rememberReplyOwner(chatId, userId, args, result);
    };
    wrapped.__cardTracked = true;
    ctx[method] = wrapped;
  }
}

// Run cleanup periodically (unref so the timer never keeps the process alive on its own)
const cleanupTimer = setInterval(cleanupStaleSessions, RATE_LIMIT.cleanupInterval);
if (typeof cleanupTimer.unref === "function") cleanupTimer.unref();

const CALLBACK_DENIAL = {
  forbidden: "Only the person who opened this can use these buttons.",
  expired: "This button expired. Run the command again."
};

// Drop floods before any handler. In group chats, ignore button presses from
// anyone except the person who opened that card.
bot.use(async (ctx, next) => {
  const userId = ctx.from?.id;
  if (userId && isFlooding(userId)) return;

  if (ctx.updateType === "callback_query" && ctx.chat?.type !== "private") {
    const decision = callbackDecision(
      ctx.chat?.type,
      ctx.chat?.id,
      ctx.callbackQuery?.message?.message_id,
      userId
    );
    if (decision !== "ok") {
      try { await ctx.answerCbQuery(CALLBACK_DENIAL[decision] || CALLBACK_DENIAL.expired); } catch {}
      return;
    }
  }

  trackOwnedReplies(ctx);
  return next();
});

// ─────────────────────────────────────────────────────────────────────────────
// Utility Functions
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Escape HTML special characters for Telegram captions
 * @param {string} s - String to escape
 * @returns {string} HTML-escaped string
 */
function escHtml(s) {
  return String(s)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
}

/**
 * Convert value to number with fallback
 * @param {any} x - Value to convert
 * @param {number} fallback - Fallback if conversion fails
 * @returns {number} Converted number or fallback
 */
function toNum(x, fallback) {
  return coachCore.toNum(x, fallback);
}

/**
 * Clamp a value between min and max
 * @param {number} value - Value to clamp
 * @param {number} min - Minimum bound
 * @param {number} max - Maximum bound
 * @returns {number} Clamped value
 */
function clamp(value, min, max) {
  return coachCore.clamp(value, min, max);
}

/**
 * Look up a key on a plain lookup table without walking the prototype chain,
 * so user input such as "constructor" or "__proto__" never resolves.
 * @param {object} table - Lookup table (e.g. ETF_PRESETS)
 * @param {any} key - Untrusted key
 * @returns {any} The own property value, or undefined
 */
function getOwn(table, key) {
  return parsingModule.hasOwnKey(table, key) ? table[key] : undefined;
}

/**
 * Remove Telegram bot tokens from text before it is written to a log.
 * Telegraf already masks the usual fetch URL; this covers a second copy and
 * any error that includes the raw token outside that URL shape.
 * @param {any} value
 * @param {Array<string|undefined>} [secrets]
 * @returns {string}
 */
function redactSecrets(value, secrets) {
  let out = String(value ?? "");
  const list = Array.isArray(secrets) ? secrets : [process.env.BOT_TOKEN];
  for (const secret of list) {
    if (typeof secret !== "string" || secret.length < 8) continue;
    out = out.split(secret).join("[REDACTED]");
  }
  return out.replace(/\d{6,}:[A-Za-z0-9_-]{20,}/g, "[REDACTED]");
}

function errorText(err) {
  if (err == null) return "";
  if (typeof err === "string") return err;
  const parts = [];
  if (err.description) parts.push(String(err.description));
  if (err.message) parts.push(String(err.message));
  if (err.cause && err.cause !== err) {
    parts.push(String(err.cause.message || err.cause));
  }
  return parts.filter(Boolean).join(" ") || String(err);
}

/**
 * Log an error without dumping the request payload or a bot token.
 * @param {string} label - Log label
 * @param {any} err - Error object
 */
function logError(label, err) {
  console.error(label, redactSecrets(errorText(err)));
}

// ─────────────────────────────────────────────────────────────────────────────
// Financial Calculations
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Convert annual return percentage to weekly compound rate
 * @param {number} annualPct - Annual return percentage (e.g., 7 for 7%)
 * @returns {number} Weekly rate as decimal
 */
function weeklyRateFromAnnual(annualPct) {
  return simulationModule.weeklyRateFromAnnual(annualPct);
}

/**
 * Convert annual fee percentage to weekly fee factor
 * @param {number} feePct - Annual fee percentage (e.g., 0.5 for 0.5%)
 * @returns {number} Weekly multiplier (e.g., 0.9999 for small fees)
 */
function weeklyFeeFactorFromAnnual(feePct) {
  return simulationModule.weeklyFeeFactorFromAnnual(feePct);
}

/**
 * Validate and clamp simulation parameters to safe ranges
 * @param {object} p - Raw parameters
 * @returns {object} Validated and clamped parameters
 */
function clampParams(p) {
  return coachCore.clampParams(p);
}

// ─────────────────────────────────────────────────────────────────────────────
// DCA Simulation Engine
// ─────────────────────────────────────────────────────────────────────────────

/**
 * @typedef {object} SimulationResult
 * @property {object} params - The validated parameters used
 * @property {number} contributed - Total amount contributed
 * @property {number} finalValue - Final portfolio value
 * @property {number} gains - Total gains (finalValue - contributed)
 * @property {number} maxDrawdownPct - Maximum drawdown percentage
 * @property {number|null} recoveryWeeks - Weeks to recover from shock (null if not recovered)
 * @property {number[]} series - Weekly portfolio values for charting
 * @property {object} milestones - Portfolio value at year milestones
 * @property {number} inflationAdjusted - Final value adjusted for inflation
 */

/**
 * Run a DCA (Dollar Cost Averaging) simulation with optional shock event
 * @param {object} params - Simulation parameters
 * @param {number} params.weeklyAmount - Weekly/monthly contribution amount
 * @param {number} params.years - Investment duration in years
 * @param {number} params.annualReturnPct - Expected annual return percentage
 * @param {number} params.annualFeePct - Annual management fee percentage
 * @param {number|null} params.shockPct - Shock event percentage (negative)
 * @param {number|null} params.shockYear - Year when shock occurs
 * @param {string} params.frequency - "weekly" or "monthly"
 * @param {number} params.inflationPct - Annual inflation rate
 * @returns {SimulationResult} Simulation results
 */
function simulateDCA(params) {
  return coachCore.simulateDCA(params);
}

/**
 * Format a number as currency string
 * @param {number} x - Number to format
 * @returns {string} Formatted string (e.g., "1,234")
 */
function formatMoney(x, currencyCode = "usd") {
  return formattingModule.formatMoney(x, currencyCode, { CURRENCIES });
}

function formatMoneyCents(x, currencyCode = "usd") {
  return formattingModule.formatMoneyCents(x, currencyCode, { CURRENCIES });
}

// ─────────────────────────────────────────────────────────────────────────────
// Command Parsing
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Parse /dca command text into simulation parameters
 * Format: /dca <weekly> <years> <annual_return> [fee <annual_fee>] [shock <shock_pct> at <shock_year>]
 * @param {string} text - Command text
 * @returns {object} Parsed and validated parameters
 */
function parseDcaCommand(text) {
  return parsingModule.parseDcaCommand(text, { DEFAULTS, toNum, clampParams });
}

/**
 * Parse /compare command into either ETF comparison or custom scenario comparison.
 *
 * Supported formats:
 * - /compare voo qqq
 * - /compare 100 10 8 vs 100 10 12
 *
 * @param {string} text - Command text
 * @returns {{kind: "etf", etf1: string, etf2: string} | {kind: "scenario", left: object, right: object} | {kind: "invalid"}}
 */
function parseCompareCommand(text) {
  return parsingModule.parseCompareCommand(text, { DEFAULTS, toNum, clampParams });
}


/**
 * Parse compact mix string (e.g., "60voo-40bnd") into validated allocations.
 * @param {string} mixShort - Compact mix format
 * @returns {{pct:number, etf:object, name:string}[]} Parsed allocations with ETF data
 */
function parseMixShortAllocations(mixShort) {
  return parsingModule.parseMixShortAllocations(mixShort, { ETF_PRESETS });
}

/**
 * Validate, merge and rescale mix allocations to exactly 100%.
 * @param {{pct:number, name:string}[]} allocations
 * @returns {{pct:number, etf:object, name:string}[]}
 */
function normalizeMixAllocations(allocations) {
  return parsingModule.normalizeMixAllocations(allocations, { ETF_PRESETS });
}

/**
 * Build mix simulation state from ETF allocations and base user state.
 * @param {{pct:number, etf:object, name:string}[]} allocations
 * @param {object} baseState
 * @returns {object|null}
 */
function buildMixSimulationState(allocations, baseState = {}) {
  return parsingModule.buildMixSimulationState(allocations, baseState, { simulateDCA });
}

function formatMixMessage(mixState, displayState = {}) {
  return formattingModule.formatMixMessage(mixState, displayState, { escHtml, formatMoney });
}

function buildMixControlsKeyboard(mixShort, options = {}) {
  return formattingModule.buildMixControlsKeyboard(mixShort, options, { Markup });
}

/**
 * The user's state with a mix's blended return, fee and crash applied: what a mix card shows
 * and what its Full simulation button charts.
 *
 * @param {object} mixState - From buildMixSimulationState
 * @param {object} cur - The user's current state (amount, years, cadence, currency)
 * @returns {object} State to save and simulate
 */
function mixStateParams(mixState, cur) {
  return {
    ...cur,
    annualReturnPct: mixState.blendedReturn,
    annualFeePct: mixState.blendedFee,
    shockPct: mixState.blendedShock,
    shockYear: Math.min(cur.years || 10, 3),
    _mixName: mixState.mixName,
    lastSource: "mix"
  };
}

/**
 * What a card's Full simulation button charts: the mix its callback carries, with the user's
 * current amount, years and cadence. Not whichever mix ran last, so an older card charts its
 * own allocation (#64).
 *
 * @param {string} mixShort - The mix from the callback data, e.g. "60voo-40bnd"
 * @param {object} cur - The user's current state
 * @returns {object|null} State to save and simulate, or null for an invalid mix
 */
function mixRunParams(mixShort, cur) {
  const mixState = buildMixSimulationState(normalizeMixAllocations(parseMixShortAllocations(mixShort)), cur);
  return mixState ? mixStateParams(mixState, cur) : null;
}

/**
 * Render a portfolio mix summary from the latest user state and persist blended params.
 *
 * @param {object} ctx - Telegraf context
 * @param {number} userId - Telegram user ID
 * @param {{pct:number, etf:object, name:string}[]} allocations - Valid mix allocations
 * @param {{edit?: boolean, keyboardOptions?: object}} options - Rendering options
 * @returns {Promise<object|null>} Rendered mix state, or null when allocations are invalid
 */
async function renderMixSummary(ctx, userId, allocations, options = {}) {
  const cur = userState.get(userId) || clampParams({});
  const mixState = buildMixSimulationState(normalizeMixAllocations(allocations), cur);
  if (!mixState) return null;

  userState.set(userId, mixStateParams(mixState, cur));

  const msg = formatMixMessage(mixState, mixState.sim.params);
  const kb = buildMixControlsKeyboard(mixState.mixShort, {
    ...(options.keyboardOptions || {}),
    frequency: mixState.sim.params.frequency
  });
  const renderOptions = { parse_mode: "HTML", reply_markup: kb.reply_markup };

  if (options.edit) {
    try {
      await ctx.editMessageText(msg, renderOptions);
    } catch {
      await ctx.reply(msg, renderOptions);
    }
  } else {
    await ctx.reply(msg, renderOptions);
  }

  return mixState;
}

// ─────────────────────────────────────────────────────────────────────────────
// Chart Generation
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Generate QuickChart URL for portfolio visualization
 * Uses Apple-ish minimalist line chart style
 * @param {number[]} series - Portfolio values over time
 * @returns {string} QuickChart URL
 */
function quickChartUrl(series) {
  const maxPoints = 100;
  const step = Math.max(1, Math.floor(series.length / maxPoints));
  const sampled = [];
  const labels = [];
  for (let i = 0; i < series.length; i += step) {
    sampled.push(Math.round(series[i]));
    labels.push("");
  }

  const cfg = {
    type: "line",
    data: {
      labels: labels,
      datasets: [
        {
          label: "Portfolio",
          data: sampled,
          pointRadius: 0,
          borderWidth: 3,
          borderColor: "#0066CC",
          backgroundColor: "rgba(0,102,204,0.2)",
          fill: true
        }
      ]
    },
    options: {
      legend: { display: false },
      title: {
        display: true,
        text: "DCA Portfolio Growth"
      },
      scales: {
        xAxes: [{ display: false }],
        yAxes: [{
          ticks: { beginAtZero: true },
          gridLines: { color: "rgba(0,0,0,0.1)" }
        }]
      }
    }
  };

  const encoded = encodeURIComponent(JSON.stringify(cfg));
  return finalizeChartUrl(`https://quickchart.io/chart?c=${encoded}&w=600&h=400&bkg=white`);
}

/**
 * Generate two-line comparison chart URL.
 * @param {number[]} leftSeries
 * @param {number[]} rightSeries
 * @param {string} leftLabel
 * @param {string} rightLabel
 * @returns {string}
 */
function quickCompareChartUrl(leftSeries, rightSeries, leftLabel, rightLabel) {
  const maxLen = Math.max(leftSeries.length, rightSeries.length, 1);
  const maxPoints = 100;
  const step = Math.max(1, Math.floor(maxLen / maxPoints));

  const labels = [];
  const sampledLeft = [];
  const sampledRight = [];

  for (let i = 0; i < maxLen; i += step) {
    labels.push("");
    sampledLeft.push(i < leftSeries.length ? Math.round(leftSeries[i]) : null);
    sampledRight.push(i < rightSeries.length ? Math.round(rightSeries[i]) : null);
  }

  const cfg = {
    type: "line",
    data: {
      labels,
      datasets: [
        {
          label: leftLabel,
          data: sampledLeft,
          pointRadius: 0,
          borderWidth: 3,
          borderColor: "#0066CC",
          fill: false
        },
        {
          label: rightLabel,
          data: sampledRight,
          pointRadius: 0,
          borderWidth: 3,
          borderColor: "#FF3B30",
          fill: false
        }
      ]
    },
    options: {
      title: {
        display: true,
        text: "Scenario Comparison"
      },
      scales: {
        xAxes: [{ display: false }],
        yAxes: [{ ticks: { beginAtZero: true } }]
      }
    }
  };

  const encoded = encodeURIComponent(JSON.stringify(cfg));
  return finalizeChartUrl(`https://quickchart.io/chart?c=${encoded}&w=700&h=420&bkg=white`);
}

/**
 * Telegram downloads chart URLs itself, so the host has to stay QuickChart.
 * @param {string} url
 * @returns {string}
 */
function finalizeChartUrl(url) {
  const parsed = new URL(url);
  if (parsed.protocol !== "https:" || parsed.hostname !== "quickchart.io" || parsed.pathname !== "/chart") {
    throw new Error("Refusing to publish a chart URL outside quickchart.io");
  }
  return url;
}

// ─────────────────────────────────────────────────────────────────────────────
// UI Components
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Generate inline keyboard for parameter adjustment
 * @param {object} p - Current parameters
 * @returns {object} Telegraf Markup keyboard
 */
function keyboardFor(p, options = {}) {
  return formattingModule.keyboardFor(p, options, { Markup, CURRENCIES });
}

/**
 * Build HTML caption with simulation results
 * @param {SimulationResult} sim - Simulation results
 * @returns {string} HTML-formatted caption
 */
function buildCaption(sim) {
  return formattingModule.buildCaption(sim, { escHtml, formatMoney });
}

function stripHtml(html) {
  return String(html).replace(/<[^>]*>/g, "");
}

async function replyWithChartFallback(ctx, chart, caption, options = {}) {
  const replyOptions = options.reply_markup ? { reply_markup: options.reply_markup } : undefined;
  await ctx.reply(stripHtml(caption), replyOptions);
  await ctx.reply(`Chart: ${chart}`);
}

function buildScenarioSummary(sim, curr, freqLabel) {
  return formattingModule.buildScenarioSummary(sim, curr, freqLabel, { formatMoney });
}

function getJourneyCta(state) {
  if (!state) return { label: "Next: Set a Goal", action: "journey:goal:1000000" };

  if (state.lastSource === "mix") {
    return { label: "Next: Set a Goal", action: "journey:goal:1000000" };
  }

  if (state.lastSource === "goal") {
    return { label: "Next: Compare ETFs", action: "journey:compare:voo:qqq" };
  }

  if (state.lastSource === "compare") {
    return { label: "Next: Set a Goal", action: "journey:goal:1000000" };
  }

  if (state.lastEtf) {
    const other = state.lastEtf === "vti" ? "qqq" : "vti";
    return { label: `Next: Compare vs ${other.toUpperCase()}`, action: `journey:compare:${state.lastEtf}:${other}` };
  }

  return { label: "Next: Set a Goal", action: "journey:goal:1000000" };
}

async function renderCard(ctx, userId, params, context = {}) {
  const existing = userState.get(userId) || {};
  // Currency is a display preference: keep the user's choice instead of letting
  // DEFAULTS (merged in by parseDcaCommand / presets) reset it to USD.
  const p = getOwn(CURRENCIES, existing.currency)
    ? clampParams({ ...params, currency: existing.currency })
    : clampParams(params);
  const nextState = {
    ...existing,
    ...p,
    lastSource: context.source || existing.lastSource,
    lastEtf: context.etfKey || existing.lastEtf
  };
  userState.set(userId, nextState);

  const sim = simulateDCA(p);
  const chart = quickChartUrl(sim.series);
  const caption = buildCaption(sim);
  const cta = getJourneyCta(nextState);
  const shareId = rememberShareSnapshot(userId, p);
  const kb = keyboardFor(p, {
    cta,
    hasSaved: Boolean(nextState.savedScenario),
    shareAction: `share:${shareId}`
  });

  // Callback query: edit existing message if possible
  if (ctx.updateType === "callback_query") {
    try {
      await ctx.editMessageMedia(
        { type: "photo", media: chart, caption, parse_mode: "HTML" },
        { reply_markup: kb.reply_markup }
      );
    } catch (e) {
      logError("EDIT MEDIA FAILED:", e);

      // Fallback: send new message
      try {
        await ctx.replyWithPhoto(chart, { caption, parse_mode: "HTML", reply_markup: kb.reply_markup });
      } catch (e2) {
        logError("PHOTO SEND FAILED:", e2);
        await replyWithChartFallback(ctx, chart, caption, { reply_markup: kb.reply_markup });
      }
    }

    try {
      await ctx.answerCbQuery();
    } catch {}
    return;
  }

  // Normal command: send new message
  try {
    await ctx.replyWithPhoto(chart, { caption, parse_mode: "HTML", reply_markup: kb.reply_markup });
  } catch (e) {
    logError("PHOTO SEND FAILED:", e);
    await replyWithChartFallback(ctx, chart, caption, { reply_markup: kb.reply_markup });
  }
}

/**
 * The /start and Menu message. DCA Coach answers in private chats only, so its button and
 * line appear only there.
 *
 * @param {string} name - The user's first name
 * @param {{privateChat?: boolean}} options
 */
function buildWelcomeMenu(name = "there", options = {}) {
  const safeName = escHtml(name || "there");
  const privateChat = options.privateChat === true;
  const msg =
    `👋 Hey ${safeName}! Welcome to <b>DCA Shock Bot</b>\n\n` +
    `Visualize weekly investing, compare crashes, and plan your next ETF step.\n\n` +
    `<b>Start here:</b>\n` +
    `• ETF simulation: run a quick VOO scenario\n` +
    `• Portfolio mix: compare a simple 60/40 blend\n` +
    `• Goal calculator: work backwards from a target\n` +
    (privateChat ? `• DCA Coach: check whether your savings reach a goal, step by step\n` : "") +
    `\nOr type: /dca 100 10 7`;

  const rows = [
    [Markup.button.callback("📈 ETF Simulation", "etf:voo")],
    [
      Markup.button.callback("🎨 Portfolio Mix", "mix:60voo-40bnd"),
      Markup.button.callback("🎯 Goal Calculator", "goal:1000000")
    ]
  ];
  if (privateChat) rows.push([Markup.button.callback("🧭 DCA Coach", "coach:new")]);
  rows.push([
    Markup.button.callback("📚 ETF Education", "showetf"),
    Markup.button.callback("❓ Help", "showhelp")
  ]);

  return { msg, kb: Markup.inlineKeyboard(rows) };
}

async function replyWithWelcomeMenu(ctx) {
  const { msg, kb } = buildWelcomeMenu(ctx.from?.first_name || "there", { privateChat: ctx.chat?.type === "private" });
  await ctx.reply(msg, { parse_mode: "HTML", reply_markup: kb.reply_markup });
}

// ─────────────────────────────────────────────────────────────────────────────
// Bot Commands
// ─────────────────────────────────────────────────────────────────────────────

bot.start(async (ctx) => {
  await replyWithWelcomeMenu(ctx);
});

bot.action("showetf", async (ctx) => {
  try { await ctx.answerCbQuery(); } catch {}
  // Trigger the /etf command logic
  const userId = ctx.from?.id;
  if (!userId) return;

  let msg = "📈 <b>What are ETFs?</b>\n";
  msg += "ETFs (Exchange-Traded Funds) are baskets of stocks you can buy with one purchase. ";
  msg += "Instead of picking individual stocks, you buy the whole market.\n\n";
  msg += "<b>Popular ETFs for DCA investing:</b>\n\n";
  for (const [key, etf] of Object.entries(ETF_PRESETS)) {
    msg += `<b>/${escHtml(key.toUpperCase())}</b> - ${escHtml(etf.fullName)}\n`;
    msg += `📊 ${etf.annualReturnPct}% avg | 💰 ${etf.annualFeePct}% fee | 📉 ${etf.typicalShock}% crash\n`;
    msg += `<i>${escHtml(etf.description)}</i>\n\n`;
  }
  msg += "⚠️ <i>Past performance ≠ future results.</i>";

  const kb = Markup.inlineKeyboard([
    [Markup.button.callback("VOO", "etf:voo"), Markup.button.callback("QQQ", "etf:qqq"), Markup.button.callback("VTI", "etf:vti")],
    [Markup.button.callback("VXUS", "etf:vxus"), Markup.button.callback("BND", "etf:bnd"), Markup.button.callback("BTC", "etf:btc")],
    [Markup.button.callback("❓ Help", "showhelp"), Markup.button.callback("✕ Close", "close")]
  ]);

  await ctx.reply(msg, { parse_mode: "HTML", reply_markup: kb.reply_markup });
});

bot.action("showhelp", async (ctx) => {
  try { await ctx.answerCbQuery(); } catch {}
  const msg =
    "📊 <b>DCA Shock Bot - Help</b>\n\n" +
    "<b>Basic command:</b>\n" +
    "<code>/dca 100 10 8</code> = $100/week, 10 years, 8% return\n\n" +
    "<b>With market crash:</b>\n" +
    "<code>/dca 100 10 8 shock -30 at 3</code>\n= Same, but -30% crash at year 3\n\n" +
    "<b>Quick ETF simulations:</b>\n" +
    HELP_QUICK_ETF_TEXT +
    "<b>Buttons:</b> Adjust values without retyping\n" +
    "<b>Share:</b> Export your results";

  const kb = Markup.inlineKeyboard([
    [Markup.button.callback("▶️ Try VOO", "etf:voo"), Markup.button.callback("▶️ Try QQQ", "etf:qqq")],
    [Markup.button.callback("📚 ETFs", "showetf"), Markup.button.callback("✕ Close", "close")]
  ]);

  await ctx.reply(msg, { parse_mode: "HTML", reply_markup: kb.reply_markup });
});

bot.command("ping", async (ctx) => ctx.reply("pong"));

bot.command("help", async (ctx) => {
  const curr = userState.get(ctx.from?.id)?.currency || "usd";
  const goal = `${formatMoney(1, curr)}M`;
  const msg =
    "📊 <b>DCA Shock Bot - Help</b>\n\n" +
    "<b>Basic Commands:</b>\n" +
    `/dca 100 10 8 - ${escHtml(formatMoney(100, curr))}/wk, 10yrs, 8%\n` +
    "/dca 100 10 8 shock -30 at 3\n" +
    "/monthly - Switch weekly↔monthly\n\n" +
    "<b>ETFs:</b>\n" +
    "/etf - Show all ETF presets\n" +
    "/voo /qqq /vti /btc - Quick simulate\n\n" +
    "<b>Tools:</b>\n" +
    `/goal 1000000 20 10 - How much to invest for ${escHtml(goal)}?\n` +
    "/compare voo qqq - Compare two ETFs\n" +
    "/compare 100 10 8 vs 100 10 12 - Compare 2 custom scenarios\n" +
    "/coach - Will my savings reach a target? (private chat)\n\n" +
    "<b>ETF Returns:</b>\n" +
    HELP_ETF_RETURNS_TEXT;
  const kb = Markup.inlineKeyboard([
    [Markup.button.callback(`🎯 Goal ${goal}`, "goal:1000000"), Markup.button.callback("⚖️ VOO vs QQQ", "cmp:voo:qqq")],
    [Markup.button.callback("VOO", "etf:voo"), Markup.button.callback("QQQ", "etf:qqq"), Markup.button.callback("BTC", "etf:btc")],
    [Markup.button.callback("✕ Close", "close")]
  ]);
  await ctx.reply(msg, { parse_mode: "HTML", reply_markup: kb.reply_markup });
});

bot.command("dca", async (ctx) => {
  const userId = ctx.from?.id;
  if (!userId) return;
  if (isRateLimited(userId)) return;

  try {
    const params = parseDcaCommand(ctx.message?.text || "/dca");
    await renderCard(ctx, userId, params, { source: "dca" });
  } catch (e) {
    logError("DCA ERROR:", e);
    await ctx.reply("Error running sim. Try /help");
  }
});

// Preset commands
bot.command("base", async (ctx) => {
  const userId = ctx.from?.id;
  if (!userId) return;
  if (isRateLimited(userId)) return;
  await renderCard(ctx, userId, PRESETS.base, { source: "preset" });
});

bot.command("bull", async (ctx) => {
  const userId = ctx.from?.id;
  if (!userId) return;
  if (isRateLimited(userId)) return;
  await renderCard(ctx, userId, PRESETS.bull, { source: "preset" });
});

bot.command("pain", async (ctx) => {
  const userId = ctx.from?.id;
  if (!userId) return;
  if (isRateLimited(userId)) return;
  await renderCard(ctx, userId, PRESETS.pain, { source: "preset" });
});

const COACH_STEPS = ["target", "monthly", "deadline"];

function roundTo(value, decimals) {
  const f = Math.pow(10, decimals);
  return Math.round(value * f) / f;
}

/**
 * Reverse DCA: contribution needed per period to reach a target.
 * Inputs are untrusted (command text / callback data) and are clamped so the
 * result is always finite and positive.
 * @returns {{target:number, years:number, annualReturn:number, weeklyNeeded:number, monthlyNeeded:number}}
 */
function computeGoal(target, years, annualReturn) {
  const t = Math.round(clamp(toNum(target, 1_000_000), GOAL_LIMITS.target.min, GOAL_LIMITS.target.max));
  const y = roundTo(clamp(toNum(years, 20), GOAL_LIMITS.years.min, GOAL_LIMITS.years.max), 1);
  const r = roundTo(clamp(toNum(annualReturn, 10), GOAL_LIMITS.annualReturnPct.min, GOAL_LIMITS.annualReturnPct.max), 1);

  // With no starting balance, doubling every deposit doubles the final value.
  const unitContribution = { weeklyAmount: 1, years: y, annualReturnPct: r };
  const weeklyFinalValue = simulateDCA({ ...unitContribution, frequency: "weekly" }).finalValue;
  const monthlyFinalValue = simulateDCA({ ...unitContribution, frequency: "monthly" }).finalValue;
  return {
    target: t,
    years: y,
    annualReturn: r,
    weeklyNeeded: t / weeklyFinalValue,
    monthlyNeeded: t / monthlyFinalValue
  };
}

/**
 * Build `sim:<weekly>:<years>:<return>` callback data that preserves weekly
 * contribution cents, matches the sim action pattern, and stays under Telegram's 64-byte limit.
 */
const SIM_CALLBACK_PATTERN = /^sim:(\d+(?:\.\d+)?):(\d+(?:\.\d+)?):(-?\d+(?:\.\d+)?)$/;

function simCallbackData(weekly, years, annualReturn) {
  const w = roundTo(clamp(toNum(weekly, 0), LIMITS.weeklyAmount.min, LIMITS.weeklyAmount.max), 2);
  const y = roundTo(clamp(toNum(years, DEFAULTS.years), LIMITS.years.min, LIMITS.years.max), 2);
  const r = roundTo(clamp(toNum(annualReturn, DEFAULTS.annualReturnPct), LIMITS.annualReturnPct.min, LIMITS.annualReturnPct.max), 2);
  return `sim:${w}:${y}:${r}`;
}

function sendGoal(ctx, userId, rawTarget, rawYears, rawAnnualReturn) {
  const { target, years, annualReturn, weeklyNeeded, monthlyNeeded } = computeGoal(rawTarget, rawYears, rawAnnualReturn);
  const cur = userState.get(userId) || clampParams({});
  const curr = cur.currency || "usd";
  const weeklyContribution = Math.ceil(weeklyNeeded);
  const monthlyContribution = Math.ceil(monthlyNeeded);
  const canSimulate = weeklyContribution <= LIMITS.weeklyAmount.max;
  const nextStep = canSimulate
    ? `Try /dca ${weeklyContribution} ${years} ${annualReturn} to simulate`
    : `Weekly simulation supports up to ${formatMoney(LIMITS.weeklyAmount.max, curr)} per contribution. Try a longer timeline or a smaller target.`;

  const msg =
    `🎯 <b>Goal Calculator</b>\n\n` +
    `Target: <b>${escHtml(formatMoney(target, curr))}</b>\n` +
    `Timeline: <b>${escHtml(`${years} years`)}</b>\n` +
    `Expected return: <b>${escHtml(`${annualReturn}%`)}</b>\n\n` +
    `<b>Estimated contributions (rounded up)</b>\n` +
    `💵 ${escHtml(formatMoney(weeklyContribution, curr))}/week\n` +
    `💵 ${escHtml(formatMoney(monthlyContribution, curr))}/month\n\n` +
    `<i>${escHtml(nextStep)}</i>`;

  const kb = Markup.inlineKeyboard([
    ...(canSimulate ? [[Markup.button.callback("▶️ Simulate this", simCallbackData(weeklyContribution, years, annualReturn))]] : []),
    [
      Markup.button.callback(`🎯 ${formatMoney(500, curr)}k goal`, "goal:500000"),
      Markup.button.callback(`🎯 ${formatMoney(1, curr)}M goal`, "goal:1000000")
    ],
    [Markup.button.callback("✕ Close", "close")]
  ]);

  return ctx.reply(msg, { parse_mode: "HTML", reply_markup: kb.reply_markup });
}

// Goal Calculator - reverse DCA: how much to invest to reach a goal
bot.command("goal", async (ctx) => {
  const userId = ctx.from?.id;
  if (!userId) return;
  if (isRateLimited(userId)) return;

  const args = (ctx.message?.text || "").trim().split(/\s+/);
  // /goal <target> <years> <return%>
  const target = toNum(args[1], 1000000);
  const years = toNum(args[2], 20);
  const annualReturn = toNum(args[3], 10);

  await sendGoal(ctx, userId, target, years, annualReturn);
  const cur = userState.get(userId) || clampParams({});
  userState.set(userId, { ...cur, lastSource: "goal" });
});

/**
 * The last line of a comparison: the higher final value wins, and equal final values are a tie.
 * Values that round to the same cent count as equal, and a gap under 1 is shown with cents,
 * so the bot never says "wins by $0".
 */
function compareVerdict(leftName, leftValue, rightName, rightValue, curr, verb) {
  const diff = Math.abs(leftValue - rightValue);
  if (Math.round(diff * 100) === 0) {
    return `🤝 <b>Tie</b> ${escHtml(`both end at ${formatMoney(leftValue, curr)}`)}`;
  }
  const winner = leftValue > rightValue ? leftName : rightName;
  // In whole units a gap under 1 would read "ahead by $0", so it gets cents.
  const gap = Math.round(diff * 100) < 100 ? formatMoneyCents(diff, curr) : formatMoney(diff, curr);
  return `🏆 <b>${escHtml(winner)}</b> ${escHtml(`${verb} by ${gap}`)}`;
}

// ─────────────────────────────────────────────────────────────────────────────
// DCA Coach (private chats): target, monthly contribution, deadline
// ─────────────────────────────────────────────────────────────────────────────

/**
 * @param {{target:number, monthly:number, months:number}} input
 * @param {{baselineReturnPct?:number, crashYear?:number}} [assumptions] Changed assumptions (#69);
 *   the rest stay as in COACH.
 */
function planCoach(input, assumptions = {}) {
  return coachCore.planCoach(input, assumptions);
}

// "ca:" opens a card with changed assumptions, "cx:" changes them on that card. Both carry the
// whole plan, so every button reruns its own card's plan, not the latest one.
const COACH_ASSUMPTION_PATTERN = /^(ca|cx):(\d{1,13}(?:\.\d{1,2})?):(\d{1,7}(?:\.\d{1,2})?):(\d{1,3}):(\d{1,2}):(\d{1,2}):([a-z]{3})$/;
// "et:", "em:" and "ed:" edit one input of the plan they carry, in the same format (#88).
const COACH_EDIT_PATTERN = /^(et|em|ed):(\d{1,13}(?:\.\d{1,2})?):(\d{1,7}(?:\.\d{1,2})?):(\d{1,3}):(\d{1,2}):(\d{1,2}):([a-z]{3})$/;
const COACH_EDIT_FIELDS = { et: "target", em: "monthly", ed: "deadline" };

/**
 * Callback data for a coach card's assumption and edit buttons, or null when it would not fit
 * Telegram's 64-byte limit.
 */
function coachAssumptionCallback(mode, input, assumptions, curr) {
  const data = `${mode}:${input.target}:${input.monthly}:${input.months}:${assumptions.baselineReturnPct}:${assumptions.crashYear}:${curr}`;
  return Buffer.byteLength(data, "utf8") <= 64 ? data : null;
}

/**
 * Read and validate the plan in a coach card callback. Callback data can be forged, so every
 * field is checked against the same limits as typed answers.
 *
 * @returns {{mode:string, input:object, assumptions:object, curr:string}|null}
 */
function parseCoachCardCallback(pattern, data) {
  const m = pattern.exec(String(data || ""));
  if (!m) return null;
  const [, mode, targetText, monthlyText, monthsText, returnText, crashText, curr] = m;
  const input = { target: Number(targetText), monthly: Number(monthlyText), months: Number(monthsText) };
  const assumptions = { baselineReturnPct: Number(returnText), crashYear: Number(crashText) };
  const within = (value, { min, max }) => Number.isFinite(value) && value >= min && value <= max;
  if (!within(input.target, COACH_LIMITS.target) || !within(input.monthly, COACH_LIMITS.monthly)) return null;
  // Any whole month is fine: a typed deadline of 7.5 years is 90 months.
  if (!within(input.months / 12, COACH_LIMITS.deadline)) return null;
  if (!within(assumptions.baselineReturnPct, COACH_ASSUMPTION_LIMITS.baselineReturnPct)) return null;
  if (!within(assumptions.crashYear, COACH_ASSUMPTION_LIMITS.crashYear)) return null;
  if (!getOwn(CURRENCIES, curr)) return null;
  return { mode, input, assumptions, curr };
}

function parseCoachAssumptionCallback(data) {
  return parseCoachCardCallback(COACH_ASSUMPTION_PATTERN, data);
}

/** @returns {{field:"target"|"monthly"|"deadline", input:object, assumptions:object, curr:string}|null} */
function parseCoachEditCallback(data) {
  const parsed = parseCoachCardCallback(COACH_EDIT_PATTERN, data);
  if (!parsed) return null;
  const { mode, input, assumptions, curr } = parsed;
  return { field: getOwn(COACH_EDIT_FIELDS, mode), input, assumptions, curr };
}

/** Rows that edit one input of a card's plan. */
function coachEditRows(input, assumptions, curr) {
  const button = (label, mode) => {
    const data = coachAssumptionCallback(mode, input, assumptions, curr);
    return data ? [Markup.button.callback(label, data)] : [];
  };
  return [
    [...button("✏️ Goal", "et"), ...button("✏️ Monthly amount", "em")],
    button("✏️ Deadline", "ed")
  ].filter((row) => row.length > 0);
}

/**
 * The "Change assumptions" card: the original and adjusted projections, the rerun plan, and
 * buttons to change it again. "Reset assumptions" shows only when something differs (#87).
 */
function buildCoachAssumptionsCard(input, assumptions, curr) {
  const comparison = coachCore.compareCoachAssumptions(input, assumptions);
  const plan = comparison ? comparison.adjusted : planCoach(input, assumptions);
  const msg =
    `⚙️ <b>${comparison ? "Changed" : "Default"} assumptions</b>: baseline ${assumptions.baselineReturnPct}%/yr, ` +
    `${COACH.crashPct}% crash at year ${assumptions.crashYear}. Illustrative, not predictions.\n\n` +
    formattingModule.buildCoachComparison(comparison, curr, { escHtml, formatMoney, CURRENCIES }) +
    buildCoachMessage(plan, curr, comparison ? { centsMode: formattingModule.coachComparisonCentsMode(comparison) } : {});
  // At a limit the button does nothing, instead of resending the same card.
  const button = (label, changed) => {
    const next = { ...assumptions, ...changed };
    const same = next.baselineReturnPct === assumptions.baselineReturnPct && next.crashYear === assumptions.crashYear;
    const data = same ? null : coachAssumptionCallback("cx", input, next, curr);
    return Markup.button.callback(label, data || "noop");
  };
  const ret = COACH_ASSUMPTION_LIMITS.baselineReturnPct;
  const crash = COACH_ASSUMPTION_LIMITS.crashYear;
  const reset = comparison ? coachAssumptionCallback("cx", input, coachCore.coachDefaultAssumptions(), curr) : null;
  const rows = [
    [
      button("Return -1%", { baselineReturnPct: Math.max(ret.min, assumptions.baselineReturnPct - 1) }),
      button("Return +1%", { baselineReturnPct: Math.min(ret.max, assumptions.baselineReturnPct + 1) })
    ],
    [
      button("Crash 1 yr earlier", { crashYear: Math.max(crash.min, assumptions.crashYear - 1) }),
      button("Crash 1 yr later", { crashYear: Math.min(crash.max, assumptions.crashYear + 1) })
    ],
    ...(reset ? [[Markup.button.callback("↩️ Reset assumptions", reset)]] : []),
    ...coachEditRows(input, assumptions, curr),
    [Markup.button.callback("🔄 New plan", "coach:new"), Markup.button.callback("✕ Close", "close")]
  ];
  return { plan, msg, kb: Markup.inlineKeyboard(rows) };
}

function buildCoachMessage(plan, curr, { centsMode } = {}) {
  return formattingModule.buildCoachMessage(plan, curr, { escHtml, formatMoney, LIMITS, CURRENCIES }, centsMode);
}

function buildCoachPrompt(step, draft, curr, error) {
  return formattingModule.buildCoachPrompt(step, draft, curr, error, { escHtml, formatMoney, COACH_LIMITS, CURRENCIES });
}

function buildCoachCurrencyNotice(curr) {
  return formattingModule.buildCoachCurrencyNotice(curr, { CURRENCIES });
}

function parseCoachField(field, text) {
  return coachCore.parseCoachField(field, text);
}

function setCoachSession(userId, coach) {
  const cur = userState.get(userId) || clampParams({});
  userState.set(userId, { ...cur, coach });
}

function clearCoachSession(userId) {
  const cur = userState.get(userId);
  if (!cur || !cur.coach) return;
  const next = { ...cur };
  delete next.coach;
  userState.set(userId, next);
}

const COACH_PRIVATE_ONLY = "DCA Coach works in private chat only. Open a chat with me and send /coach.";

// Each Cancel button carries the id of the session that asked the question, so
// a button from an earlier prompt cannot cancel a newer plan.
const COACH_CANCEL_PATTERN = /^coach:cancel:([0-9a-f]{32})$/;

function coachPromptKeyboard(sessionId) {
  return Markup.inlineKeyboard([[Markup.button.callback("✕ Cancel", `coach:cancel:${sessionId}`)]]);
}

/** The user's current /currency preference (display only; unknown values fall back to USD). */
function coachPreferredCurrency(userId) {
  const pref = (userState.get(userId) || {}).currency;
  return getOwn(CURRENCIES, pref) ? pref : "usd";
}

/**
 * Start (or restart) the guided flow. Replaces any earlier session. The
 * currency selected now is kept for the whole session, so a later /currency
 * change applies to the next plan and never relabels this one.
 */
function beginCoachSession(userId) {
  const coach = {
    id: randomUUID().replace(/-/g, ""),
    step: COACH_STEPS[0],
    currency: coachPreferredCurrency(userId),
    at: Date.now()
  };
  setCoachSession(userId, coach);
  return coach;
}

/**
 * Ask for one new value for a card's plan (#88). The session holds a copy of that card's plan,
 * so neither /currency nor another card can change it. Replaces any earlier session.
 * @param {{field:string, input:object, assumptions:object, curr:string}} card Result of parseCoachEditCallback
 */
function beginCoachEdit(userId, card) {
  const coach = {
    id: randomUUID().replace(/-/g, ""),
    step: card.field,
    currency: card.curr,
    edit: { input: { ...card.input }, assumptions: { ...card.assumptions } },
    at: Date.now()
  };
  setCoachSession(userId, coach);
  return coach;
}

/**
 * Apply one text answer to the user's coach session. An edit takes one answer, and its result
 * keeps the card's other two inputs, its assumptions and its currency.
 * @returns {{kind:"none"}|{kind:"expired", editing:boolean}
 *   |{kind:"retry", coach:object, error:string}
 *   |{kind:"ask", coach:object}
 *   |{kind:"result", input:{target:number, monthly:number, months:number}, currency:string, assumptions?:object}}
 */
function advanceCoachSession(userId, text, now = Date.now()) {
  const coach = (userState.get(userId) || {}).coach;
  if (!coach) return { kind: "none" };
  if (!COACH_STEPS.includes(coach.step) || now - coach.at > RATE_LIMIT.maxAge) {
    clearCoachSession(userId);
    return { kind: "expired", editing: Boolean(coach.edit) };
  }

  const parsed = parseCoachField(coach.step, text);
  if (!parsed.ok) return { kind: "retry", coach, error: parsed.reason };

  const currency = getOwn(CURRENCIES, coach.currency) ? coach.currency : "usd";
  if (coach.edit) {
    clearCoachSession(userId);
    const changed = coach.step === "deadline" ? "months" : coach.step;
    return {
      kind: "result",
      input: { ...coach.edit.input, [changed]: parsed.value },
      currency,
      assumptions: coach.edit.assumptions
    };
  }

  const draft = { ...coach, [coach.step]: parsed.value, at: now };
  const nextStep = COACH_STEPS[COACH_STEPS.indexOf(coach.step) + 1];
  if (nextStep) {
    draft.step = nextStep;
    setCoachSession(userId, draft);
    return { kind: "ask", coach: draft };
  }

  clearCoachSession(userId);
  return {
    kind: "result",
    input: { target: draft.target, monthly: draft.monthly, months: draft.deadline },
    currency
  };
}

/**
 * Cancel the user's coach session only if `sessionId` is the current one.
 * @returns {boolean} False when the button is stale and nothing was changed
 */
function cancelCoachSession(userId, sessionId) {
  const cur = userState.get(userId);
  if (!cur || !cur.coach || cur.coach.id !== sessionId) return false;
  clearCoachSession(userId);
  return true;
}

async function sendCoachPrompt(ctx, coach, error = null) {
  const curr = getOwn(CURRENCIES, coach.currency) ? coach.currency : "usd";
  const kb = coachPromptKeyboard(coach.id);
  await ctx.reply(buildCoachPrompt(coach.step, coach, curr, error), { parse_mode: "HTML", reply_markup: kb.reply_markup });
}

async function startCoach(ctx, userId) {
  const coach = beginCoachSession(userId);
  await sendCoachPrompt(ctx, coach);
}

function coachResultKeyboard(input, curr) {
  const defaults = coachCore.coachDefaultAssumptions();
  const change = coachAssumptionCallback("ca", input, defaults, curr);
  return Markup.inlineKeyboard([
    ...(change ? [[Markup.button.callback("⚙️ Change assumptions", change)]] : []),
    ...coachEditRows(input, defaults, curr),
    [Markup.button.callback("🔄 New plan", "coach:new"), Markup.button.callback("✕ Close", "close")]
  ]);
}

/** The card for a plan: the plain result, or the assumptions card when its assumptions were changed. */
function buildCoachResultCard(input, curr, assumptions) {
  if (assumptions && coachCore.compareCoachAssumptions(input, assumptions)) {
    return buildCoachAssumptionsCard(input, assumptions, curr);
  }
  const plan = planCoach(input);
  return { plan, msg: buildCoachMessage(plan, curr), kb: coachResultKeyboard(input, curr) };
}

async function sendCoachResult(ctx, input, curr, assumptions) {
  const { msg, kb } = buildCoachResultCard(input, curr, assumptions);
  await ctx.reply(msg, { parse_mode: "HTML", reply_markup: kb.reply_markup });
}

// /coach starts the questions; /coach <target> <monthly> <years> answers them all at once.
bot.command("coach", async (ctx) => {
  const userId = ctx.from?.id;
  if (!userId) return;
  if (isRateLimited(userId)) return;

  if (ctx.chat?.type !== "private") {
    const kb = Markup.inlineKeyboard([[Markup.button.callback("🏠 Menu", "home")]]);
    await ctx.reply(COACH_PRIVATE_ONLY, { reply_markup: kb.reply_markup });
    return;
  }

  try {
    const args = (ctx.message?.text || "").trim().split(/\s+/).slice(1);
    if (args.length === 0) {
      await startCoach(ctx, userId);
      return;
    }

    const fields = args.length === 3
      ? COACH_STEPS.map((step, i) => [step, parseCoachField(step, args[i])])
      : null;
    if (fields && fields.every(([, r]) => r.ok)) {
      const [target, monthly, months] = fields.map(([, r]) => r.value);
      clearCoachSession(userId);
      await sendCoachResult(ctx, { target, monthly, months }, coachPreferredCurrency(userId));
      return;
    }

    const kb = Markup.inlineKeyboard([[Markup.button.callback("🧭 Ask me step by step", "coach:new"), Markup.button.callback("✕ Close", "close")]]);
    const usage = "Usage: /coach 50000 300 10\n(target, monthly contribution, years)\nOr send /coach and I'll ask.";
    if (fields && fields.some(([, r]) => r.reason === "currency")) {
      await ctx.reply(`${buildCoachCurrencyNotice(coachPreferredCurrency(userId))}\n\n${escHtml(usage)}`, { parse_mode: "HTML", reply_markup: kb.reply_markup });
      return;
    }
    await ctx.reply(usage, { reply_markup: kb.reply_markup });
  } catch (e) {
    logError("COACH ERROR:", e);
    await ctx.reply("Error running coach. Try /help");
  }
});

function sendCompare(ctx, userId, etf1, etf2) {
  const preset1 = getOwn(ETF_PRESETS, etf1);
  const preset2 = getOwn(ETF_PRESETS, etf2);

  if (!preset1 || !preset2) {
    return ctx.reply("Usage: /compare voo qqq\nAvailable: voo, qqq, vti, vxus, bnd, btc");
  }

  const cur = userState.get(userId) || clampParams({});
  const years = cur.years || 10;
  const amount = Number.isFinite(cur.weeklyAmount) ? cur.weeklyAmount : DEFAULTS.weeklyAmount;
  const cadence = cur.frequency === "monthly" ? "month" : "week";
  const curr = cur.currency || "usd";

  const sim1 = simulateDCA({ ...cur, annualReturnPct: preset1.annualReturnPct, annualFeePct: preset1.annualFeePct, shockPct: preset1.typicalShock, shockYear: 3 });
  const sim2 = simulateDCA({ ...cur, annualReturnPct: preset2.annualReturnPct, annualFeePct: preset2.annualFeePct, shockPct: preset2.typicalShock, shockYear: 3 });

  const roi1 = sim1.contributed > 0 ? ((sim1.gains / sim1.contributed) * 100).toFixed(1) : "0";
  const roi2 = sim2.contributed > 0 ? ((sim2.gains / sim2.contributed) * 100).toFixed(1) : "0";

  const msg =
    `⚖️ <b>${escHtml(`Compare: ${preset1.name} vs ${preset2.name}`)}</b>\n` +
    escHtml(`${formatMoney(amount, curr)}/${cadence} for ${years} years`) + `\n\n` +
    `<b>${escHtml(preset1.name)}</b> ${escHtml(`(${preset1.annualReturnPct}% return)`)}\n` +
    escHtml(`Final: ${formatMoney(sim1.finalValue, curr)} | ROI: ${roi1}%`) + `\n` +
    escHtml(`Drawdown: ${sim1.maxDrawdownPct.toFixed(1)}%`) + `\n\n` +
    `<b>${escHtml(preset2.name)}</b> ${escHtml(`(${preset2.annualReturnPct}% return)`)}\n` +
    escHtml(`Final: ${formatMoney(sim2.finalValue, curr)} | ROI: ${roi2}%`) + `\n` +
    escHtml(`Drawdown: ${sim2.maxDrawdownPct.toFixed(1)}%`) + `\n\n` +
    compareVerdict(preset1.name, sim1.finalValue, preset2.name, sim2.finalValue, curr, "wins");

  const kb = Markup.inlineKeyboard([
    [Markup.button.callback(`▶️ ${preset1.name}`, `etf:${etf1}`), Markup.button.callback(`▶️ ${preset2.name}`, `etf:${etf2}`)],
    [Markup.button.callback("VOO vs BTC", "cmp:voo:btc"), Markup.button.callback("QQQ vs VTI", "cmp:qqq:vti")],
    [Markup.button.callback("✕ Close", "close")]
  ]);

  return ctx.reply(msg, { parse_mode: "HTML", reply_markup: kb.reply_markup });
}

async function sendScenarioCompare(ctx, userId, leftParams, rightParams) {
  const cur = userState.get(userId) || clampParams({});
  const curr = cur.currency || "usd";

  const left = simulateDCA({ ...cur, ...leftParams });
  const right = simulateDCA({ ...cur, ...rightParams });

  const leftRoi = left.contributed > 0 ? ((left.gains / left.contributed) * 100).toFixed(1) : "0.0";
  const rightRoi = right.contributed > 0 ? ((right.gains / right.contributed) * 100).toFixed(1) : "0.0";

  const leftLabel = `A (${left.params.annualReturnPct}%)`;
  const rightLabel = `B (${right.params.annualReturnPct}%)`;
  const chart = quickCompareChartUrl(left.series, right.series, leftLabel, rightLabel);

  const msg =
    `⚖️ <b>Scenario Compare</b>\n` +
    escHtml(`A: ${formatMoney(left.params.weeklyAmount, curr)}/wk, ${left.params.years}y, ${left.params.annualReturnPct}%`) + `\n` +
    escHtml(`B: ${formatMoney(right.params.weeklyAmount, curr)}/wk, ${right.params.years}y, ${right.params.annualReturnPct}%`) + `\n\n` +
    `<b>Scenario A</b>\n` +
    escHtml(`Final: ${formatMoney(left.finalValue, curr)} | ROI: ${leftRoi}%`) + `\n` +
    escHtml(`Drawdown: ${left.maxDrawdownPct.toFixed(1)}%`) + `\n\n` +
    `<b>Scenario B</b>\n` +
    escHtml(`Final: ${formatMoney(right.finalValue, curr)} | ROI: ${rightRoi}%`) + `\n` +
    escHtml(`Drawdown: ${right.maxDrawdownPct.toFixed(1)}%`) + `\n\n` +
    compareVerdict("Scenario A", left.finalValue, "Scenario B", right.finalValue, curr, "ahead");

  const kb = Markup.inlineKeyboard([
    [Markup.button.callback("▶️ Run Scenario A", simCallbackData(left.params.weeklyAmount, left.params.years, left.params.annualReturnPct))],
    [Markup.button.callback("▶️ Run Scenario B", simCallbackData(right.params.weeklyAmount, right.params.years, right.params.annualReturnPct))],
    [Markup.button.callback("✕ Close", "close")]
  ]);

  try {
    return await ctx.replyWithPhoto(chart, { caption: msg, parse_mode: "HTML", reply_markup: kb.reply_markup });
  } catch (e) {
    logError("COMPARE PHOTO SEND FAILED:", e);
    return replyWithChartFallback(ctx, chart, msg, { reply_markup: kb.reply_markup });
  }
}

// Compare two ETFs/scenarios side by side
bot.command("compare", async (ctx) => {
  const userId = ctx.from?.id;
  if (!userId) return;
  if (isRateLimited(userId)) return;

  const parsed = parseCompareCommand(ctx.message?.text || "/compare voo qqq");

  if (parsed.kind === "etf") {
    await sendCompare(ctx, userId, parsed.etf1, parsed.etf2);
  } else if (parsed.kind === "scenario") {
    await sendScenarioCompare(ctx, userId, parsed.left, parsed.right);
  } else {
    await ctx.reply(
      "Usage:\n/compare voo qqq\n/compare 100 10 8 vs 100 10 12\n\nAvailable ETFs: voo, qqq, vti, vxus, bnd, btc"
    );
    return;
  }

  const cur = userState.get(userId) || clampParams({});
  userState.set(userId, { ...cur, lastSource: "compare" });
});

// Monthly mode toggle
bot.command("monthly", async (ctx) => {
  const userId = ctx.from?.id;
  if (!userId) return;
  if (isRateLimited(userId)) return;

  const cur = userState.get(userId) || clampParams({});
  const newFreq = cur.frequency === "monthly" ? "weekly" : "monthly";
  await renderCard(ctx, userId, { ...cur, frequency: newFreq }, { source: "monthly" });
});

// Currency selection
bot.command("currency", async (ctx) => {
  const userId = ctx.from?.id;
  if (!userId) return;
  if (isRateLimited(userId)) return;

  const msg =
    `💱 <b>Select Currency</b>\n\n` +
    `Choose your preferred currency for displaying amounts:`;

  const cur = userState.get(userId) || clampParams({});
  const currentCurrency = cur.currency || "usd";

  const kb = Markup.inlineKeyboard([
    [
      Markup.button.callback(currentCurrency === "usd" ? "✓ $ USD" : "$ USD", "cur:usd"),
      Markup.button.callback(currentCurrency === "eur" ? "✓ € EUR" : "€ EUR", "cur:eur"),
      Markup.button.callback(currentCurrency === "chf" ? "✓ CHF" : "CHF", "cur:chf")
    ],
    [Markup.button.callback("🏠 Menu", "home")]
  ]);

  await ctx.reply(msg, { parse_mode: "HTML", reply_markup: kb.reply_markup });
});

// Portfolio Mix - combine multiple ETFs
// Usage: /mix 60 voo 40 bnd OR /mix 70 voo 20 qqq 10 bnd
bot.command("mix", async (ctx) => {
  const userId = ctx.from?.id;
  if (!userId) return;
  if (isRateLimited(userId)) return;

  const args = (ctx.message?.text || "").trim().split(/\s+/).slice(1);

  // Parse pairs of: percentage etfname (validated, merged and rescaled to 100%)
  const pairs = [];
  for (let i = 0; i < args.length; i += 2) {
    pairs.push({ pct: toNum(args[i], 0), name: String(args[i + 1] || "").toLowerCase() });
  }
  let allocations = normalizeMixAllocations(pairs);

  // Default to 60/40 VOO/BND if no valid input
  if (allocations.length === 0) {
    allocations = normalizeMixAllocations([{ pct: 60, name: "voo" }, { pct: 40, name: "bnd" }]);
  }

  await renderMixSummary(ctx, userId, allocations);
});

// ETF commands - show list or simulate specific ETF
bot.command("etf", async (ctx) => {
  const userId = ctx.from?.id;
  if (!userId) return;
  if (isRateLimited(userId)) return;

  const args = (ctx.message?.text || "").trim().split(/\s+/);
  const etfName = args[1]?.toLowerCase();

  // If specific ETF requested
  const etf = getOwn(ETF_PRESETS, etfName);
  if (etf) {
    const cur = userState.get(userId) || clampParams({});
    await renderCard(ctx, userId, {
      ...cur,
      annualReturnPct: etf.annualReturnPct,
      annualFeePct: etf.annualFeePct,
      shockPct: etf.typicalShock,
      shockYear: Math.min(cur.years || 10, 3)
    }, { source: "etf", etfKey: etfName });
    return;
  }

  // Show ETF list with explanation
  let msg = "📈 <b>What are ETFs?</b>\n";
  msg += "ETFs (Exchange-Traded Funds) are baskets of stocks you can buy with one purchase. ";
  msg += "Instead of picking individual stocks, you buy the whole market.\n\n";
  msg += "<b>Popular ETFs for DCA investing:</b>\n\n";
  for (const [key, etf] of Object.entries(ETF_PRESETS)) {
    msg += `<b>/${escHtml(key.toUpperCase())}</b> - ${escHtml(etf.fullName)}\n`;
    msg += `📊 ${etf.annualReturnPct}% avg return | 💰 ${etf.annualFeePct}% fee | 📉 ${etf.typicalShock}% typical crash\n`;
    msg += `<i>${escHtml(etf.description)}</i>\n\n`;
  }
  msg += "⚠️ <i>Past performance ≠ future results. This is for education only.</i>\n\n";
  msg += "👆 Tap an ETF to simulate:";

  const kb = Markup.inlineKeyboard([
    [
      Markup.button.callback("VOO", "etf:voo"),
      Markup.button.callback("QQQ", "etf:qqq"),
      Markup.button.callback("VTI", "etf:vti")
    ],
    [
      Markup.button.callback("VXUS", "etf:vxus"),
      Markup.button.callback("BND", "etf:bnd"),
      Markup.button.callback("BTC", "etf:btc")
    ],
    [
      Markup.button.callback("❓ Help", "showhelp"),
      Markup.button.callback("✕ Close", "close")
    ]
  ]);

  await ctx.reply(msg, { parse_mode: "HTML", reply_markup: kb.reply_markup });
});

// Individual ETF commands
for (const etfKey of Object.keys(ETF_PRESETS)) {
  bot.command(etfKey, async (ctx) => {
    const userId = ctx.from?.id;
    if (!userId) return;
    if (isRateLimited(userId)) return;

    const etf = ETF_PRESETS[etfKey];
    const cur = userState.get(userId) || clampParams({});
    await renderCard(ctx, userId, {
      ...cur,
      annualReturnPct: etf.annualReturnPct,
      annualFeePct: etf.annualFeePct,
      shockPct: etf.typicalShock,
      shockYear: Math.min(cur.years || 10, 3)
    }, { source: "etf", etfKey });
  });
}

// ─────────────────────────────────────────────────────────────────────────────
// Button Actions
// ─────────────────────────────────────────────────────────────────────────────

bot.action("noop", async (ctx) => {
  try {
    await ctx.answerCbQuery("Turn shock on first");
  } catch {}
});

// Currency selection handler
bot.action(/^cur:(\w+)$/, async (ctx) => {
  const userId = ctx.from?.id;
  if (!userId) return;

  const newCurrency = ctx.match[1];
  if (!getOwn(CURRENCIES, newCurrency)) {
    try { await ctx.answerCbQuery("Unknown currency"); } catch {}
    return;
  }

  const cur = userState.get(userId) || clampParams({});
  userState.set(userId, { ...cur, currency: newCurrency });

  const currencyInfo = CURRENCIES[newCurrency];
  try { await ctx.answerCbQuery(`Switched to ${currencyInfo.name}`); } catch {}

  // Update the message to show the new selection
  const msg =
    `💱 <b>Currency: ${escHtml(currencyInfo.name)}</b>\n\n` +
    escHtml(`All amounts will now be shown in ${currencyInfo.symbol}`) + `\n\n` +
    `<i>Note: This is for display only - no conversion is applied.</i>`;

  const kb = Markup.inlineKeyboard([
    [
      Markup.button.callback(newCurrency === "usd" ? "✓ $ USD" : "$ USD", "cur:usd"),
      Markup.button.callback(newCurrency === "eur" ? "✓ € EUR" : "€ EUR", "cur:eur"),
      Markup.button.callback(newCurrency === "chf" ? "✓ CHF" : "CHF", "cur:chf")
    ],
    [Markup.button.callback("🏠 Menu", "home")]
  ]);

  try {
    await ctx.editMessageText(msg, { parse_mode: "HTML", reply_markup: kb.reply_markup });
  } catch {
    await ctx.reply(msg, { parse_mode: "HTML", reply_markup: kb.reply_markup });
  }
});

bot.action("close", async (ctx) => {
  try { await ctx.answerCbQuery(); } catch {}

  // Delete the current message and show the shared home menu.
  try { await ctx.deleteMessage(); } catch {}

  await replyWithWelcomeMenu(ctx);
});

bot.action("coach:new", async (ctx) => {
  const userId = ctx.from?.id;
  if (!userId) return;
  if (isRateLimited(userId, RATE_LIMIT.button)) return;
  try { await ctx.answerCbQuery(); } catch {}
  if (ctx.chat?.type !== "private") return;
  await startCoach(ctx, userId);
});

/** Telegram refuses an edit that changes nothing, for example after a second tap on the same button. */
function isNotModifiedError(err) {
  return /message is not modified/i.test(errorText(err));
}

// "ca:" sends a new card from a result, so the result stays as it was; "cx:" edits that card.
bot.action(COACH_ASSUMPTION_PATTERN, async (ctx) => {
  const userId = ctx.from?.id;
  if (!userId) return;
  if (isRateLimited(userId, RATE_LIMIT.button)) return;
  if (ctx.chat?.type !== "private") {
    try { await ctx.answerCbQuery(); } catch {}
    return;
  }
  const parsed = parseCoachAssumptionCallback(ctx.match[0]);
  if (!parsed) {
    try { await ctx.answerCbQuery("This plan can't be changed. Send /coach for a new one."); } catch {}
    return;
  }
  try { await ctx.answerCbQuery(); } catch {}
  const { msg, kb } = buildCoachAssumptionsCard(parsed.input, parsed.assumptions, parsed.curr);
  const options = { parse_mode: "HTML", reply_markup: kb.reply_markup };
  if (parsed.mode === "cx") {
    try {
      await ctx.editMessageText(msg, options);
      return;
    } catch (err) {
      if (isNotModifiedError(err)) return; // The card already shows this.
      // The card is too old to edit: send it instead.
    }
  }
  await ctx.reply(msg, options);
});

// Edit one input: asks for the new value, then sends a new card, so the edited card stays as it was.
bot.action(COACH_EDIT_PATTERN, async (ctx) => {
  const userId = ctx.from?.id;
  if (!userId) return;
  if (isRateLimited(userId, RATE_LIMIT.button)) return;
  if (ctx.chat?.type !== "private") {
    try { await ctx.answerCbQuery(); } catch {}
    return;
  }
  const card = parseCoachEditCallback(ctx.match[0]);
  if (!card) {
    try { await ctx.answerCbQuery("This plan can't be changed. Send /coach for a new one."); } catch {}
    return;
  }
  try { await ctx.answerCbQuery(); } catch {}
  await sendCoachPrompt(ctx, beginCoachEdit(userId, card));
});

bot.action(COACH_CANCEL_PATTERN, async (ctx) => {
  const userId = ctx.from?.id;
  if (!userId) return;
  const editing = Boolean(userState.get(userId)?.coach?.edit);
  if (!cancelCoachSession(userId, ctx.match[1])) {
    try { await ctx.answerCbQuery("That prompt is no longer active. Use the latest message, or send /coach."); } catch {}
    return;
  }
  try { await ctx.answerCbQuery(); } catch {}

  const kb = Markup.inlineKeyboard([[Markup.button.callback("🏠 Menu", "home")]]);
  const options = { reply_markup: kb.reply_markup };
  const text = editing ? "Edit cancelled. Your plan is unchanged." : "DCA Coach cancelled.";
  try {
    await ctx.editMessageText(text, options);
  } catch {
    await ctx.reply(text, options);
  }
});

bot.action("home", async (ctx) => {
  try { await ctx.answerCbQuery(); } catch {}
  await replyWithWelcomeMenu(ctx);
});

bot.action("run:default", async (ctx) => {
  const userId = ctx.from?.id;
  if (!userId) return;
  if (isRateLimited(userId, RATE_LIMIT.button)) return;
  await renderCard(ctx, userId, PRESETS.base, { source: "preset" });
});

bot.action(/^preset:(.+)$/, async (ctx) => {
  const userId = ctx.from?.id;
  if (!userId) return;
  if (isRateLimited(userId, RATE_LIMIT.button)) return;

  const preset = getOwn(PRESETS, ctx.match[1]);
  if (preset) {
    return renderCard(ctx, userId, preset, { source: "preset" });
  }

  try {
    await ctx.answerCbQuery();
  } catch {}
});

bot.action(/^etf:(.+)$/, async (ctx) => {
  const userId = ctx.from?.id;
  if (!userId) return;
  if (isRateLimited(userId, RATE_LIMIT.button)) return;

  const etfKey = ctx.match[1];
  const etf = getOwn(ETF_PRESETS, etfKey);
  if (!etf) {
    try { await ctx.answerCbQuery("Unknown ETF"); } catch {}
    return;
  }

  const cur = userState.get(userId) || clampParams({});
  await renderCard(ctx, userId, {
    ...cur,
    annualReturnPct: etf.annualReturnPct,
    annualFeePct: etf.annualFeePct,
    shockPct: etf.typicalShock,
    shockYear: Math.min(cur.years || 10, 3)
  }, { source: "etf", etfKey });
});

bot.action(/^years:([+-]\d+)$/, async (ctx) => {
  const userId = ctx.from?.id;
  if (!userId) return;
  if (isRateLimited(userId, RATE_LIMIT.button)) return;

  const cur = userState.get(userId) || clampParams({});
  const delta = Number(ctx.match[1]);
  await renderCard(ctx, userId, { ...cur, years: (cur.years || 0) + delta });
});

bot.action(/^ret:([+-]\d+)$/, async (ctx) => {
  const userId = ctx.from?.id;
  if (!userId) return;
  if (isRateLimited(userId, RATE_LIMIT.button)) return;

  const cur = userState.get(userId) || clampParams({});
  const delta = Number(ctx.match[1]);
  await renderCard(ctx, userId, { ...cur, annualReturnPct: (cur.annualReturnPct || 0) + delta });
});

bot.action(/^amt:([+-]\d+)$/, async (ctx) => {
  const userId = ctx.from?.id;
  if (!userId) return;
  if (isRateLimited(userId, RATE_LIMIT.button)) return;

  const cur = userState.get(userId) || clampParams({});
  const delta = Number(ctx.match[1]);
  await renderCard(ctx, userId, { ...cur, weeklyAmount: clamp((cur.weeklyAmount || 0) + delta, LIMITS.weeklyAmount.min, LIMITS.weeklyAmount.max) });
});

bot.action(/^shockpct:([+-]\d+)$/, async (ctx) => {
  const userId = ctx.from?.id;
  if (!userId) return;
  if (isRateLimited(userId, RATE_LIMIT.button)) return;

  const cur = userState.get(userId) || clampParams({});
  if (cur.shockPct === null) {
    try { await ctx.answerCbQuery("Turn shock on first"); } catch {}
    return;
  }
  const delta = Number(ctx.match[1]);
  const newShock = Math.max(-95, Math.min(0, (cur.shockPct || -30) + delta));
  await renderCard(ctx, userId, { ...cur, shockPct: newShock });
});

bot.action("shock:toggle", async (ctx) => {
  const userId = ctx.from?.id;
  if (!userId) return;
  if (isRateLimited(userId, RATE_LIMIT.button)) return;

  const cur = userState.get(userId) || clampParams({});
  const shockOn = cur.shockPct !== null && cur.shockYear !== null;

  if (shockOn) return renderCard(ctx, userId, { ...cur, shockPct: null, shockYear: null });

  return renderCard(ctx, userId, { ...cur, shockPct: -30, shockYear: Math.min(cur.years || 10, 3) });
});

bot.action(/^shockyear:([+-]\d+)$/, async (ctx) => {
  const userId = ctx.from?.id;
  if (!userId) return;
  if (isRateLimited(userId, RATE_LIMIT.button)) return;

  const cur = userState.get(userId);
  if (!cur || cur.shockPct === null || cur.shockYear === null) {
    try {
      await ctx.answerCbQuery("Turn shock on first");
    } catch {}
    return;
  }

  const delta = Number(ctx.match[1]);
  await renderCard(ctx, userId, { ...cur, shockYear: (cur.shockYear || 0) + delta });
});

bot.action(/^share:([0-9a-f]{32})$/, async (ctx) => {
  const userId = ctx.from?.id;
  if (!userId) return;
  if (isRateLimited(userId, RATE_LIMIT.button)) return;

  const snapshot = getShareSnapshot(ctx.match[1], userId);
  if (snapshot.status !== "ok") {
    const message = snapshot.status === "forbidden"
      ? "Only the person who created this result can share it."
      : "This result expired. Run a new simulation to share.";
    try {
      await ctx.answerCbQuery(message);
    } catch {}
    return;
  }
  const cur = snapshot.params;

  // Run simulation to get actual results
  const sim = simulateDCA(cur);
  const roi = sim.contributed > 0 ? ((sim.gains / sim.contributed) * 100).toFixed(1) : "0.0";
  const curr = cur.currency || "usd";

  const cmd = buildDcaCommand(cur);

  const freqLabel = cur.frequency === "monthly" ? "month" : "week";
  const shockInfo = cur.shockPct !== null ? ` with ${cur.shockPct}% crash` : "";

  // Twitter share text
  const summaryLine = buildScenarioSummary(sim, curr, freqLabel);
  const tweetText = encodeURIComponent(
    `📈 If I invest ${formatMoney(cur.weeklyAmount, curr)}/${freqLabel} for ${cur.years} years at ${cur.annualReturnPct}% return${shockInfo}:\n\n` +
    `${summaryLine}\n\n` +
    `💰 Final: ${formatMoney(sim.finalValue, curr)}\n` +
    `✅ Gains: ${formatMoney(sim.gains, curr)} (${roi}% ROI)\n\n` +
    `Try it: t.me/dcashockbot`
  );
  const twitterUrl = `https://twitter.com/intent/tweet?text=${tweetText}`;

  const msg =
    `📊 <b>Share Your Simulation</b>\n\n` +
    escHtml(summaryLine) + `\n\n` +
    escHtml(`${formatMoney(cur.weeklyAmount, curr)}/${freqLabel} for ${cur.years} years at ${cur.annualReturnPct}%${shockInfo}`) + `\n\n` +
    escHtml(`💰 Contributed: ${formatMoney(sim.contributed, curr)}`) + `\n` +
    escHtml(`📈 Final: ${formatMoney(sim.finalValue, curr)}`) + `\n` +
    escHtml(`✅ Gains: ${formatMoney(sim.gains, curr)} (${roi}% ROI)`) + `\n` +
    escHtml(`📉 Max Drawdown: ${sim.maxDrawdownPct.toFixed(1)}%`) + `\n\n` +
    `<b>Command:</b>\n<code>${escHtml(cmd)}</code>`;

  const kb = Markup.inlineKeyboard([
    [Markup.button.url("🐦 Share on Twitter", twitterUrl)],
    [Markup.button.callback("✕ Close", "close")]
  ]);

  await ctx.reply(msg, { parse_mode: "HTML", reply_markup: kb.reply_markup });

  try {
    await ctx.answerCbQuery();
  } catch {}
});

// Old cards created before snapshot IDs were introduced must expire safely;
// they must never fall back to the user's most recent simulation.
bot.action("share", async (ctx) => {
  const userId = ctx.from?.id;
  if (userId && isRateLimited(userId, RATE_LIMIT.button)) return;
  try {
    await ctx.answerCbQuery("This result expired. Run a new simulation to share.");
  } catch {}
});

bot.action("save", async (ctx) => {
  const userId = ctx.from?.id;
  if (!userId) return;

  const cur = userState.get(userId);
  if (!cur) {
    try { await ctx.answerCbQuery("Run a sim first"); } catch {}
    return;
  }

  const { savedScenario, lastSource, lastEtf, ...params } = cur;
  userState.set(userId, { ...cur, savedScenario: { ...params } });

  try { await ctx.answerCbQuery("Saved for this session only"); } catch {}
});

bot.action("runsaved", async (ctx) => {
  const userId = ctx.from?.id;
  if (!userId) return;
  if (isRateLimited(userId, RATE_LIMIT.button)) return;

  const cur = userState.get(userId);
  if (!cur?.savedScenario) {
    try { await ctx.answerCbQuery("No saved scenario"); } catch {}
    return;
  }

  await renderCard(ctx, userId, cur.savedScenario, { source: "saved" });
});

bot.action(/^journey:compare:(\w+):(\w+)$/, async (ctx) => {
  const userId = ctx.from?.id;
  if (!userId) return;
  if (isRateLimited(userId, RATE_LIMIT.button)) return;
  try { await ctx.answerCbQuery(); } catch {}

  const etf1 = ctx.match[1];
  const etf2 = ctx.match[2];
  await sendCompare(ctx, userId, etf1, etf2);
  const cur = userState.get(userId) || clampParams({});
  userState.set(userId, { ...cur, lastSource: "compare" });
});

bot.action(/^journey:goal:(\d+)$/, async (ctx) => {
  const userId = ctx.from?.id;
  if (!userId) return;
  if (isRateLimited(userId, RATE_LIMIT.button)) return;
  try { await ctx.answerCbQuery(); } catch {}

  await sendGoal(ctx, userId, Number(ctx.match[1]), 20, 10);
  const cur = userState.get(userId) || clampParams({});
  userState.set(userId, { ...cur, lastSource: "goal" });
});

// Goal preset buttons
bot.action(/^goal:(\d+)$/, async (ctx) => {
  const userId = ctx.from?.id;
  if (!userId) return;
  if (isRateLimited(userId, RATE_LIMIT.button)) return;
  try { await ctx.answerCbQuery(); } catch {}

  const target = Number(ctx.match[1]);
  const years = 20;
  const annualReturn = 10;
  await sendGoal(ctx, userId, target, years, annualReturn);
  const cur = userState.get(userId) || clampParams({});
  userState.set(userId, { ...cur, lastSource: "goal" });
});

// Simulate from goal
bot.action(SIM_CALLBACK_PATTERN, async (ctx) => {
  const userId = ctx.from?.id;
  if (!userId) return;
  if (isRateLimited(userId, RATE_LIMIT.button)) return;
  try { await ctx.answerCbQuery(); } catch {}

  const weekly = Number(ctx.match[1]);
  const years = Number(ctx.match[2]);
  const ret = Number(ctx.match[3]);

  await renderCard(ctx, userId, { weeklyAmount: weekly, years, annualReturnPct: ret, shockPct: null, shockYear: null }, { source: "goal" });
});

// Compare preset buttons
bot.action(/^cmp:(\w+):(\w+)$/, async (ctx) => {
  const userId = ctx.from?.id;
  if (!userId) return;
  if (isRateLimited(userId, RATE_LIMIT.button)) return;
  try { await ctx.answerCbQuery(); } catch {}

  const etf1 = ctx.match[1];
  const etf2 = ctx.match[2];
  await sendCompare(ctx, userId, etf1, etf2);
  const cur = userState.get(userId) || clampParams({});
  userState.set(userId, { ...cur, lastSource: "compare" });
});

// Portfolio Mix preset buttons
bot.action(/^mix:(\d+)(\w+)-(\d+)(\w+)(?:-(\d+)(\w+))?$/, async (ctx) => {
  const userId = ctx.from?.id;
  if (!userId) return;
  if (isRateLimited(userId, RATE_LIMIT.button)) return;
  try { await ctx.answerCbQuery(); } catch {}

  // Parse allocation: e.g., "60voo-40bnd" or "50voo-30qqq-20bnd"
  const allocations = [];
  allocations.push({ pct: Number(ctx.match[1]), name: ctx.match[2] });
  allocations.push({ pct: Number(ctx.match[3]), name: ctx.match[4] });
  if (ctx.match[5] && ctx.match[6]) {
    allocations.push({ pct: Number(ctx.match[5]), name: ctx.match[6] });
  }

  const validAllocs = normalizeMixAllocations(allocations);
  if (validAllocs.length === 0) return;

  await renderMixSummary(ctx, userId, validAllocs);
});

// Mix amount/years adjustment handlers
/** The mix contribution after an amount button: 0 stays a real amount, only a missing one starts from the default. */
function adjustMixAmount(currentAmount, delta) {
  const base = Number.isFinite(currentAmount) ? currentAmount : DEFAULTS.weeklyAmount;
  return clamp(base + delta, LIMITS.weeklyAmount.min, LIMITS.weeklyAmount.max);
}

bot.action(/^mix:amt:([+-]\d+):(.+)$/, async (ctx) => {
  const userId = ctx.from?.id;
  if (!userId) return;
  if (isRateLimited(userId, RATE_LIMIT.button)) return;
  try { await ctx.answerCbQuery(); } catch {}

  const delta = Number(ctx.match[1]);
  const mixShort = ctx.match[2];

  const cur = userState.get(userId) || clampParams({});
  const newAmount = adjustMixAmount(cur.weeklyAmount, delta);
  userState.set(userId, { ...cur, weeklyAmount: newAmount });

  const allocationsAmt = parseMixShortAllocations(mixShort);
  if (allocationsAmt.length === 0) return;

  await renderMixSummary(ctx, userId, allocationsAmt, {
    edit: true,
    keyboardOptions: { amountButtonsWithDollar: false }
  });
});

bot.action(/^mix:yrs:([+-]\d+):(.+)$/, async (ctx) => {
  const userId = ctx.from?.id;
  if (!userId) return;
  if (isRateLimited(userId, RATE_LIMIT.button)) return;
  try { await ctx.answerCbQuery(); } catch {}

  const delta = Number(ctx.match[1]);
  const mixShort = ctx.match[2];

  const cur = userState.get(userId) || clampParams({});
  const newYears = clamp((cur.years || 10) + delta, 1, LIMITS.years.max);
  userState.set(userId, { ...cur, years: newYears });

  const allocations = parseMixShortAllocations(mixShort);
  if (allocations.length === 0) return;

  await renderMixSummary(ctx, userId, allocations, {
    edit: true,
    keyboardOptions: { amountButtonsWithDollar: false }
  });
});

// Mix full simulation (shows chart)
bot.action(/^mix:run:(.+)$/, async (ctx) => {
  const userId = ctx.from?.id;
  if (!userId) return;
  if (isRateLimited(userId, RATE_LIMIT.button)) return;

  const cur = userState.get(userId);
  if (!cur) {
    try { await ctx.answerCbQuery("Run /mix first"); } catch {}
    return;
  }

  const params = mixRunParams(ctx.match[1], cur);
  if (!params) {
    try { await ctx.answerCbQuery("Run /mix first"); } catch {}
    return;
  }
  userState.set(userId, params);
  await renderCard(ctx, userId, params, { source: "mix" });
});

// DCA Coach answers. Anything else falls through to the catch-all below.
bot.on("text", async (ctx, next) => {
  const userId = ctx.from?.id;
  const text = ctx.message?.text || "";
  const coach = userId ? (userState.get(userId) || {}).coach : null;
  if (!coach || ctx.chat?.type !== "private" || text.startsWith("/")) return next();
  if (isRateLimited(userId)) return;

  try {
    const step = advanceCoachSession(userId, text);
    if (step.kind === "expired") {
      const kb = Markup.inlineKeyboard([[Markup.button.callback("🧭 Start again", "coach:new"), Markup.button.callback("🏠 Menu", "home")]]);
      const expired = step.editing
        ? "That edit expired and your plan is unchanged. Tap the edit button on its card again, or send /coach."
        : "That coach session expired. Start again with /coach.";
      await ctx.reply(expired, { reply_markup: kb.reply_markup });
    } else if (step.kind === "retry") {
      await sendCoachPrompt(ctx, step.coach, step.error);
    } else if (step.kind === "ask") {
      await sendCoachPrompt(ctx, step.coach);
    } else if (step.kind === "result") {
      await sendCoachResult(ctx, step.input, step.currency, step.assumptions);
    }
  } catch (e) {
    logError("COACH ERROR:", e);
    clearCoachSession(userId);
    await ctx.reply("Error running coach. Try /coach again.");
  }
});

// Catch-all so you always get some response
bot.on("text", async (ctx) => {
  const t = ctx.message?.text || "";
  if (t.startsWith("/")) return;
  await ctx.reply("Type /help or /dca 100 10 8");
});

bot.catch((err, ctx) => logError(`BOT ERROR (${ctx?.updateType || "unknown"}):`, err));

// ─────────────────────────────────────────────────────────────────────────────
// Startup & Graceful Shutdown
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Gracefully shutdown the bot and clean up resources
 * @param {string} signal - The signal that triggered shutdown
 */
function gracefulShutdown(signal) {
  console.log(`\nReceived ${signal}. Shutting down gracefully...`);

  // Stop the cleanup timer
  clearInterval(cleanupTimer);

  // Stop the bot
  bot.stop(signal);

  console.log("Bot stopped. Goodbye!");
  process.exit(0);
}

// Handle shutdown signals
process.once("SIGINT", () => gracefulShutdown("SIGINT"));
process.once("SIGTERM", () => gracefulShutdown("SIGTERM"));

async function start() {
  // Avoid polling conflicts and webhook leftovers
  await bot.telegram.deleteWebhook().catch(() => {});
  await bot.launch();
  console.log("Bot running with long polling");
  console.log(`Cleanup interval: ${RATE_LIMIT.cleanupInterval / 1000}s | Session max age: ${RATE_LIMIT.maxAge / 1000}s`);
}

// Only start bot when running directly (not when imported for testing).
// Catch the rejection so a failed launch cannot dump the error object.
if (!isTestMode) {
  start().catch((err) => {
    logError("STARTUP FAILED:", err);
    process.exit(1);
  });
}

// ─────────────────────────────────────────────────────────────────────────────
// Module Exports (for testing)
// ─────────────────────────────────────────────────────────────────────────────

module.exports = {
  // Constants
  PRESETS,
  ETF_PRESETS,
  DEFAULTS,
  LIMITS,
  RATE_LIMIT,
  FLOOD_LIMIT,
  GOAL_LIMITS,
  CURRENCIES,

  // Utility functions
  toNum,
  clamp,
  escHtml,
  getOwn,

  // Abuse protection & session lifecycle
  isFlooding,
  isRateLimited,
  cleanupStaleSessions,
  userState,
  shareSnapshots,
  SHARE_SNAPSHOT_TTL_MS,
  rememberShareSnapshot,
  getShareSnapshot,
  lastCall,
  floodState,
  resolveBotToken,
  redactSecrets,
  rememberCardOwner,
  callbackDecision,
  trackOwnedReplies,
  quickChartUrl,
  quickCompareChartUrl,

  // Goal calculator
  computeGoal,
  sendGoal,
  sendCompare,
  sendScenarioCompare,
  simCallbackData,
  adjustMixAmount,
  SIM_CALLBACK_PATTERN,

  // DCA Coach
  COACH,
  COACH_LIMITS,
  COACH_ASSUMPTION_LIMITS,
  coachResultKeyboard,
  coachAssumptionCallback,
  parseCoachAssumptionCallback,
  buildCoachAssumptionsCard,
  parseCoachEditCallback,
  buildCoachResultCard,
  isNotModifiedError,
  beginCoachEdit,
  COACH_CANCEL_PATTERN,
  planCoach,
  parseCoachField,
  buildCoachMessage,
  buildCoachPrompt,
  buildCoachCurrencyNotice,
  coachPromptKeyboard,
  beginCoachSession,
  advanceCoachSession,
  coachPreferredCurrency,
  cancelCoachSession,

  // Financial calculations
  weeklyRateFromAnnual,
  weeklyFeeFactorFromAnnual,
  clampParams,

  // Simulation
  simulateDCA,

  // Parsing
  parseDcaCommand,
  parseCompareCommand,
  parseMixShortAllocations,
  normalizeMixAllocations,
  buildMixSimulationState,
  renderMixSummary,
  mixRunParams,
  buildWelcomeMenu,
  replyWithWelcomeMenu,
  keyboardFor,
  buildMixControlsKeyboard,
  formatMoney,
  HELP_QUICK_ETF_TEXT,
  HELP_ETF_RETURNS_TEXT
};

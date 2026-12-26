// Per-user settings (L5): risk limits, display preferences and the desk watchlist.
//
// The mid-session ratchet: while a session is active (the market is open and you have traded or are watching
// today, or the day is locked), a change that makes a limit stricter applies at once, and one that loosens it
// waits for the next XNYS session. Session dates are always ET; the display time zone never touches them.
import { effectiveRiskProfile } from './risk.js'
import { UNIVERSE } from './feedState.js'
import { validateSymbol, requestBackfill, capabilitiesFor, normalize, DAILY_NEW_BACKFILLS } from './symbols.js'
import { simulationSession, simulationSessionDateAt, isSimulationTradingDay } from '../execution/simulation/calendar.js'
import { DeskError } from './deskError.js'

export class SettingsError extends DeskError {
  constructor(message, code, statusCode = 400, field = null) { super(message, code, statusCode, { field: field ?? undefined }); this.field = field }
}

// [min, max, stricter direction]. Money in cents.
export const RISK_BOUNDS = Object.freeze({
  riskPerTradeCents: [1_000, 5_000_000, 'lower'],
  dailyLossLimitCents: [1_000, 25_000_000, 'lower'],
  maxTradesPerDay: [1, 20, 'lower'],
  maxConsecutiveLosses: [1, 10, 'lower'],
  maxConcurrentPositions: [1, 10, 'lower'],
  cooldownMinutes: [0, 60, 'higher'],
  closeOutMinutesBeforeClose: [0, 60, 'higher'],
  slippageBps: [0, 50, 'higher'],
})
const RISK_KEYS = Object.keys(RISK_BOUNDS)
const LABEL = {
  riskPerTradeCents: 'Risk per trade', dailyLossLimitCents: 'Daily loss limit', maxTradesPerDay: 'Trades per day',
  maxConsecutiveLosses: 'Losses in a row', maxConcurrentPositions: 'Trades watched at once', cooldownMinutes: 'Step-back minutes',
  closeOutMinutesBeforeClose: 'Close-out minutes before the bell', slippageBps: 'Slippage allowance',
}
export const CURATED_ZONES = Object.freeze(['America/New_York', 'America/Chicago', 'America/Denver', 'America/Los_Angeles'])
// A user's own stocks beyond the core desk. Server-side setting; the app reads it from /v2/settings limits.
export function userSymbolLimit(env = process.env) {
  const n = Number.parseInt(env.V2_MAX_USER_SYMBOLS ?? '', 10)
  return Number.isInteger(n) && n >= 0 && n <= 50 ? n : 10
}
export const MAX_USER_SYMBOLS = userSymbolLimit()
export const MAX_WATCHLIST = UNIVERSE.length + MAX_USER_SYMBOLS
export const STREAM_ELIGIBLE = 10 // the first 10 can hold a live-stream slot; 11–15 are radar, polled when opened in Live
export const WATCHLIST_WRITES = { max: 10, windowMs: 10 * 60_000 }
const PREF_DEFAULTS = { displayTimezone: 'America/Chicago', soundEnabled: true, browserNotifications: true, defaultCalendarDots: 'process', draftArchiveAfterSessions: 3, tradingHours: 'all' }
export const TRADING_HOURS_CHOICES = Object.freeze(['all', 'morning', 'first_hour'])

const today = (now) => simulationSessionDateAt(now)
export function nextTradingSession(session) {
  let t = Date.parse(`${session}T12:00:00Z`)
  for (let i = 0; i < 10; i += 1) {
    t += 86_400_000
    const s = new Date(t).toISOString().slice(0, 10)
    if (isSimulationTradingDay(s)) return s
  }
  return null
}
const pick = (p) => { const e = effectiveRiskProfile(p); return Object.fromEntries(RISK_KEYS.map((k) => [k, e[k]])) }

/**
 * The user's effective risk profile (risk.effectiveRiskProfile: saved values over the defaults, with usingDefaults),
 * promoting queued changes once their session has started. Never null.
 */
export async function loadRiskProfile(prisma, userId, now = new Date()) {
  const p = await prisma.riskProfile.findUnique({ where: { userId } })
  if (p?.pendingEffectiveSession && p.pendingEffectiveSession <= today(now)) {
    return effectiveRiskProfile(await prisma.riskProfile.update({ where: { userId }, data: { ...(p.pendingChanges ?? {}), pendingChanges: null, pendingEffectiveSession: null } }))
  }
  return effectiveRiskProfile(p)
}

/** Is today's session "active" for the ratchet? Open market with trades or watching today, or a locked day. */
export async function sessionActive(prisma, userId, now = new Date()) {
  const session = today(now)
  const [day, watching] = await Promise.all([
    prisma.riskDayState.findUnique({ where: { userId_session: { userId, session } } }),
    prisma.calendarEvent.count({ where: { userId, session, state: { in: ['watching', 'in_trade'] } } }),
  ])
  if (day?.lockedAt) return true
  const cal = simulationSession(session)
  const open = Boolean(cal && now >= new Date(cal.openAt) && now < new Date(cal.closeAt))
  return open && ((day?.tradesTaken ?? 0) > 0 || watching > 0)
}

function checkRisk(changes) {
  const out = {}
  for (const [k, v] of Object.entries(changes ?? {})) {
    if (!(k in RISK_BOUNDS)) throw new SettingsError(`Unknown setting: ${k}`, 'UNKNOWN_FIELD', 400, k)
    const [min, max] = RISK_BOUNDS[k]
    if (!Number.isInteger(v) || v < min || v > max) throw new SettingsError(`${LABEL[k]} must be a whole number from ${min} to ${max}`, 'OUT_OF_RANGE', 400, k)
    out[k] = v
  }
  return out
}

function riskView(p) {
  return {
    riskProfile: pick(p),
    pendingRiskChanges: p?.pendingEffectiveSession ? { effectiveSession: p.pendingEffectiveSession, changes: p.pendingChanges ?? {} } : null,
  }
}

/**
 * PUT /settings/risk. Returns { riskProfile, pendingRiskChanges, appliedNow[], queuedForNextSession[] }.
 * `cancelPending: true` drops anything queued.
 */
export async function updateRisk(prisma, { userId, changes = {}, now = new Date() }) {
  const { cancelPending = false, ...rest } = changes
  const wanted = checkRisk(rest)
  const current = await loadRiskProfile(prisma, userId, now)
  const base = pick(current)
  const pending = cancelPending ? {} : { ...(current?.pendingChanges ?? {}) }
  const active = await sessionActive(prisma, userId, now)
  const apply = {}; const queue = {}
  // Cockpit lift: limits only guide sizing and suggestions now, so every change applies at once (no ratchet).
  for (const [k, v] of Object.entries(wanted)) {
    delete pending[k]
    if (v !== base[k]) apply[k] = v
  }
  const next = { ...base, ...apply }
  const later = { ...next, ...pending, ...queue }
  for (const s of [next, later]) {
    if (s.dailyLossLimitCents < s.riskPerTradeCents) throw new SettingsError('The daily loss limit can’t be smaller than the risk per trade', 'LIMIT_BELOW_RISK', 400, 'dailyLossLimitCents')
  }
  const queued = { ...pending, ...queue }
  const hasQueue = Object.keys(queued).length > 0
  const data = { ...apply, pendingChanges: hasQueue ? queued : null, pendingEffectiveSession: hasQueue ? nextTradingSession(today(now)) : null }
  const saved = await prisma.riskProfile.upsert({ where: { userId }, create: { userId, ...data }, update: data })
  return { ...riskView(saved), appliedNow: Object.keys(apply), queuedForNextSession: Object.keys(queue), sessionActive: active }
}

function zones() {
  try { return new Set(Intl.supportedValuesOf('timeZone')) } catch { return new Set(CURATED_ZONES) }
}

export async function updatePreferences(prisma, { userId, changes = {} }) {
  const data = {}
  for (const [k, v] of Object.entries(changes)) {
    if (k === 'displayTimezone') {
      if (typeof v !== 'string' || !(zones().has(v) || CURATED_ZONES.includes(v))) throw new SettingsError('Pick a real time zone', 'BAD_TIMEZONE', 400, k)
      data[k] = v
    } else if (k === 'soundEnabled' || k === 'browserNotifications') {
      if (typeof v !== 'boolean') throw new SettingsError(`${k} must be true or false`, 'BAD_VALUE', 400, k)
      data[k] = v
    } else if (k === 'defaultCalendarDots') {
      if (!['process', 'pnl'].includes(v)) throw new SettingsError('Calendar dots are process or pnl', 'BAD_VALUE', 400, k)
      data[k] = v
    } else if (k === 'tradingHours') {
      if (!TRADING_HOURS_CHOICES.includes(v)) throw new SettingsError('Pick the whole day, the morning or the first hour', 'BAD_VALUE', 400, k)
      data[k] = v
    } else if (k === 'draftArchiveAfterSessions') {
      if (!Number.isInteger(v) || v < 3 || v > 5) throw new SettingsError('Drafts archive after 3, 4 or 5 trading sessions', 'BAD_VALUE', 400, k)
      data[k] = v
    } else throw new SettingsError(`Unknown setting: ${k}`, 'UNKNOWN_FIELD', 400, k)
  }
  const saved = await prisma.userPreference.upsert({ where: { userId }, create: { userId, ...data }, update: data })
  return prefView(saved)
}
const prefView = (p) => Object.fromEntries(Object.keys(PREF_DEFAULTS).map((k) => [k, p?.[k] ?? PREF_DEFAULTS[k]]))

const writes = new Map() // userId -> recent write times (per process)
function rateLimit(userId, now) {
  const t = now.getTime()
  for (const [id, times] of writes) if (t - times.at(-1) >= WATCHLIST_WRITES.windowMs) writes.delete(id) // idle users drop out
  const recent = (writes.get(userId) ?? []).filter((x) => t - x < WATCHLIST_WRITES.windowMs)
  if (recent.length >= WATCHLIST_WRITES.max) throw new SettingsError('Too many watchlist changes — try again in a few minutes', 'RATE_LIMITED', 429)
  writes.set(userId, [...recent, t])
}

/**
 * PUT /settings/watchlist { symbols }. The core 10 plus up to MAX_USER_SYMBOLS listed US stocks or ETFs, in order.
 * Every symbol is checked before anything is saved; a stock nobody has added yet counts toward 5 a day and
 * starts its shared backfill (L7).
 */
export async function updateWatchlist(prisma, { userId, symbols, now = new Date(), deps = {} }) {
  if (!Array.isArray(symbols)) throw new SettingsError('Send a list of tickers', 'BAD_VALUE')
  // The desk's core assets are always watched; a list only adds the user's own stocks after them.
  const list = [...new Set([...UNIVERSE, ...symbols.map((s) => normalize(s)).filter(Boolean)])]
  if (list.length > MAX_WATCHLIST) throw new SettingsError(`You can add up to ${MAX_USER_SYMBOLS} of your own stocks`, 'TOO_MANY')
  rateLimit(userId, now)
  const checked = []
  for (const s of list) {
    try { checked.push(await validateSymbol(prisma, s, deps)) } catch (err) { throw new SettingsError(err.message, err.code ?? 'BAD_SYMBOL', err.statusCode ?? 400) }
  }
  const fresh = checked.filter((v) => v.tier !== 'core' && (!v.known || v.row?.tier === 'ad_hoc'))
  if (fresh.length) {
    const used = await prisma.symbolBackfillRequest.count({ where: { userId, etDay: etDayOf(now) } })
    if (used + fresh.length > DAILY_NEW_BACKFILLS) {
      const left = Math.max(0, DAILY_NEW_BACKFILLS - used)
      throw new SettingsError(`You can add ${DAILY_NEW_BACKFILLS} new stocks a day (${left} left today): ${fresh.map((v) => v.symbol).join(', ')} would be ${fresh.length}. Stocks someone already added don’t count.`, 'BACKFILL_DAILY_LIMIT', 429)
    }
  }
  for (const v of checked) if (v.tier !== 'core') await requestBackfill(prisma, { userId, symbol: v.symbol, now, deps })
  await prisma.userWatchlistItem.deleteMany({ where: { userId } })
  await prisma.userWatchlistItem.createMany({ data: list.map((symbol, sortOrder) => ({ userId, symbol, sortOrder })) })
  return watchlistView(list, await capabilitiesFor(prisma, list, { now }))
}
const etDayOf = (now) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York' }).format(now)
const watchlistView = (list, caps = []) => list.map((symbol, sortOrder) => ({
  symbol, sortOrder, hasMorningIdeas: UNIVERSE.includes(symbol), streamEligible: sortOrder < STREAM_ELIGIBLE,
  capabilities: caps[sortOrder] ?? null,
}))

/** The user's watchlist symbols in order; the full desk when they haven't picked. */
export async function loadWatchlist(prisma, userId) {
  const rows = await prisma.userWatchlistItem.findMany({ where: { userId }, orderBy: { sortOrder: 'asc' } })
  return [...new Set([...UNIVERSE, ...rows.map((r) => r.symbol)])]
}

export async function loadSettings(prisma, { userId, now = new Date(), deps = null }) {
  const [risk, pref, watch] = await Promise.all([
    loadRiskProfile(prisma, userId, now),
    prisma.userPreference.findUnique({ where: { userId } }),
    loadWatchlist(prisma, userId),
  ])
  return {
    ...riskView(risk), preferences: prefView(pref), watchlist: watchlistView(watch, await capabilitiesFor(prisma, watch, { now, deps })),
    sessionActive: await sessionActive(prisma, userId, now),
    limits: { maxWatchlistSymbols: MAX_WATCHLIST, maxUserSymbols: MAX_USER_SYMBOLS, streamEligible: STREAM_ELIGIBLE, newStocksPerDay: DAILY_NEW_BACKFILLS, coreUniverse: [...UNIVERSE], riskBounds: RISK_BOUNDS, curatedZones: CURATED_ZONES },
  }
}

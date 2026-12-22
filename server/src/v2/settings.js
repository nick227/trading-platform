// Per-user settings (L5): risk limits, display preferences and the desk watchlist.
//
// The mid-session ratchet: while a session is active (the market is open and you have traded or are watching
// today, or the day is locked), a change that makes a limit stricter applies at once, and one that loosens it
// waits for the next XNYS session. Session dates are always ET; the display time zone never touches them.
import { RISK_DEFAULTS } from './risk.js'
import { UNIVERSE } from './feedState.js'
import { simulationSession, simulationSessionDateAt, isSimulationTradingDay } from '../execution/simulation/calendar.js'

export class SettingsError extends Error {
  constructor(message, code, statusCode = 400, field = null) { super(message); this.code = code; this.statusCode = statusCode; this.field = field }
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
export const MAX_WATCHLIST = 10
const PREF_DEFAULTS = { displayTimezone: 'America/Chicago', soundEnabled: true, browserNotifications: true, defaultCalendarDots: 'process' }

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
const pick = (p) => Object.fromEntries(RISK_KEYS.map((k) => [k, p?.[k] ?? RISK_DEFAULTS[k]]))

/** The user's risk profile, promoting queued changes once their session has started. */
export async function loadRiskProfile(prisma, userId, now = new Date()) {
  const p = await prisma.riskProfile.findUnique({ where: { userId } })
  if (p?.pendingEffectiveSession && p.pendingEffectiveSession <= today(now)) {
    return prisma.riskProfile.update({ where: { userId }, data: { ...(p.pendingChanges ?? {}), pendingChanges: null, pendingEffectiveSession: null } })
  }
  return p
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
const stricter = (k, from, to) => (RISK_BOUNDS[k][2] === 'lower' ? to < from : to > from)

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
  for (const [k, v] of Object.entries(wanted)) {
    if (v === base[k]) { delete pending[k]; continue }
    if (!active || stricter(k, base[k], v)) { apply[k] = v; delete pending[k] } else queue[k] = v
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
    } else throw new SettingsError(`Unknown setting: ${k}`, 'UNKNOWN_FIELD', 400, k)
  }
  const saved = await prisma.userPreference.upsert({ where: { userId }, create: { userId, ...data }, update: data })
  return prefView(saved)
}
const prefView = (p) => Object.fromEntries(Object.keys(PREF_DEFAULTS).map((k) => [k, p?.[k] ?? PREF_DEFAULTS[k]]))

/**
 * PUT /settings/watchlist { symbols }. 1–10 desk tickers, in order. Tickers beyond the desk's ten need the live
 * feed and charts to cover them first, so they are refused for now (NOT_ON_DESK).
 */
export async function updateWatchlist(prisma, { userId, symbols }) {
  if (!Array.isArray(symbols)) throw new SettingsError('Send a list of tickers', 'BAD_VALUE')
  const list = [...new Set(symbols.map((s) => String(s).trim().toUpperCase()).filter(Boolean))]
  if (list.length < 1) throw new SettingsError('Keep at least one ticker', 'EMPTY_WATCHLIST')
  if (list.length > MAX_WATCHLIST) throw new SettingsError(`At most ${MAX_WATCHLIST} tickers`, 'TOO_MANY')
  const bad = list.filter((s) => !UNIVERSE.includes(s))
  if (bad.length) throw new SettingsError(`${bad.join(', ')} isn’t on the desk yet — live prices and charts cover ${UNIVERSE.join(', ')}`, 'NOT_ON_DESK')
  await prisma.userWatchlistItem.deleteMany({ where: { userId } })
  await prisma.userWatchlistItem.createMany({ data: list.map((symbol, sortOrder) => ({ userId, symbol, sortOrder })) })
  return watchlistView(list)
}
const watchlistView = (list) => list.map((symbol, sortOrder) => ({ symbol, sortOrder, hasMorningIdeas: UNIVERSE.includes(symbol) }))

/** The user's watchlist symbols in order; the full desk when they haven't picked. */
export async function loadWatchlist(prisma, userId) {
  const rows = await prisma.userWatchlistItem.findMany({ where: { userId }, orderBy: { sortOrder: 'asc' } })
  return rows.length ? rows.map((r) => r.symbol) : [...UNIVERSE]
}

export async function loadSettings(prisma, { userId, now = new Date() }) {
  const [risk, pref, watch] = await Promise.all([
    loadRiskProfile(prisma, userId, now),
    prisma.userPreference.findUnique({ where: { userId } }),
    loadWatchlist(prisma, userId),
  ])
  return {
    ...riskView(risk), preferences: prefView(pref), watchlist: watchlistView(watch),
    sessionActive: await sessionActive(prisma, userId, now),
    limits: { maxWatchlistSymbols: MAX_WATCHLIST, coreUniverse: [...UNIVERSE], riskBounds: RISK_BOUNDS, curatedZones: CURATED_ZONES },
  }
}

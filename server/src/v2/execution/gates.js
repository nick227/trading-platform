// Pre-trade hard gates (V2_EXECUTION_ADAPTER_SPEC §5.1–§5.3). Pure: the caller loads the rows, this decides.
// Evaluated in order; the first failure wins and nothing is reserved. Server-side only — a browser preview is
// never authoritative. The budget reservation (§5.4) runs after these, under the per-user lock (reservation.js).
import { sizeLong, canEnter, effectiveRiskProfile } from '../risk.js'
import { classifyFeed } from '../feedState.js'
import { MOVING_LEVEL } from '../explain.js'

export const FEED_MAX_AGE_MS = 3_000 // stricter than display LIVE (5 s): execution needs strictly < 3 s
export const GATE_REASONS = Object.freeze([
  'EXECUTION_OFF', 'LIVE_DISABLED', 'NOT_PAPER', 'NOT_OPTED_IN', 'PAUSED', 'MARKET_CLOSED', 'PAST_CLOSE_OUT',
  'PRACTICE_ONLY', 'DAY_LOCKED', 'COOLDOWN', 'MAX_TRADES', 'MAX_CONCURRENT', 'FEED_NOT_LIVE', 'FEED_AGE',
  'QUOTE_INCOMPLETE', 'SPREAD_TOO_WIDE', 'ASK_ABOVE_LIMIT', 'STOP_ALREADY_HIT', 'BUFFERED_RISK_EXCEEDS_CAP',
  'BUDGET_RESERVATION_EXCEEDED', 'FEED_DISARMED', 'NO_NATIVE_BRACKET', 'TOKEN_TTL', 'CLIENT_ORDER_ID_COLLISION',
  // Additions to the spec's list, each a precondition the spec states in prose:
  'QUOTE_STALE', 'NOT_VERIFIED', 'NOT_CONNECTED', 'NOT_A_TRADE', 'NOT_LONG', 'LEVELS_UNKNOWN', 'MOVING_LEVEL', 'NOT_ARMED', 'WINDOW_CLOSED',
])

const cents = (x) => Math.round(Number(x) * 100)
const roundCent = (x) => Math.round(Number(x) * 100) / 100
const num = (v) => (v == null || v === '' ? null : Number(v))
const ms = (v) => (v == null ? null : new Date(v).getTime())

/** Buffered buy limit, the same formula as the copy-ticket (explain.js orderTicket): entry + max(5¢, 5 bps). */
export function bufferedLimit(entry) {
  const buffer = Math.max(0.05, roundCent(entry * 0.0005))
  return roundCent(entry + buffer)
}

/** Widest spread allowed: max(5¢, 10 bps of mid), in dollars. */
export function maxSpread(bid, ask) {
  return Math.max(0.05, roundCent(((bid + ask) / 2) * 0.001))
}

const refuse = (reason, detail = {}) => ({ ok: false, reason, ...detail })

/**
 * ctx: {
 *   mode: 'off'|'shadow'|'paper', modeReason, user: { emailVerifiedAt }, connection: BrokerConnection,
 *   state: UserExecutionState|null, intent: 'one_click'|'auto', event (with current version), setupId,
 *   session: { openAt, closeAt } | null, profile, day: RiskDayState|null, activeCount, feed: MarketFeedState|null,
 *   capabilities, buyingPowerCents, now
 * }
 * → { ok: true, limitPrice, qty, riskCents, quote, spread } | { ok: false, reason, ...detail }
 */
export function evaluateGates(ctx) {
  const now = ctx.now instanceof Date ? ctx.now : new Date(ctx.now ?? Date.now())
  const t = now.getTime()
  const p = effectiveRiskProfile(ctx.profile)

  // §5.1 session and connection
  if (ctx.mode !== 'shadow' && ctx.mode !== 'paper') return refuse(ctx.modeReason === 'LIVE_DISABLED' ? 'LIVE_DISABLED' : 'EXECUTION_OFF')
  if (!ctx.user?.emailVerifiedAt) return refuse('NOT_VERIFIED')
  const c = ctx.connection
  if (!c || c.status !== 'active' || c.revokedAt) return refuse('NOT_CONNECTED')
  if (c.environment !== 'alpaca_paper') return refuse('NOT_PAPER')
  const caps = ctx.capabilities ?? {}
  if (!caps.supportsNativeBracket) return refuse('NO_NATIVE_BRACKET')
  if (caps.tokenTtlHours != null && (ms(c.accessExpiresAt) ?? 0) - t < 5 * 60_000) return refuse('TOKEN_TTL')
  if (!ctx.state?.optedInAt) return refuse('NOT_OPTED_IN')
  if (ctx.state?.pausedAt) return refuse('PAUSED')
  const s = ctx.session
  if (!s || t < ms(s.openAt) || t >= ms(s.closeAt)) return refuse('MARKET_CLOSED')
  if (t >= ms(s.closeAt) - p.closeOutMinutesBeforeClose * 60_000) return refuse('PAST_CLOSE_OUT')

  const e = ctx.event
  const v = e?.current
  if (!e || e.kind !== 'trade' || !v) return refuse('NOT_A_TRADE')
  if ((v.side ?? 'long') !== 'long') return refuse('NOT_LONG')
  if (v.sizingInputs?.practiceOnly) return refuse('PRACTICE_ONLY')
  if (MOVING_LEVEL.has(ctx.setupId)) return refuse('MOVING_LEVEL')
  const entry = num(v.entryPrice); const stop = num(v.stopPrice); const goal = num(v.goalPrice)
  if (!(entry > 0) || !(stop > 0) || !(goal > 0) || !(stop < entry) || !(goal > entry)) return refuse('LEVELS_UNKNOWN')
  // One-Click confirms a watched block; Auto needs the block armed for auto_buy (§1.5).
  if (e.state !== 'watching') return refuse('NOT_ARMED', { state: e.state })
  if (ctx.intent === 'auto' && v.mode !== 'auto_buy') return refuse('NOT_ARMED', { mode: v.mode })
  if (v.windowEndAt && t > ms(v.windowEndAt)) return refuse('WINDOW_CLOSED')

  // The user's own one-click orders are never blocked by daily limits (canEnter). Automatic buying keeps the guard
  // rails: limits belong to automation, not to the person at the desk.
  const gate = ctx.intent === 'auto' ? automationGuard({ day: ctx.day, profile: p, activeCount: ctx.activeCount ?? 0, now }) : canEnter()
  if (!gate.ok) {
    const map = { cooldown: 'COOLDOWN', max_trades: 'MAX_TRADES', max_concurrent: 'MAX_CONCURRENT' }
    return refuse(map[gate.reason] ?? 'DAY_LOCKED', { lockReason: gate.reason })
  }

  // §5.3 (sizing part): size at the buffered limit, inside the per-trade risk cap.
  const limitPrice = bufferedLimit(entry)
  const sized = sizeLong({ entry: limitPrice, stop, goal, riskCents: p.riskPerTradeCents, buyingPowerCents: ctx.buyingPowerCents ?? null })
  if (!sized.ok || sized.qty < 1) return refuse('BUFFERED_RISK_EXCEEDS_CAP', { reasons: sized.reasons })

  // §5.2 feed strictly < 3 s on the IEX stream, with a full quote.
  const f = ctx.feed
  const cls = classifyFeed(f, t)
  if (!f || f.feed !== 'iex' || !f.streamConnected || cls.state !== 'LIVE') return refuse('FEED_NOT_LIVE', { feedState: cls.state, ageMs: cls.ageMs })
  if (!(cls.ageMs < FEED_MAX_AGE_MS)) return refuse('FEED_AGE', { ageMs: cls.ageMs })
  const bid = num(f.bid); const ask = num(f.ask)
  if (bid == null || ask == null) return refuse('QUOTE_INCOMPLETE', { ageMs: cls.ageMs })
  // The bid/ask has its own clock: a fresh trade must not vouch for an old quote.
  const quoteAt = ms(f.quoteObservedAt)
  const quoteAgeMs = quoteAt == null ? null : Math.max(0, t - quoteAt)
  if (quoteAgeMs == null || !(quoteAgeMs < FEED_MAX_AGE_MS)) return refuse('QUOTE_STALE', { quoteAgeMs })

  // §5.3 spread cap, no chasing, stop not already through.
  const spread = roundCent(ask - bid)
  if (!(bid > 0) || !(ask > 0) || ask < bid || cents(spread) > cents(maxSpread(bid, ask))) {
    return refuse('SPREAD_TOO_WIDE', { bid, ask, spread, maxSpread: maxSpread(bid, ask) })
  }
  if (cents(ask) > cents(limitPrice)) return refuse('ASK_ABOVE_LIMIT', { ask, limitPrice })
  if (cents(bid) <= cents(stop)) return refuse('STOP_ALREADY_HIT', { bid, stop })

  return {
    ok: true, limitPrice, stopPrice: stop, targetPrice: goal, qty: sized.qty, riskCents: sized.riskCents, spread,
    // ageMs is the older of trade and quote, so the recorded age never flatters the snapshot.
    quote: { symbol: e.symbol, bid, ask, last: num(f.lastPrice), feed: 'iex', observedAt: new Date(quoteAt).toISOString(), ageMs: Math.max(cls.ageMs, quoteAgeMs), tradeAgeMs: cls.ageMs, quoteAgeMs },
  }
}

/** Daily guard rails for automatic buying only: a locked day, a step-back after a loss, trades taken, open positions. */
export function automationGuard({ day, profile, activeCount = 0, now = new Date() }) {
  const p = effectiveRiskProfile(profile)
  if (day?.lockedAt) return { ok: false, reason: day.lockReason ?? 'locked' }
  if (day?.cooldownUntil && new Date(now) < new Date(day.cooldownUntil)) return { ok: false, reason: 'cooldown' }
  if ((day?.tradesTaken ?? 0) >= p.maxTradesPerDay) return { ok: false, reason: 'max_trades' }
  if (activeCount >= p.maxConcurrentPositions) return { ok: false, reason: 'max_concurrent' }
  return { ok: true, reason: null }
}

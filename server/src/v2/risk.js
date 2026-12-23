// The one sizing and entry rule for v2 (blueprint §7.1). Pure; imported by the API (enforced),
// the worker and the web app (preview only). Long-only in v1.
import { positionOf, openRiskCents } from './position.js'

export const RISK_DEFAULTS = Object.freeze({
  startingCashCents: 2_500_000, riskPerTradeCents: 10_000, dailyLossLimitCents: 25_000, maxTradesPerDay: 3,
  maxConsecutiveLosses: 2, maxConcurrentPositions: 3, slippageBps: 2, autoFlattenAtCt: '14:55',
  cooldownMinutes: 10, closeOutMinutesBeforeClose: 5,
})
export const TICK = 0.01

/**
 * The risk profile that applies: the user's saved values over RISK_DEFAULTS, plus `usingDefaults` (true when
 * nothing is saved). Pure and idempotent, so it is safe on an already effective profile, a partial one (tests,
 * the web app's previews) or null. settings.loadRiskProfile always returns one.
 */
export function effectiveRiskProfile(profile) {
  if (profile && typeof profile.usingDefaults === 'boolean') return profile
  return { ...RISK_DEFAULTS, ...(profile ?? {}), usingDefaults: !profile }
}

/**
 * qty = floor(min(risk ÷ (entry − stop), buyingPower ÷ entry)). Money in cents, prices in dollars.
 * @returns {{ok: boolean, qty: number, perShare: number|null, riskCents: number, rewardCents: number|null, notionalCents: number, reasons: string[]}}
 */
export function sizeLong({ entry, stop, goal = null, riskCents, buyingPowerCents = null }) {
  const e = Number(entry)
  const s = Number(stop)
  const g = goal == null || goal === '' ? null : Number(goal)
  const reasons = []
  if (!(e > 0) || !(s > 0)) reasons.push('MISSING_LEVELS')
  else if (s >= e) reasons.push('NOT_LONG')
  else if (e - s < TICK - 1e-9) reasons.push('STOP_TOO_TIGHT')
  if (g != null && !(g > e)) reasons.push('GOAL_NOT_ABOVE_ENTRY')
  if (!(riskCents > 0)) reasons.push('NO_RISK_BUDGET')
  if (reasons.some((r) => r !== 'GOAL_NOT_ABOVE_ENTRY')) {
    return { ok: false, qty: 0, perShare: null, riskCents: 0, rewardCents: null, notionalCents: 0, reasons }
  }
  const perShare = e - s
  let qty = Math.floor((riskCents / 100) / perShare + 1e-9)
  if (buyingPowerCents != null) {
    const cap = Math.floor(buyingPowerCents / 100 / e)
    if (cap < qty) { qty = cap; reasons.push('BUYING_POWER_CAPPED') }
  }
  if (qty < 1) reasons.push('ZERO_QTY')
  const risk = Math.round(qty * perShare * 100)
  const reward = g != null && g > e ? Math.round(qty * (g - e) * 100) : null
  return { ok: qty >= 1 && !reasons.includes('GOAL_NOT_ABOVE_ENTRY'), qty, perShare, riskCents: risk, rewardCents: reward,
    notionalCents: Math.round(qty * e * 100), reasons }
}

/** May a new trade start watching? Planning is always allowed; watching respects the day's lock. */
export function canEnter({ day, profile, activeCount = 0, now = new Date() }) {
  const p = effectiveRiskProfile(profile)
  if (day?.lockedAt) return { ok: false, reason: day.lockReason ?? 'locked' }
  if (day?.cooldownUntil && new Date(now) < new Date(day.cooldownUntil)) return { ok: false, reason: 'cooldown', until: new Date(day.cooldownUntil) }
  if ((day?.tradesTaken ?? 0) >= p.maxTradesPerDay) return { ok: false, reason: 'max_trades' }
  if (activeCount >= p.maxConcurrentPositions) return { ok: false, reason: 'max_concurrent' }
  return { ok: true, reason: null }
}

// ── L9 live risk budget bar ───────────────────────────────────────────────────────────────────────────────
// Four buckets against the daily loss limit, in integer cents. Wins never raise the limit; a stop at or above
// the buy leaves that trade $0 at risk; practice-only Long Shots are counted apart from real dollars.
export const PRACTICE_BLOCKS_MAX = 2

const num = (v) => (v == null ? null : Number(v))
const isPractice = (e) => Boolean(e.current?.sizingInputs?.practiceOnly)
/**
 * What a held block has at stake in the budget: shares still open × (average buy − its current get-out), never
 * below 0. Practice-only blocks are counted apart from real dollars, so they add 0. `stopPrice` overrides the
 * block's get-out (moveStop asks what a new one would put at stake).
 */
export function blockOpenRiskCents(e, { stopPrice = e?.current?.stopPrice } = {}) {
  if (!e || isPractice(e)) return 0
  return openRiskCents(positionOf(e.fills ?? []), num(stopPrice))
}

/** A block's planned risk: the sized risk it was planned with, else shares × (buy − get-out). */
function blockRiskCents(e) {
  const v = e.current
  if (!v) return 0
  if (v.sizingInputs?.riskCents != null) return Math.round(Number(v.sizingInputs.riskCents))
  const entry = num(v.entryPrice); const stop = num(v.stopPrice)
  return v.sizedQty && entry > 0 && stop > 0 ? Math.max(0, Math.round(v.sizedQty * (entry - stop) * 100)) : 0
}

/**
 * dayCtx: { profile, day (RiskDayState), events: [{ state, current, fills: [{ side, price, qty }] }], limitsConfirmed,
 * reservedCents (execution reservations not yet released) }.
 * Only trade blocks on the grid count; ideas, Sit Out rules and drafts don't.
 * exposureHeadroomCents is what more can be put at stake now: the limit less realized loss, open-trade risk and
 * reserved risk. canAddExposure() is the yes / no on it.
 */
export function computeRiskBudget({ profile = null, day = null, events = [], limitsConfirmed = false, reservedCents = 0 } = {}) {
  const p = effectiveRiskProfile(profile)
  const limit = p.dailyLossLimitCents
  const realizedLossCents = Math.max(0, -(day?.realizedPnlCents ?? 0))
  const remainingLossBudgetCents = Math.max(0, limit - realizedLossCents)
  let openTradeRiskCents = 0; let watchingRiskCents = 0; let plannedRiskCents = 0; let practiceBlocksUsed = 0
  for (const e of events) {
    if (e.kind && e.kind !== 'trade') continue
    if (!['planned', 'watching', 'in_trade', 'done'].includes(e.state)) continue
    if (isPractice(e)) { practiceBlocksUsed += 1; continue }
    if (e.state === 'in_trade') {
      // Shares still open × (average buy − current stop): selling half at 1R halves what's at stake.
      openTradeRiskCents += blockOpenRiskCents(e)
    } else if (e.state === 'watching') watchingRiskCents += blockRiskCents(e)
    else if (e.state === 'planned') plannedRiskCents += blockRiskCents(e)
  }
  const simultaneousExposureCents = openTradeRiskCents + watchingRiskCents
  const totalPlannedExposureCents = realizedLossCents + openTradeRiskCents + watchingRiskCents + plannedRiskCents
  const reservedRiskCents = Math.max(0, Math.round(Number(reservedCents) || 0))
  return {
    dailyLossLimitCents: limit, realizedLossCents, remainingLossBudgetCents, openTradeRiskCents, watchingRiskCents, plannedRiskCents,
    reservedRiskCents, exposureHeadroomCents: Math.max(0, remainingLossBudgetCents - openTradeRiskCents - reservedRiskCents),
    simultaneousExposureCents, totalPlannedExposureCents,
    plannedOverCapCents: Math.max(0, totalPlannedExposureCents - limit),
    simultaneousOverCapCents: Math.max(0, simultaneousExposureCents - remainingLossBudgetCents),
    practiceBlocksUsed, practiceBlocksMax: PRACTICE_BLOCKS_MAX, limitsConfirmed: Boolean(limitsConfirmed),
  }
}

/**
 * "Can I add `addCents` of exposure?" against a computeRiskBudget() result: realized loss + open-trade risk +
 * reserved risk + addCents must stay within the daily loss limit.
 */
export function canAddExposure(budget, addCents) {
  const add = Math.max(0, Math.round(Number(addCents) || 0))
  const overCents = Math.max(0, budget.openTradeRiskCents + budget.reservedRiskCents + add - budget.remainingLossBudgetCents)
  return { ok: overCents === 0, headroomCents: budget.exposureHeadroomCents, overCents }
}

const usd = (c) => `$${Math.round(c / 100).toLocaleString('en-US')}`

/**
 * The two pre-placement warnings, projected for an action that adds risk. Neither blocks; canEnter() still does.
 * addPlannedCents: placing / editing a planned block. addWatchingCents: Start watching (moves planned → watching).
 */
export function budgetWarnings(b, { addPlannedCents = 0, addWatchingCents = 0, movingFromPlanned = false, plannedWindows = null } = {}) {
  if (!b) return {}
  const out = {}
  const total = b.totalPlannedExposureCents + addPlannedCents + (movingFromPlanned ? 0 : addWatchingCents)
  if (total > b.dailyLossLimitCents && addPlannedCents > 0) {
    const n = plannedWindows ?? null
    out.plannedCap = `Planned risk is now ${usd(total)} — ${usd(total - b.dailyLossLimitCents)} above your ${usd(b.dailyLossLimitCents)} daily limit.`
      + ` You can still plan${n ? ` ${n} window${n === 1 ? '' : 's'}` : ''}; your daily lock stops new trades once losses reach ${usd(b.dailyLossLimitCents)}.`
  }
  const sim = b.simultaneousExposureCents + addWatchingCents
  if (addWatchingCents > 0 && sim > b.remainingLossBudgetCents) {
    out.simultaneous = `Active trades and watching blocks carry ${usd(sim)} of simultaneous risk — ${usd(sim - b.remainingLossBudgetCents)} above your ${usd(b.remainingLossBudgetCents)} remaining budget.`
  }
  return out
}

/**
 * The close-out countdown. closeOutAt = session close − the close-out minutes (Eastern; half days close 1 PM ET).
 * Hidden more than 30 min out; neutral 30–10 min; warning inside 10; reached at / after. Only with open trades that
 * don't plan to hold through the close; with none open it stays hidden until the bell, then offers "Wrap up today".
 */
export function closeOutTimer({ closeAt, closeOutMinutes = RISK_DEFAULTS.closeOutMinutesBeforeClose, events = [], now = new Date() }) {
  if (!closeAt) return { visible: false, level: null, closeOutAt: null, minutesRemaining: null, openTradeSymbols: [], wrapUp: false }
  const closeOutAt = new Date(Date.parse(closeAt) - closeOutMinutes * 60_000)
  const open = events.filter((e) => e.state === 'in_trade' && !e.current?.holdThroughClose).map((e) => e.symbol)
  const ms = closeOutAt.getTime() - new Date(now).getTime()
  const minutesRemaining = Math.max(0, Math.ceil(ms / 60_000))
  const base = { closeOutAt: closeOutAt.toISOString(), minutesRemaining, openTradeSymbols: [...new Set(open)] }
  const afterBell = new Date(now).getTime() >= Date.parse(closeAt)
  if (!open.length) return { ...base, visible: false, level: null, wrapUp: afterBell }
  if (ms > 30 * 60_000) return { ...base, visible: false, level: null, wrapUp: false }
  const level = ms <= 0 ? 'reached' : ms <= 10 * 60_000 ? 'warning' : 'neutral'
  return { ...base, visible: true, level, wrapUp: afterBell }
}

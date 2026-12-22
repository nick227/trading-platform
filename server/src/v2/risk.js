// The one sizing and entry rule for v2 (blueprint §7.1). Pure; imported by the API (enforced),
// the worker and the web app (preview only). Long-only in v1.

export const RISK_DEFAULTS = Object.freeze({
  startingCashCents: 2_500_000, riskPerTradeCents: 10_000, dailyLossLimitCents: 25_000, maxTradesPerDay: 3,
  maxConsecutiveLosses: 2, maxConcurrentPositions: 3, slippageBps: 2, autoFlattenAtCt: '14:55',
  cooldownMinutes: 5, closeOutMinutesBeforeClose: 5,
})
export const TICK = 0.01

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
  const p = { ...RISK_DEFAULTS, ...(profile ?? {}) }
  if (day?.lockedAt) return { ok: false, reason: day.lockReason ?? 'locked' }
  if (day?.cooldownUntil && new Date(now) < new Date(day.cooldownUntil)) return { ok: false, reason: 'cooldown', until: new Date(day.cooldownUntil) }
  if ((day?.tradesTaken ?? 0) >= p.maxTradesPerDay) return { ok: false, reason: 'max_trades' }
  if (activeCount >= p.maxConcurrentPositions) return { ok: false, reason: 'max_concurrent' }
  return { ok: true, reason: null }
}

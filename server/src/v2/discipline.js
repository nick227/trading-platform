// L8 process calendar dots: did the day follow the rules? Strictly decoupled from P&L.
//
// classifyProcessDay never receives realized P&L, win/loss flags or trade profit. Its inputs are what was
// planned and what was done (prices, sizes, times, stop moves, check-ins), plus the cooldown and lock windows,
// which the caller derives beforehand. One hard rule break makes the whole day a rule break; good trades
// don't cancel it. Days with no trades are never "clean": they get quiet states of their own.
import { money } from './explain.js'

export const PROCESS_STATES = Object.freeze(['clean', 'minor_slip', 'rule_break', 'disciplined_wait', 'missed_trigger', 'inactive', 'future_planned'])
export const STATE_LABEL = Object.freeze({
  clean: 'Clean', minor_slip: 'Minor slip', rule_break: 'Rule break', disciplined_wait: 'Watched, no triggers',
  missed_trigger: 'Trigger missed', inactive: 'No blocks planned', future_planned: 'Scheduled',
})
export const REASON = Object.freeze({
  widened: 'Widened stop', below_stop: 'Exited below get-out', cooldown: 'Entered in cooldown', locked: 'Entered while locked',
  unplanned: 'Unplanned entry', oversized: 'Oversized', chased: 'Chased entry', window: 'Outside window',
  close_out: 'Held past close-out', check_in: 'Missing check-in', mental_stop: 'Mental stop, no broker stop',
})
export const LIMITS = Object.freeze({ sizeMild: 1.05, sizeSevere: 1.25, chaseMinDollars: 0.05, chaseMild: 0.10, chaseSevere: 0.25, exitSlack: 0.15 })

const ms = (v) => (v == null ? null : new Date(v).getTime())

/**
 * One trade's facts, no P&L. Prices in dollars.
 * { plannedEntry, riskStop, riskCents, windowStartAt, windowEndAt, holdThroughClose, firstVersionAt,
 *   buy: { price, qty, at }, sell: { price, at } | null, widened, mentalStop, checkIn, gapThroughStop }
 */
export function tradeChecks(t, { closeAt = null, closeOutMin = 5, cooldowns = [], lockedAt = null } = {}) {
  const breaks = []
  const slips = []
  const sd = t.plannedEntry - t.riskStop
  const buyAt = ms(t.buy.at)
  if (sd > 0) {
    const chase = t.buy.price - t.plannedEntry
    const tol = Math.max(LIMITS.chaseMinDollars, LIMITS.chaseMild * sd)
    if (chase > Math.max(tol, LIMITS.chaseSevere * sd)) breaks.push('chased')
    else if (chase > tol) slips.push('chased')
    const size = (t.buy.qty * sd * 100) / (t.riskCents || 10_000)
    if (size > LIMITS.sizeSevere) breaks.push('oversized')
    else if (size > LIMITS.sizeMild) slips.push('oversized')
  }
  if (t.widened) breaks.push('widened')
  // Slice 1: the user chose "I use a mental stop" for a broker position with no stop order.
  if (t.mentalStop) breaks.push('mental_stop')
  const exitedBelow = Boolean(t.sell && sd > 0 && t.sell.price < t.riskStop - Math.max(LIMITS.chaseMinDollars, LIMITS.exitSlack * sd) && !t.gapThroughStop)
  if (exitedBelow) breaks.push('below_stop')
  if (cooldowns.some((w) => buyAt >= ms(w.from) && buyAt < ms(w.to))) breaks.push('cooldown')
  if (lockedAt && buyAt >= ms(lockedAt)) breaks.push('locked')
  if (t.firstVersionAt && ms(t.firstVersionAt) > buyAt) breaks.push('unplanned')
  if (t.windowStartAt && t.windowEndAt && (buyAt < ms(t.windowStartAt) || buyAt > ms(t.windowEndAt))) slips.push('window')
  if (t.sell && !t.checkIn) slips.push('check_in')
  if (t.sell && closeAt && !t.holdThroughClose && !exitedBelow && ms(t.sell.at) > ms(closeAt) - closeOutMin * 60_000) slips.push('close_out')
  return { breaks, slips }
}

/**
 * The day's process state. dayCtx: { trades: [facts], armedCount, missedSignalCount, isFuture, scheduledCount,
 * closeAt, closeOutMin, cooldowns, lockedAt }. Deliberately no realizedPnlCents.
 */
export function classifyProcessDay(dayCtx) {
  if ('realizedPnlCents' in dayCtx || 'pnlCents' in dayCtx) throw new Error('classifyProcessDay must not see P&L')
  const { trades = [], armedCount = 0, missedSignalCount = 0, isFuture = false, scheduledCount = 0 } = dayCtx
  if (!trades.length) {
    if (isFuture) return { state: scheduledCount > 0 ? 'future_planned' : null, reasons: [] }
    if (missedSignalCount > 0) return { state: 'missed_trigger', reasons: [] }
    if (armedCount > 0) return { state: 'disciplined_wait', reasons: [] }
    return { state: 'inactive', reasons: [] }
  }
  const reasons = []
  trades.forEach((t, i) => {
    const { breaks, slips } = tradeChecks(t, dayCtx)
    for (const k of breaks) reasons.push({ key: k, hard: true, trade: i })
    for (const k of slips) reasons.push({ key: k, hard: false, trade: i })
  })
  const state = reasons.some((r) => r.hard) ? 'rule_break' : reasons.length ? 'minor_slip' : 'clean'
  return { state, reasons: state === 'rule_break' ? [...reasons.filter((r) => r.hard), ...reasons.filter((r) => !r.hard)] : reasons }
}

/**
 * Money figures for the tooltip, computed apart from the classifier (they do use P&L). A widened stop on a
 * loss beyond the planned risk is "Tilt Tax"; on any other outcome it is "extra risk" taken.
 */
export function widenFigures({ buy, riskStop, widestStop, pnlCents }) {
  if (widestStop == null || !(widestStop < riskStop)) return { tiltTaxCents: 0, unpaidRiskCents: 0 }
  const plannedRisk = Math.max(0, Math.round((buy.price - riskStop) * buy.qty * 100))
  const extra = Math.round((riskStop - widestStop) * buy.qty * 100)
  const beyond = pnlCents != null && pnlCents < 0 ? Math.max(0, -pnlCents - plannedRisk) : 0
  return beyond > 0 ? { tiltTaxCents: beyond, unpaidRiskCents: 0 } : { tiltTaxCents: 0, unpaidRiskCents: extra }
}

const dayLabel = (session) => new Date(`${session}T12:00:00Z`).toLocaleDateString('en-US', { timeZone: 'UTC', weekday: 'short', month: 'short', day: 'numeric' })
const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`
const pnlText = (c) => (c == null || c === 0 ? '$0' : money(c, { signed: true }))

/** Reason phrases: hard ones by name (with any dollar figure), slips counted ("1 chased entry"); 2 shown, then "+N more". */
export function reasonPhrases(reasons, { tiltTaxCents = 0, unpaidRiskCents = 0 } = {}) {
  const groups = []
  for (const r of reasons) {
    const g = groups.find((x) => x.key === r.key && x.hard === r.hard)
    if (g) g.n += 1; else groups.push({ key: r.key, hard: r.hard, n: 1 })
  }
  const phrase = (g) => {
    if (g.hard) {
      const fig = g.key === 'widened' ? (tiltTaxCents ? ` (${money(tiltTaxCents)} Tilt Tax)` : unpaidRiskCents ? ` (${money(unpaidRiskCents)} extra risk)` : '') : ''
      return `${REASON[g.key]}${fig}${g.n > 1 ? ` ×${g.n}` : ''}`
    }
    return `${g.n} ${REASON[g.key].toLowerCase()}`
  }
  const all = groups.map(phrase)
  return all.length > 2 ? [...all.slice(0, 2), `+${all.length - 2} more`] : all
}

/** One factual line per mode, no advice. */
export function formatCalendarTooltip({ session, state, reasons = [], tradeCount = 0, armedCount = 0, missedSignalCount = 0, realizedPnlCents = null,
  tiltTaxCents = 0, unpaidRiskCents = 0, scheduled = [], plannedCount = 0 }) {
  const d = dayLabel(session)
  const label = STATE_LABEL[state]
  const trades = plural(tradeCount, 'trade')
  const pnl = pnlText(realizedPnlCents)
  switch (state) {
    case 'clean':
    case 'minor_slip':
    case 'rule_break': {
      const why = state === 'clean' ? 'All rules followed' : reasonPhrases(reasons, { tiltTaxCents, unpaidRiskCents }).join(', ')
      return { tooltipProcess: `${d} · ${label} · ${trades} · ${why} · ${pnl}`, tooltipPnl: `${d} · ${pnl} · ${trades} · ${label}` }
    }
    case 'disciplined_wait':
      return { tooltipProcess: `${d} · ${label} · ${plural(armedCount, 'block')} armed · $0`, tooltipPnl: `${d} · $0 · 0 trades · ${label}` }
    case 'missed_trigger': {
      const missed = `${plural(missedSignalCount, 'trigger')} missed`
      return { tooltipProcess: `${d} · ${missed} · 0 trades · $0`, tooltipPnl: `${d} · $0 · 0 trades · ${missed}` }
    }
    case 'future_planned': {
      const line = `${d} · ${label} · ${scheduled.slice(0, 2).join(', ')}${scheduled.length > 2 ? `, +${scheduled.length - 2} more` : ''}`
      return { tooltipProcess: line, tooltipPnl: line }
    }
    case 'inactive': {
      // Blocks that sat on the grid but were never armed: say so rather than "none planned".
      const line = plannedCount > 0 ? `${d} · ${plural(plannedCount, 'block')} planned, none armed` : `${d} · ${label}`
      return { tooltipProcess: line, tooltipPnl: line }
    }
    default:
      return { tooltipProcess: d, tooltipPnl: d }
  }
}

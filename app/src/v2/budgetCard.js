// The Partner feed's pinned budget card: today's money and trades left and open positions, from the day the desk
// already polls (every 5 s for today). Rendered, never stored, so it updates in place. Copy: deskTemplates.js.
import { budgetCardMessage } from '../../../server/src/v2/deskTemplates.js'

/** 'pre' | 'open' | 'closed' for the day's session at the server's clock; null when it isn't a trading day. */
export function sessionPhase(day) {
  const cal = day?.calendar
  if (!cal?.openAt || !cal?.closeAt) return null
  const t = Date.parse(day.now ?? '') || Date.now()
  if (t < Date.parse(cal.openAt)) return 'pre'
  return t < Date.parse(cal.closeAt) ? 'open' : 'closed'
}

/** Distinct stocks held: trades marked In trade on the desk, plus broker positions with shares. */
export function openPositionCount(day) {
  const held = new Set((day?.events ?? []).filter((e) => e.state === 'in_trade' && e.symbol).map((e) => e.symbol))
  for (const p of day?.broker?.positions ?? []) if (p?.symbol && Number(p.qty) !== 0) held.add(String(p.symbol).toUpperCase())
  return held.size
}

/** { title, body, tone, phase } for today before the close; null on another day, a closed market or no risk data. */
export function liveBudgetCard(day) {
  const r = day?.risk
  if (!day || !r || !day.session || day.session !== day.today) return null
  const phase = sessionPhase(day)
  const m = budgetCardMessage({
    phase,
    lossBudgetLeftCents: r.lossBudgetLeftCents ?? 0,
    riskPerTradeCents: r.riskPerTradeCents ?? 0,
    tradesTaken: r.tradesTaken ?? 0,
    maxTradesPerDay: r.maxTradesPerDay ?? (r.tradesTaken ?? 0) + (r.tradesLeft ?? 0),
    openPositions: openPositionCount(day),
    locked: Boolean(r.locked),
  })
  return m ? { ...m, phase } : null
}

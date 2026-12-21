import { setupName } from './format.js'
import { sizeLong } from './sizing.js'

export const STATE_LABEL = Object.freeze({ planned: 'Planned', watching: 'Watching', in_trade: 'In trade', done: 'Done', skipped: 'Skipped', cancelled: 'Cancelled' })

/** One row per idea (or the trade planned from it), in window order. */
export function gamePlanRows(day) {
  if (!day) return []
  const trades = (day.events ?? []).filter((e) => e.kind === 'trade' && e.current)
  const riskCents = day.risk?.riskPerTradeCents ?? 10_000
  const rows = (day.plan?.predictions ?? []).map((p) => {
    const event = trades.find((e) => e.predictionId === p.id) ?? null
    const lv = event ? { entry: event.current.entryPrice, stop: event.current.stopPrice, goal: event.current.goalPrice } : (p.rules ?? {})
    return { key: p.id, symbol: p.symbol, name: setupName(p.setupId), start: p.windowStartAt, end: p.windowEndAt, prediction: p, event,
      sizing: sizeLong({ ...lv, riskCents }), status: event ? (STATE_LABEL[event.state] ?? event.state) : 'Idea' }
  })
  for (const e of trades.filter((t) => !t.predictionId)) {
    const v = e.current
    rows.push({ key: e.id, symbol: e.symbol, name: 'My plan', start: v.windowStartAt, end: v.windowEndAt, prediction: null, event: e,
      sizing: sizeLong({ entry: v.entryPrice, stop: v.stopPrice, goal: v.goalPrice, riskCents }), status: STATE_LABEL[e.state] ?? e.state })
  }
  return rows.sort((a, b) => Date.parse(a.start) - Date.parse(b.start))
}


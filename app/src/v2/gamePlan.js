// Bridges a day's read model to the sentence engine (server/src/v2/explain.js), so the calendar cards,
// the Game Plan and the Decision Sheet all say the same thing.
import { explainBlock } from '../../../server/src/v2/explain.js'
import { engineInput, caseAgainst } from '../../../server/src/v2/brief.js'

export { engineInput }
import { setupName } from './format.js'
import { sizeLong } from './sizing.js'

export const STATE_LABEL = Object.freeze({ planned: 'Scheduled', watching: 'Watching', in_trade: 'In trade', done: 'Closed', skipped: 'Skipped', cancelled: 'Cancelled' })

/** One row per idea (or the trade planned from it), in window order, worded by the engine. */
export function gamePlanRows(day) {
  if (!day) return []
  const trades = (day.events ?? []).filter((e) => e.kind === 'trade' && e.current)
  const riskCents = day.risk?.riskPerTradeCents ?? 10_000
  const rows = (day.plan?.predictions ?? []).map((p) => {
    const event = trades.find((e) => e.predictionId === p.id) ?? null
    const lv = event && event.current.entryPrice != null ? { entry: event.current.entryPrice, stop: event.current.stopPrice, goal: event.current.goalPrice } : (p.resolved ?? p.rules ?? {})
    return { key: p.id, symbol: p.symbol, name: setupName(p.setupId), start: p.windowStartAt, end: p.windowEndAt, prediction: p, event, levels: lv,
      sizing: sizeLong({ ...lv, riskCents: event?.current?.sizingInputs?.riskCents ?? riskCents }), status: event ? (STATE_LABEL[event.state] ?? event.state) : 'Idea',
      copy: explainBlock(engineInput(day, { prediction: p, event })), cautions: caseAgainst(day, { prediction: p, event }) }
  })
  for (const e of trades.filter((t) => !t.predictionId)) {
    const v = e.current
    const lv = { entry: v.entryPrice, stop: v.stopPrice, goal: v.goalPrice }
    rows.push({ key: e.id, symbol: e.symbol, name: e.title || 'My plan', start: v.windowStartAt, end: v.windowEndAt, prediction: null, event: e, levels: lv,
      sizing: sizeLong({ ...lv, riskCents: v.sizingInputs?.riskCents ?? riskCents }), status: STATE_LABEL[e.state] ?? e.state,
      copy: explainBlock(engineInput(day, { event: e })), cautions: caseAgainst(day, { event: e }) })
  }
  return rows.sort((a, b) => Date.parse(a.start) - Date.parse(b.start))
}

/** Committed trades only for the right-rail Schedule tab (no unscheduled system ideas). */
export function scheduledRows(day) {
  if (!day) return []
  const riskCents = day.risk?.riskPerTradeCents ?? 10_000
  const preds = day.plan?.predictions ?? []
  return (day.events ?? [])
    .filter((e) => e.kind === 'trade' && e.current)
    .map((e) => {
      const v = e.current
      const p = e.predictionId ? preds.find((x) => x.id === e.predictionId) ?? null : null
      const lv = { entry: v.entryPrice, stop: v.stopPrice, goal: v.goalPrice }
      return {
        key: e.id,
        symbol: e.symbol,
        name: e.title || (p ? setupName(p.setupId) : 'My plan'),
        start: v.windowStartAt,
        end: v.windowEndAt,
        prediction: p,
        event: e,
        levels: lv,
        sizing: sizeLong({ ...lv, riskCents: v.sizingInputs?.riskCents ?? riskCents }),
        status: STATE_LABEL[e.state] ?? e.state,
        copy: explainBlock(engineInput(day, { prediction: p, event: e })),
        cautions: caseAgainst(day, { prediction: p, event: e }),
      }
    })
    .sort((a, b) => Date.parse(a.start) - Date.parse(b.start))
}

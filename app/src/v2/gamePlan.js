// Bridges a day's read model to the sentence engine (server/src/v2/explain.js), so the calendar cards,
// the Game Plan and the Decision Sheet all say the same thing.
import { explainBlock } from '../../../server/src/v2/explain.js'
import { setupName } from './format.js'
import { sizeLong } from './sizing.js'

export const STATE_LABEL = Object.freeze({ planned: 'Planned', watching: 'Watching', in_trade: 'In trade', done: 'Done', skipped: 'Skipped', cancelled: 'Cancelled' })

/** Engine input for an idea or a planned trade. `measured` adds chart levels in the Decision Sheet. */
export function engineInput(day, { prediction = null, event = null, measured = {}, levels = null } = {}) {
  const p = prediction ?? (event?.predictionId ? day?.plan?.predictions?.find((x) => x.id === event.predictionId) : null) ?? null
  const v = event?.current ?? null
  const lv = levels ?? (v && v.entryPrice != null ? { entry: v.entryPrice, stop: v.stopPrice, goal: v.goalPrice } : (p?.resolved ?? p?.rules ?? {}))
  const symbol = event?.symbol ?? p?.symbol
  const feed = day?.feed?.symbols?.find((s) => s.symbol === symbol)
  const liveToday = day?.session === day?.today
  return {
    symbol, setupId: p?.setupId ?? null, kind: event ? 'trade' : 'idea', state: event?.state ?? 'idea',
    session: day?.session, previousSession: day?.previousSession,
    entry: lv.entry, stop: lv.stop, goal: lv.goal, triggerMode: v?.triggerMode ?? 'cross',
    windowStartAt: (v ?? p).windowStartAt, windowEndAt: (v ?? p).windowEndAt, now: day?.now,
    riskCents: day?.risk?.riskPerTradeCents ?? 10_000,
    live: liveToday && feed ? { state: feed.state, price: feed.lastPrice } : null,
    alerts: event?.alerts ?? [], skipReason: event?.skipReason ?? null, fills: event?.fills ?? [], checkIn: event?.checkIn ?? null,
    measured: { previousHigh: p?.staticLevels?.prevHigh ?? null, ...measured },
    openAt: day?.calendar?.openAt, closeAt: day?.calendar?.closeAt, earlyClose: day?.calendar?.earlyClose, marketOpen: liveToday && day?.marketOpen,
  }
}

/** One row per idea (or the trade planned from it), in window order, worded by the engine. */
export function gamePlanRows(day) {
  if (!day) return []
  const trades = (day.events ?? []).filter((e) => e.kind === 'trade' && e.current)
  const riskCents = day.risk?.riskPerTradeCents ?? 10_000
  const rows = (day.plan?.predictions ?? []).map((p) => {
    const event = trades.find((e) => e.predictionId === p.id) ?? null
    const lv = event && event.current.entryPrice != null ? { entry: event.current.entryPrice, stop: event.current.stopPrice, goal: event.current.goalPrice } : (p.resolved ?? p.rules ?? {})
    return { key: p.id, symbol: p.symbol, name: setupName(p.setupId), start: p.windowStartAt, end: p.windowEndAt, prediction: p, event,
      sizing: sizeLong({ ...lv, riskCents }), status: event ? (STATE_LABEL[event.state] ?? event.state) : 'Idea',
      copy: explainBlock(engineInput(day, { prediction: p, event })) }
  })
  for (const e of trades.filter((t) => !t.predictionId)) {
    const v = e.current
    rows.push({ key: e.id, symbol: e.symbol, name: 'My plan', start: v.windowStartAt, end: v.windowEndAt, prediction: null, event: e,
      sizing: sizeLong({ entry: v.entryPrice, stop: v.stopPrice, goal: v.goalPrice, riskCents }), status: STATE_LABEL[e.state] ?? e.state,
      copy: explainBlock(engineInput(day, { event: e })) })
  }
  return rows.sort((a, b) => Date.parse(a.start) - Date.parse(b.start))
}

// Live view helpers (L0): which of the ticker's blocks Live follows, and the plan lines its chart draws.
import { engineInput } from '../../../server/src/v2/brief.js'

const STATE_RANK = { in_trade: 0, watching: 1, planned: 2, done: 3 }

/** The ticker's block Live should follow: an open trade, then watching, then planned, then done; else its idea. */
export function focusBlockFor(day, ticker) {
  if (!day || !ticker) return null
  const events = (day.events ?? []).filter((e) => e.symbol === ticker && e.current && e.state in STATE_RANK)
    .sort((a, b) => STATE_RANK[a.state] - STATE_RANK[b.state])
  if (events[0]) return { id: `event:${events[0].id}`, kind: events[0].state === 'done' ? 'done' : 'planned', symbol: ticker }
  const planned = new Set((day.events ?? []).map((e) => e.predictionId).filter(Boolean))
  const idea = (day.plan?.predictions ?? []).find((p) => p.symbol === ticker && !planned.has(p.id))
  return idea ? { id: `idea:${idea.id}`, kind: 'idea', symbol: ticker, prediction: idea } : null
}

/** The symbol a selection is about, or null (groups, rules, reports). */
export function symbolOf(selected, day) {
  if (!selected) return null
  if (selected.symbol) return selected.symbol
  if (selected.id?.startsWith('event:')) return day?.events?.find((e) => `event:${e.id}` === selected.id)?.symbol ?? null
  return null
}

/** The chart's plan lines for a selection (event levels, else the idea's), or null. */
export function planFor(day, selected) {
  if (!day || !selected) return null
  const event = selected.id?.startsWith('event:') ? day.events?.find((e) => `event:${e.id}` === selected.id) : null
  const prediction = event ? null : selected.prediction ?? null
  if (!event?.current && !prediction) return null
  const input = engineInput(day, { event, prediction })
  if (input.entry == null) return null
  const p = prediction ?? day.plan?.predictions?.find((x) => x.id === event?.predictionId)
  return { setupId: p?.setupId ?? null, entry: input.entry, stop: input.stop, goal: input.goal, windowStartAt: input.windowStartAt, windowEndAt: input.windowEndAt }
}

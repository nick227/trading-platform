// Turns a day's read model into positioned calendar blocks (pure; tested).
import { ctMinutes, hhmmToMinutes, minutesLabel, price, setupName, GRID_START_MIN, GRID_END_MIN, layoutLanes } from './format.js'
import { sizeLong } from './sizing.js'

const MODE_BADGE = { watching: 'Watching', auto_buy: 'Auto-buy' }
const STATE_BADGE = { planned: null, in_trade: 'In trade', done: 'Done', skipped: 'Skipped', cancelled: 'Cancelled' }

function ideaBlock(p, riskCents) {
  const r = p.rules ?? {}
  const sizing = sizeLong({ entry: r.entry, stop: r.stop, goal: r.goal, riskCents })
  return {
    id: `idea:${p.id}`, kind: 'idea', symbol: p.symbol, start: ctMinutes(p.windowStartAt), end: ctMinutes(p.windowEndAt),
    title: `${p.symbol} — ${setupName(p.setupId)}`,
    subtitle: `Idea window ${minutesLabel(ctMinutes(p.windowStartAt))} – ${minutesLabel(ctMinutes(p.windowEndAt))}`,
    detail: sizing?.ok ? sizing.sentence : 'Levels are set when the window opens',
    action: '+ Plan this trade', prediction: p,
  }
}

function eventBlock(e) {
  const v = e.current
  if (!v) return null
  const qty = v.sizedQty
  const title = v.entryPrice != null
    ? `${e.symbol} — Buy ${qty ?? '?'} share${qty === 1 ? '' : 's'} if it hits ${price(v.entryPrice)}`
    : `${e.symbol ?? 'Note'} — ${e.kind === 'note' ? 'Note' : 'Plan'}`
  const parts = [`${minutesLabel(ctMinutes(v.windowStartAt))} – ${minutesLabel(ctMinutes(v.windowEndAt))}`]
  if (v.stopPrice != null) parts.push(`Get out at ${price(v.stopPrice)}`)
  if (v.goalPrice != null) parts.push(`Goal ${price(v.goalPrice)}`)
  const live = e.state === 'watching' || e.state === 'in_trade'
  return {
    id: `event:${e.id}`, kind: e.state === 'skipped' ? 'skipped' : e.state === 'done' ? 'done' : live ? 'watching' : 'planned',
    symbol: e.symbol, start: ctMinutes(v.windowStartAt), end: ctMinutes(v.windowEndAt), title, subtitle: parts.join(' · '),
    badge: e.state === 'watching' ? MODE_BADGE[v.mode] : STATE_BADGE[e.state] ?? null,
    action: e.state === 'planned' ? 'Start watching' : null, event: e,
  }
}

/** Rule: "Close all open trades at 2:55 PM"; on half days it moves to five minutes before the close. */
export function flattenRule(day) {
  const at = hhmmToMinutes(day?.risk?.autoFlattenAtCt)
  if (!day?.calendar || at == null) return null
  const closeMin = ctMinutes(day.calendar.closeAt)
  const min = Math.min(at, closeMin - 5)
  return { id: 'rule:flatten', kind: 'rule', symbol: null, start: min, end: min + 10, title: `Close all open trades at ${minutesLabel(min)}`,
    subtitle: day.calendar.earlyClose ? 'Half day: the market closes early' : null }
}

/**
 * Blocks are compact sentences anchored at their window's start (the window is in the subtitle), so lanes
 * split only when cards would visually collide. `visualMinutes` is the card height in grid minutes.
 * An idea that already has a planned trade is shown once, as the trade.
 */
export function buildBlocks(day, { symbol = 'ALL', visualMinutes = 30 } = {}) {
  if (!day) return { blocks: [], rule: null }
  const planned = new Set((day.events ?? []).map((e) => e.predictionId).filter(Boolean))
  const items = [
    ...(day.plan?.predictions ?? []).filter((p) => !planned.has(p.id)).map((p) => ideaBlock(p, day.risk?.riskPerTradeCents ?? 10_000)),
    ...(day.events ?? []).map(eventBlock).filter(Boolean),
  ].filter((b) => symbol === 'ALL' || b.symbol === symbol)
    .map((b) => {
      const start = Math.min(Math.max(GRID_START_MIN, b.start), GRID_END_MIN - visualMinutes)
      return { ...b, windowStart: b.start, windowEnd: b.end, start, end: start + visualMinutes }
    })
  return { blocks: layoutLanes(items), rule: flattenRule(day) }
}

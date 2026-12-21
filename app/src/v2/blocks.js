// Turns a day's read model into positioned calendar blocks (pure; tested).
import { ctMinutes, hhmmToMinutes, GRID_START_MIN, GRID_END_MIN, layoutLanes } from './format.js'
import { explainBlock, explainCloseOut } from '../../../server/src/v2/explain.js'
import { engineInput } from './gamePlan.js'

function card(copy) {
  return { title: copy.line1, parts: copy.parts, subtitle: copy.line2, badge: copy.pill.label, tone: copy.pill.tone }
}

function ideaBlock(day, p) {
  return {
    id: `idea:${p.id}`, kind: 'idea', symbol: p.symbol, start: ctMinutes(p.windowStartAt), end: ctMinutes(p.windowEndAt),
    ...card(explainBlock(engineInput(day, { prediction: p }))), prediction: p,
  }
}

function eventBlock(day, e) {
  const v = e.current
  if (!v) return null
  const live = e.state === 'watching' || e.state === 'in_trade'
  return {
    id: `event:${e.id}`, kind: e.state === 'skipped' ? 'skipped' : e.state === 'done' ? 'done' : live ? 'watching' : 'planned',
    symbol: e.symbol, start: ctMinutes(v.windowStartAt), end: ctMinutes(v.windowEndAt),
    ...card(explainBlock(engineInput(day, { event: e }))), event: e,
  }
}

/** Rule: "Close all open trades at 2:55 PM"; on half days it moves to five minutes before the close. */
export function flattenRule(day) {
  const at = hhmmToMinutes(day?.risk?.autoFlattenAtCt)
  if (!day?.calendar || at == null) return null
  const closeMin = ctMinutes(day.calendar.closeAt)
  const min = Math.min(at, closeMin - 5)
  const at2 = new Date(Date.parse(day.calendar.closeAt) - (closeMin - min) * 60_000)
  const copy = explainCloseOut({ at: at2 })
  return { id: 'rule:flatten', kind: 'rule', symbol: null, start: min, end: min + 10, title: copy.line1,
    subtitle: day.calendar.earlyClose ? `${copy.line2} · half day` : copy.line2 }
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
    ...(day.plan?.predictions ?? []).filter((p) => !planned.has(p.id)).map((p) => ideaBlock(day, p)),
    ...(day.events ?? []).map((e) => eventBlock(day, e)).filter(Boolean),
  ].filter((b) => symbol === 'ALL' || b.symbol === symbol)
    .map((b) => {
      const start = Math.min(Math.max(GRID_START_MIN, b.start), GRID_END_MIN - visualMinutes)
      return { ...b, windowStart: b.start, windowEnd: b.end, start, end: start + visualMinutes }
    })
  return { blocks: layoutLanes(items), rule: flattenRule(day) }
}

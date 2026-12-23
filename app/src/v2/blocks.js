// Turns a day's read model into positioned calendar blocks (pure; tested).
import { ctMinutes, hhmmToMinutes, GRID_START_MIN, GRID_END_MIN, layoutLanes, setupName } from './format.js'
import { explainBlock, explainCloseOut, money } from '../../../server/src/v2/explain.js'
import { engineInput } from './gamePlan.js'
import { scheduleStamp } from '../../../server/src/v2/review.js'
import { syncBadge } from './brokerSync.js'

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
  // A Sit Out block from the Idea Lab: a quiet band the user chose to keep clear, not a trade (L6).
  if (e.kind === 'rule') {
    return { id: `event:${e.id}`, kind: 'sitout', symbol: null, start: ctMinutes(v.windowStartAt), end: ctMinutes(v.windowEndAt), title: e.title ?? 'Sit out', subtitle: 'No new trades', event: e }
  }
  const kind = e.state === 'skipped' ? 'skipped' : e.state === 'done' ? 'done' : e.state === 'in_trade' ? 'in_trade' : e.state === 'watching' ? 'watching' : 'planned'
  const sync = syncBadge(e)
  // A synthetic block for a broker fill that matched no plan: there is no plan to explain (Slice 1).
  if (e.origin === 'unplanned_broker') {
    return { id: `event:${e.id}`, kind, symbol: e.symbol, start: ctMinutes(v.windowStartAt), end: ctMinutes(v.windowEndAt),
      title: e.title ?? `Unplanned ${e.symbol}`, parts: [], subtitle: 'From your broker', event: e, sync, stamp: e.shortUntracked ? null : scheduleStamp(e) }
  }
  return {
    id: `event:${e.id}`, kind,
    symbol: e.symbol, start: ctMinutes(v.windowStartAt), end: ctMinutes(v.windowEndAt),
    ...card(explainBlock(engineInput(day, { event: e }))), event: e,
    // Closed with a sale: the block wears its result and check-in, so the day doubles as a process scorecard.
    stamp: scheduleStamp(e),
    sync,
  }
}

/**
 * Ideas that share a setup and a window become one card ("Morning breakout · SPY · QQQ · NVDA"), so a menu of
 * several stocks stays readable; a lone idea keeps its own card.
 */
function groupIdeas(day, ideas) {
  const groups = new Map()
  for (const p of ideas) {
    const key = `${p.setupId}|${p.windowStartAt}|${p.windowEndAt}`
    groups.set(key, [...(groups.get(key) ?? []), p])
  }
  return [...groups.values()].map((members) => {
    if (members.length === 1) return ideaBlock(day, members[0])
    const [first] = members
    const one = explainBlock(engineInput(day, { prediction: first }))
    const win = one.parts.find((x) => x.key === 'window')
    return {
      id: `group:${first.setupId}:${first.windowStartAt}`, kind: 'idea', group: members, symbol: null,
      start: ctMinutes(first.windowStartAt), end: ctMinutes(first.windowEndAt),
      title: `${setupName(first.setupId)} · ${members.map((m) => m.symbol).join(' · ')}`,
      parts: [win, { key: 'money', text: `${members.length} ideas · Risk ${money(day.risk?.riskPerTradeCents ?? 10_000)} each` }].filter(Boolean),
      subtitle: [win?.text, `${members.length} ideas · Risk ${money(day.risk?.riskPerTradeCents ?? 10_000)} each`].filter(Boolean).join(' · '),
      badge: `${members.length} ideas`, tone: 'idea',
    }
  })
}

/** Rule: "Close all open trades at 2:55 PM": the close-out setting's minutes before the bell (half days too). */
export function flattenRule(day) {
  const at = hhmmToMinutes(day?.risk?.autoFlattenAtCt)
  if (!day?.calendar || at == null) return null
  const closeMin = ctMinutes(day.calendar.closeAt)
  const min = closeMin - (day.risk?.closeOutMinutesBeforeClose ?? 5)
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
  const ideas = (day.plan?.predictions ?? []).filter((p) => !planned.has(p.id))
    .filter((p) => symbol === 'ALL' || p.symbol === symbol)
  const items = [
    ...groupIdeas(day, ideas),
    ...(day.events ?? []).map((e) => eventBlock(day, e)).filter(Boolean),
  ].filter((b) => symbol === 'ALL' || b.group || b.symbol === symbol)
    .map((b) => {
      const start = Math.min(Math.max(GRID_START_MIN, b.start), GRID_END_MIN - visualMinutes)
      return { ...b, windowStart: b.start, windowEnd: b.end, start, end: start + visualMinutes }
    })
  return { blocks: layoutLanes(items), rule: flattenRule(day) }
}

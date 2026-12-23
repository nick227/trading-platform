// Turns a day's read model into positioned calendar blocks (pure; tested).
import { ctMinutes, hhmmToMinutes, GRID_START_MIN, GRID_END_MIN, layoutLanes, setupName, price } from './format.js'
import { explainBlock, explainCloseOut, money, positionOf } from '../../../server/src/v2/explain.js'
import { engineInput } from './gamePlan.js'
import { scheduleStamp } from '../../../server/src/v2/review.js'
import { syncBadge } from './brokerSync.js'

const windowPart = (copy) => copy.parts.find((x) => x.key === 'window') ?? null

function ideaBlock(day, p) {
  const copy = explainBlock(engineInput(day, { prediction: p }))
  const win = windowPart(copy)
  const lv = p.resolved ?? p.rules ?? {}
  const entry = lv.entry != null ? Number(lv.entry) : null
  const levelKnown = entry != null && !(p.setupId === 'orb' && Date.parse(day?.now ?? Date.now()) < Date.parse(p.windowStartAt))
  const title = levelKnown ? `${p.symbol} · Buy @ ${price(entry)}` : `${p.symbol} · ${setupName(p.setupId)}`
  const parts = win ? [win] : []
  return {
    id: `idea:${p.id}`, kind: 'idea', symbol: p.symbol, start: ctMinutes(p.windowStartAt), end: ctMinutes(p.windowEndAt),
    title, parts, subtitle: win?.text ?? '', badge: 'Idea', tone: 'idea', prediction: p,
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
  const copy = explainBlock(engineInput(day, { event: e }))
  const win = windowPart(copy)
  const parts = win ? [win] : []
  const pos = positionOf(e.fills, v.entryPrice != null ? Number(v.entryPrice) : null, v.sizingInputs?.riskStop != null ? Number(v.sizingInputs.riskStop) : (v.stopPrice != null ? Number(v.stopPrice) : null))
  const entry = v.entryPrice != null ? Number(v.entryPrice) : null

  let title
  let badge = copy.pill.label
  let tone = copy.pill.tone
  if (pos?.sell != null) {
    title = `${e.symbol} · ${money(pos.pnlCents, { signed: true })}`
  } else if (pos) {
    title = `${e.symbol} · In @ ${price(pos.buy)}`
    badge = copy.pill.tone === 'down' || copy.pill.tone === 'warn' ? copy.pill.label : 'In trade'
  } else if (e.state === 'skipped') {
    title = `${e.symbol} · Skipped`
    badge = 'Skipped'
    tone = 'muted'
  } else if (e.state === 'done') {
    title = entry != null ? `${e.symbol} · Buy @ ${price(entry)}` : `${e.symbol} · Done`
  } else if (e.state === 'watching') {
    title = entry != null ? `${e.symbol} · Buy @ ${price(entry)}` : `${e.symbol} · Armed`
    badge = copy.pill.tone === 'warn' ? copy.pill.label : 'Armed'
  } else {
    title = entry != null ? `${e.symbol} · Buy @ ${price(entry)}` : `${e.symbol} · ${e.title || 'Plan'}`
    badge = 'Planned'
    tone = 'plain'
  }

  return {
    id: `event:${e.id}`, kind,
    symbol: e.symbol, start: ctMinutes(v.windowStartAt), end: ctMinutes(v.windowEndAt),
    title, parts, subtitle: win?.text ?? '', badge, tone, event: e,
    // Closed with a sale: the block wears its result and check-in, so the day doubles as a process scorecard.
    stamp: scheduleStamp(e),
    sync,
  }
}

/**
 * Ideas that share a setup and a window become one compact chip ("SPY · QQQ · NVDA"), so a menu of
 * several stocks stays readable; a lone idea keeps its own chip.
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
    const win = windowPart(one)
    return {
      id: `group:${first.setupId}:${first.windowStartAt}`, kind: 'idea', group: members, symbol: null,
      start: ctMinutes(first.windowStartAt), end: ctMinutes(first.windowEndAt),
      title: members.map((m) => m.symbol).join(' · '),
      parts: win ? [win] : [],
      subtitle: win?.text ?? '',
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

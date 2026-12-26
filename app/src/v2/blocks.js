// Turns a day's read model into positioned calendar blocks (pure; tested).
import { practiceStatus } from './practiceCopy.js'
import { itemText } from './itemCopy.js'
import { ctMinutes, ctTime, GRID_START_MIN, GRID_END_MIN, layoutLanes, price } from './format.js'
import { explainBlock, money, positionOf } from '../../../server/src/v2/explain.js'
import { engineInput } from './gamePlan.js'
import { scheduleStamp } from '../../../server/src/v2/review.js'
import { syncBadge } from './brokerSync.js'
import { conditionLabel, MOVING_LEVEL } from '../../../server/src/v2/suggestions.js'

const windowPart = (copy) => copy.parts.find((x) => x.key === 'window') ?? null

function eventBlock(day, e) {
  const v = e.current
  if (!v) return null
  // Reminders and price alerts (personal items): a short card at their time, with their own words.
  if (e.kind === 'reminder' || e.kind === 'alert') {
    if (e.state === 'cancelled') return null
    const t = itemText(e)
    const start = ctMinutes(v.windowStartAt)
    return { id: `event:${e.id}`, kind: e.kind === 'alert' ? 'price-alert' : 'reminder', symbol: e.symbol ?? null, start, end: start + 15,
      title: e.kind === 'alert' ? t.title.replace(' · ', ' · Alert ').replace('Alert Above', 'Alert above').replace('Alert Below', 'Alert below') : `Reminder · ${t.title}`, subtitle: t.status, badge: t.status, tone: e.state === 'done' ? 'muted' : 'plain', parts: [], event: e }
  }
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
  const pred = e.predictionId ? (day.plan?.predictions ?? []).find((x) => x.id === e.predictionId) ?? null : null

  let title
  let badge = copy.pill.label
  let tone = copy.pill.tone
  const cond = entry != null ? `Above ${price(entry)}` : pred ? conditionLabel(pred) : null
  const practice = practiceStatus(e, cond)
  if (practice) {
    // Simulated: the card wears the simulator's state, never a real holding or a real result.
    title = `${e.symbol} · ${practice.text.replace(/^Practic(e|ing) · /, '')}`
    badge = practice.badge
    tone = practice.tone
  } else if (pos?.sell != null) {
    title = `${e.symbol} · ${money(pos.pnlCents, { signed: true })}`
  } else if (pos) {
    title = `${e.symbol} · In @ ${price(pos.buy)}`
    badge = copy.pill.tone === 'down' || copy.pill.tone === 'warn' ? copy.pill.label : 'Holding'
  } else if (e.state === 'skipped') {
    title = `${e.symbol} · Skipped`
    badge = 'Skipped'
    tone = 'muted'
  } else if (e.state === 'done') {
    title = `${e.symbol} · No trade`
    badge = 'Closed'
    tone = 'muted'
  } else if (e.state === 'watching') {
    title = entry != null ? `${e.symbol} · Above ${price(entry)}` : `${e.symbol} · ${pred ? conditionLabel(pred) : 'Watching'}`
    badge = 'Watching'
  } else {
    title = entry != null ? `${e.symbol} · Above ${price(entry)}` : `${e.symbol} · ${pred ? conditionLabel(pred) : e.title || 'Plan'}`
    badge = 'Scheduled'
    tone = 'plain'
  }

  return {
    id: `event:${e.id}`, kind,
    symbol: e.symbol, start: ctMinutes(v.windowStartAt), end: ctMinutes(v.windowEndAt),
    title, parts, subtitle: win?.text ?? '', badge, tone, event: e,
    // Closed with a sale: the block wears its result and check-in, so the day doubles as a process scorecard.
    stamp: practice ? null : scheduleStamp(e),
    practice: Boolean(practice),
    sync,
  }
}

/** The sell-by time on the grid: the close-out setting's minutes before the bell (half days too). A line, not a card. */
export function sellByLine(day) {
  if (!day?.calendar?.closeAt) return null
  const off = day.risk?.closeOutMinutesBeforeClose ?? 5
  return { min: ctMinutes(day.calendar.closeAt) - off, label: `Sell by ${ctTime(Date.parse(day.calendar.closeAt) - off * 60_000)}` }
}

/** A published setup the desk suggests today: dashed on the grid until the user adds it or says not today. */
function suggestionBlock(p) {
  return {
    id: `suggestion:${p.id}`, kind: 'suggested', symbol: p.symbol,
    start: ctMinutes(p.windowStartAt), end: ctMinutes(p.windowEndAt),
    title: `${p.symbol} · ${conditionLabel(p)}`,
    parts: [], badge: MOVING_LEVEL.has(p.setupId) ? 'Suggested · no alert' : 'Suggested', tone: 'idea', prediction: p,
  }
}

/**
 * The day's timeline: the user's trades, sit-out bands, and today's suggestions (cockpit lift). Returns the sell-by
 * line separately.
 */
export function buildBlocks(day, { symbol = 'ALL', visualMinutes = 30, suggestions = [] } = {}) {
  if (!day) return { blocks: [], sellBy: null }
  const items = [...(day.events ?? []).map((e) => eventBlock(day, e)), ...suggestions.map(suggestionBlock)]
    .filter(Boolean)
    .filter((b) => b.kind !== 'skipped')
    .filter((b) => symbol === 'ALL' || b.symbol == null || b.symbol === symbol)
    .map((b) => {
      const start = Math.min(Math.max(GRID_START_MIN, b.start), GRID_END_MIN - visualMinutes)
      return { ...b, windowStart: b.start, windowEnd: b.end, start, end: start + visualMinutes }
    })
  return { blocks: layoutLanes(items), sellBy: sellByLine(day) }
}

// The four phases a trade moves through (L1) and the small helpers both Schedule and Live use to show only what
// matters now: the phase, the quiet "Next:" line, the chase check on Copy order, and Open heat. Pure.
import { positionOf, openRiskCents } from '../../../server/src/v2/position.js'

export const PHASES = Object.freeze([['planned', 'Planned'], ['watching', 'Armed'], ['in_trade', 'In trade'], ['closed', 'Closed']])

/** planned (also an unplanned idea) → watching → in_trade → closed (sold, skipped or the window ran out). */
export function phaseOf(event) {
  if (!event) return 'planned'
  if (event.state === 'in_trade') return 'in_trade'
  if (event.state === 'watching') return 'watching'
  if (['done', 'skipped', 'cancelled'].includes(event.state)) return 'closed'
  return 'planned'
}

const px = (v) => `$${Number(v).toFixed(2)}`

/** The one quiet sentence above the primary button. */
export function nextStep({ phase, event = null, input = {}, idea = false, windowOpen = true, pastDay = false, moving = false, stepBack = null }) {
  if (pastDay) return null
  if (idea) return windowOpen ? 'Plan it to size the trade and get alerts, or skip it.' : null
  const fills = event?.fills ?? []
  switch (phase) {
    case 'planned':
      if (!windowOpen) return null
      if (moving) return 'Check this one by hand. Watching isn’t available for a moving level yet.'
      if (stepBack) return `${stepBack}.`
      return input.entry != null ? `Start watching. Alerts fire while the feed reads LIVE if a trade prints at ${px(input.entry)}.` : 'Start watching. The buy price is set once the first 5 minutes finish.'
    case 'watching':
      return 'Copy the bracket to your broker. Log your fill once triggered.'
    case 'in_trade':
      return `Let the bracket work. Log your sale when it fills: stop ${px(input.stop)}, target ${px(input.goal)}.`
    case 'closed':
      if (!fills.some((f) => f.side === 'sell')) return null
      return event?.checkIn ? 'Done. The result is on this block in your Schedule.' : 'Record how you followed your plan so you can review patterns over time.'
    default:
      return null
  }
}

/**
 * Chase check: the live price has already run past the planned buy. Returns the plain one-liner with the
 * reward-to-risk at the planned buy and at today's price, or null when there's nothing to warn about.
 */
export function chaseCheck({ entry, stop, goal, livePrice }) {
  const e = Number(entry); const s = Number(stop); const g = Number(goal); const p = Number(livePrice)
  if (![e, s, g, p].every(Number.isFinite) || !(e > s) || !(g > e)) return null
  const past = Math.round((p - e) * 100) / 100
  if (past < 0.01) return null
  const planned = (g - e) / (e - s)
  if (p >= g) return { past, plannedR: planned, nowR: 0, text: `Price is ${px(past)} past your planned entry and already at the target. There’s no reward left in this plan.` }
  const nowR = (g - p) / (p - s)
  return { past, plannedR: planned, nowR, text: `Price is ${px(past)} past your planned entry. Entering here cuts reward-to-risk from ${planned.toFixed(1)}R to ${nowR.toFixed(1)}R.` }
}

/** Open heat: what every open trade loses if its get-out hits, against today's loss budget left. */
export function openHeat(day) {
  let cents = 0
  let trades = 0
  for (const e of day?.events ?? []) {
    if (e.state !== 'in_trade' || !e.current) continue
    const pos = positionOf(e.fills ?? [])
    if (!pos || !(pos.openQty > 0)) continue
    trades += 1
    cents += openRiskCents(pos, Number(e.current.stopPrice)) // shares still held × (average buy − get-out)
  }
  return { cents, trades, budgetLeftCents: day?.risk?.lossBudgetLeftCents ?? null }
}

/** The next earnings date for a symbol on or after the session, from the day's earnings list (null = couldn't check). */
const EARNINGS_STALE_MS = 7 * 86_400_000

/**
 * The next earnings date for `symbol` on or after the day, `{ date: null, through }` when the calendar has none up to
 * the last date it covers, or null when there is no calendar or it is more than a week old (it can't be trusted to say
 * "none").
 */
export function nextEarnings(day, symbol) {
  const list = day?.earnings
  if (!list) return null
  if (list.fetchedAt && Date.parse(`${day.session}T12:00:00Z`) - Date.parse(list.fetchedAt) > EARNINGS_STALE_MS) return null
  const items = (list.items ?? []).filter((i) => i.symbol === symbol && i.date >= (day.session ?? '')).sort((a, b) => (a.date < b.date ? -1 : 1))
  if (!items.length) return list.windowTo && list.windowTo >= (day.session ?? '') ? { date: null, through: list.windowTo } : null
  const days = Math.round((Date.parse(`${items[0].date}T12:00:00Z`) - Date.parse(`${day.session}T12:00:00Z`)) / 86_400_000)
  return { date: items[0].date, days }
}

/**
 * What to say when a trading day has no published plan, true to when it is being read: a later day's plan arrives
 * after the previous close; today's should already be here before the open; after the open it did not arrive.
 */
export function noPlanText(day) {
  if (day?.session && day?.today && day.session > day.today) return 'Suggestions for this day arrive after the previous day’s close.'
  const open = day?.calendar?.openAt && day?.now && Date.parse(day.now) >= Date.parse(day.calendar.openAt)
  return open ? 'Today’s suggestions didn’t arrive.' : 'Today’s suggestions arrive before the open.'
}

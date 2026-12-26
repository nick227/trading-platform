// Daily planning's pure reads of the day: where it stands and its market events (Morning Plan). No React.
import { ctTime, zoneLabel } from './format.js'
import { earningsList } from './news.js'

const dayName = (session) => new Date(`${session}T12:00:00Z`).toLocaleDateString('en-US', { timeZone: 'UTC', weekday: 'short' })

/** Where the day stands: counts by status and the next moment that matters. Pure. */
export function dayStatus(day, picks = []) {
  const trades = (day?.events ?? []).filter((e) => e.kind === 'trade' && !['skipped', 'cancelled'].includes(e.state))
  // Practice plans are counted on their own: "practicing" is simulated, never real watching or holding.
  const sim = (e) => e.current?.mode === 'practice' || Boolean(e.practice)
  const count = (s) => trades.filter((e) => e.state === s && !sim(e)).length
  const counts = { suggested: picks.length, scheduled: count('planned'), watching: count('watching'), practicing: trades.filter((e) => sim(e) && e.state !== 'done').length, holding: count('in_trade'), done: count('done') }
  let next = null
  const cal = day?.calendar
  if (cal?.openAt && day?.now) {
    const t = Date.parse(day.now)
    const later = day.session > day.today
    if (later || t < Date.parse(cal.openAt)) {
      next = `Market opens ${later ? `${dayName(day.session)} ` : ''}${ctTime(cal.openAt)} ${zoneLabel()}`
    } else if (t < Date.parse(cal.closeAt)) {
      const upcoming = [
        ...trades.filter((e) => ['planned', 'watching'].includes(e.state)).map((e) => ({ at: e.current?.windowStartAt, symbol: e.symbol })),
        ...picks.map((p) => ({ at: p.windowStartAt, symbol: p.symbol })),
      ].filter((x) => x.at && Date.parse(x.at) > t).sort((a, b) => Date.parse(a.at) - Date.parse(b.at))
      next = upcoming.length ? `Next: ${upcoming[0].symbol} window opens ${ctTime(upcoming[0].at)}` : `Market closes ${ctTime(cal.closeAt)}`
    } else {
      next = 'Market closed for the day'
    }
  }
  return { counts, next }
}

/** Today's market events: scheduled releases on this day (from the day itself) and earnings for the desk's stocks
 * within a few days. */
export function marketEvents(day) {
  if (!day?.session) return []
  const releases = (day.macro?.items ?? []).filter((m) => !m.date || m.date === day.session)
    .map((m) => ({ key: `m:${m.id}`, when: m.at ? ctTime(m.at) : 'Today', text: m.label }))
  const earnings = (earningsList(day) ?? []).filter((i) => i.days >= 0 && i.days <= 5)
    .map((i) => ({ key: `e:${i.symbol}:${i.date}`, when: i.days === 0 ? 'Today' : dayName(i.date), text: `${i.symbol} reports earnings` }))
  return [...releases, ...earnings]
}

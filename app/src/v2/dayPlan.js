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
    } else if (day.session === day.today) {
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

const shortDate = (session) => new Date(`${session}T12:00:00Z`).toLocaleDateString('en-US', { timeZone: 'UTC', month: 'short', day: 'numeric' })
const etSession = (iso) => new Date(iso).toLocaleDateString('en-CA', { timeZone: 'America/New_York' })
/** "at 6:45 AM CT" on the day itself, "on Thu Dec 24 at 3:20 PM CT" when it was published earlier. */
const publishedWhen = (iso, session) => {
  const d = etSession(iso)
  return `${d === session ? '' : `on ${dayName(d)} ${shortDate(d)} `}at ${ctTime(iso)} ${zoneLabel()}`
}
const listWords = (xs) => (xs.length <= 1 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`)

/**
 * Today's brief (MP3): at most three short lines, each with its label and source, and nothing it can't source.
 *   events: scheduled releases (BLS, Federal Reserve, third-Friday rule) and earnings for the desk's stocks today
 *   session: only when the day is unusual (a half day)
 *   plan: whether Alpha Engine published today's setups, when, for which stocks, and how strong the evidence is
 * No forecasts: Alpha Engine's validated ranges are multi-day and are not presented as intraday intelligence. Pure.
 */
export function todayBrief(day, { closedToday = false } = {}) {
  if (!day?.session || !day.calendar?.openAt) return []
  const lines = []
  if (closedToday) lines.push({ key: 'closed', label: 'Market closed today', text: `Showing the next trading day, ${dayName(day.session)} ${shortDate(day.session)}.`, source: 'Exchange calendar' })
  const cal = day.calendar
  const past = Boolean(day.today) && day.session < day.today
  const when = day.session === day.today ? 'today' : 'that day'
  const hours = (Date.parse(cal.closeAt) - Date.parse(cal.openAt)) / 3_600_000
  if (hours > 0 && hours < 6) lines.push({ key: 'session', label: 'Half day', text: `The market ${past ? 'closed' : 'closes'} early, at ${ctTime(cal.closeAt)} ${zoneLabel()}.`, source: 'Exchange calendar' })

  const releases = (day.macro?.items ?? []).filter((m) => !m.date || m.date === day.session)
  const reporting = (earningsList(day) ?? []).filter((i) => i.days === 0).map((i) => i.symbol)
  const parts = [
    ...releases.map((m) => `${m.label}${m.at ? ` at ${ctTime(m.at)}` : ''}`),
    ...(reporting.length ? [`${listWords(reporting)} report${reporting.length === 1 ? 's' : ''} earnings`] : []),
  ]
  const sources = [...new Set(releases.map((m) => m.source).filter(Boolean)), ...(reporting.length ? ['earnings calendar'] : [])]
  lines.push(parts.length
    ? { key: 'events', label: 'Scheduled', text: `${parts.join(' · ')}${releases.some((m) => m.at) ? ` ${zoneLabel()}` : ''}.`, source: sources.join(', ') }
    : { key: 'events', label: 'Scheduled', text: day.macro?.covered === false ? 'No release calendar for this day yet.' : `No scheduled releases or earnings for your stocks ${when}.`, source: 'BLS · Fed · earnings calendar' })

  const preds = day.plan?.predictions ?? []
  if (day.plan?.published && preds.length) {
    const symbols = [...new Set(preds.map((p) => p.symbol))]
    const frozen = preds.map((p) => p.frozenAt).filter(Boolean).sort()[0] ?? null
    const supported = preds.some((p) => p.evidence?.verdict === 'validated' || p.evidence?.validated === true || p.evidence?.backtest?.validated === true)
    lines.push({ key: 'plan', label: supported ? 'Tested · supported' : 'Practice · no proven edge',
      text: `Alpha Engine published ${preds.length} conditional setup${preds.length === 1 ? '' : 's'} for ${listWords(symbols)}${frozen ? ` ${publishedWhen(frozen, day.session)}` : ''}. Each waits for its condition.`,
      source: 'Alpha Engine day plan' })
  } else {
    lines.push({ key: 'plan', label: 'Not published', text: past
      ? 'Alpha Engine didn’t publish setups for this day.'
      : 'Alpha Engine hasn’t published setups for this day yet. Your own plans, alerts and reminders work as usual.', source: 'Alpha Engine day plan' })
  }
  return lines
}

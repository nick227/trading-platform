import { isSimulationTradingDay } from '../../../server/src/execution/simulation/calendar.js'
// Display rules (blueprint §4.6): times in CT with AM/PM, money in dollars, plain-English names.
export const GRID_START_MIN = 7 * 60   // 7:00 AM CT
export const GRID_END_MIN = 16 * 60    // 4:00 PM CT
export const SESSION_START_MIN = 8 * 60 + 30
export const SESSION_END_MIN = 15 * 60

import { formatClock, formatWhen, zoneShortLabel, zoneMinutesLabel } from '../../../server/src/v2/displayTime.js'
const CT = 'America/Chicago'
const ctParts = new Intl.DateTimeFormat('en-US', { timeZone: CT, hour: 'numeric', minute: '2-digit', hourCycle: 'h23' })

/** Minutes after midnight CT for an instant. */
export function ctMinutes(at) {
  const parts = Object.fromEntries(ctParts.formatToParts(new Date(at)).map((p) => [p.type, p.value]))
  return Number(parts.hour) * 60 + Number(parts.minute)
}

/** Clock time in the display zone (L5); the grid geometry itself stays in CT minutes. */
export const ctTime = (at) => formatClock(at)
export { zoneShortLabel as zoneLabel, formatWhen }

/** A CT minutes-after-midnight position, labelled in the display zone. */
export function minutesLabel(min) { return zoneMinutesLabel(min) }

/** "14:55" → minutes after midnight. */
export function hhmmToMinutes(hhmm) {
  if (!hhmm || !/^\d{2}:\d{2}$/.test(hhmm)) return null
  const [h, m] = hhmm.split(':').map(Number)
  return h * 60 + m
}

export function dollars(cents, { signed = false } = {}) {
  if (cents == null) return '—'
  const v = Math.abs(cents) / 100
  const s = v.toLocaleString('en-US', { style: 'currency', currency: 'USD', minimumFractionDigits: v % 1 ? 2 : 0, maximumFractionDigits: 2 })
  if (!signed) return cents < 0 ? `−${s}` : s
  return cents > 0 ? `+${s}` : cents < 0 ? `−${s}` : s
}

export const price = (v) => (v == null ? '—' : `$${Number(v).toFixed(2)}`)

export { SETUP_NAMES, setupName } from '../../../server/src/v2/copyTokens.js'

export const FEED_LABEL = Object.freeze({ LIVE: 'LIVE', DELAYED: 'DELAYED', STALE: 'STALE', NO_FEED: 'NO FEED' })
export const FEED_SENTENCE = Object.freeze({
  LIVE: 'Live prices',
  DELAYED: '15-second delayed poll — not watching',
  STALE: 'Prices are stale — not watching',
  NO_FEED: 'No live prices — not watching',
})

export function longDate(session) {
  const d = new Date(`${session}T12:00:00Z`)
  return d.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' })
}

export function monthTitle(month) {
  const d = new Date(`${month}-15T12:00:00Z`)
  return d.toLocaleDateString('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' })
}

export function shiftMonth(month, delta) {
  const [y, m] = month.split('-').map(Number)
  const d = new Date(Date.UTC(y, m - 1 + delta, 1))
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`
}

export function shiftDay(session, delta) {
  return new Date(Date.parse(`${session}T12:00:00Z`) + delta * 86_400_000).toISOString().slice(0, 10)
}

/** The next NYSE trading day after `session`: skips weekends and market holidays (XNYS calendar, 2020–2028). */
export function nextTradingDay(session) {
  if (!session) return null
  let next = session
  for (let i = 0; i < 10; i += 1) {
    next = shiftDay(next, 1)
    if (isSimulationTradingDay(next)) return next
  }
  return null
}

/** Assign overlapping [start, end) items to side-by-side lanes. Returns items with lane and lanes. */
export function layoutLanes(items) {
  const sorted = [...items].sort((a, b) => a.start - b.start || a.end - b.end)
  const out = []
  let group = []
  let groupEnd = -Infinity
  const flush = () => {
    const lanes = []
    for (const it of group) {
      let lane = lanes.findIndex((end) => end <= it.start)
      if (lane === -1) { lane = lanes.length; lanes.push(it.end) } else lanes[lane] = it.end
      it.lane = lane
    }
    for (const it of group) out.push({ ...it, lanes: lanes.length })
    group = []
  }
  for (const it of sorted) {
    if (it.start >= groupEnd && group.length) { flush(); groupEnd = -Infinity }
    group.push({ ...it })
    groupEnd = Math.max(groupEnd, it.end)
  }
  if (group.length) flush()
  return out
}

// Display time zone (L5). Formatting only: session dates, the open, the close and the risk-day rollover are
// always computed in ET by the XNYS calendar. The web app sets the zone from the user's preference; the
// server never does, so server-written text stays in CT.
const SHORT = Object.freeze({ 'America/New_York': 'ET', 'America/Chicago': 'CT', 'America/Denver': 'MT', 'America/Los_Angeles': 'PT' })
export const DEFAULT_ZONE = 'America/Chicago'
let zone = DEFAULT_ZONE
const cache = new Map()
function fmt(tz, opts) {
  const key = `${tz}|${JSON.stringify(opts)}`
  if (!cache.has(key)) cache.set(key, new Intl.DateTimeFormat('en-US', { timeZone: tz, ...opts }))
  return cache.get(key)
}

export function setDisplayZone(tz) {
  try { fmt(tz, {}); zone = tz } catch { zone = DEFAULT_ZONE }
}
export const displayZone = () => zone

/** "ET", "CT", "MT", "PT", or the zone's own short name (e.g. "GMT+1"). */
export function zoneShortLabel(tz = zone) {
  if (SHORT[tz]) return SHORT[tz]
  try { return fmt(tz, { timeZoneName: 'short' }).formatToParts(new Date()).find((p) => p.type === 'timeZoneName')?.value ?? tz } catch { return tz }
}

/** "9:30 AM" in the display zone. */
export const formatClock = (at, tz = zone) => fmt(tz, { hour: 'numeric', minute: '2-digit' }).format(new Date(at))
/** "Mon 9:30 AM" in the display zone. */
export const formatWhen = (at, tz = zone) => fmt(tz, { weekday: 'short', hour: 'numeric', minute: '2-digit' }).format(new Date(at))

function minutesIn(tz, at) {
  const p = Object.fromEntries(fmt(tz, { hour: 'numeric', minute: '2-digit', hourCycle: 'h23', day: 'numeric' }).formatToParts(new Date(at)).map((x) => [x.type, x.value]))
  return Number(p.day) * 1440 + Number(p.hour) * 60 + Number(p.minute)
}
/** Minutes to add to a CT wall-clock time to get the display zone's (ET +60, MT −60, PT −120). */
export function zoneShiftMin(at = Date.now(), tz = zone) {
  const d = minutesIn(tz, at) - minutesIn(DEFAULT_ZONE, at)
  return Math.abs(d) > 720 ? d - Math.sign(d) * 1440 * Math.round(Math.abs(d) / 1440) : d
}

/** A CT minutes-after-midnight label shown in the display zone: 510 → "8:30 AM" (CT) or "9:30 AM" (ET). */
export function zoneMinutesLabel(ctMin, at = Date.now()) {
  const min = (((ctMin + zoneShiftMin(at)) % 1440) + 1440) % 1440
  const h = Math.floor(min / 60); const m = min % 60
  const h12 = h % 12 === 0 ? 12 : h % 12
  return m === 0 ? `${h12} ${h >= 12 ? 'PM' : 'AM'}` : `${h12}:${String(m).padStart(2, '0')} ${h >= 12 ? 'PM' : 'AM'}`
}

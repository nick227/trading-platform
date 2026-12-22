import { BRAND } from '../../config/brand.js'

export const PINNED_ZONES = Object.freeze([
  { id: 'America/New_York', label: 'Eastern (ET)' },
  { id: 'America/Chicago', label: 'Central (CT)' },
  { id: 'America/Denver', label: 'Mountain (MT)' },
  { id: 'America/Los_Angeles', label: 'Pacific (PT)' },
])

/** Every IANA zone this browser knows (the server accepts the same list), pinned US zones first. */
export function zoneOptions(current) {
  let all = []
  try { all = Intl.supportedValuesOf('timeZone') } catch { all = [] }
  const pinned = PINNED_ZONES.map((z) => z.id)
  const rest = all.filter((z) => !pinned.includes(z))
  if (current && !pinned.includes(current) && !rest.includes(current) && isZone(current)) rest.unshift(current)
  return { pinned, rest }
}

export function isZone(id) {
  if (typeof id !== 'string' || !id) return false
  try { new Intl.DateTimeFormat('en-US', { timeZone: id }); return true } catch { return false }
}

export const ZONE_SHORT = Object.freeze({
  'America/New_York': 'ET',
  'America/Chicago': 'CT',
  'America/Denver': 'MT',
  'America/Los_Angeles': 'PT',
})

export const CORE_SET = new Set(BRAND.coreUniverse)
export const MAX_WATCHLIST = 15

export function detectedZone() {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'America/Chicago'
  } catch {
    return 'America/Chicago'
  }
}

// Computes the UTC instant corresponding to 16:00 America/New_York on referenceDate's Eastern calendar day,
// handling both EST (-05:00) and EDT (-04:00) cleanly so non-DST zones (e.g. America/Phoenix) preview accurately.
export function nyCloseUtcForDate(referenceDate = new Date()) {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/New_York',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    timeZoneName: 'shortOffset',
  }).formatToParts(referenceDate)

  const get = (type) => parts.find((p) => p.type === type)?.value
  const year = get('year')
  const month = get('month')
  const day = get('day')
  const offsetRaw = get('timeZoneName') || 'GMT-5'
  const match = offsetRaw.match(/GMT([+-])(\d{1,2})(?::?(\d{2}))?/)
  const sign = match ? (match[1] === '-' ? 1 : -1) : 1
  const offsetHours = match ? Number(match[2]) : 5
  const offsetMins = match && match[3] ? Number(match[3]) : 0

  const baseUtcMs = Date.UTC(Number(year), Number(month) - 1, Number(day), 16, 0, 0)
  return new Date(baseUtcMs + sign * (offsetHours * 60 + offsetMins) * 60_000)
}

export function closeOutExample(timeZone, minutesBefore, referenceDate = new Date()) {
  const closeUtc = nyCloseUtcForDate(referenceDate)
  const target = new Date(closeUtc.getTime() - Number(minutesBefore || 0) * 60_000)
  try {
    const clock = new Intl.DateTimeFormat('en-US', {
      timeZone,
      hour: 'numeric',
      minute: '2-digit',
    }).format(target)
    const short = ZONE_SHORT[timeZone] ?? new Intl.DateTimeFormat('en-US', {
      timeZone,
      timeZoneName: 'short',
    }).formatToParts(target).find((p) => p.type === 'timeZoneName')?.value ?? timeZone
    return `${clock} ${short}`
  } catch {
    return '3:55 PM ET'
  }
}

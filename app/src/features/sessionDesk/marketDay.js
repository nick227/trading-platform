const EXCHANGE_TZ = 'America/New_York'

export const MARKET_PERIODS = [
  {
    id: 'PRE_MARKET',
    label: 'Pre-market',
    summary: 'US markets open at 9:30 AM ET. Today’s research is anchored to the latest daily close and published expectations.'
  },
  {
    id: 'MARKET_OPEN',
    label: 'Market open',
    summary: 'US markets are opening (9:30–10:00 AM ET). Daily closes are evaluated after the 4:00 PM ET close.'
  },
  {
    id: 'MORNING',
    label: 'Morning',
    summary: 'Morning session in progress (10:00–11:30 AM ET). Published research and expectations remain active for today’s close.'
  },
  {
    id: 'MIDDAY',
    label: 'Midday',
    summary: 'Midday session in progress (11:30 AM–2:00 PM ET). Published research and expectations remain active for today’s close.'
  },
  {
    id: 'AFTERNOON',
    label: 'Afternoon',
    summary: 'Afternoon session in progress (2:00–4:00 PM ET). Daily expectations will be graded after the 4:00 PM ET close.'
  },
  {
    id: 'MARKET_CLOSE',
    label: 'Market close',
    summary: 'Closing window (4:00–4:30 PM ET). Session outcomes are recorded once daily settlement bars complete.'
  },
  {
    id: 'POST_MARKET',
    label: 'Post-market',
    summary: 'US markets have closed for the day. Review today’s closing context and expand previous sessions below.'
  }
]

/** Current US equity/futures exchange date (YYYY-MM-DD) using America/New_York. */
export function exchangeSessionDate(now = new Date()) {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: EXCHANGE_TZ,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).format(now)
}

function exchangeClockParts(now = new Date()) {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: EXCHANGE_TZ,
    weekday: 'short',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false
  }).formatToParts(now)
  const byType = Object.fromEntries(parts.map(p => [p.type, p.value]))
  const hour = Number(byType.hour === '24' ? '0' : byType.hour)
  const minute = Number(byType.minute)
  return {
    weekday: byType.weekday,
    minutes: hour * 60 + minute
  }
}

/**
 * Determine the current market session period from exchange boundaries (America/New_York).
 */
export function marketPeriod(now = new Date()) {
  const { weekday, minutes } = exchangeClockParts(now)
  if (weekday === 'Sat' || weekday === 'Sun') {
    return {
      ...MARKET_PERIODS[6],
      summary: 'US markets are closed for the weekend. Review historical practice sessions or prepare for the next open.',
      isMarketClosed: true,
      isWeekend: true
    }
  }
  if (minutes < 9 * 60 + 30) return { ...MARKET_PERIODS[0], isMarketClosed: false, isWeekend: false }
  if (minutes < 10 * 60) return { ...MARKET_PERIODS[1], isMarketClosed: false, isWeekend: false }
  if (minutes < 11 * 60 + 30) return { ...MARKET_PERIODS[2], isMarketClosed: false, isWeekend: false }
  if (minutes < 14 * 60) return { ...MARKET_PERIODS[3], isMarketClosed: false, isWeekend: false }
  if (minutes < 16 * 60) return { ...MARKET_PERIODS[4], isMarketClosed: false, isWeekend: false }
  if (minutes < 16 * 60 + 30) return { ...MARKET_PERIODS[5], isMarketClosed: false, isWeekend: false }
  return { ...MARKET_PERIODS[6], isMarketClosed: true, isWeekend: false }
}

/** Format a YYYY-MM-DD session date for display in the user's local timezone. */
export function formatLocalSessionDate(dateStr) {
  if (!dateStr) return 'Session date pending'
  const [y, m, d] = String(dateStr).slice(0, 10).split('-').map(Number)
  if (!y || !m || !d) return String(dateStr)
  const localMidday = new Date(y, m - 1, d, 12, 0, 0)
  return localMidday.toLocaleDateString(undefined, {
    weekday: 'long',
    month: 'short',
    day: 'numeric',
    year: 'numeric'
  })
}

/** Format an ISO timestamp in the user's local timezone. */
export function formatLocalTime(isoStamp) {
  if (!isoStamp) return '—'
  const at = new Date(isoStamp)
  if (Number.isNaN(at.getTime())) return '—'
  return at.toLocaleTimeString(undefined, {
    hour: 'numeric',
    minute: '2-digit'
  })
}

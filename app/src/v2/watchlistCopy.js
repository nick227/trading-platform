// L7: one plain line per watchlist ticker saying what the desk can do for it. Pure.
export const TICKER_RE = /^[A-Z]{1,5}(\.[A-Z]{1,2})?$/

function pastDaysText(c) {
  if (c.backfill === 'failed') return 'History couldn’t load — save again to retry'
  if (c.backfill === 'queued' || c.backfill === 'warming') return `Loading 1-year history · ${c.pastDaysProgressPct}%`
  if (c.pastDaysStatus === 'full') return 'Full year of past days'
  if (c.pastDaysStatus === 'partial') return `Past days: ${c.pastDaysSessions} sessions stored (partial year)`
  return `Past-day lookup unavailable — only ${c.pastDaysSessions} sessions stored so far`
}

function feedText(c) {
  if (c.liveFeedSlot === 'streaming') return 'Live prices'
  if (c.liveFeedSlot === 'polling') return 'Delayed prices · every 15 s'
  return c.radar ? 'Radar · priced when open in Live' : 'Live when a slot is free'
}

/** "Core · morning ideas · full year of past days" or "Added · your own plans · Loading … · Delayed …". */
export function capabilityLine(c) {
  if (!c) return 'Checked when you save'
  if (c.tier === 'core') return `Core · morning ideas · full year of past days${c.radar ? ' · radar' : ''}`
  return ['Added · your own plans', pastDaysText(c), feedText(c), 'earnings not checked'].join(' · ')
}

export const isLoading = (c) => c && (c.backfill === 'queued' || c.backfill === 'warming')

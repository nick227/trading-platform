// Unscheduled tray (L4): the row sentence and the filter chips. Pure.
import { sizeLong } from '../../../server/src/v2/risk.js'
import { money, price } from '../../../server/src/v2/explain.js'
import { zoneShiftMin } from '../../../server/src/v2/displayTime.js'

const num = (v) => (v == null || v === '' ? null : Number(v))

/**
 * Tier chips in priority order (L6). Each has a one-line definition on hover. A chip with no cards is hidden;
 * your own saved ideas are plain Draft rows and show under All only.
 */
export const TRAY_CHIPS = Object.freeze([
  { key: 'all', label: 'All', gloss: 'Every idea in the tray, plus your own saved drafts.' },
  { key: 'sit_out', label: 'Sit Out', gloss: 'Times to keep clear: a scheduled release, a step-back, or a very quiet open.' },
  { key: 'tested', label: 'Practice setups', gloss: 'Rule-based setups with backtest and live tracking — no proven edge until validated live.' },
  { key: 'price_level', label: 'Price Level', gloss: 'A plain level from yesterday’s or this morning’s bars. No test record.' },
  { key: 'past_days', label: 'Past Days', gloss: 'At least 12 similar sessions from the last year of bars. Examples, not a forecast.' },
  { key: 'long_shot', label: 'Long Shot', gloss: 'An untested idea, capped at $25 risk and kept to practice.' },
])

/** Chip counts for the generated cards (drafts only add to All). */
export function chipCounts(cards, drafts = []) {
  const counts = Object.fromEntries(TRAY_CHIPS.map((c) => [c.key, 0]))
  counts.all = cards.length + drafts.length
  for (const c of cards) if (counts[c.tier] != null) counts[c.tier] += 1
  return counts
}

function levels(e) {
  const v = e.current ?? {}
  return { entry: num(v.entryPrice), stop: num(v.stopPrice), goal: num(v.goalPrice) }
}

/** "AAPL · Buy if it hits $228.50 · Risk $98 to make $196", or "AAPL · Levels not set yet" (a draft). */
export function trayRow(e, riskCents = 10_000) {
  const { entry, stop, goal } = levels(e)
  if (entry == null || stop == null) return { text: `${e.symbol} · Levels not set yet`, draft: true }
  const s = sizeLong({ entry, stop, goal, riskCents })
  if (!s.ok && !s.qty) return { text: `${e.symbol} · Buy if it hits ${price(entry)} · these levels don’t size`, draft: true }
  const reward = s.rewardCents != null ? ` to make ${money(s.rewardCents)}` : ''
  return { text: `${e.symbol} · Buy if it hits ${price(entry)} · Risk ${money(s.riskCents)}${reward}`, draft: false }
}

/** "8:30" in the display zone on a trading day → ISO, anchored on the calendar's open (DST-safe). */
export function ctTimeToIso(day, hhmm) {
  const m = /^(\d{1,2}):(\d{2})$/.exec(hhmm ?? '')
  if (!m || !day?.calendar?.openAt) return null
  const min = Number(m[1]) * 60 + Number(m[2]) - zoneShiftMin(day.calendar.openAt)
  return new Date(Date.parse(day.calendar.openAt) + (min - (8 * 60 + 30)) * 60_000).toISOString()
}

// Unscheduled tray (L4): the row sentence and the filter chips. Pure.
import { sizeLong } from '../../../server/src/v2/risk.js'
import { money, price } from '../../../server/src/v2/explain.js'
import { macroOverlaps } from '../../../server/src/v2/macro.js'
import { zoneShiftMin } from '../../../server/src/v2/displayTime.js'

const num = (v) => (v == null || v === '' ? null : Number(v))
export const LONG_SHOT_MULTIPLE = 3

/** Plain filter chips. Each has a one-line definition shown on hover. */
export const TRAY_CHIPS = Object.freeze([
  { key: 'all', label: 'All', gloss: 'Every block waiting in the tray.' },
  { key: 'tested', label: 'Tested', gloss: 'Started from a morning setup that has a backtest record.' },
  { key: 'level', label: 'Price Level', gloss: 'Your own plan with Buy and Get-out prices set.' },
  { key: 'past', label: 'Past Days', gloss: 'Saved on an earlier day and not placed yet.' },
  { key: 'longshot', label: 'Long Shot', gloss: `The goal is at least ${LONG_SHOT_MULTIPLE}× as far above the buy as the get-out is below it.` },
  { key: 'sitout', label: 'Sit Out', gloss: 'Its drafted time overlaps a scheduled release (jobs, inflation or the Fed).' },
])

function levels(e) {
  const v = e.current ?? {}
  return { entry: num(v.entryPrice), stop: num(v.stopPrice), goal: num(v.goalPrice) }
}

export function trayTags(e, day) {
  const { entry, stop, goal } = levels(e)
  const tags = new Set(['all'])
  if (e.predictionId) tags.add('tested')
  if (!e.predictionId && entry != null && stop != null) tags.add('level')
  if (e.carried) tags.add('past')
  if (entry != null && stop != null && goal != null && entry > stop && goal - entry >= LONG_SHOT_MULTIPLE * (entry - stop)) tags.add('longshot')
  if (macroOverlaps(day?.macro?.items, e.current?.windowStartAt, e.current?.windowEndAt).length) tags.add('sitout')
  return tags
}

export function chipCounts(items, day) {
  const counts = Object.fromEntries(TRAY_CHIPS.map((c) => [c.key, 0]))
  for (const e of items) for (const t of trayTags(e, day)) counts[t] += 1
  return counts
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

// L9 copy for the budget bar, close-out pill and draft ages. Pure; tested in __tests__/rituals.test.jsx.
import { formatClock, zoneShortLabel } from '../../../server/src/v2/displayTime.js'
import { budgetWarnings } from '../../../server/src/v2/risk.js'

const usd = (c) => `$${Math.round(Math.abs(c ?? 0) / 100).toLocaleString('en-US')}`

/** "Realized −$100 · Active $100 · Planned $100 · Limit $250" */
export function budgetReadout(b) {
  if (!b) return ''
  const realized = b.realizedLossCents > 0 ? `−${usd(b.realizedLossCents)}` : '$0'
  return `Realized ${realized} · Active ${usd(b.openTradeRiskCents + b.watchingRiskCents)} · Planned ${usd(b.plannedRiskCents)} · Limit ${usd(b.dailyLossLimitCents)}`
}

/** Segment widths in % of the daily limit; anything past the limit is drawn as overflow, never hidden. */
export function budgetSegments(b) {
  if (!b || !(b.dailyLossLimitCents > 0)) return []
  const L = b.dailyLossLimitCents
  const pct = (c) => Math.max(0, (c / L) * 100)
  const parts = [
    { key: 'realized', cents: b.realizedLossCents, label: 'Realized loss' },
    { key: 'active', cents: b.openTradeRiskCents + b.watchingRiskCents, label: 'Active risk' },
    { key: 'planned', cents: b.plannedRiskCents, label: 'Planned risk' },
  ]
  let used = 0
  return parts.filter((p) => p.cents > 0).map((p) => {
    const room = Math.max(0, 100 - used)
    const w = Math.min(room, pct(p.cents))
    used += pct(p.cents)
    return { ...p, width: w, over: pct(p.cents) - w }
  })
}

export function practiceNote(b) {
  return b?.practiceBlocksUsed >= 1 ? `Practice · ${b.practiceBlocksUsed} of ${b.practiceBlocksMax} Long Shots used` : null
}

/** The close-out pill, or null when hidden. */
export function closeOutText(t) {
  if (!t?.visible) return null
  const at = `${formatClock(t.closeOutAt)} ${zoneShortLabel()}`
  const n = t.openTradeSymbols.length
  if (t.level === 'reached') return `Close-out time (${at}) · Close day trades and record your exit`
  if (t.level === 'warning') return `Close-out in ${t.minutesRemaining} min · ${n} open trade${n === 1 ? '' : 's'} (${t.openTradeSymbols.join(', ')})`
  return `Close-out in ${t.minutesRemaining} min (${at})`
}

/** "Day 2 of 3" / "Day 3 of 3 — archives tonight". */
export function draftAgeText(age) {
  if (!age || !(age.day >= 1)) return null
  return age.archivesTonight ? `Day ${Math.min(age.day, age.of)} of ${age.of} — archives tonight` : `Day ${age.day} of ${age.of}`
}

const plannedCount = (day) => (day?.events ?? []).filter((e) => e.kind === 'trade' && e.state === 'planned' && !e.current?.sizingInputs?.practiceOnly).length

/** Planned Cap warning for placing one more planned block (non-blocking). Practice blocks never warn. */
export function placeWarning(day, riskCents, { practice = false } = {}) {
  if (practice || !day?.riskBudget || !(riskCents > 0)) return null
  return budgetWarnings(day.riskBudget, { addPlannedCents: riskCents, plannedWindows: plannedCount(day) + 1 }).plannedCap ?? null
}

/** Simultaneous Exposure warning for Start watching on a planned block (non-blocking; locks still apply). */
export function watchWarning(day, event) {
  const v = event?.current
  if (!day?.riskBudget || !v || v.sizingInputs?.practiceOnly) return null
  const risk = v.sizingInputs?.riskCents ?? 0
  return budgetWarnings(day.riskBudget, { addWatchingCents: risk, movingFromPlanned: true }).simultaneous ?? null
}

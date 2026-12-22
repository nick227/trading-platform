import { describe, it, expect } from 'vitest'
import { setDisplayZone } from '../../../../server/src/v2/displayTime.js'
import { budgetReadout, budgetSegments, closeOutText, draftAgeText, placeWarning, watchWarning } from '../budgetCopy.js'

const B = { dailyLossLimitCents: 25000, realizedLossCents: 10000, remainingLossBudgetCents: 15000, openTradeRiskCents: 0, watchingRiskCents: 10000, plannedRiskCents: 10000,
  simultaneousExposureCents: 10000, totalPlannedExposureCents: 30000, practiceBlocksUsed: 0, practiceBlocksMax: 2 }

describe('L9 budget copy', () => {
  it('reads the four buckets and draws overflow past the limit', () => {
    expect(budgetReadout(B)).toBe('Realized −$100 · Active $100 · Planned $100 · Limit $250')
    const segs = budgetSegments(B)
    expect(segs.map((s) => [s.key, s.width, s.over])).toEqual([['realized', 40, 0], ['active', 40, 0], ['planned', 20, 20]])
  })
  it('words the close-out pill per level in the display zone', () => {
    setDisplayZone('America/Chicago')
    const t = { visible: true, closeOutAt: '2026-12-21T20:55:00.000Z', openTradeSymbols: ['NVDA'] }
    expect(closeOutText({ ...t, level: 'neutral', minutesRemaining: 22 })).toBe('Close-out in 22 min (2:55 PM CT)')
    expect(closeOutText({ ...t, level: 'warning', minutesRemaining: 8 })).toBe('Close-out in 8 min · 1 open trade (NVDA)')
    expect(closeOutText({ ...t, level: 'reached', minutesRemaining: 0 })).toBe('Close-out time (2:55 PM CT) · Close day trades and record your exit')
    expect(closeOutText({ visible: false })).toBeNull()
  })
  it('projects the two warnings for an action', () => {
    const day = { riskBudget: { ...B, realizedLossCents: 0, remainingLossBudgetCents: 25000, totalPlannedExposureCents: 20000, plannedRiskCents: 20000, watchingRiskCents: 0, simultaneousExposureCents: 0 },
      events: [{ kind: 'trade', state: 'planned', current: {} }, { kind: 'trade', state: 'planned', current: {} }] }
    expect(placeWarning(day, 10000)).toBe('Planned risk is now $300 — $50 above your $250 daily limit. You can still plan 3 windows; your daily lock stops new trades once losses reach $250.')
    expect(placeWarning(day, 2500, { practice: true })).toBeNull()
    expect(watchWarning({ riskBudget: B }, { current: { sizingInputs: { riskCents: 10000 } } }))
      .toBe('Active trades and watching blocks carry $200 of simultaneous risk — $50 above your $150 remaining budget.')
  })
  it('ages drafts in sessions', () => {
    expect(draftAgeText({ day: 2, of: 3, archivesTonight: false })).toBe('Day 2 of 3')
    expect(draftAgeText({ day: 3, of: 3, archivesTonight: true })).toBe('Day 3 of 3 — archives tonight')
  })
})

import { gamePlanRows, engineInput } from '../gamePlan.js'
describe('placed blocks show the size they were planned with', () => {
  it('uses the stored risk, not today’s (half-risk day, Long Shot cap)', () => {
    const day = { session: '2026-12-22', today: '2026-12-22', risk: { riskPerTradeCents: 5000 }, plan: { predictions: [] },
      events: [
        { id: 'a', kind: 'trade', state: 'planned', symbol: 'SPY', current: { entryPrice: 100, stopPrice: 99, goalPrice: 102, sizedQty: 100, sizingInputs: { riskCents: 10000 }, windowStartAt: '2026-12-22T15:00:00Z', windowEndAt: '2026-12-22T16:00:00Z' } },
        { id: 'b', kind: 'trade', state: 'planned', symbol: 'QQQ', current: { entryPrice: 100, stopPrice: 99, goalPrice: 104, sizedQty: 25, sizingInputs: { riskCents: 2500, practiceOnly: true }, windowStartAt: '2026-12-22T15:00:00Z', windowEndAt: '2026-12-22T16:00:00Z' } },
      ] }
    const rows = gamePlanRows(day)
    expect(rows.map((r) => r.sizing.qty)).toEqual([100, 25])
    expect(engineInput(day, { event: day.events[1] }).riskCents).toBe(2500)
  })
})

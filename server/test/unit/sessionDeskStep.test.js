import { describe, expect, it } from 'vitest'
import { budgetProfiles, demoSessionSpecs } from '../../src/sessionDesk/demoSessions.js'
import { replayPacks } from '../../src/sessionDesk/packFixtures.js'
import { reviewThrough } from '../../src/sessionDesk/runPack.js'
import { buildSnapshot, lifecycleAfterStep } from '../../src/sessionDesk/snapshot.js'

describe('session desk step cursor', () => {
  it('keeps pack_02 hypothetical R hidden until the flush bar', () => {
    const pack = replayPacks.find(item => item.slug === 'pack_02_low_participation_skip')
    const spec = demoSessionSpecs.find(item => item.packSlug === pack.slug)
    const budget = budgetProfiles.find(item => item.id === spec.budgetProfileId)
    const early = reviewThrough(pack, spec.journal, budget, spec.planLockedAt, '2026-01-07T16:00:00.000Z')
    const later = reviewThrough(pack, spec.journal, budget, spec.planLockedAt, '2026-01-07T16:05:00.000Z')
    expect(early.skipped[0].hypotheticalR).toBeNull()
    expect(early.skipped[0].blockedByGate).toBe('PARTICIPATION')
    expect(later.skipped[0].hypotheticalR).toBe('-1.0000')
  })

  it('stands pack_03 down on the second loss and blocks the in-zone bar', () => {
    const pack = replayPacks.find(item => item.slug === 'pack_03_two_loss_stand_down')
    const spec = demoSessionSpecs.find(item => item.packSlug === pack.slug)
    const budget = budgetProfiles.find(item => item.id === spec.budgetProfileId)
    const first = reviewThrough(pack, spec.journal, budget, spec.planLockedAt, '2026-01-08T15:05:00.000Z')
    const blocked = reviewThrough(pack, spec.journal, budget, spec.planLockedAt, '2026-01-08T15:10:00.000Z')
    expect(first.standDownReason).toBeNull()
    expect(first.consecutiveLosses).toBe(1)
    expect(blocked.standDownReason).toBe('MAX_CONSECUTIVE_LOSSES')
    expect(blocked.gates.at(-1).blockReason).toBe('STAND_DOWN')
    expect(blocked.gates.at(-1).regimeAligned).toBe(true)
    expect(lifecycleAfterStep({ standDownReason: blocked.standDownReason, gate: blocked.gates.at(-1), openTrade: false })).toBe('STAND_DOWN')
  })

  it('reads the stored gate into the snapshot', () => {
    const snapshot = buildSnapshot({
      id: 'sess',
      lifecycleState: 'IN_ZONE',
      standDownReason: null,
      structureState: 'value_up',
      volatilityState: 'negative_gamma',
      activePlaybookId: 'failed_auction_reversal',
      suppressedJson: ['value_reclaim_mean_reversion', 'range_breakout_squeeze'],
      consecutiveLosses: 0,
      sessionDate: '2026-01-06T00:00:00.000Z',
      planLockedAt: '2026-01-06T14:30:00.000Z',
      cursorTimestamp: '2026-01-06T15:10:00.000Z',
      vah: '21480',
      poc: '21420',
      val: '21365',
      zoneLow: '21322',
      zoneHigh: '21348',
      hardInvalidation: '21295',
      gammaFlip: '21310',
      callWall: '21550',
      putWall: '21250',
      budgetProfile: { maxConsecutiveLosses: 2, sessionDurationMinutes: 90, minFiveMinVolume: 20000, isMicroHabitMode: false },
      gateEvaluations: [{
        barTimestamp: '2026-01-06T15:10:00.000Z',
        cadence: 'FIVE_MIN',
        regimeAligned: true,
        inTargetLocation: true,
        participationPassed: true,
        flowConfirmed: true,
        overallStatus: 'PASS',
        blockReason: null
      }],
      journalTrades: [],
      skippedSetups: []
    }, {
      slug: 'pack_01_absorption_win',
      symbol: 'MNQ',
      isReplay: true,
      isProxy: false,
      bars: [{ timestamp: '2026-01-06T15:10:00.000Z', open: 1, high: 2, low: 0, close: 1, volume: 10, timeframe: '5m' }]
    })
    expect(snapshot.symbol).toBe('MNQ')
    expect(snapshot.sessionDate).toBe('2026-01-06')
    expect(snapshot.timeframe).toBe('5m')
    expect(snapshot.fourGates.qualified).toBe(true)
    expect(snapshot.fourGates.blockedByGate).toBeNull()
    expect(snapshot.guardrails.dollarDrawdownApplied).toBe(false)
    expect(snapshot.chart.gammaLevels.badge).toBe('naive')
    expect(snapshot.chart.bars[0].isBarUnderReview).toBe(true)
    expect(snapshot.provenance.isReplay).toBe(true)
  })
})

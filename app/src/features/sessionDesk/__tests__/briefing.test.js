import { describe, expect, it } from 'vitest'
import { morningNote, nightlyNote } from '../briefing.js'
import { dayHelperLines } from '../dayHelper.js'

const snapshot = {
  symbol: 'MNQ',
  sessionDate: '2026-01-06',
  timeframe: '5m',
  lifecycleState: 'PRE_MARKET_LOCK',
  standDownReason: null,
  provenance: { isReplay: true, isProxy: false },
  context: { structureState: 'value_up', volatilityState: 'negative_gamma', activePlaybookId: 'failed_auction_reversal', hourlyDriftNote: null },
  fourGates: { barTimestamp: null, qualified: false, blockedByGate: null },
  guardrails: { consecutiveLosses: 0, maxConsecutiveLosses: 2, sessionWindowMinutes: 90, minFiveMinVolume: 20000, isMicroHabitMode: false },
  chart: {
    valueArea: { vah: 21480, poc: 21420, val: 21365 },
    lockedZone: { low: 21322, high: 21348 },
    hardInvalidation: 21295
  }
}

describe('morning note', () => {
  it('grounds the page in instrument, date, and plain-English strategy', () => {
    const note = morningNote(snapshot)
    expect(note.instrument).toBe('MNQ · Micro E-mini Nasdaq-100 Futures')
    expect(note.sessionLine).toMatch(/Tuesday, Jan 6, 2026/)
    expect(note.sessionLine).toMatch(/5-Minute Bars/)
    expect(note.sessionLine).toMatch(/Single-Instrument Session/)
    expect(note.strategy.name).toBe('Failed Breakout Reversal')
    expect(note.strategy.rule).toMatch(/21,322–21,348/)
    expect(note.strategy.rule).toMatch(/Stop below 21,295/)
    expect(note.summary).toMatch(/MNQ is working inside 21,365–21,480/)
    expect(note.summary).toMatch(/midpoint 21,420/)
    expect(note.summary).not.toMatch(/Liquidity-Sweep|dead through|Standing aside is the default/i)
    expect(note.status).toMatch(/Waiting for a 5m bar to test 21,322–21,348 with at least 20,000 contracts/)
    expect(note.guardrails).toMatch(/Max 2 losses · 90m window · 20,000-contract minimum/)
    expect(note.provenance).toMatch(/Replay session/)
  })

  it('keeps the brief as it was before the session', () => {
    const later = nightlyNote({
      ...snapshot,
      lifecycleState: 'STAND_DOWN',
      standDownReason: 'MAX_CONSECUTIVE_LOSSES',
      context: { ...snapshot.context, hourlyDriftNote: 'Hourly check-in: the locked playbook stayed put. Price stalled back inside the value area.' },
      fourGates: { barTimestamp: '2026-01-06T15:10:00.000Z', qualified: false, blockedByGate: 'PARTICIPATION' },
      guardrails: { ...snapshot.guardrails, consecutiveLosses: 2 }
    })
    expect(later).toEqual(morningNote(snapshot))
  })

  it('names the range-reversal fade without auction jargon in the title', () => {
    const note = morningNote({
      ...snapshot,
      sessionDate: '2026-01-08',
      context: { ...snapshot.context, structureState: 'balanced', volatilityState: 'neutral', activePlaybookId: 'liquidity_sweep_fade' },
      chart: {
        valueArea: { vah: 20120, poc: 20100, val: 20080 },
        lockedZone: { low: 20090, high: 20110 },
        hardInvalidation: 20070
      }
    })
    expect(note.strategy.name).toBe('Range Reversal (Fade)')
    expect(note.strategy.rule).toMatch(/dip into 20,090–20,110 that rejects higher/)
    expect(note.summary).toMatch(/Mean-reversion pullback inside yesterday's range/)
    expect(JSON.stringify(note)).not.toMatch(/Liquidity-Sweep Fade/)
  })
})

describe('day helper', () => {
  const base = {
    standDownReason: null,
    context: { hourlyDriftNote: null }
  }

  it('speaks only for zone entry, a volume miss, a value stall, or a stand-down', () => {
    const lines = dayHelperLines(
      { ...base, context: { hourlyDriftNote: 'Hourly check-in: the locked playbook stayed put. Price stalled back inside the value area.' }, standDownReason: 'MAX_CONSECUTIVE_LOSSES' },
      [
        { barTimestamp: '2026-01-06T15:10:00.000Z', cadence: 'FIVE_MIN', location: true, blockReason: 'PARTICIPATION' },
        { barTimestamp: '2026-01-06T16:00:00.000Z', cadence: 'HOURLY', location: false, blockReason: 'REGIME' },
        { barTimestamp: '2026-01-06T16:05:00.000Z', cadence: 'FIVE_MIN', location: true, blockReason: 'STAND_DOWN' },
        { barTimestamp: '2026-01-06T16:10:00.000Z', cadence: 'FIVE_MIN', location: false, blockReason: 'FLOW' }
      ]
    )
    expect(lines.map(line => line.text)).toEqual([
      'Price closed inside the target zone.',
      'Blocked because volume is below the session floor.',
      'Hourly check-in: the locked playbook stayed put. Price stalled back inside the value area.',
      'Paused for the session after two losses in a row.'
    ])
  })

  it('stays quiet while price is still outside the zone', () => {
    expect(dayHelperLines(base, [])).toEqual([])
  })
})

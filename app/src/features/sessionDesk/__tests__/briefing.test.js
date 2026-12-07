import { describe, expect, it } from 'vitest'
import { morningNote, pageIdentity } from '../briefing.js'
import { dayHelperLines } from '../dayHelper.js'
import { buildMessageLog } from '../messageLog.js'

const snapshot = {
  symbol: 'MNQ',
  sessionDate: '2026-01-08',
  timeframe: '5m',
  lifecycleState: 'PRE_MARKET_LOCK',
  standDownReason: null,
  provenance: { isReplay: true, isProxy: false },
  context: { structureState: 'balanced', volatilityState: 'neutral', activePlaybookId: 'liquidity_sweep_fade', hourlyDriftNote: null },
  fourGates: { barTimestamp: null, qualified: false, blockedByGate: null },
  guardrails: { consecutiveLosses: 0, maxConsecutiveLosses: 2, sessionWindowMinutes: 90, minFiveMinVolume: 20000, isMicroHabitMode: false },
  chart: {
    bars: [{ timestamp: '2026-01-08T15:10:00.000Z', close: 20090, volume: 22000, isBarUnderReview: true }],
    valueArea: { vah: 20120, poc: 20100, val: 20080 },
    lockedZone: { low: 20090, high: 20110 },
    hardInvalidation: 20070
  }
}

describe('page identity', () => {
  it('names the instrument and session without strategy prescription', () => {
    const identity = pageIdentity(snapshot)
    expect(identity.instrument).toBe('MNQ · Micro E-mini Nasdaq-100 Futures')
    expect(identity.sessionLine).toBe('Thursday, Jan 8, 2026 · 5-minute chart')
    expect(JSON.stringify(identity)).not.toMatch(/Buy the bounce|Waiting for a dip/i)
  })
})

describe('morning note', () => {
  it('adds two substance paragraphs without repeating the metric strip or practice footer', () => {
    const note = morningNote(snapshot)
    expect(note.title).toBe('Buy the bounce in the green zone')
    expect(note.paragraphs).toHaveLength(2)
    expect(note.paragraphs[0]).toMatch(/Yesterday MNQ mostly traded between 20,080–20,120/)
    expect(note.paragraphs[0]).toMatch(/bounce back toward that midpoint|rotation inside the range/i)
    expect(note.paragraphs[1]).toMatch(/5-minute candle that rejects lower prices and closes higher/i)
    expect(note.paragraphs[1]).toMatch(/stand down/i)
    expect(note.paragraphs.join(' ')).not.toMatch(/20,090–20,110|20,070|≥20,000|Levels come from a recorded practice session/)
    expect(note.paragraphs.join(' ')).not.toMatch(/take profit near 20,100/i)
    expect(note.provenance).toBeUndefined()
    expect(note.rules).toEqual([
      { label: 'Entry zone', value: '20,090–20,110' },
      { label: 'Stop', value: '20,070' },
      { label: 'Target mid', value: '20,100' },
      { label: 'Min volume', value: '20,000' },
      { label: 'Watch window', value: '90m' },
      { label: 'Max losses', value: '2' }
    ])
  })
})

describe('message log', () => {
  it('builds the morning plan without a practice-session footer', () => {
    const cards = buildMessageLog(
      { ...snapshot, lifecycleState: 'STAND_DOWN', standDownReason: 'MAX_CONSECUTIVE_LOSSES' },
      [
        { barTimestamp: '2026-01-08T15:10:00.000Z', cadence: 'FIVE_MIN', location: true, blockReason: 'PARTICIPATION' }
      ]
    )
    expect(cards[0].kind).toBe('Session Update')
    const plan = cards.at(-1)
    expect(plan.kind).toBe('Morning Plan')
    expect(plan.paragraphs).toHaveLength(2)
    expect(plan.rules).toHaveLength(6)
    expect(plan.footer).toBeUndefined()
    expect(JSON.stringify(plan)).not.toMatch(/Levels come from a recorded practice session/)
  })
})

describe('day helper', () => {
  it('speaks only for zone entry, a volume miss, a value stall, or a stand-down', () => {
    const lines = dayHelperLines(
      { ...snapshot, context: { hourlyDriftNote: 'ignored raw' }, standDownReason: 'MAX_CONSECUTIVE_LOSSES' },
      [
        { barTimestamp: '2026-01-08T15:10:00.000Z', cadence: 'FIVE_MIN', location: true, blockReason: 'PARTICIPATION' },
        { barTimestamp: '2026-01-08T16:00:00.000Z', cadence: 'HOURLY', location: false, blockReason: 'REGIME' },
        { barTimestamp: '2026-01-08T16:05:00.000Z', cadence: 'FIVE_MIN', location: true, blockReason: 'STAND_DOWN' },
        { barTimestamp: '2026-01-08T16:10:00.000Z', cadence: 'FIVE_MIN', location: false, blockReason: 'FLOW' }
      ]
    )
    expect(lines.map(line => line.text)).toEqual([
      'Price closed inside the green entry zone.',
      'Volume on that 5-minute candle was too light, so the setup was skipped.',
      'Hourly check-in: price stalled back inside yesterday’s range. Morning plan stays as written.',
      'Paused for the session after two losses in a row.'
    ])
  })
})

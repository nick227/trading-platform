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
    bars: [{ timestamp: '2026-01-08T15:10:00.000Z', isBarUnderReview: true }],
    valueArea: { vah: 20120, poc: 20100, val: 20080 },
    lockedZone: { low: 20090, high: 20110 },
    hardInvalidation: 20070
  }
}

describe('page identity', () => {
  it('names the instrument and session without strategy prescription', () => {
    const identity = pageIdentity(snapshot)
    expect(identity.instrument).toBe('MNQ · Micro E-mini Nasdaq-100 Futures')
    expect(identity.sessionLine).toBe('Thursday, Jan 8, 2026 · 5-Minute Chart')
    expect(JSON.stringify(identity)).not.toMatch(/Range Reversal|Waiting for a dip/i)
  })
})

describe('morning note', () => {
  it('writes full sentences and keeps limits in a rule strip', () => {
    const note = morningNote(snapshot)
    expect(note.title).toBe('Range Reversal (Fade)')
    expect(note.paragraphs[0]).toMatch(/This morning on MNQ/)
    expect(note.paragraphs[0]).toMatch(/20,080–20,120/)
    expect(note.paragraphs[0]).toMatch(/mean-reversion pullback/)
    expect(note.paragraphs.join(' ')).not.toMatch(/Range Reversal \(Fade\):/)
    expect(note.paragraphs.join(' ')).not.toMatch(/Session limits are a maximum/)
    expect(note.rules).toEqual([
      { label: 'Target Zone', value: '20,090–20,110' },
      { label: 'Stop', value: '20,070' },
      { label: 'Min Volume', value: '20,000' },
      { label: 'Window', value: '90m' },
      { label: 'Max Losses', value: '2' }
    ])
  })
})

describe('message log', () => {
  it('builds dated morning and update cards with strategy titles', () => {
    const cards = buildMessageLog(
      { ...snapshot, lifecycleState: 'STAND_DOWN', standDownReason: 'MAX_CONSECUTIVE_LOSSES' },
      [
        { barTimestamp: '2026-01-08T15:10:00.000Z', cadence: 'FIVE_MIN', location: true, blockReason: 'PARTICIPATION' }
      ]
    )
    expect(cards[0].kind).toBe('Session Update')
    expect(cards[0].title).toBe('Range Reversal (Fade)')
    expect(cards[0].when).toMatch(/Jan 8, 2026/)
    expect(cards.at(-1).kind).toBe('Morning Plan')
    expect(cards.at(-1).rules.length).toBe(5)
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
      'Price closed inside the target zone.',
      'Volume on that five-minute bar stayed below the session floor, so the setup was skipped.',
      'The locked plan stayed in place. Price stalled back inside the value area on the hourly check-in.',
      'Paused for the session after two losses in a row.'
    ])
  })

  it('stays quiet while price is still outside the zone', () => {
    expect(dayHelperLines(snapshot, [])).toEqual([])
  })
})

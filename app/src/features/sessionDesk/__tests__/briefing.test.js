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
    hardInvalidation: 20070,
    gammaLevels: { gammaFlip: 20050, badge: 'naive' }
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
  it('states the plan in plain English with a rule strip', () => {
    const note = morningNote(snapshot)
    expect(note.title).toBe('Buy the bounce in the green zone')
    expect(note.paragraphs[0]).toMatch(/Today’s focus is MNQ/)
    expect(note.paragraphs[0]).toMatch(/20,080–20,120/)
    expect(note.paragraphs[0]).toMatch(/green is the entry zone/)
    expect(note.paragraphs[0]).toMatch(/red is the stop/)
    expect(note.paragraphs[1]).toMatch(/close higher/)
    expect(note.paragraphs.join(' ')).not.toMatch(/mean-reversion|value area|Liquidity-Sweep|Range Reversal/i)
    expect(note.rules).toEqual([
      { label: 'Entry zone', value: '20,090–20,110' },
      { label: 'Stop if wrong', value: '20,070' },
      { label: 'Min volume', value: '20,000' },
      { label: 'Watch window', value: '90 minutes' },
      { label: 'Quit after', value: '2 losses' },
      { label: 'To mid / stop', value: '+10 pts to mid / -20 pts to stop' }
    ])
    expect(note.sources).toEqual([
      { label: 'Yesterday', text: '20,080 to 20,120, midpoint 20,100' },
      { label: 'Volume', text: 'Latest bar 22,000 contracts · need 20,000' },
      { label: 'Pace', text: 'Range-bound, not trending' }
    ])
    expect(JSON.stringify(note.sources)).not.toMatch(/\bLOW\b|\bHIGH\b|\bMID\b|gamma|naive|Alpha Engine|stored session|snapshot/i)
  })
})

describe('message log', () => {
  it('builds dated morning and update cards with plain titles', () => {
    const cards = buildMessageLog(
      { ...snapshot, lifecycleState: 'STAND_DOWN', standDownReason: 'MAX_CONSECUTIVE_LOSSES' },
      [
        { barTimestamp: '2026-01-08T15:10:00.000Z', cadence: 'FIVE_MIN', location: true, blockReason: 'PARTICIPATION' }
      ]
    )
    expect(cards[0].kind).toBe('Session Update')
    expect(cards[0].title).toBe('Buy the bounce in the green zone')
    expect(cards[0].when).toMatch(/Jan 8, 2026/)
    expect(cards.at(-1).kind).toBe('Morning Plan')
    expect(cards.at(-1).rules.length).toBe(6)
    expect(cards.at(-1).sources).toHaveLength(3)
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

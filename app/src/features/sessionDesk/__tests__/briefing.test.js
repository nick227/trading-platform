import { describe, expect, it } from 'vitest'
import { morningNote, pageIdentity } from '../briefing.js'
import { dayHelperLines } from '../dayHelper.js'
import { buildMessageLog } from '../messageLog.js'
import { nextActionLine } from '../nextAction.js'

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
  it('names the instrument and keeps the subtitle to the session date only', () => {
    const identity = pageIdentity(snapshot)
    expect(identity.instrument).toBe('MNQ · Micro E-mini Nasdaq-100 Futures')
    expect(identity.sessionLine).toBe('Thursday, Jan 8, 2026')
    expect(identity.sessionLine).not.toMatch(/5-minute|chart/i)
  })
})

describe('morning note', () => {
  it('adds two substance paragraphs and names the active playbook', () => {
    const note = morningNote(snapshot)
    expect(note.title).toBe('Buy the bounce in the green zone')
    expect(note.playbook).toBe('Liquidity Sweep & Failed Break')
    expect(note.paragraphs).toHaveLength(2)
    expect(note.paragraphs[0]).toMatch(/Yesterday MNQ mostly traded between 20,080–20,120/)
    expect(note.paragraphs[1]).toMatch(/5-minute candle that rejects lower prices and closes higher/i)
    expect(note.rules).toHaveLength(6)
  })
})

describe('next action', () => {
  it('summarizes the wait state without strip numbers', () => {
    expect(nextActionLine(snapshot)).toBe(
      'Next action: Waiting for a 5-minute candle to dip into the buy zone with strong volume and close higher.'
    )
    expect(nextActionLine({
      ...snapshot,
      lifecycleState: 'STAND_DOWN',
      standDownReason: 'MAX_CONSECUTIVE_LOSSES'
    })).toMatch(/^Next action: Paused for the session after two losses/)
  })
})

describe('message log', () => {
  it('puts Morning Plan first with next action, then dated Session Update cards', () => {
    const cards = buildMessageLog(
      { ...snapshot, lifecycleState: 'STAND_DOWN', standDownReason: 'MAX_CONSECUTIVE_LOSSES' },
      [
        { barTimestamp: '2026-01-08T15:10:00.000Z', cadence: 'FIVE_MIN', location: true, blockReason: 'PARTICIPATION' }
      ]
    )
    expect(cards[0].kind).toBe('Morning Plan')
    expect(cards[0].playbook).toBe('Liquidity Sweep & Failed Break')
    expect(cards[0].nextAction).toMatch(/^Next action:/)
    expect(cards[0].rules).toHaveLength(6)
    expect(cards.slice(1).every(card => card.kind === 'Session Update')).toBe(true)
    expect(cards.some(card => card.paragraphs[0].includes('Volume on that 5-minute candle was too light'))).toBe(true)
    expect(cards.some(card => card.paragraphs[0].includes('Paused for the session after two losses'))).toBe(true)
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

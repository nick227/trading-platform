import { describe, expect, it } from 'vitest'
import { morningNote, nightlyNote } from '../briefing.js'
import { dayHelperLines } from '../dayHelper.js'

const snapshot = {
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
  it('states context, setup, posture, and limits in plain trader language', () => {
    const note = morningNote(snapshot)
    expect(note.purpose.title).toMatch(/Failed-Auction Reversal/)
    expect(note.purpose.title).toMatch(/21,322–21,348 Zone/)
    expect(note.purpose.watching).toMatch(/Hard stop at 21,295/)
    expect(note.sit).toMatch(/migrating higher/)
    expect(note.sit).toMatch(/VAH 21,480/)
    expect(note.plan).toMatch(/Failed-auction reversal/)
    expect(note.plan).toMatch(/21,322–21,348/)
    expect(note.plan).toMatch(/Invalidated below 21,295/)
    expect(note.plan).not.toMatch(/dead through/)
    expect(note.call).toMatch(/Wait for price to test and reject the 21,322–21,348 zone/)
    expect(note.call).not.toMatch(/Standing aside is the default/)
    expect(note.guardrails).toMatch(/Max 2 losses \(0 used\)/)
    expect(note.guardrails).toMatch(/90-minute session window/)
    expect(note.guardrails).toMatch(/20,000-contract/)
    expect(note.provenance).toMatch(/Replay session/)
    expect(`${note.sit} ${note.plan} ${note.call}`).not.toMatch(/undervalued|fair value|recommendation/i)
  })

  it('keeps the four sentences as they were before the session', () => {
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

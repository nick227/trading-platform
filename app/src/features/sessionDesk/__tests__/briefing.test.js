import { describe, expect, it } from 'vitest'
import { morningNote } from '../briefing.js'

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
  it('states where value sits, the one plan, the call, and the limits', () => {
    const note = morningNote(snapshot)
    expect(note.sit).toMatch(/migrating higher/)
    expect(note.sit).toMatch(/Gamma is negative/)
    expect(note.sit).toMatch(/21,480/)
    expect(note.plan).toMatch(/failed-auction reversal/)
    expect(note.plan).toMatch(/21,322–21,348/)
    expect(note.plan).toMatch(/dead through 21,295/)
    expect(note.call).toMatch(/Standing aside/)
    expect(note.guardrails).toMatch(/2 losses/)
    expect(note.guardrails).toMatch(/90 minutes/)
    expect(note.guardrails).toMatch(/20,000/)
    expect(`${note.sit} ${note.plan} ${note.call}`).not.toMatch(/undervalued|fair value|recommendation/i)
  })
})

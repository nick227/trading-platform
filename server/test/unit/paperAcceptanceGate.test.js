import { describe, expect, it } from 'vitest'
import { paperAcceptanceGate } from '../../src/acceptance/runPaperModeAcceptance.js'
import { rejectLiveVenueForAcceptance } from '../../src/acceptance/liveVenueAcceptance.js'

describe('paper acceptance gate', () => {
  it('stays opt-in and rejects a live venue without a broker call', () => {
    expect(paperAcceptanceGate({ DATABASE_URL: '', AI_PAPER_ACCEPTANCE_DATABASE_URL: '' }).run).toBe(false)
    const broker = { calls: 0 }
    const live = rejectLiveVenueForAcceptance(broker)
    expect(live).toMatchObject({ rejected: true, brokerCalls: 0, orderPlaced: false, failures: [] })
    expect(broker.calls).toBe(0)
  })
})

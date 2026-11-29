import { describe, expect, it } from 'vitest'
import { paperAcceptanceGate, runPaperModeAcceptance } from '../../src/acceptance/runPaperModeAcceptance.js'

const gate = paperAcceptanceGate()

describe.skipIf(gate.reason === 'not_opted_in')('MR 01 paper-mode acceptance', () => {
  it('walks momentum, flagship, and one personal bot without attesting the database', async () => {
    if (!gate.run) throw new Error(gate.message)
    const report = await runPaperModeAcceptance()
    expect(report.attestationForced).toBe(false)
    expect(report.liveVenue).toMatchObject({ rejected: true, brokerCalls: 0, orderPlaced: false })
    expect(report.readiness.blockers).toContain('db_integration_attested')
    expect(report.failures).toEqual([])
    expect(report.ok).toBe(true)
    expect(report.bots.map(bot => bot.name)).toEqual(['momentum', 'flagship', 'personal'])
  }, 120000)
})

import { describe, expect, it } from 'vitest'
import { runAiBotEvaluation } from '../../src/services/ai/aiBotEvaluationLab.js'
import {
  SIMULATED_COMPARISON_ASSUMPTIONS,
  publishSimulatedComparison
} from '../../src/services/ai/simulatedComparison.js'

const fingerprint = 'a'.repeat(64)
const holdoutStart = '2026-11-20'
const asOfSession = '2026-11-25'

function prices(aaplClose, spyClose = 100) {
  return {
    AAPL: { open: 100, close: aaplClose },
    SPY: { open: 100, close: spyClose }
  }
}

const sessions = [
  { date: '2026-11-18', prices: prices(100) },
  { date: '2026-11-19', prices: prices(150) },
  { date: '2026-11-20', prices: prices(100) },
  { date: '2026-11-23', prices: prices(100) },
  { date: '2026-11-25', prices: prices(110) }
]

function event(id, asOf, version = '2.0.0') {
  return {
    id,
    metadata: {
      researchBundle: {
        definitionVersion: version,
        snapshotFingerprint: fingerprint,
        decision: {
          asOfSession: asOf,
          actionable: [{ symbol: 'AAPL', action: 'BUY', targetAllocationPct: 0.1 }]
        }
      }
    }
  }
}

function input(audience, extra = {}) {
  return {
    audience,
    events: [event('early', '2026-11-18'), event('published', '2026-11-20')],
    technicalEvents: [],
    sessions,
    holdoutStart,
    asOfSession,
    ...extra
  }
}

describe('simulated comparison', () => {
  it('matches the lab return for the same bot and held-out window', () => {
    const page = publishSimulatedComparison(input('flagship'))
    const lab = runAiBotEvaluation({
      sessions: page.sessions,
      arms: page.arms,
      initialCapital: SIMULATED_COMPARISON_ASSUMPTIONS.initialCapital,
      feePerOrder: SIMULATED_COMPARISON_ASSUMPTIONS.feePerOrder,
      slippageBps: SIMULATED_COMPARISON_ASSUMPTIONS.slippageBps
    })
    const labReturn = lab.evaluatedArms.find(arm => arm.id === 'flagship_recorded').result.totalReturnPct
    expect(page.botReturnPct).toBe(labReturn)
    expect(page.botReturnPct).toBe(1)
    expect(page.window).toEqual({ start: '2026-11-20', end: '2026-11-25', sessions: 3 })
    expect(page.label).toBe('simulated validation')
    expect(page.definitionVersions).toEqual(['2.0.0'])
    expect(page.sessions.some(row => row.date < holdoutStart)).toBe(false)
  })

  it('uses the same assumptions for flagship, personal, and momentum', () => {
    const flagship = publishSimulatedComparison(input('flagship'))
    const personal = publishSimulatedComparison(input('personal'))
    const momentum = publishSimulatedComparison(input('momentum', { technicalEvents: undefined }))
    expect(flagship.assumptions).toEqual(personal.assumptions)
    expect(personal.assumptions).toEqual(momentum.assumptions)
    expect(flagship.assumptions).toMatchObject({
      initialCapital: 10000,
      feePerOrder: 0,
      slippageBps: 0,
      executionModel: 'next_session_open'
    })
    expect(momentum.technicalReturnPct).toBe(momentum.botReturnPct)
  })

  it('rejects a future-dated bar', () => {
    expect(() => publishSimulatedComparison(input('flagship', {
      sessions: [...sessions, { date: '2026-11-26', prices: prices(110) }]
    }))).toThrow(/Future-dated bar/)
  })
})

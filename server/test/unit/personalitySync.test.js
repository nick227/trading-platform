import { describe, expect, it } from 'vitest'
import { capPaperOrder, simulationStance, ACCOUNT_RISK_PER_TRADE_CAP } from '../../src/services/community/simulationStance.js'
import { personalityStarter, SPY_STARTER_HANDLES } from '../../src/services/community/personalityRoster.js'
import { createPersonalitySyncService } from '../../src/services/community/personalitySync.js'

describe('simulation stance', () => {
  it('keeps every setting inside the 2% account limit', () => {
    for (let risk = 1; risk <= 9; risk += 1) {
      for (let action = 1; action <= 9; action += 1) {
        const stance = simulationStance(action, risk)
        expect(stance.maxRiskPerTrade).toBeLessThanOrEqual(ACCOUNT_RISK_PER_TRADE_CAP)
        const capped = capPaperOrder({ accountValue: 10000, notional: 5000, confidence: 1, stance })
        expect(capped.notional).toBeLessThanOrEqual(200)
      }
    }
    expect(simulationStance(9, 9).maxRiskPerTrade).toBeCloseTo(0.02)
    expect(simulationStance(1, 1).minConfidence).toBeGreaterThan(simulationStance(9, 9).minConfidence)
  })

  it('keeps the differentiated personality roster inside the 2% account cap', () => {
    const stances = SPY_STARTER_HANDLES.map(handle => personalityStarter(handle))
    expect(stances).toHaveLength(5)
    expect(stances.every(item => item.maxRiskPerTrade <= ACCOUNT_RISK_PER_TRADE_CAP)).toBe(true)
    expect(new Set(stances.map(item => item.symbols.join(','))).size).toBe(5)
    expect(stances.map(item => item.name).sort()).toEqual(['Adrian', 'Claire', 'Evelyn', 'Julian', 'Victor'])
  })
})

describe('personality sync', () => {
  it('stores the reader settings and does not install a schedule or create a bot', async () => {
    const rows = []
    const db = {
      publicProfile: { findUnique: async () => ({ id: 'prof_1', handle: 'momentum-ai', status: 'active', visibility: 'public', ownerUserId: 'usr_platform', broadcasting: true, featuredPortfolioId: 'port_1' }) },
      personalitySync: {
        upsert: async ({ create }) => {
          rows.push(create)
          return { id: 'sync_1', ...create }
        }
      },
      bot: { create: async () => { throw new Error('bot created') } },
      programInstallation: { create: async () => { throw new Error('schedule installed') } }
    }
    const saved = await createPersonalitySyncService({ db }).sync('usr_reader', 'momentum-ai', {})
    expect(saved.followsSourceSimulation).toBe(true)
    expect(saved.copiesSourceQuantity).toBe(false)
    expect(saved.executesAutomatically).toBe(true)
    expect(rows[0].maxRiskPerTrade).toBeLessThanOrEqual(0.02)
    expect(rows[0].aggressiveness).toBe(5)
    expect(rows[0].riskTolerance).toBe(5)
  })

  it('refuses a profile that is not broadcasting, including a human member', async () => {
    const db = {
      publicProfile: { findUnique: async () => ({ id: 'prof_member', handle: 'ada', status: 'active', visibility: 'public', ownerUserId: 'usr_ada', broadcasting: false, featuredPortfolioId: 'port_ada' }) },
      personalitySync: { upsert: async () => { throw new Error('sync stored') } }
    }
    await expect(createPersonalitySyncService({ db }).sync('usr_reader', 'ada')).rejects.toThrow(/not broadcasting/)
  })

  it('reports source simulation status from recorded paper activity', async () => {
    const db = {
      personalitySync: {
        findMany: async () => [{
          aggressiveness: 5,
          riskTolerance: 3,
          profile: { id: 'prof_1', handle: 'trend-hold', displayName: 'Evelyn', headline: null, broadcasting: true }
        }]
      },
      execution: {
        findMany: async () => [{
          sourceId: 'paper-sync:prof_1',
          simSession: '2026-11-27',
          filledAt: '2026-11-27T21:00:00Z',
          status: 'filled'
        }]
      }
    }
    const [row] = await createPersonalitySyncService({ db }).list('usr_reader')
    expect(row.followsPublishedList).toBe(false)
    expect(row.followsSourceSimulation).toBe(true)
    expect(row.copiesSourceQuantity).toBe(false)
    expect(row.executesAutomatically).toBe(true)
    expect(row.simulationStatus).toBe('simulated')
    expect(row.lastSession).toBe('2026-11-27')
    expect(row.paperBudget).toBeUndefined()
  })
})

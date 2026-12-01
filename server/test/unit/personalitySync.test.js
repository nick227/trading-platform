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

  it('gives the five SPY starters the same paper constraints', () => {
    const stances = SPY_STARTER_HANDLES.map(handle => personalityStarter(handle))
    expect(stances).toHaveLength(5)
    expect(new Set(stances.map(item => `${item.aggressiveness}:${item.riskTolerance}`)).size).toBe(1)
    expect(stances.map(item => item.name).sort()).toEqual(['Adrian', 'Claire', 'Evelyn', 'Julian', 'Marcus'])
  })
})

describe('personality sync', () => {
  it('stores the reader settings and does not install a schedule or create a bot', async () => {
    const rows = []
    const db = {
      publicProfile: { findUnique: async () => ({ id: 'prof_1', handle: 'momentum-ai', status: 'active', visibility: 'public', ownerUserId: 'usr_platform' }) },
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
    expect(saved.replicatesTrades).toBe(false)
    expect(saved.executesAutomatically).toBe(false)
    expect(rows[0].maxRiskPerTrade).toBeLessThanOrEqual(0.02)
    expect(rows[0].aggressiveness).toBe(5)
    expect(rows[0].riskTolerance).toBe(3)
  })

  it('recomputes the paper budget from the saved stance without following a list', async () => {
    const syncRow = (aggressiveness, riskTolerance) => ({
      aggressiveness, riskTolerance, profile: { handle: 'trend-hold', displayName: 'Evelyn', headline: null }
    })
    const dbFor = (aggressiveness, riskTolerance) => ({
      personalitySync: { findMany: async () => [syncRow(aggressiveness, riskTolerance)] },
      defaultPaperPortfolio: { findUnique: async () => ({ portfolio: { totalValue: 100000, cashBalance: 100000 } }) }
    })
    const [low] = await createPersonalitySyncService({ db: dbFor(2, 2) }).list('usr_reader')
    const [high] = await createPersonalitySyncService({ db: dbFor(8, 8) }).list('usr_reader')
    expect(low.followsPublishedList).toBe(false)
    expect(low.executesAutomatically).toBe(false)
    expect(low.replicatesTrades).toBe(false)
    expect(low.symbol).toBe('SPY')
    expect(low.paperBudget).toBeLessThan(high.paperBudget)
  })
})

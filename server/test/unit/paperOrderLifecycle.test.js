import { describe, expect, it } from 'vitest'
import { createPaperOrder, paperConditionMet, settleDuePaperOrders } from '../../src/services/paperOrder.js'
import { isSimulatedOnlyAiExecution } from '../../../worker/src/queues/orderWorker.js'
import { capPaperOrder, simulationStance } from '../../src/services/community/simulationStance.js'
import { configurationInstructions } from '../../src/services/ai/agentPersonality.js'

const CLOSE = { close: 100, session: '2026-11-28', source: 'test' }

function memory() {
  const rows = new Map()
  const db = {
    execution: {
      findUnique: async ({ where }) => rows.get(where.id) ?? null,
      findMany: async ({ where }) => [...rows.values()].filter(row => row.userId === where.userId && row.status === where.status && where.sourceId.in.includes(row.sourceId)),
      create: async ({ data }) => { rows.set(data.id, { ...data }); return { ...data } },
      update: async ({ where, data }) => {
        const next = { ...rows.get(where.id), ...data }
        rows.set(where.id, next)
        return next
      }
    },
    portfolio: { findUnique: async () => ({ id: 'paper', userId: 'user-1', accountKind: 'default_simulated_paper', environment: 'internal_sim' }) },
    executionAudit: { create: async () => ({}) },
    $transaction: async (fn) => fn(db),
    $queryRaw: async () => []
  }
  return { db, rows }
}

function deps(db, close = CLOSE) {
  return {
    db,
    sessionClose: async () => close,
    now: () => new Date('2026-11-28T21:00:00Z'),
    reserve: async () => ({ allowed: true }),
    finalize: async () => 1
  }
}

describe('paper account orders', () => {
  it('fills an immediate order at the session close and leaves cash reserved only for waiting orders', async () => {
    const { db, rows } = memory()
    const filled = await createPaperOrder({
      userId: 'user-1', portfolioId: 'paper', requestId: 'request-immediate-1',
      ticker: 'AAPL', direction: 'buy', quantity: 2, price: 90, instruction: 'immediate'
    }, deps(db))
    expect(filled.status).toBe('filled')
    expect(filled.filledPrice).toBe(100)
    expect(filled.filledQuantity).toBe(2)
    expect(String(filled.brokerOrderId)).toContain('simdaily_2026-11-28')

    const waiting = await createPaperOrder({
      userId: 'user-1', portfolioId: 'paper', requestId: 'request-target-1',
      ticker: 'AAPL', direction: 'buy', quantity: 1, price: 90, instruction: 'target'
    }, deps(db))
    expect(waiting.status).toBe('queued')
    expect(waiting.sourceId).toBe('paper-wait:target')
    expect(isSimulatedOnlyAiExecution(waiting)).toBe(true)
    expect(isSimulatedOnlyAiExecution({ id: 'exec_manual_live', sourceId: null })).toBe(false)
    expect(rows.size).toBe(2)

    const live = memory()
    live.db.portfolio.findUnique = async () => ({ id: 'live', userId: 'user-1', accountKind: 'brokerage', environment: 'alpaca_live' })
    await expect(createPaperOrder({
      userId: 'user-1', portfolioId: 'live', requestId: 'request-live-1',
      ticker: 'AAPL', direction: 'buy', quantity: 1, price: 90, instruction: 'immediate'
    }, deps(live.db))).rejects.toMatchObject({ code: 'PAPER_ONLY' })
  })

  it('fills a target and a conditional order only when their prices are reached', async () => {
    expect(paperConditionMet({ instruction: 'target', direction: 'buy', trigger: 90, close: 100 })).toBe(false)
    expect(paperConditionMet({ instruction: 'target', direction: 'buy', trigger: 90, close: 90 })).toBe(true)
    expect(paperConditionMet({ instruction: 'conditional', direction: 'buy', trigger: 110, close: 100 })).toBe(false)
    expect(paperConditionMet({ instruction: 'conditional', direction: 'sell', trigger: 90, close: 90 })).toBe(true)

    const { db } = memory()
    await createPaperOrder({
      userId: 'user-1', portfolioId: 'paper', requestId: 'request-target-2',
      ticker: 'MSFT', direction: 'buy', quantity: 1, price: 90, instruction: 'target'
    }, deps(db))
    await createPaperOrder({
      userId: 'user-1', portfolioId: 'paper', requestId: 'request-conditional-2',
      ticker: 'NVDA', direction: 'buy', quantity: 1, price: 110, instruction: 'conditional'
    }, deps(db))

    const stillWaiting = await settleDuePaperOrders('user-1', deps(db, CLOSE))
    expect(stillWaiting).toHaveLength(0)
    const targetFilled = await settleDuePaperOrders('user-1', deps(db, { ...CLOSE, close: 90 }))
    expect(targetFilled.map(row => row.ticker)).toEqual(['MSFT'])
    expect(targetFilled[0].status).toBe('filled')
    expect(targetFilled[0].filledPrice).toBe(90)
    const conditionalFilled = await settleDuePaperOrders('user-1', deps(db, { ...CLOSE, close: 110 }))
    expect(conditionalFilled.map(row => row.ticker)).toEqual(['NVDA'])
  })

  it('keeps agent settings, sync risk, and a published list as different effects', () => {
    const cautious = configurationInstructions({ assets: { symbols: ['SPY'] }, aggressiveness: 2, riskTolerance: 2 })
    const active = configurationInstructions({ assets: { symbols: ['QQQ', 'AAPL'] }, aggressiveness: 8, riskTolerance: 8 })
    expect(cautious).toContain('SPY')
    expect(cautious).not.toContain('AAPL')
    expect(active).toContain('Aggressiveness 8')
    const low = simulationStance(2, 2)
    const high = simulationStance(8, 8)
    const lowOrder = capPaperOrder({ accountValue: 100000, notional: 4000, confidence: 1, stance: low })
    const highOrder = capPaperOrder({ accountValue: 100000, notional: 4000, confidence: 1, stance: high })
    expect(lowOrder.notional).toBeLessThan(highOrder.notional)
    expect(low.replicatesSourceTrades).toBe(false)
    expect(high.executesAutomatically).toBe(false)
  })
})

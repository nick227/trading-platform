import { describe, expect, it } from 'vitest'
import { createPaperOrder } from '../../src/services/paperOrder.js'
import { isSimulatedOnlyAiExecution } from '../../../worker/src/queues/orderWorker.js'
import { applyConfigurationBehavior } from '../../src/services/ai/agentConfigurationBehavior.js'
import { createMemoryPrisma } from '../support/memoryPrisma.js'

async function fixture() {
  const db = createMemoryPrisma()
  await db.user.create({ data: { id: 'user-1', riskSettings: null } })
  await db.portfolio.create({ data: { id: 'paper', userId: 'user-1', environment: 'internal_sim', status: 'active', cashBalance: 1000 } })
  const data = { userId: 'user-1', portfolioId: 'paper', requestId: 'request-1', ticker: 'AAPL', direction: 'buy', quantity: 2, price: 90, instruction: 'immediate' }
  const deps = { db, sessionClose: async () => ({ close: 100, session: '2026-11-28', source: 'fixture' }), now: () => new Date('2026-12-01T22:00:00Z') }
  return { db, data, deps }
}

describe('paper account orders use shared daily admission', () => {
  it('submits outside hours without turning an old close into a fill', async () => {
    const { db, data, deps } = await fixture()
    const execution = await createPaperOrder(data, deps)
    expect(execution).toMatchObject({ status: 'queued', simulationContractVersion: 1, simulationOrderType: 'market', simulationTimeInForce: 'day', simulationEligibleSession: '2026-12-02' })
    expect(execution.filledPrice).toBeNull()
    expect(await db.portfolioCapitalReservation.findMany({})).toMatchObject([{ status: 'active', reservedCashMicros: 200000000n }])
    expect(isSimulatedOnlyAiExecution(execution)).toBe(true)
  })
  it('keeps missing data pending and uses only a reservation estimate', async () => {
    const { data, deps } = await fixture()
    const execution = await createPaperOrder(data, { ...deps, sessionClose: async () => { throw new Error('missing') } })
    expect(execution).toMatchObject({ status: 'queued', price: 90, simulationPendingReason: 'awaiting_session' })
    expect(execution.filledQuantity).toBeNull()
  })
  it('persists exact limit/stop instructions and rejects conflicting retries', async () => {
    const { data, deps, db } = await fixture()
    const limit = await createPaperOrder({ ...data, instruction: 'target' }, deps)
    expect(limit).toMatchObject({ status: 'queued', simulationOrderType: 'limit', simulationLimitPrice: '90.000000', simulationTimeInForce: 'gtc' })
    expect((await createPaperOrder({ ...data, instruction: 'target' }, deps)).id).toBe(limit.id)
    await expect(createPaperOrder({ ...data, instruction: 'conditional' }, deps)).rejects.toMatchObject({ code: 'REQUEST_ID_CONFLICT' })
    const stop = await createPaperOrder({ ...data, instruction: 'conditional', requestId: 'stop-1', price: 110 }, deps)
    expect(stop).toMatchObject({ status: 'queued', simulationOrderType: 'stop', simulationStopPrice: '110.000000' })
    expect(await db.execution.findMany({})).toHaveLength(2)
  })
  it('preserves live containment', async () => {
    const { db, data, deps } = await fixture()
    await db.portfolio.update({ where: { id: 'paper' }, data: { environment: 'alpaca_live' } })
    await expect(createPaperOrder(data, deps)).rejects.toMatchObject({ code: 'PAPER_ONLY' })
    expect(await db.execution.findMany({})).toHaveLength(0)
  })
  it('changes research limits from saved agent settings', () => {
    const subject = {
      watchlist: ['SPY', 'AAPL'],
      requests: [{ id: 1, purpose: 'verify' }, { id: 2, purpose: 'challenge' }, { id: 3, purpose: 'verify' }],
      findings: [
        { symbol: 'SPY', confidence: 0.5 },
        { symbol: 'AAPL', confidence: 0.99 },
        { symbol: 'SPY', confidence: 0.95 }
      ],
      decisions: [{ symbol: 'AAPL', action: 'BUY', confidence: 0.99, targetAllocationPct: 10 }]
    }
    const cautious = applyConfigurationBehavior(
      { assets: { symbols: ['SPY'] }, aggressiveness: 2, riskTolerance: 2, methodology: 'evidence_first' },
      subject
    )
    const active = applyConfigurationBehavior(
      { assets: { symbols: ['QQQ', 'AAPL'] }, aggressiveness: 8, riskTolerance: 8, methodology: 'evidence_first' },
      subject
    )
    expect(cautious.watchlist).toEqual(['SPY'])
    expect(cautious.requests).toHaveLength(1)
    expect(cautious.findings.map(row => row.confidence)).toEqual([0.95])
    expect(cautious.decisions[0].action).toBe('HOLD')
    expect(active.watchlist).toEqual(['AAPL'])
    expect(active.requests.length).toBeGreaterThan(cautious.requests.length)
    expect(active.findings.map(row => row.symbol)).toEqual(['AAPL'])
    expect(active.decisions[0].action).toBe('BUY')
  })

})

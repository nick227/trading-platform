import { randomUUID } from 'node:crypto'
import { describe, it, expect, afterEach } from 'vitest'
import db from '../../src/loaders/prisma.js'
import { admitSimulationOrder } from '../../src/execution/simulation/admission.js'
import { createDailyReplayBook } from '../../src/execution/simulation/replay.js'
import { processSimulationPortfolio, retainSimulationObservation, requestSimulationCancellation } from '../../src/execution/simulation/operational.js'
import { buildAuthorizationEnvelope, buildMarketObservation } from '../../src/policy/centralPolicyEngine.js'
const contexts = []
const acceptedAt = '2026-11-25T22:00:00Z', receiptAt = '2026-11-27T18:01:00Z'
afterEach(async () => {
  for (const { userId, symbol } of contexts.splice(0)) {
    const where = { userId }
    for (const table of ['executionAudit','portfolioCashEntry','portfolioCapitalReservation','tradeIntentRecord','execution','portfolio']) await db[table].deleteMany({ where })
    await db.user.delete({ where: { id: userId } })
    await db.simulationObservation.deleteMany({ where: { symbol } }); await db.simulationSymbol.deleteMany({ where: { symbol } })
  }
})

describe('operational and isolated replay conformance', () => {
  it.each([
    { name: 'eligible opening', cash: 1000, price: 105, final: receiptAt, status: 'filled' },
    { name: 'gap beyond funds', cash: 100, price: 105, final: receiptAt, status: 'refused' },
    { name: 'receipt tie cancellation', cash: 1000, price: 105, cancel: receiptAt, final: receiptAt, status: 'cancelled' },
    { name: 'missing data before cutoff', cash: 1000, final: '2026-11-30T14:29:59Z', status: 'queued' },
    { name: 'missing data at cutoff', cash: 1000, final: '2026-11-30T14:30:00Z', status: 'expired' },
    { name: 'opening limit not reached', cash: 1000, price: 105, limit: 100, final: receiptAt, status: 'queued' },
  ])('$name has the same result without sharing portfolios', async scenario => {
    const user = await db.user.create({ data: { email: `${randomUUID()}@replay.test`, passwordHash: 'test', fullName: 'Replay conformance' } })
    const symbol = `R${randomUUID().replaceAll('-','').slice(0,14).toUpperCase()}`
    contexts.push({ userId: user.id, symbol })
    const portfolio = await db.portfolio.create({ data: { id: randomUUID(), userId: user.id, name: 'Conformance', environment: 'internal_sim', accountKind: 'simulated_custom', status: 'active', cashBalance: scenario.cash, totalValue: scenario.cash } })
    const instructions = scenario.limit ? { orderType: 'limit', timeInForce: 'gtc', limitPrice: scenario.limit } : { orderType: 'market', timeInForce: 'day' }
    const replay = createDailyReplayBook({ at: acceptedAt, startingCash: scenario.cash })
    replay.submit({ id: 'research', ticker: symbol, direction: 'buy', quantity: 1, price: 100, ...instructions })
    const order = await admitSimulationOrder({ data: { id: randomUUID(), userId: user.id, portfolioId: portfolio.id, ticker: symbol, direction: 'buy', quantity: 1, price: 100 }, instructions,
      authorization: buildAuthorizationEnvelope({ authorizationMode: 'user_manual', actorUserId: user.id }),
      marketObservation: buildMarketObservation({ symbol, price: 100, asOfSession: '2026-11-25', source: 'fixture' }), now: async () => new Date(acceptedAt) }, { db })
    if (scenario.cancel) {
      replay.advance(scenario.cancel); replay.cancel('research')
      await requestSimulationCancellation({ executionId: order.id, userId: user.id }, { db, now: async () => new Date(scenario.cancel) })
    }
    if (scenario.price) {
      const bar = { symbol, session: '2026-11-27', timeframe: '1d', open: String(scenario.price), complete: true, observedAt: '2026-11-27T18:00:00Z', source: 'fixture', sourceVersion: '1', adjustmentBasis: 'unadjusted' }
      replay.advance(receiptAt); replay.observe({ ...bar, availableAt: receiptAt })
      await retainSimulationObservation(bar, { db, now: async () => new Date(receiptAt) })
    }
    const beforeResearch = await db.execution.count({ where: { userId: user.id } })
    const research = replay.advance(scenario.final).orders[0]
    expect(await db.execution.count({ where: { userId: user.id } })).toBe(beforeResearch)
    await processSimulationPortfolio(portfolio.id, { db, now: async () => new Date(scenario.final) })
    const operational = await db.execution.findUnique({ where: { id: order.id } })
    expect(operational.status).toBe(scenario.status); expect(research.status).toBe(operational.status)
    expect(research.filledPrice ?? null).toBe(operational.filledPrice)
    expect(research.simulationEventAt ?? null).toEqual(operational.simulationEventAt)
    const cashEntries = await db.portfolioCashEntry.findMany({ where: { userId: user.id } })
    expect(replay.snapshot().cash).toBeCloseTo(scenario.cash + cashEntries.reduce((total, entry) => total + Number(entry.amountMicros) / 1e6, 0), 6)
  })
})

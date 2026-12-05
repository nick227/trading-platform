import { retireLegacySimulationOrders } from '../../src/execution/simulation/legacyPending.js'
import { randomUUID } from 'node:crypto'
import { afterEach, describe, expect, it } from 'vitest'
import db from '../../src/loaders/prisma.js'
import { createPaperOrder } from '../../src/services/paperOrder.js'
import { admitSimulationOrder, admitPaperMandateOrder } from '../../src/execution/simulation/admission.js'
import { processSimulationPortfolio, retainSimulationObservation } from '../../src/execution/simulation/operational.js'
import { collectSimulationObservations } from '../../src/execution/simulation/ingestion.js'
import { buildAuthorizationEnvelope, buildMarketObservation } from '../../src/policy/centralPolicyEngine.js'
const at = new Date('2026-12-01T22:00:00Z'), contexts = []
async function fixture(cash = 1000) {
  const user = await db.user.create({ data: { email: `admission-${randomUUID()}@example.test`, passwordHash: 'test', fullName: 'Admission' } })
  const portfolio = await db.portfolio.create({ data: { id: randomUUID(), userId: user.id, name: 'Admission', environment: 'internal_sim', accountKind: 'simulated_custom', status: 'active', cashBalance: cash, totalValue: cash } })
  const symbol = `T${randomUUID().replaceAll('-', '').slice(0, 15).toUpperCase()}`
  const data = { id: randomUUID(), userId: user.id, portfolioId: portfolio.id, ticker: symbol, direction: 'buy', quantity: 1, price: 100, origin: 'manual' }
  const input = { data, authorization: buildAuthorizationEnvelope({ authorizationMode: 'user_manual', actorUserId: user.id }),
    marketObservation: buildMarketObservation({ symbol, price: 100, asOfSession: '2026-12-01', source: 'test' }), now: async () => at }
  const ctx = { user, portfolio, symbol, data, input }; contexts.push(ctx); return ctx
}
afterEach(async () => {
  for (const ctx of contexts.splice(0)) {
    const where = { userId: ctx.user.id }
    await db.executionAudit.deleteMany({ where }); await db.portfolioCashEntry.deleteMany({ where })
    await db.portfolioCapitalReservation.deleteMany({ where }); await db.tradeIntentRecord.deleteMany({ where })
    await db.execution.deleteMany({ where }); await db.bot.deleteMany({ where }); await db.portfolio.deleteMany({ where })
    await db.user.delete({ where: { id: ctx.user.id } })
    await db.simulationObservation.deleteMany({ where: { symbol: ctx.symbol } }); await db.simulationSymbol.deleteMany({ where: { symbol: ctx.symbol } })
  }
})
const admit = ctx => admitSimulationOrder(ctx.input, { db })
describe('MR4 shared admission on a real database', () => {
  it('serializes competing admissions without spending reserved cash twice', async () => {
    const ctx = await fixture(100)
    const results = await Promise.allSettled([admit(ctx), admitSimulationOrder({ ...ctx.input, data: { ...ctx.data, id: randomUUID() } }, { db })])
    expect(results.filter(x => x.status === 'fulfilled')).toHaveLength(1)
    expect(await db.execution.count({ where: { portfolioId: ctx.portfolio.id } })).toBe(1)
    expect(await db.portfolioCapitalReservation.count({ where: { portfolioId: ctx.portfolio.id, status: 'active' } })).toBe(1)
  })
  it('retries once and rejects changed instructions without duplicate audits', async () => {
    const ctx = await fixture(); const [a,b] = await Promise.all([admit(ctx), admit(ctx)])
    expect(a.id).toBe(b.id); expect(await db.executionAudit.count({ where: { executionId: a.id } })).toBe(1)
    await expect(admitSimulationOrder({ ...ctx.input, instructions: { orderType: 'limit', limitPrice: 90 } }, { db })).rejects.toMatchObject({ code: 'REQUEST_ID_CONFLICT' })
  })
  it('refuses replay and external portfolios without operational writes', async () => {
    const ctx = await fixture()
    await expect(admitSimulationOrder({ ...ctx.input, data: { ...ctx.data, sourceType: 'AI_REPLAY' } }, { db })).rejects.toMatchObject({ code: 'RESEARCH_ISOLATION_REQUIRED' })
    await db.portfolio.update({ where: { id: ctx.portfolio.id }, data: { environment: 'alpaca_live' } })
    await expect(admit(ctx)).rejects.toMatchObject({ code: 'PAPER_ONLY' })
    expect(await db.execution.count({ where: { portfolioId: ctx.portfolio.id } })).toBe(0)
  })
  it('manual submission ignores fill claims; only retained eligible evidence settles it', async () => {
    const ctx = await fixture()
    const row = await createPaperOrder({ ...ctx.data, requestId: 'manual-1', instruction: 'immediate', status: 'filled', filledPrice: 1 }, {
      db, now: () => at, sessionClose: async () => ({ session: '2026-12-01', close: 100 }) })
    expect(row).toMatchObject({ status: 'queued', filledPrice: null, filledQuantity: null, simulationEligibleSession: '2026-12-02' })
    await processSimulationPortfolio(ctx.portfolio.id, { db, now: async () => new Date('2026-12-02T15:00:00Z') })
    expect((await db.execution.findUnique({ where: { id: row.id } })).status).toBe('queued')
    await retainSimulationObservation({ symbol: ctx.symbol, session: '2026-12-02', timeframe: '1d', open: '110', complete: true,
      source: 'fixture', sourceVersion: '1', adjustmentBasis: 'unadjusted', observedAt: '2026-12-02T21:00:00Z' },
    { db, now: async () => new Date('2026-12-02T22:00:00Z') })
    await processSimulationPortfolio(ctx.portfolio.id, { db, now: async () => new Date('2026-12-02T22:01:00Z') })
    expect(await db.execution.findUnique({ where: { id: row.id } })).toMatchObject({ status: 'filled', filledPrice: 110 })
  })
  it('AI paper mandates require an enabled program and cannot prefill orders', async () => {
    const ctx = await fixture()
    const bot = await db.bot.create({ data: { id: randomUUID(), userId: ctx.user.id, portfolioId: ctx.portfolio.id, name: 'AI', enabled: true, config: {} } })
    const row = await admitPaperMandateOrder(db, { data: { ...ctx.data, botId: bot.id, origin: 'bot', sourceType: 'AI_FORWARD' } })
    expect(row).toMatchObject({ status: 'queued', simulationContractVersion: 1, filledPrice: null })
    expect(row.simulationEligibleAt > row.simulationAcceptedAt).toBe(true)
    await db.bot.update({ where: { id: bot.id }, data: { enabled: false } })
    await expect(admitPaperMandateOrder(db, { data: { ...ctx.data, id: randomUUID(), botId: bot.id } })).rejects.toMatchObject({ code: 'ORDER_REFUSED' })
  })
  it('the existing session-close response cannot masquerade as executable evidence', async () => {
    const ctx = await fixture(); const row = await admit(ctx)
    const engine = { getSimulationObservation: async () => ({ ticker: ctx.symbol, session: '2026-12-02', open: 110, close: 120, timeframe: '1d', source: 'alpha-engine price_bars' }) }
    const result = await collectSimulationObservations({ db, engine, now: async () => new Date('2026-12-02T22:00:00Z') })
    expect(result.errors.some(e => e.symbol === ctx.symbol)).toBe(true)
    expect(await db.simulationObservation.count({ where: { symbol: ctx.symbol } })).toBe(0)
    expect((await db.execution.findUnique({ where: { id: row.id } })).status).toBe('queued')
  })
  it('retires only unsubmitted legacy intents without reinterpreting historical fills', async () => {
    const ctx = await fixture()
    const versioned = await admit(ctx)
    const pending = await db.execution.create({ data: { ...ctx.data, commission: 0, fees: 0, pnl: 0, id: randomUUID(), status: 'queued' } })
    const historical = await db.execution.create({ data: { ...ctx.data, commission: 0, fees: 0, pnl: 0, id: randomUUID(), status: 'filled', filledQuantity: 1, filledPrice: 90, filledAt: at } })
    const submitted = await db.execution.create({ data: { ...ctx.data, commission: 0, fees: 0, pnl: 0, id: randomUUID(), status: 'queued', submitAttemptedAt: at } })
    await retireLegacySimulationOrders({ db })
    expect(await db.execution.findUnique({ where: { id: pending.id } })).toMatchObject({ status: 'cancelled', cancelReason: 'simulation_model_retired', simulationContractVersion: null })
    expect(await db.execution.findUnique({ where: { id: historical.id } })).toEqual(historical)
    expect(await db.execution.findUnique({ where: { id: submitted.id } })).toEqual(submitted)
    expect(await db.execution.findUnique({ where: { id: versioned.id } })).toEqual(versioned)
    await retireLegacySimulationOrders({ db })
    expect(await db.executionAudit.count({ where: { executionId: pending.id, eventType: 'cancelled' } })).toBe(1)
  })

})

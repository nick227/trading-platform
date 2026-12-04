import { randomUUID } from 'node:crypto'
import { afterEach, describe, expect, it } from 'vitest'
import prisma from '../../src/loaders/prisma.js'
import { dailySimulationInstructions } from '../../src/execution/simulation/clock.js'
import { processSimulationPortfolio, retainSimulationObservation, requestSimulationCancellation } from '../../src/execution/simulation/operational.js'
import { claimQueuedAiPaperExecution } from '../../src/services/ai/paperExecutionClaims.js'
import { runSimulationProcessingJob } from '../../src/jobs/simulationProcessingJob.js'
const ACCEPT = '2026-12-01T22:00:00Z', RECEIPT = '2026-12-02T22:00:00Z', PROCESS = '2026-12-02T22:05:00Z'
const deps = at => ({ db: prisma, now: async () => new Date(at) })
const contexts = []
async function setup(cash = 1000) {
  const user = await prisma.user.create({ data: { email: `sim3-${randomUUID()}@example.test`, passwordHash: 'test', fullName: 'MR3 test' } })
  const portfolio = await prisma.portfolio.create({ data: { id: randomUUID(), userId: user.id, name: 'MR3 test', environment: 'internal_sim', accountKind: 'simulated_custom', status: 'active', cashBalance: cash, totalValue: cash } })
  const ctx = { user, portfolio, symbol: `T${randomUUID().replaceAll('-', '').slice(0, 15).toUpperCase()}` }
  contexts.push(ctx); return ctx
}
async function order(ctx, overrides = {}) {
  const instructions = dailySimulationInstructions({ clock: { mode: 'exchange', at: ACCEPT }, decisionAt: ACCEPT, orderType: 'market', timeInForce: 'day' })
  const row = await prisma.execution.create({ data: { id: randomUUID(), userId: ctx.user.id, portfolioId: ctx.portfolio.id,
    ticker: ctx.symbol, direction: 'buy', quantity: 1, price: 100, commission: 0, fees: 0, ...instructions, ...overrides } })
  await prisma.portfolioCapitalReservation.create({ data: { id: randomUUID(), portfolioId: ctx.portfolio.id, userId: ctx.user.id,
    intentId: randomUUID(), executionId: row.id, ownerType: 'manual_platform', ownerId: ctx.user.id,
    side: row.direction, symbol: row.ticker, reservedCashMicros: row.direction === 'buy' ? BigInt(row.quantity * row.price * 1e6) : 0n,
    reservedQtyMicros: row.direction === 'sell' ? BigInt(row.quantity * 1e6) : 0n } })
  return row
}
const saved = row => prisma.execution.findUnique({ where: { id: row.id } })
const reservation = row => prisma.portfolioCapitalReservation.findUnique({ where: { executionId: row.id } })
const cashCount = row => prisma.portfolioCashEntry.count({ where: { executionId: row.id } })
function bar(ctx, changes = {}) { return { symbol: ctx.symbol, session: '2026-12-02', timeframe: '1d', open: '110', source: 'fixture', sourceVersion: '1', adjustmentBasis: 'unadjusted', complete: true, observedAt: '2026-12-02T21:00:00Z', ...changes } }
const ingest = ctx => retainSimulationObservation(bar(ctx), deps(RECEIPT))
const process = (ctx, at = PROCESS) => processSimulationPortfolio(ctx.portfolio.id, deps(at))
const cancel = (ctx, row, at) => requestSimulationCancellation({ executionId: row.id, userId: ctx.user.id }, deps(at))
afterEach(async () => {
  for (const { user, symbol } of contexts.splice(0)) {
    const where = { userId: user.id }
    await prisma.executionAudit.deleteMany({ where }); await prisma.portfolioCashEntry.deleteMany({ where })
    await prisma.portfolioCapitalReservation.deleteMany({ where }); await prisma.execution.deleteMany({ where })
    await prisma.portfolio.deleteMany({ where }); await prisma.user.delete({ where: { id: user.id } })
    await prisma.simulationObservation.deleteMany({ where: { symbol } }); await prisma.simulationSymbol.deleteMany({ where: { symbol } })
  }
})
describe('MR3 durable operational settlement (real database)', () => {
  it('pins first receipt across competing ingestion, retry and correction', async () => {
    const ctx = await setup(); const [a,b] = await Promise.all([ingest(ctx), ingest(ctx)])
    expect(a).toEqual(b)
    expect(await retainSimulationObservation(bar(ctx, { open: '200', sourceVersion: '2' }), deps(PROCESS))).toEqual(a)
    expect(await prisma.simulationObservation.count({ where: { symbol: ctx.symbol } })).toBe(1)
  })
  it('rejects caller receipt times, replay data and incomplete bars', async () => {
    const ctx = await setup()
    await expect(retainSimulationObservation({ ...bar(ctx), availableAt: RECEIPT }, deps(RECEIPT))).rejects.toThrow('database_owned')
    await expect(retainSimulationObservation({ ...bar(ctx), clockMode: 'replay' }, deps(RECEIPT))).rejects.toThrow('replay_receipt')
    await expect(retainSimulationObservation(bar(ctx, { complete: false }), deps(RECEIPT))).rejects.toThrow('completed')
    expect(await prisma.simulationObservation.count({ where: { symbol: ctx.symbol } })).toBe(0)
  })
  it('commits one fill, cash entry, audit and reservation under competing workers', async () => {
    const ctx = await setup(); const row = await order(ctx); const receipt = await ingest(ctx)
    await Promise.all([process(ctx), process(ctx)])
    const fill = await saved(row)
    expect(fill).toMatchObject({ status: 'filled', filledPrice: 110, filledQuantity: 1, simulationObservationId: receipt.id })
    expect(fill.simulationEventAt.toISOString()).toBe('2026-12-02T14:30:00.000Z')
    expect(fill.filledAt.toISOString()).toBe('2026-12-02T22:05:00.000Z')
    expect(await prisma.portfolioCashEntry.findMany({ where: { executionId: row.id } })).toMatchObject([{ amountMicros: -110000000n }])
    expect(await prisma.executionAudit.count({ where: { executionId: row.id, eventType: 'filled' } })).toBe(1)
    expect(await reservation(row)).toMatchObject({ status: 'settled' })
  })
  it('rolls back every write on audit failure and retries safely', async () => {
    const ctx = await setup(); const row = await order(ctx); await ingest(ctx)
    const broken = { $transaction: (fn, opts) => prisma.$transaction(tx => fn(new Proxy(tx, { get(target, prop) {
      if (prop === 'executionAudit') return { create: async () => { throw new Error('injected_audit_failure') } }
      return target[prop]
    } })), opts) }
    await expect(processSimulationPortfolio(ctx.portfolio.id, { ...deps(PROCESS), db: broken })).rejects.toThrow('injected')
    expect((await saved(row)).status).toBe('queued'); expect(await cashCount(row)).toBe(0)
    expect(await reservation(row)).toMatchObject({ status: 'active' })
    await process(ctx); expect((await saved(row)).status).toBe('filled')
  })
  it('rejects a gap plus fees beyond buying power and releases the reservation', async () => {
    const ctx = await setup(110); const row = await order(ctx, { fees: 1 }); await ingest(ctx); await process(ctx)
    expect(await saved(row)).toMatchObject({ status: 'refused', refusalReason: 'insufficient_funds_at_execution', filledQuantity: null })
    expect(await cashCount(row)).toBe(0); expect(await reservation(row)).toMatchObject({ status: 'released' })
  })
  it('preserves other reservations with deterministic competing-order outcomes', async () => {
    const ctx = await setup(210)
    const a = await order(ctx, { id: 'a-' + randomUUID() }); const b = await order(ctx, { id: 'b-' + randomUUID() })
    await ingest(ctx); await Promise.all([process(ctx), process(ctx)])
    expect((await saved(a)).status).toBe('filled'); expect((await saved(b)).status).toBe('refused')
  })
  it('cancellation before receipt wins idempotently and never resurrects', async () => {
    const ctx = await setup(); const row = await order(ctx)
    await cancel(ctx, row, '2026-12-02T20:00:00Z'); await cancel(ctx, row, PROCESS)
    await ingest(ctx); await process(ctx); await process(ctx, '2026-12-03T15:00:00Z')
    expect((await saved(row)).status).toBe('cancelled')
    expect(await prisma.executionAudit.count({ where: { executionId: row.id, eventType: 'cancel_requested' } })).toBe(1)
  })
  it('earlier durable receipt wins over cancellation despite delayed processing', async () => {
    const ctx = await setup(); const row = await order(ctx); await ingest(ctx)
    await cancel(ctx, row, '2026-12-02T22:01:00Z'); await process(ctx)
    expect((await saved(row)).status).toBe('filled')
  })
  it('missing data waits until DAY cutoff, expires, then ignores late data', async () => {
    const ctx = await setup(); const row = await order(ctx); await process(ctx)
    expect(await saved(row)).toMatchObject({ status: 'queued', simulationPendingReason: 'awaiting_data_watermark' })
    await process(ctx, '2026-12-03T14:30:00Z'); expect((await saved(row)).status).toBe('expired')
    await retainSimulationObservation(bar(ctx), deps('2026-12-03T15:00:00Z'))
    await process(ctx, '2026-12-03T15:01:00Z'); expect((await saved(row)).status).toBe('expired')
  })
  it('ignores legacy rows and refuses external portfolios', async () => {
    const ctx = await setup(); const row = await order(ctx, { simulationContractVersion: null })
    expect(await process(ctx)).toEqual([]); expect((await saved(row)).status).toBe('queued')
    await prisma.portfolio.update({ where: { id: ctx.portfolio.id }, data: { environment: 'alpaca_paper' } })
    await expect(process(ctx)).rejects.toThrow('internal_portfolio')
  })
  it('refuses replay contracts and missing reservations without writes', async () => {
    const ctx = await setup(); const row = await order(ctx, { simulationClockMode: 'replay' })
    await expect(process(ctx)).rejects.toThrow('exchange_contract')
    await prisma.execution.update({ where: { id: row.id }, data: { simulationClockMode: 'exchange' } })
    await prisma.portfolioCapitalReservation.deleteMany({ where: { executionId: row.id } }); await ingest(ctx)
    await expect(process(ctx)).rejects.toThrow('reservation_missing'); expect((await saved(row)).status).toBe('queued')
  })
  it('refuses an unowned sell instead of creating a short', async () => {
    const ctx = await setup(); const row = await order(ctx, { direction: 'sell' }); await ingest(ctx); await process(ctx)
    expect(await saved(row)).toMatchObject({ status: 'refused', refusalReason: 'insufficient_owned_shares_at_execution' })
  })
  it('ties favor cancellation and legacy claims cannot take versioned work', async () => {
    const ctx = await setup(); const row = await order(ctx)
    expect(await claimQueuedAiPaperExecution({ prismaClient: prisma, executionId: row.id, workerToken: 'old' })).toBe(false)
    await Promise.all([ingest(ctx), cancel(ctx, row, RECEIPT)]); await process(ctx)
    expect((await saved(row)).status).toBe('cancelled')
  })
  it.each([1, 0.000001])('settles %s owned shares with FIFO PnL and exact cash credit including fees', async quantity => {
    const ctx = await setup(); const buy = await order(ctx)
    await prisma.execution.update({ where: { id: buy.id }, data: { status: 'filled', filledQuantity: quantity, filledPrice: 80, filledAt: new Date('2026-12-01T20:00:00Z') } })
    await prisma.portfolioCapitalReservation.update({ where: { executionId: buy.id }, data: { status: 'settled' } })
    const sell = await order(ctx, { direction: 'sell', quantity, fees: quantity * 2 }); await ingest(ctx); await process(ctx)
    expect(await saved(sell)).toMatchObject({ status: 'filled', filledPrice: 110 })
    expect(Number((await saved(sell)).pnl)).toBe(quantity === 1 ? 30 : 0)
    expect(await prisma.portfolioCashEntry.findMany({ where: { executionId: sell.id } })).toMatchObject([{ amountMicros: quantity === 1 ? 108000000n : 108n }])
  })
  it('includes external cash withdrawals when checking actual fill cost', async () => {
    const ctx = await setup(200); const row = await order(ctx)
    await prisma.portfolioCashEntry.create({ data: { id: randomUUID(), portfolioId: ctx.portfolio.id, userId: ctx.user.id, entryType: 'external_withdrawal', amountMicros: -100000000n, amountDecimal: '-100', effectiveAt: new Date(ACCEPT) } })
    await ingest(ctx); await process(ctx)
    expect((await saved(row)).status).toBe('refused')
  })
  it('refuses execution for an inactive portfolio and releases resources', async () => {
    const ctx = await setup(); const row = await order(ctx)
    await prisma.portfolio.update({ where: { id: ctx.portfolio.id }, data: { status: 'archived' } })
    await ingest(ctx); await process(ctx)
    expect(await saved(row)).toMatchObject({ status: 'refused', refusalReason: 'portfolio_not_active' })
    expect((await reservation(row)).status).toBe('released')
  })
  it('GTC survives a missed receipt cutoff without using the late opening', async () => {
    const ctx = await setup(); const row = await order(ctx, { simulationTimeInForce: 'gtc', simulationExpiresAt: null })
    await retainSimulationObservation(bar(ctx), deps('2026-12-03T14:30:00Z'))
    await process(ctx, '2026-12-03T15:00:00Z')
    expect((await saved(row)).status).toBe('queued'); expect((await reservation(row)).status).toBe('active')
    expect(await cashCount(row)).toBe(0)
  })
  it('a cash-read failure fails closed and rolls back the claim', async () => {
    const ctx = await setup(); const row = await order(ctx); await ingest(ctx)
    const broken = { $transaction: (fn, opts) => prisma.$transaction(tx => fn(new Proxy(tx, { get(target, prop) {
      if (prop === 'portfolioCashEntry') return { findUnique: target[prop].findUnique.bind(target[prop]), findMany: async () => { throw new Error('cash_read_failed') } }
      return target[prop]
    } })), opts) }
    await expect(processSimulationPortfolio(ctx.portfolio.id, { ...deps(PROCESS), db: broken })).rejects.toThrow('cash_read_failed')
    expect(await saved(row)).toMatchObject({ status: 'queued', lockedAt: null, lockedBy: null })
  })
  it('background failures leave durable work available for retry', async () => {
    const ctx = await setup(); await order(ctx)
    const result = await runSimulationProcessingJob({ db: prisma, processPortfolio: async id => {
      if (id === ctx.portfolio.id) throw new Error('temporary_failure')
      return []
    } })
    expect(result.errors).toContainEqual({ portfolioId: ctx.portfolio.id, error: 'temporary_failure' })
    expect(await prisma.execution.count({ where: { portfolioId: ctx.portfolio.id, status: 'queued' } })).toBe(1)
  })
})

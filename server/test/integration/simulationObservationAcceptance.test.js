import { readFile } from 'node:fs/promises'
import { simulationSession, SIMULATION_CALENDAR_VERSION } from '../../src/execution/simulation/calendar.js'
import { spawn } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { resolve } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import db from '../../src/loaders/prisma.js'
import { createPaperOrder } from '../../src/services/paperOrder.js'
import { runSimulationProcessingCycle } from '../../src/jobs/simulationProcessingJob.js'

// Opt in only with the pinned companion checkout and a disposable database.
const enabled = Boolean(process.env.ALPHA_SIMULATION_SOURCE)
describe.skipIf(!enabled)('cross-repository unattended paper acceptance', () => {
  let child, user, portfolio, order
  beforeAll(async () => {
    if (!new URL(process.env.DATABASE_URL).pathname.endsWith('_test')) throw new Error('Disposable test database required')
    const url = new URL(process.env.ENGINE_URL)
    if (url.hostname !== '127.0.0.1') throw new Error('Loopback source required')
    child = spawn(process.env.ALPHA_SIMULATION_PYTHON || 'python', [resolve('test/support/alphaObservationServer.py'), url.port], {
      cwd: process.env.ALPHA_SIMULATION_SOURCE, env: { ...process.env, PYTHONPATH: process.env.ALPHA_SIMULATION_SOURCE }, stdio: ['ignore', 'ignore', 'pipe'] })
    let errors = ''
    child.stderr.on('data', chunk => { errors += chunk })
    for (let n = 0; n < 100; n++) {
      if (child.exitCode !== null) throw new Error(errors)
      try { if ((await fetch(`${url.origin}/openapi.json`)).ok) return } catch {}
      await new Promise(resolve => setTimeout(resolve, 100))
    }
    throw new Error(`Source did not start: ${errors}`)
  }, 20000)
  afterAll(async () => {
    if (child && child.exitCode === null) { child.kill(); await once(child, 'exit') }
    if (user) {
      const where = { userId: user.id }
      for (const model of ['executionAudit', 'portfolioCashEntry', 'portfolioCapitalReservation', 'tradeIntentRecord', 'execution', 'portfolio']) await db[model].deleteMany({ where })
      await db.user.delete({ where: { id: user.id } })
    }
    if (portfolio) {
      await db.simulationObservation.deleteMany({ where: { symbol: 'SPY' } })
      await db.simulationSymbol.deleteMany({ where: { symbol: 'SPY' } })
    }
  })
  it('uses exactly the same reviewed source and execution calendars', async () => {
    const source = JSON.parse(await readFile(resolve(process.env.ALPHA_SIMULATION_SOURCE,
      'app/market_data/contracts/xnys_2020_2028_v1.json'), 'utf8'))
    const sessions = []
    for (let at = Date.parse('2020-01-01'); at < Date.parse('2029-01-01'); at += 86400000) {
      const day = new Date(at).toISOString().slice(0, 10)
      const session = simulationSession(day)
      if (session) sessions.push([day, session.openAt, session.closeAt])
    }
    expect(source).toEqual({ version: SIMULATION_CALENDAR_VERSION, sessions })
  })
  it('submits, waits for completion, ingests verified HTTP evidence and settles durably exactly once', async () => {
    expect(await db.simulationObservation.count({ where: { symbol: 'SPY' } })).toBe(0)
    user = await db.user.create({ data: { email: `acceptance-${randomUUID()}@example.test`, passwordHash: 'fixture', fullName: 'Acceptance' } })
    portfolio = await db.portfolio.create({ data: { id: randomUUID(), userId: user.id, name: 'Isolated acceptance', environment: 'internal_sim', accountKind: 'simulated_custom', status: 'active', cashBalance: 1000, totalValue: 1000 } })
    order = await createPaperOrder({ userId: user.id, portfolioId: portfolio.id, ticker: 'SPY', direction: 'buy', quantity: 1, instruction: 'immediate', requestId: randomUUID() }, {
      db, now: () => new Date('2026-11-25T22:00:00Z'), sessionClose: async () => ({ session: '2026-11-25', close: 100 }) })
    expect(order).toMatchObject({ status: 'queued', filledPrice: null, simulationEligibleSession: '2026-11-27' })
    await runSimulationProcessingCycle({ db, now: async () => new Date('2026-11-27T17:59:00Z') })
    expect((await db.execution.findUnique({ where: { id: order.id } })).status).toBe('queued')
    const result = await runSimulationProcessingCycle({ db, now: async () => new Date('2026-11-27T18:03:00Z') })
    expect(result.ingestion).toEqual({ retained: 1, errors: [] })
    expect(result.settlement.errors).toEqual([])
    const filled = await db.execution.findUnique({ where: { id: order.id } })
    expect(filled).toMatchObject({ status: 'filled', filledPrice: 105, filledQuantity: 1, simulationEventAt: new Date('2026-11-27T14:30:00Z') })
    const evidence = await db.simulationObservation.findFirst({ where: { symbol: 'SPY' } })
    expect(evidence.availableAt).toEqual(new Date('2026-11-27T18:03:00Z'))
    expect(evidence.evidence).toMatchObject({ source: 'alpha-engine/live_bars/yfinance', adjustmentBasis: 'split_dividend_adjusted', complete: true, observedAt: '2026-11-27T18:02:00.000Z', modelVersion: 'daily_session_v1' })
    expect(evidence.evidence.sourceVersion).toMatch(/^live_bars_v1:[a-f0-9]{64}$/)
    await runSimulationProcessingCycle({ db, now: async () => new Date('2026-11-27T18:05:00Z') })
    expect(await db.execution.findUnique({ where: { id: order.id } })).toEqual(filled)
    expect(await db.simulationObservation.findFirst({ where: { symbol: 'SPY' } })).toEqual(evidence)
    expect(await db.portfolioCashEntry.count({ where: { portfolioId: portfolio.id } })).toBe(1)
    expect(await db.executionAudit.count({ where: { executionId: order.id, eventType: 'filled' } })).toBe(1)
    expect(await db.portfolioCapitalReservation.findUnique({ where: { executionId: order.id } })).toMatchObject({ status: 'settled' })
    const cash = await db.portfolioCashEntry.findFirst({ where: { portfolioId: portfolio.id } })
    expect(Number(cash.amountDecimal)).toBe(-105)
    // Portfolio cashBalance is the opening balance; the immutable ledger carries settlement.
    expect(Number((await db.portfolio.findUnique({ where: { id: portfolio.id } })).cashBalance) + Number(cash.amountDecimal)).toBe(895)
  })
})

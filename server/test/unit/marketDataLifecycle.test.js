import { describe, it, expect, vi } from 'vitest'
vi.mock('../../src/loaders/prisma.js', () => ({ default: {} }))
vi.mock('../../src/clients/engine.js', () => ({ engineClient: {} }))
import { mergeCoverage, resolveActiveUniverse } from '../../src/services/activeSecurityUniverse.js'
import { runMarketDataJob, persistObservation } from '../../src/jobs/marketDataJob.js'

function harness() {
  const rows = new Map(); const quotes = new Map(); const job = {}
  const coverage = {
    findMany: vi.fn(async ({ where }) => [...rows.values()].filter(r => where.core ? r.core : r.active && (!where.OR || !r.nextAttemptAt || r.nextAttemptAt <= now))),
    upsert: vi.fn(async ({ create }) => rows.set(create.ticker, { consecutiveFailures: 0, ...rows.get(create.ticker), ...create })),
    updateMany: vi.fn(async () => {}),
    update: vi.fn(async ({ where, data }) => Object.assign(rows.get(where.ticker), data)),
  }
  let now = new Date()
  const db = {
    marketDataCoverage: coverage,
    marketDataJob: {
      createMany: vi.fn(async () => {}),
      updateMany: vi.fn(async ({ where, data }) => {
        if (where.AND && ((job.leaseUntil && job.leaseUntil >= now) || (job.lastStartedAt && now - job.lastStartedAt < 300000))) return { count: 0 }
        if (where.leaseOwner && where.leaseOwner !== job.leaseOwner) return { count: 0 }
        Object.assign(job, data); return { count: 1 }
      }),
    },
    coreSecurity: { findMany: vi.fn(async () => [{ symbol: 'AAPL' }]) },
    portfolio: { findMany: vi.fn(async () => [{ id: 'paper' }]) },
    positionLot: { findMany: vi.fn(async () => [{ symbol: 'AAPL' }, { symbol: 'AAPL' }]) },
    bot: { findMany: vi.fn(async () => [{ config: { tickers: ['AAPL'], universe: { symbols: ['MSFT'] } } }]) },
    researchPaperActivation: { findMany: vi.fn(async () => []) },
    securityWatchlist: { findMany: vi.fn(async () => [{ ticker: 'MSFT' }]) },
    liveQuote: {
      createMany: vi.fn(async ({ data }) => { for (const row of data) if (!quotes.has(row.ticker)) quotes.set(row.ticker, row) }),
      updateMany: vi.fn(async ({ where, data }) => { const row = quotes.get(where.ticker); if (!row.observedAt || row.observedAt < data.observedAt) Object.assign(row, data) }),
    },
  }
  db.$transaction = async fn => fn(db)
  const engine = {
    getMarketDataCore: vi.fn(async () => ({ symbols: ['AAPL'] })),
    syncMarketDataCoverage: vi.fn(async () => ({})),
    getMarketDataObservations: vi.fn(async symbols => ({ observations: symbols.map(symbol => ({ symbol, price: 100, observedAt: new Date(+now - 86400000).toISOString(), historyBars: 50, historyThrough: new Date(+now - 86400000).toISOString() })) })),
  }
  return { db, engine, rows, quotes, job, run: () => runMarketDataJob({ db, engine, now }), advance: () => { now = new Date(+now + 301000) } }
}
describe('shared background coverage', () => {
  it('deduplicates owners and aliases while keeping coverage requirements distinct', () => {
    expect(mergeCoverage({ core: ['aapl'], holdings: Array(100).fill('AAPL'), watchlists: ['brk.b', 'BRK-B'] })).toEqual([
      expect.objectContaining({ ticker: 'AAPL', core: true, holdings: true, historyRequired: true, researchRequired: true }),
      expect.objectContaining({ ticker: 'BRK-B', watchlists: true, historyRequired: false, researchRequired: false }),
    ])
  })
  it('runs without requests, shares provider batches and skips a duplicate scheduler', async () => {
    const h = harness(); await h.run(); expect((await h.run()).skipped).toBe(true)
    expect(h.engine.getMarketDataObservations).toHaveBeenCalledTimes(1)
    expect(h.quotes.size).toBe(2)
    expect(h.db.portfolio.findMany.mock.calls[0][0].where.environment.in).not.toContain('alpaca_live')
  })
  it('retains quotes/core on outage, persists error/backoff, then recovers', async () => {
    const h = harness(); await h.run(); const before = h.quotes.get('AAPL').observedAt
    h.advance(); h.engine.getMarketDataCore.mockRejectedValueOnce(new Error('offline'))
    h.engine.getMarketDataObservations.mockRejectedValueOnce(new Error('provider offline'))
    await h.run()
    expect(h.quotes.get('AAPL').observedAt).toBe(before)
    expect(h.rows.get('AAPL').core).toBe(true)
    expect(h.rows.get('AAPL').lastError).toBe('provider offline')
    expect(h.rows.get('AAPL').consecutiveFailures).toBe(1)
    h.advance(); await h.run()
    expect(h.rows.get('AAPL').lastError).toBeNull()
  })
  it('never regresses live data to a prior daily close and rejects unknown/future time', async () => {
    const h = harness(); await h.run()
    const before = h.quotes.get('AAPL')
    await persistObservation(h.db, { symbol: 'AAPL', price: 1, observedAt: '2020-01-01' })
    expect(h.quotes.get('AAPL')).toEqual(before)
    await expect(persistObservation(h.db, { symbol: 'X', price: 1 })).rejects.toThrow()
    await expect(persistObservation(h.db, { symbol: 'X', price: 1, observedAt: '2099-01-01' })).rejects.toThrow()
  })
})

it('uses the administrator core rather than treating the engine catalog as application policy', async () => {
  const h = harness()
  h.db.coreSecurity.findMany.mockResolvedValue([{ symbol: 'NEWCORE' }])
  const rows = await resolveActiveUniverse(h.db, ['ENGINEONLY'])
  expect(rows.find(r => r.ticker === 'NEWCORE')).toMatchObject({ core: true, researchRequired: true })
  expect(rows.find(r => r.ticker === 'ENGINEONLY')).toBeUndefined()
  expect(rows.find(r => r.ticker === 'AAPL')).toMatchObject({ core: false, holdings: true })
})

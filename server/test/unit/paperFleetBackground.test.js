import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { runAiPaperFleet } from '../../src/jobs/aiPaperFleetJob.js'
import { createPaperOrder, settleDuePaperOrders } from '../../src/services/paperOrder.js'
import { simulateSyncedPersonalities } from '../../src/services/community/personalitySyncSimulation.js'

const SESSION = '2026-11-27'
const OPEN = new Date('2026-11-27T15:00:00Z')

function match(row, where = {}) {
  if (where.id && row.id !== where.id) return false
  if (where.userId && row.userId !== where.userId) return false
  if (where.status && row.status !== where.status) return false
  if (where.portfolioId && row.portfolioId !== where.portfolioId) return false
  if (where.clientOrderId && row.clientOrderId !== where.clientOrderId) return false
  if (where.sourceId?.in && !where.sourceId.in.includes(row.sourceId)) return false
  return true
}

function store() {
  const executions = []
  const syncs = []
  const papers = new Map()
  const db = {
    execution: {
      findMany: async ({ where } = {}) => executions.filter(row => match(row, where)),
      findFirst: async ({ where } = {}) => executions.find(row => match(row, where)) ?? null,
      findUnique: async ({ where } = {}) => executions.find(row => match(row, where)) ?? null,
      create: async ({ data }) => {
        executions.push({ ...data })
        return { ...data }
      },
      update: async ({ where, data }) => {
        const row = executions.find(item => item.id === where.id)
        Object.assign(row, data)
        return { ...row }
      }
    },
    executionAudit: { create: async () => ({}) },
    personalitySync: { findMany: async () => syncs.map(row => ({ ...row, profile: { ...row.profile } })) },
    defaultPaperPortfolio: {
      findUnique: async ({ where }) => {
        const portfolio = papers.get(where.userId)
        return portfolio ? { portfolio } : null
      }
    },
    portfolio: { findUnique: async () => papers.get('reader') },
    $transaction: async (fn) => fn(db),
    $queryRaw: async () => []
  }
  return { db, executions, syncs, papers }
}

function paperAccount(overrides = {}) {
  return {
    id: 'prt_reader',
    userId: 'reader',
    accountKind: 'default_simulated_paper',
    environment: 'internal_sim',
    cashBalance: 10000,
    totalValue: 10000,
    ...overrides
  }
}

describe('background paper simulation', () => {
  // Fixture closes must not become stale as the CI calendar advances.
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-11-27T21:00:00Z'))
  })
  afterEach(() => vi.useRealTimers())

  it('fills a waiting paper order on the fleet pass without an HTTP request', async () => {
    const { db, executions } = store()
    executions.push({
      id: 'exe_wait', userId: 'reader', portfolioId: 'prt_reader', ticker: 'MSFT',
      direction: 'buy', quantity: 1, price: 90, status: 'queued', sourceId: 'paper-wait:target'
    })
    const report = await runAiPaperFleet({
      pass: 'open',
      now: OPEN,
      listBots: async () => [],
      settle: async () => {},
      recordFailure: async () => {},
      settlePaperOrders: () => settleDuePaperOrders(null, {
        db,
        sessionClose: async () => ({ close: 90, session: SESSION, source: 'test' }),
        now: () => new Date('2026-11-27T21:00:00Z'),
        finalize: async () => 1
      }),
      simulateSyncs: async () => []
    })
    expect(report.session).toBe(SESSION)
    expect(report.paperOrders.map(row => row.ticker)).toEqual(['MSFT'])
    expect(executions[0].status).toBe('filled')
    expect(executions[0].filledPrice).toBe(90)
  })

  it('evaluates waiting orders when the exchange is closed', async () => {
    const calls = []
    const report = await runAiPaperFleet({
      pass: 'open',
      now: new Date('2026-11-28T15:00:00Z'),
      listBots: async () => { throw new Error('bots listed') },
      settlePaperOrders: async () => { calls.push('orders'); return [] },
      simulateSyncs: async () => { calls.push('syncs'); return [{ status: 'waiting_for_source' }] }
    })
    expect(report.reason).toBe('market_closed')
    expect(calls.sort()).toEqual(['orders', 'syncs'])
    expect(report.syncs[0].status).toBe('waiting_for_source')
  })

  it('follows the source fill onto the reader paper account and does not repeat it', async () => {
    const { db, executions, syncs, papers } = store()
    papers.set('reader', paperAccount())
    syncs.push({
      id: 'sync_1', userId: 'reader', aggressiveness: 5, riskTolerance: 3,
      profile: { id: 'prof_1', handle: 'trend-hold', featuredPortfolioId: 'prt_source' }
    })
    executions.push({
      id: 'exe_source', userId: 'platform', portfolioId: 'prt_source', ticker: 'SPY',
      direction: 'buy', quantity: 40, price: 500, status: 'filled', simSession: SESSION,
      filledQuantity: 40, filledPrice: 500, filledAt: '2026-11-27T21:00:00Z', sourceId: 'paper-now'
    })
    const first = await simulateSyncedPersonalities({ session: SESSION, db, now: new Date('2026-11-27T21:30:00Z') })
    const reader = executions.filter(row => row.userId === 'reader')
    expect(first[0].status).toBe('simulated')
    expect(reader).toHaveLength(1)
    expect(reader[0].sourceId).toBe('paper-sync:prof_1')
    expect(reader[0].quantity).toBeGreaterThan(0)
    expect(reader[0].quantity).not.toBe(40)
    expect(reader[0].brokerOrderId).toContain(`simdaily_${SESSION}`)
    const second = await simulateSyncedPersonalities({ session: SESSION, db, now: new Date('2026-11-27T21:40:00Z') })
    expect(second[0].status).toBe('simulated')
    expect(executions.filter(row => row.userId === 'reader')).toHaveLength(1)
  })

  it('waits when the source has no session fill and never writes a live portfolio', async () => {
    const quiet = store()
    quiet.papers.set('reader', paperAccount())
    quiet.syncs.push({
      id: 'sync_1', userId: 'reader', aggressiveness: 5, riskTolerance: 3,
      profile: { id: 'prof_1', handle: 'trend-hold', featuredPortfolioId: 'prt_source' }
    })
    const waiting = await simulateSyncedPersonalities({ session: SESSION, db: quiet.db })
    expect(waiting[0].status).toBe('waiting_for_source')
    expect(quiet.executions).toHaveLength(0)

    const live = store()
    live.papers.set('reader', paperAccount({ environment: 'alpaca_live', accountKind: 'brokerage' }))
    live.syncs.push(quiet.syncs[0])
    live.executions.push({
      id: 'exe_source', userId: 'platform', portfolioId: 'prt_source', ticker: 'SPY',
      direction: 'buy', quantity: 40, price: 500, status: 'filled', simSession: SESSION,
      filledQuantity: 40, filledPrice: 500, sourceId: 'paper-now'
    })
    const skipped = await simulateSyncedPersonalities({ session: SESSION, db: live.db })
    expect(skipped[0].status).toBe('paper_only')
    expect(live.executions.filter(row => row.userId === 'reader')).toHaveLength(0)

    const quietBroadcast = store()
    quietBroadcast.papers.set('reader', paperAccount())
    quietBroadcast.syncs.push({
      id: 'sync_1', userId: 'reader', aggressiveness: 5, riskTolerance: 5,
      profile: { id: 'prof_1', handle: 'ada', featuredPortfolioId: 'prt_source', broadcasting: false }
    })
    quietBroadcast.executions.push({
      id: 'exe_source', userId: 'ada', portfolioId: 'prt_source', ticker: 'SPY',
      direction: 'buy', quantity: 40, price: 500, status: 'filled', simSession: SESSION,
      filledQuantity: 40, filledPrice: 500, sourceId: 'paper-now'
    })
    const paused = await simulateSyncedPersonalities({ session: SESSION, db: quietBroadcast.db })
    expect(paused[0].status).toBe('not_broadcasting')
    expect(quietBroadcast.executions.filter(row => row.userId === 'reader')).toHaveLength(0)
  })

  it('does not replay a fill from before broadcasting resumed, and does not repeat a later fill', async () => {
    const { db, executions, syncs, papers } = store()
    papers.set('reader', paperAccount())
    syncs.push({
      id: 'sync_1', userId: 'reader', aggressiveness: 5, riskTolerance: 5,
      profile: {
        id: 'prof_1', handle: 'ada', featuredPortfolioId: 'prt_source',
        broadcasting: true, broadcastingSince: '2026-11-27T20:00:00Z'
      }
    })
    executions.push(
      {
        id: 'exe_paused', userId: 'ada', portfolioId: 'prt_source', ticker: 'SPY',
        direction: 'buy', quantity: 2, price: 500, status: 'filled', simSession: SESSION,
        filledQuantity: 2, filledPrice: 500, filledAt: '2026-11-27T15:00:00Z', sourceId: 'paper-now'
      },
      {
        id: 'exe_live', userId: 'ada', portfolioId: 'prt_source', ticker: 'QQQ',
        direction: 'buy', quantity: 3, price: 400, status: 'filled', simSession: SESSION,
        filledQuantity: 3, filledPrice: 400, filledAt: '2026-11-27T21:00:00Z', sourceId: 'paper-now'
      }
    )
    const first = await simulateSyncedPersonalities({ session: SESSION, db, now: new Date('2026-11-27T21:30:00Z') })
    const reader = executions.filter(row => row.userId === 'reader')
    expect(first[0].status).toBe('simulated')
    expect(reader.map(row => row.ticker)).toEqual(['QQQ'])
    await simulateSyncedPersonalities({ session: SESSION, db, now: new Date('2026-11-27T21:40:00Z') })
    expect(executions.filter(row => row.userId === 'reader')).toHaveLength(1)
  })

  it('leaves a manual paper order at the requested quantity', async () => {
    const { db, papers } = store()
    papers.set('reader', paperAccount())
    const filled = await createPaperOrder({
      userId: 'reader', portfolioId: 'prt_reader', requestId: 'request-manual-1',
      ticker: 'SPY', direction: 'buy', quantity: 50, price: 90, instruction: 'immediate'
    }, {
      db,
      sessionClose: async () => ({ close: 100, session: SESSION, source: 'test' }),
      now: () => new Date('2026-11-27T21:00:00Z'),
      reserve: async () => ({ allowed: true }),
      finalize: async () => 1
    })
    expect(filled.quantity).toBe(50)
    expect(filled.sourceId).toBe('paper-now')
  })
})

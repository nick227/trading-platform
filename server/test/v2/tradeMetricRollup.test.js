import { describe, expect, it } from 'vitest'
import { memoryPrisma } from './support/memoryPrisma.js'
import { normalizeFill } from '../../src/v2/brokers/adapter.js'
import { syncBrokerConnection } from '../../src/v2/brokers/sync.js'
import {
  tradeMetricOf, entrySlippageOf, adherenceOf, rollupSession, rollupSessions, backfillTradeMetrics,
  summarizeTradeMetrics, readTradeMetricSummary, factKey, V2_EVENT_TYPE,
} from '../../src/v2/tradeMetricRollup.js'

const U = 'usr_1'
const S = '2026-12-21'
const at = (hhmm, session = S) => new Date(`${session}T${hhmm}:00Z`)
const NOW = at('20:00')
const quiet = { info() {}, warn() {}, error() {} }

const plan = { entryPrice: 140, stopPrice: 139, sizingInputs: { riskStop: 139 } }
const ev = (over = {}) => ({ id: 'evt_a', userId: U, session: S, symbol: 'NVDA', origin: 'planned', checkIn: null, current: plan, ...over })
let n = 0
const f = (side, price, qty, time, over = {}) => ({ id: `f${++n}`, eventId: 'evt_a', userId: U, session: S, side, price, qty, filledAt: at(time), source: 'manual', supersededById: null, matchStatus: null, ...over })

async function block(db, { symbol = 'NVDA', entry = 140, stop = 139, session = S, checkIn = null, origin = 'planned' } = {}) {
  const e = await db.calendarEvent.create({
    data: { userId: U, session, symbol, kind: 'trade', state: 'watching', checkIn, origin,
      versions: { create: [{ version: 1, author: 'user', entryPrice: entry, stopPrice: stop, sizingInputs: { riskCents: 10_000, riskStop: stop } }] } },
    include: { versions: true },
  })
  await db.calendarEvent.update({ where: { id: e.id }, data: { currentVersionId: e.versions[0].id } })
  return e
}
const addFill = (db, eventId, side, price, qty, time, over = {}) =>
  db.tradeFill.create({ data: { userId: U, eventId, session: over.session ?? S, side, price, qty, filledAt: at(time, over.session ?? S), ...over } })

describe('tradeMetricOf (pure)', () => {
  it('excludes soft-superseded manual fills and untracked broker fills; broker wins the source', () => {
    const broker = f('buy', 140.1, 100, '14:40', { source: 'broker' })
    const fact = tradeMetricOf(ev(), [
      f('buy', 141, 100, '14:39', { supersededById: broker.id }), // the manual report the broker replaced
      broker,
      f('sell', 150, 10, '14:50', { source: 'broker', matchStatus: 'untracked_exit' }),
    ], { now: NOW })
    expect(fact).toMatchObject({
      sourceExecutionId: factKey('evt_a'), eventType: V2_EVENT_TYPE, sourceId: 'evt_a', userId: U,
      quantity: 100, soldQty: 0, entryPrice: 140.1, fillSource: 'broker', fillCount: 1, closed: false, outcome: 'open', pnl: 0, holdingMinutes: 0,
    })
    expect(fact.date.toISOString()).toBe('2026-12-21T00:00:00.000Z')
  })

  it('is null when nothing tracked was bought (only a superseded manual buy, or only a sale)', () => {
    expect(tradeMetricOf(ev(), [f('buy', 140, 100, '14:40', { supersededById: 'x' })])).toBeNull()
    expect(tradeMetricOf(ev(), [f('sell', 140, 100, '14:40')])).toBeNull()
  })

  it('split buys average into one entry; slippage in cents (on all shares) and bps against the plan', () => {
    const fact = tradeMetricOf(ev(), [f('buy', 140.1, 50, '14:40'), f('buy', 140.3, 50, '14:41')])
    expect(fact.entryPrice).toBe(140.2)
    expect(fact.plannedEntryCents).toBe(14_000)
    expect(fact.entrySlippageCents).toBe(2_000) // $0.20 × 100 shares
    expect(fact.entrySlippageBps).toBe(14.29) // 0.20 / 140
    expect(fact.capitalUsed).toBe(14_020)
  })

  it('a better-than-planned fill is negative slippage; no plan means no slippage', () => {
    expect(entrySlippageOf({ plannedEntry: 140, avgBuy: 139.95, qty: 10 })).toEqual({ plannedEntryCents: 14_000, entrySlippageCents: -50, entrySlippageBps: -3.57 })
    expect(entrySlippageOf({ plannedEntry: null, avgBuy: 139.95, qty: 10 })).toEqual({ plannedEntryCents: null, entrySlippageCents: null, entrySlippageBps: null })
    const fact = tradeMetricOf(ev({ current: null, origin: 'unplanned_broker' }), [f('buy', 140, 10, '14:40', { source: 'broker' }), f('sell', 141, 10, '14:45', { source: 'broker' })])
    expect(fact).toMatchObject({ plannedEntryCents: null, entrySlippageCents: null, realizedR: null, adherence: 'unplanned', outcome: 'win', pnl: 10 })
  })

  it('partial exit: realized R and hold time on the sold shares, still open', () => {
    const fills = [f('buy', 140.1, 50, '14:40'), f('buy', 140.3, 50, '14:41'), f('sell', 142, 50, '15:10')]
    const fact = tradeMetricOf(ev(), fills)
    expect(fact).toMatchObject({ closed: false, outcome: 'open', soldQty: 50, pnl: 90, realizedR: 0.9, holdingMinutes: 30, exitPrice: 142, isWin: false })
    expect(fact.returnPct).toBeCloseTo((90 / (140.2 * 50)) * 100, 4)
  })

  it('scale-out to flat: closed, R over all shares, hold to the last sale', () => {
    const fills = [f('buy', 140.1, 50, '14:40'), f('buy', 140.3, 50, '14:41'), f('sell', 142, 50, '15:10'), f('sell', 139, 50, '15:40')]
    const fact = tradeMetricOf(ev({ checkIn: 'late' }), fills)
    expect(fact).toMatchObject({ closed: true, outcome: 'win', isWin: true, soldQty: 100, pnl: 30, realizedR: 0.3, holdingMinutes: 60, exitPrice: 140.5, adherence: 'broke', checkIn: 'late' })
  })

  it('folds the check-in into followed · broke · unrated', () => {
    expect(adherenceOf({ checkIn: 'followed' })).toBe('followed')
    expect(adherenceOf({ checkIn: 'moved_stop' })).toBe('broke')
    expect(adherenceOf({ checkIn: null })).toBe('unrated')
  })
})

describe('rollupSession', () => {
  it('writes one fact per trade block and is idempotent on re-run', async () => {
    const db = memoryPrisma()
    const a = await block(db)
    const b = await block(db, { symbol: 'SPY', entry: 600, stop: 598 })
    await addFill(db, a.id, 'buy', 140.05, 100, '14:40')
    await addFill(db, a.id, 'sell', 141, 100, '15:00')
    await addFill(db, b.id, 'buy', 600, 10, '14:45')

    const first = await rollupSession(db, { userId: U, session: S, now: NOW })
    expect(first).toEqual({ session: S, upserted: 2, removed: 0 })
    const snapshot = structuredClone(db.tradeMetricFact.rows)

    const again = await rollupSession(db, { userId: U, session: S, now: NOW })
    expect(again).toEqual({ session: S, upserted: 2, removed: 0 })
    expect(db.tradeMetricFact.rows).toHaveLength(2)
    expect(db.tradeMetricFact.rows.map(({ updatedAt, ...r }) => r)).toEqual(snapshot.map(({ updatedAt, ...r }) => r))
    expect(db.tradeMetricFact.rows.find((r) => r.sourceId === a.id)).toMatchObject({ closed: true, pnl: 95, realizedR: 0.95, entrySlippageCents: 500 })
  })

  it('follows a later change: a new sale updates the row, a block that loses its fills loses its fact', async () => {
    const db = memoryPrisma()
    const a = await block(db)
    const b = await block(db, { symbol: 'SPY', entry: 600, stop: 598 })
    await addFill(db, a.id, 'buy', 140, 100, '14:40')
    const bBuy = await addFill(db, b.id, 'buy', 600, 10, '14:45')
    await rollupSession(db, { userId: U, session: S, now: NOW })
    expect(db.tradeMetricFact.rows.find((r) => r.sourceId === a.id)).toMatchObject({ closed: false, outcome: 'open' })

    await addFill(db, a.id, 'sell', 139, 100, '15:00')
    await db.tradeFill.updateMany({ where: { id: bBuy.id }, data: { eventId: a.id + '_elsewhere' } }) // moved off block b
    const r = await rollupSession(db, { userId: U, session: S, now: NOW })
    expect(r).toEqual({ session: S, upserted: 1, removed: 1 })
    expect(db.tradeMetricFact.rows).toHaveLength(1)
    expect(db.tradeMetricFact.rows[0]).toMatchObject({ sourceId: a.id, closed: true, outcome: 'loss', realizedR: -1 })
  })

  it('leaves other sessions, other users and legacy fill facts alone', async () => {
    const db = memoryPrisma()
    const a = await block(db)
    const other = await block(db, { session: '2026-12-22' })
    await addFill(db, a.id, 'buy', 140, 10, '14:40')
    await addFill(db, other.id, 'buy', 140, 10, '14:40', { session: '2026-12-22' })
    await db.tradeMetricFact.create({ data: { sourceExecutionId: 'exec_legacy', eventType: 'fill', userId: U, date: new Date(`${S}T00:00:00.000Z`), sourceId: null } })
    await rollupSessions(db, { userId: U, sessions: ['2026-12-22'], now: NOW, log: quiet })
    await rollupSession(db, { userId: U, session: S, now: NOW })
    expect(db.tradeMetricFact.rows.map((r) => r.sourceExecutionId).sort()).toEqual(['exec_legacy', factKey(a.id), factKey(other.id)].sort())
  })

  it('never throws from the hook: a failure is logged and reported', async () => {
    const db = memoryPrisma()
    db.tradeFill.findMany = async () => { throw new Error('db down') }
    const errors = []
    const out = await rollupSessions(db, { userId: U, sessions: [S], log: { error: (o) => errors.push(o) } })
    expect(out).toEqual([{ session: S, error: true }])
    expect(errors).toHaveLength(1)
  })
})

describe('broker-sync post-import hook', () => {
  it('rolls up the imported session: the broker fill replaces the manual one in the fact', async () => {
    const db = memoryPrisma()
    await db.brokerConnection.create({ data: { id: 'bcn_1', userId: U, externalAccountId: 'PA123', encryptedApiKey: 'x', encryptedApiSecret: 'y' } })
    const e = await db.calendarEvent.create({
      data: { userId: U, session: S, symbol: 'NVDA', kind: 'trade', state: 'watching', versions: { create: [{ version: 1, author: 'user', entryPrice: 140, stopPrice: 139, goalPrice: 143,
        windowStartAt: at('14:35'), windowEndAt: at('15:35'), sizedQty: 100, sizingInputs: { riskCents: 10_000, riskStop: 139 }, createdAt: at('13:00') }] } },
      include: { versions: true },
    })
    await db.calendarEvent.update({ where: { id: e.id }, data: { currentVersionId: e.versions[0].id } })
    await addFill(db, e.id, 'buy', 141, 100, '14:40') // the user's own report, off by a dollar
    const fills = [normalizeFill({ externalFillId: 'x1', externalOrderId: 'o1', symbol: 'NVDA', side: 'buy', qty: 100, price: 140.02, filledAt: at('14:40') })]
    const adapter = () => ({
      getAccount: async () => ({ equity: 25_000, buyingPower: 50_000, cash: 25_000, currency: 'USD', status: 'ACTIVE' }),
      listFills: async () => fills, listPositions: async () => [], listOpenOrders: async () => [],
    })
    const r = await syncBrokerConnection(db, 'bcn_1', { now: at('15:00'), log: quiet, makeAdapter: adapter })
    expect(r.ok).toBe(true)
    expect(db.tradeMetricFact.rows).toHaveLength(1)
    expect(db.tradeMetricFact.rows[0]).toMatchObject({ sourceId: e.id, fillSource: 'broker', fillCount: 1, entryPrice: 140.02, entrySlippageCents: 200, entrySlippageBps: 1.43 })

    // A second sync with nothing new changes nothing.
    const before = structuredClone(db.tradeMetricFact.rows)
    await syncBrokerConnection(db, 'bcn_1', { now: at('15:05'), log: quiet, makeAdapter: adapter })
    expect(db.tradeMetricFact.rows.map(({ updatedAt, ...x }) => x)).toEqual(before.map(({ updatedAt, ...x }) => x))
  })
})

describe('backfill + read side', () => {
  it('backfills every (user, session) pair idempotently and summarizes adherence vs outcome', async () => {
    const db = memoryPrisma()
    const won = await block(db, { checkIn: 'followed' })
    const lost = await block(db, { symbol: 'SPY', entry: 600, stop: 598, checkIn: 'moved_stop' })
    const open = await block(db, { symbol: 'QQQ', entry: 500, stop: 499, session: '2026-12-22' })
    await addFill(db, won.id, 'buy', 140, 100, '14:40', { source: 'broker' })
    await addFill(db, won.id, 'sell', 142, 100, '15:00', { source: 'broker' })
    await addFill(db, lost.id, 'buy', 600.1, 10, '14:40')
    await addFill(db, lost.id, 'sell', 597, 10, '15:00')
    await addFill(db, open.id, 'buy', 500, 5, '14:40', { session: '2026-12-22', source: 'paper' })

    const t1 = await backfillTradeMetrics(db, { now: NOW, log: quiet })
    const t2 = await backfillTradeMetrics(db, { now: NOW, log: quiet })
    expect(t1).toEqual({ pairs: 2, upserted: 3, removed: 0, failed: 0 })
    expect(t2).toEqual(t1)
    expect(db.tradeMetricFact.rows).toHaveLength(3)

    const all = summarizeTradeMetrics(db.tradeMetricFact.rows)
    expect(all).toMatchObject({ trades: 3, closed: 2, wins: 1, losses: 1, pnlCents: 20_000 - 3_100, avgR: 0.22, totalR: 0.45, totalEntrySlippageCents: 100 })
    expect(all.adherenceVsOutcome).toEqual({
      followed: { win: 1, loss: 0, scratch: 0, pnlCents: 20_000, avgR: 2 },
      broke: { win: 0, loss: 1, scratch: 0, pnlCents: -3_100, avgR: -1.55 },
    })

    const brokerOnly = await readTradeMetricSummary(db, { userId: U, sources: ['broker', 'paper'] })
    expect(brokerOnly).toMatchObject({ trades: 2, closed: 1, wins: 1 })
    const firstDay = await readTradeMetricSummary(db, { userId: U, from: S, to: S })
    expect(firstDay.trades).toBe(2)
  })
})

describe('manual-fill post-write hook (no broker connected)', () => {
  it('record, check in and undo keep the v2_trade row fresh', async () => {
    const { recordFill, undoLastFill, checkIn } = await import('../../src/v2/fills.js')
    const db = memoryPrisma()
    const e = await db.calendarEvent.create({
      data: { userId: U, session: S, symbol: 'NVDA', kind: 'trade', state: 'watching', versions: { create: [{ version: 1, author: 'user', entryPrice: 140, stopPrice: 139, goalPrice: 143,
        windowStartAt: at('14:35'), windowEndAt: at('15:35'), sizedQty: 100, sizingInputs: { riskCents: 10_000, riskStop: 139 } }] } },
      include: { versions: true },
    })
    await db.calendarEvent.update({ where: { id: e.id }, data: { currentVersionId: e.versions[0].id } })
    const fact = () => db.tradeMetricFact.rows.find((r) => r.sourceId === e.id)

    await recordFill(db, { userId: U, eventId: e.id, side: 'buy', price: 140.1, now: at('14:40') })
    expect(fact()).toMatchObject({ fillSource: 'manual', closed: false, outcome: 'open', entrySlippageCents: 1_000 })

    await recordFill(db, { userId: U, eventId: e.id, side: 'sell', price: 142.1, now: at('15:00') })
    expect(fact()).toMatchObject({ closed: true, outcome: 'win', realizedR: 2, adherence: 'unrated', holdingMinutes: 20 })

    await checkIn(db, { userId: U, eventId: e.id, answer: 'followed', now: at('15:01') })
    expect(fact()).toMatchObject({ adherence: 'followed', checkIn: 'followed' })

    await undoLastFill(db, { userId: U, eventId: e.id })
    expect(fact()).toMatchObject({ closed: false, outcome: 'open', adherence: 'unrated', soldQty: 0 })
    await undoLastFill(db, { userId: U, eventId: e.id })
    expect(fact()).toBeUndefined()
    expect(db.tradeMetricFact.rows).toHaveLength(0)
  })

  it('a rollup failure never fails the fill write', async () => {
    const { recordFill } = await import('../../src/v2/fills.js')
    const db = memoryPrisma()
    const e = await block(db)
    db.tradeMetricFact.upsert = async () => { throw new Error('rollup down') }
    const errSpy = console.error
    console.error = () => {}
    try {
      const r = await recordFill(db, { userId: U, eventId: e.id, side: 'buy', price: 140, qty: 10, now: at('14:40') })
      expect(r.state).toBe('in_trade')
      expect(db.tradeFill.rows).toHaveLength(1)
    } finally { console.error = errSpy }
  })
})

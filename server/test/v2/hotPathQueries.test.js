// Query counts and cache bounds on the v2 hot paths: the sync loop tick, a broker sync, the desk's day view and
// the exposure read. Each test pins one fix, so a regression shows up as a count, not a slow production.
import { describe, expect, it, vi } from 'vitest'
import { memoryPrisma } from './support/memoryPrisma.js'
import { normalizeFill } from '../../src/v2/brokers/adapter.js'
import { syncBrokerConnection, runGuard } from '../../src/v2/brokers/sync.js'
import { loadDay, loadAgenda } from '../../src/v2/dayView.js'
import { loadExposure } from '../../src/v2/ledger.js'
import { ttlCache } from '../../src/v2/marketContext.js'
import { createBrokerSyncLoop } from '../../../worker/src/v2/brokerSyncLoop.js'

const U = 'usr_1'
const S = '2026-12-21' // Monday: open 14:30Z, close 21:00Z
const at = (hhmm) => new Date(`${S}T${hhmm}:00Z`)
const quiet = { info() {}, warn() {}, error() {} }

async function setup(extra = {}) {
  const db = memoryPrisma()
  await db.brokerConnection.create({ data: { id: 'bcn_1', userId: U, externalAccountId: 'PA123', encryptedApiKey: 'x', encryptedApiSecret: 'y', ...extra } })
  return db
}

describe('ttlCache', () => {
  it('expires entries and never holds more than max', () => {
    const c = ttlCache({ max: 3 })
    c.set('a', 1, 0, 100)
    expect(c.get('a', 50, 100)).toBe(1)
    expect(c.get('a', 100, 100)).toBeUndefined()
    for (let i = 0; i < 10; i++) c.set(`k${i}`, i, 200, 100)
    expect(c.size).toBe(3)
    expect(c.get('k9', 200, 100)).toBe(9)
    expect(c.get('k0', 200, 100)).toBeUndefined()
    c.set('late', 1, 400, 100) // every older entry has expired: dropped on write
    expect(c.size).toBe(1)
  })
})

describe('broker sync loop', () => {
  it('asks isHot only in market hours once the hot interval is up', async () => {
    const db = await setup({ lastSyncedAt: at('15:29') })
    const countEvents = vi.spyOn(db.calendarEvent, 'count')
    const countPositions = vi.spyOn(db.brokerPosition, 'count')
    const sync = vi.fn(async () => ({ ok: true, imported: 0 }))
    let t = new Date(`${S}T03:00:00Z`) // overnight: nothing is due, nothing is counted
    const loop = createBrokerSyncLoop({ prisma: db, log: quiet, now: () => t, sync })
    await loop._tick()
    expect(countEvents).not.toHaveBeenCalled()
    t = new Date(at('15:29').getTime() + 10_000) // 10 s after the last sync: due neither hot nor cool
    await loop._tick()
    expect(countEvents).not.toHaveBeenCalled()
    t = new Date(at('15:29').getTime() + 20_000) // 20 s: due only if hot, so ask
    await loop._tick()
    expect(countEvents).toHaveBeenCalledTimes(1)
    expect(countPositions).toHaveBeenCalledTimes(1)
    expect(sync).not.toHaveBeenCalled() // not hot
    t = new Date(at('15:29').getTime() + 61_000) // cool interval up: due without asking
    await loop._tick()
    expect(countEvents).toHaveBeenCalledTimes(1)
    expect(sync).toHaveBeenCalledTimes(1)
  })
})

describe('broker sync', () => {
  const fill = (id, time) => normalizeFill({ externalFillId: id, externalOrderId: `o_${id}`, symbol: 'NVDA', side: 'buy', qty: 1, price: 140, filledAt: at(time) })
  const adapter = (fills) => () => ({
    getAccount: async () => ({ equity: 1, buyingPower: 1, cash: 1, currency: 'USD', status: 'ACTIVE' }),
    listFills: async () => fills, listPositions: async () => [], listOpenOrders: async () => [],
  })

  it('skips fills already imported (the cursor overlap) with one query, not one per fill', async () => {
    const db = await setup()
    const fills = [fill('f1', '15:00'), fill('f2', '15:01')]
    await syncBrokerConnection(db, 'bcn_1', { now: at('15:05'), log: quiet, makeAdapter: adapter(fills) })
    expect(db.tradeFill.rows).toHaveLength(2)
    const findFirst = vi.spyOn(db.tradeFill, 'findFirst')
    const r = await syncBrokerConnection(db, 'bcn_1', { now: at('15:06'), log: quiet, makeAdapter: adapter(fills) })
    expect(r).toMatchObject({ ok: true, imported: 0 })
    expect(findFirst).not.toHaveBeenCalled()
    expect(db.tradeFill.rows).toHaveLength(2)
  })
})

describe('desk reads', () => {
  it('loadDay reads the user’s broker connections once', async () => {
    const db = await setup({ lastSyncedAt: at('15:00') })
    const findMany = vi.spyOn(db.brokerConnection, 'findMany')
    const findFirst = vi.spyOn(db.brokerConnection, 'findFirst')
    const day = await loadDay(db, { userId: U, session: S, now: at('15:30'), loadEarnings: async () => ({ items: [] }) })
    expect(day.broker).toMatchObject({ connected: true, provider: 'alpaca' })
    expect(findMany).toHaveBeenCalledTimes(1)
    expect(findFirst).not.toHaveBeenCalled()
  })

  it('loadDay shows the newest active connection of a provider and ignores legacy rows', async () => {
    const db = await setup({ createdAt: new Date('2026-12-01T00:00:00Z'), environment: 'alpaca_paper' })
    await db.brokerConnection.create({ data: { id: 'bcn_2', userId: U, environment: 'alpaca_live', createdAt: new Date('2026-12-10T00:00:00Z') } })
    await db.brokerConnection.create({ data: { id: 'bcn_3', userId: U, syncStatus: 'legacy', createdAt: new Date('2026-12-20T00:00:00Z') } })
    const day = await loadDay(db, { userId: U, session: S, now: at('15:30'), loadEarnings: async () => ({ items: [] }) })
    expect(day.broker.alpaca.environment).toBe('alpaca_live')
  })

  it('loadExposure loads the risk profile and Paper isolation once each', async () => {
    const db = await setup()
    const profile = vi.spyOn(db.riskProfile, 'findUnique')
    const conns = vi.spyOn(db.brokerConnection, 'findMany')
    const { budget } = await loadExposure(db, { userId: U, session: S })
    expect(budget).toBeTruthy()
    expect(profile).toHaveBeenCalledTimes(1)
    expect(conns).toHaveBeenCalledTimes(1)
  })
})

async function tradeBlock(db, { symbol = 'NVDA', session = S, state = 'watching', entry = 140, stop = 137, createdAt = new Date() } = {}) {
  const e = await db.calendarEvent.create({
    data: { userId: U, session, symbol, kind: 'trade', state, createdAt, versions: { create: [{ version: 1, author: 'user', entryPrice: entry, stopPrice: stop, goalPrice: entry + 5,
      windowStartAt: at('14:35'), windowEndAt: at('15:35'), sizedQty: 100, sizingInputs: { riskCents: 30_000, riskStop: stop } }] } },
    include: { versions: true },
  })
  await db.calendarEvent.update({ where: { id: e.id }, data: { currentVersionId: e.versions[0].id } })
  return e
}

describe('broker sync settles once per batch', () => {
  const fill = (id, side, price, time) => normalizeFill({ externalFillId: id, externalOrderId: `o_${id}`, symbol: 'NVDA', side, qty: 50, price, filledAt: at(time) })
  const adapter = (fills) => () => ({
    getAccount: async () => ({ equity: 1, buyingPower: 1, cash: 1, currency: 'USD', status: 'ACTIVE' }),
    listFills: async () => fills, listPositions: async () => [], listOpenOrders: async () => [],
  })

  it('rebuilds the day once and logs only the net lock transition', async () => {
    const db = await setup()
    await tradeBlock(db)
    const upsert = vi.spyOn(db.riskDayState, 'upsert')
    const info = vi.fn()
    const fills = [fill('f1', 'buy', 140, '15:00'), fill('f2', 'buy', 140, '15:01'), fill('f3', 'sell', 137, '15:10'), fill('f4', 'sell', 137, '15:11')]
    const r = await syncBrokerConnection(db, 'bcn_1', { now: at('15:15'), log: { ...quiet, info }, makeAdapter: adapter(fills) })
    expect(r).toMatchObject({ ok: true, imported: 4, sessions: [S] })
    expect(upsert).toHaveBeenCalledTimes(1)
    expect(db.riskDayState.rows[0]).toMatchObject({ lockReason: 'daily_loss', tradesTaken: 1 })
    const locks = info.mock.calls.filter(([, msg]) => msg === 'v2_broker_lock_changed')
    expect(locks).toHaveLength(1)
    expect(locks[0][0]).toMatchObject({ session: S, was: { locked: false }, now: { locked: true, lockReason: 'daily_loss' } })
    expect(db.calendarEvent.rows[0].state).toBe('done') // blocks still settle fill by fill
  })

  it('still settles the day for fills imported before a failure', async () => {
    const db = await setup()
    await tradeBlock(db)
    const create = db.tradeFill.create.bind(db.tradeFill)
    let n = 0
    db.tradeFill.create = async (args) => { if (++n === 2) throw new Error('db hiccup'); return create(args) }
    const r = await syncBrokerConnection(db, 'bcn_1', { now: at('15:15'), log: quiet, makeAdapter: adapter([fill('f1', 'buy', 140, '15:00'), fill('f2', 'sell', 137, '15:10')]) })
    expect(r.ok).toBe(false)
    expect(db.riskDayState.rows[0]).toMatchObject({ tradesTaken: 1 })
  })
})

describe('runGuard', () => {
  it('reads blocks for every position in one query and matches longs and shorts as before', async () => {
    const db = await setup()
    const conn = db.brokerConnection.rows[0]
    const older = await tradeBlock(db, { symbol: 'NVDA', state: 'in_trade', createdAt: new Date('2026-12-21T14:00:00Z') })
    const newer = await tradeBlock(db, { symbol: 'NVDA', state: 'in_trade', createdAt: new Date('2026-12-21T14:30:00Z') })
    await tradeBlock(db, { symbol: 'AMD', state: 'watching' }) // not in a trade: no block for the AMD position
    const shortBlock = await tradeBlock(db, { symbol: 'TSLA', state: 'in_trade' })
    await db.tradeFill.create({ data: { userId: U, eventId: shortBlock.id, session: S, side: 'sell', price: 400, qty: 10, filledAt: at('15:00'), source: 'broker', matchStatus: 'short_untracked' } })
    const events = vi.spyOn(db.calendarEvent, 'findMany')
    const fills = vi.spyOn(db.tradeFill, 'findMany')
    const positions = [
      { symbol: 'NVDA', qty: 100, avgEntryPrice: 140 },
      { symbol: 'AMD', qty: 10, avgEntryPrice: 250 },
      { symbol: 'TSLA', qty: -10, avgEntryPrice: 400 },
    ]
    await runGuard(db, { connection: conn, positions, openOrders: [], now: at('15:30') })
    expect(events).toHaveBeenCalledTimes(1)
    expect(fills).toHaveBeenCalledTimes(1)
    const bySymbol = Object.fromEntries(db.brokerPosition.rows.map((p) => [p.symbol, p.eventId]))
    expect(bySymbol).toEqual({ NVDA: newer.id, AMD: null, TSLA: shortBlock.id })
    expect(older.id).not.toBe(newer.id)
  })
})

describe('loadAgenda window', () => {
  it('reads only the blocks it shows, and keeps a session the 30-row cut would split', async () => {
    const db = memoryPrisma()
    const day = (offset) => new Date(Date.UTC(2026, 11, 21) + offset * 86_400_000).toISOString().slice(0, 10)
    for (let i = 1; i <= 45; i++) await tradeBlock(db, { session: day(-i), state: 'done' })
    for (let i = 1; i <= 29; i++) await tradeBlock(db, { session: day(i), state: 'planned' })
    await tradeBlock(db, { session: day(30), state: 'planned' })
    await tradeBlock(db, { session: day(30), state: 'planned' }) // a second block on the 30th session ahead
    await tradeBlock(db, { session: day(0), state: 'done' })
    const findMany = vi.spyOn(db.calendarEvent, 'findMany')
    const res = await loadAgenda(db, { userId: U, now: at('15:00') })
    const read = (await Promise.all(findMany.mock.results.map((r) => r.value))).flat().length
    expect(read).toBeLessThan(70) // 31 ahead + 30 behind + today's 1, not all 77
    expect(res.upcoming).toHaveLength(30)
    expect(res.upcoming.at(-1).session).toBe(day(30))
    // Past blocks without fills are separated into pastReminders (never mixed into past executions).
    expect(res.past).toHaveLength(0)
    expect(res.pastReminders).toHaveLength(30)
    expect(res.pastReminders.at(-1).session).toBe(day(-30))
  })
})

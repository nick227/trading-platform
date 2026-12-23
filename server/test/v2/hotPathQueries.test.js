// Query counts and cache bounds on the v2 hot paths: the sync loop tick, a broker sync, the desk's day view and
// the exposure read. Each test pins one fix, so a regression shows up as a count, not a slow production.
import { describe, expect, it, vi } from 'vitest'
import { memoryPrisma } from './support/memoryPrisma.js'
import { normalizeFill } from '../../src/v2/brokers/adapter.js'
import { syncBrokerConnection } from '../../src/v2/brokers/sync.js'
import { loadDay } from '../../src/v2/dayView.js'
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

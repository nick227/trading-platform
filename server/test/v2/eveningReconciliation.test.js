import { describe, it, expect } from 'vitest'
import { eveningView } from '../../src/v2/rituals.js'
import { memoryPrisma } from './support/memoryPrisma.js'

const U = 'u1'
const S = '2026-12-22'
const at = (hhmm) => new Date(`${S}T${hhmm}:00.000Z`)

async function plannedTrade(db, { origin = 'planned' } = {}) {
  const ev = await db.calendarEvent.create({
    data: { userId: U, symbol: 'NVDA', session: S, kind: 'trade', state: 'done', origin },
  })
  await db.calendarEventVersion.create({ data: { eventId: ev.id, version: 1, entryPrice: 100, stopPrice: 99, goalPrice: 101 } })
  return ev
}

async function connect(db, extra = {}) {
  return db.brokerConnection.create({
    data: { userId: U, status: 'active', provider: 'alpaca', authMode: 'api_key', ...extra },
  })
}

describe('evening reconciliation', () => {
  it('reports no broker when the connection is missing or inactive', async () => {
    const db = memoryPrisma()
    expect((await eveningView(db, { userId: U, session: S, now: at('21:10') })).reconciliation)
      .toEqual({ connected: false, report: null })
    await connect(db, { status: 'disconnected' })
    expect((await eveningView(db, { userId: U, session: S, now: at('21:10') })).reconciliation.connected).toBe(false)
  })

  it('builds the report from live fills, planned entry, and open broker symbols', async () => {
    const db = memoryPrisma()
    const conn = await connect(db)
    const ev = await plannedTrade(db)
    await db.tradeFill.create({ data: { userId: U, eventId: ev.id, session: S, side: 'buy', price: 100.03, qty: 10, filledAt: at('14:40'), source: 'broker', brokerConnectionId: conn.id } })
    await db.tradeFill.create({ data: { userId: U, eventId: ev.id, session: S, side: 'sell', price: 100.80, qty: 10, filledAt: at('14:46'), source: 'broker', brokerConnectionId: conn.id } })
    await db.tradeFill.create({ data: { userId: U, eventId: ev.id, session: S, side: 'buy', price: 99, qty: 10, filledAt: at('14:39'), source: 'manual', supersededById: 'gone' } })
    await db.brokerPosition.create({ data: { userId: U, brokerConnectionId: conn.id, symbol: 'AMD', qty: 5, protection: 'none' } })
    const { reconciliation } = await eveningView(db, { userId: U, session: S, now: at('21:10') })
    expect(reconciliation.connected).toBe(true)
    expect(reconciliation.report).toMatchObject({
      deskRealizedPnlCents: 770,
      pnlDriftCents: 0,
      unplannedCount: 0,
      untrackedBrokerPositions: ['AMD'],
    })
    expect(reconciliation.report.entrySlippageByEvent[ev.id]).toMatchObject({ plannedPriceCents: 10000, actualPriceCents: 10003 })
  })

  it('counts unplanned broker fills and ignores another user', async () => {
    const db = memoryPrisma()
    const conn = await connect(db)
    const ev = await plannedTrade(db, { origin: 'unplanned_broker' })
    await db.tradeFill.create({ data: { userId: U, eventId: ev.id, session: S, side: 'buy', price: 50, qty: 2, filledAt: at('15:00'), source: 'broker', brokerConnectionId: conn.id } })
    await db.tradeFill.create({ data: { userId: 'other', eventId: ev.id, session: S, side: 'buy', price: 1, qty: 1, filledAt: at('15:01'), source: 'broker' } })
    const { reconciliation } = await eveningView(db, { userId: U, session: S, now: at('21:10') })
    expect(reconciliation.report).toMatchObject({ unplannedCount: 1, unplannedSymbols: ['NVDA'] })
  })
})

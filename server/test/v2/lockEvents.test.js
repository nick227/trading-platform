import { describe, it, expect } from 'vitest'
import { eveningView } from '../../src/v2/rituals.js'
import { loadLockEvents, lockChangesFromFills } from '../../src/v2/lockEvents.js'
import { memoryPrisma } from './support/memoryPrisma.js'

const U = 'u1'
const S = '2026-12-22'
const at = (hhmm) => new Date(`${S}T${hhmm}:00.000Z`)

describe('lock and risk events today', () => {
  it('returns an empty list when the session has no lock or risk flags', async () => {
    const db = memoryPrisma()
    expect(await loadLockEvents(db, { userId: U, session: S, now: at('21:10') })).toEqual([])
    expect((await eveningView(db, { userId: U, session: S, now: at('21:10') })).lockEvents).toEqual([])
  })

  it('emits a lock change from fills and keeps chronological mental-stop and unplanned flags', async () => {
    const db = memoryPrisma()
    const planned = await db.calendarEvent.create({ data: { userId: U, symbol: 'NVDA', session: S, kind: 'trade', state: 'done' } })
    await db.tradeFill.create({ data: { userId: U, eventId: planned.id, session: S, side: 'buy', price: 10, qty: 100, filledAt: at('14:40') } })
    await db.tradeFill.create({ data: { userId: U, eventId: planned.id, session: S, side: 'sell', price: 7, qty: 100, filledAt: at('14:50') } })
    const unplanned = await db.calendarEvent.create({
      data: { userId: U, symbol: 'AMD', session: S, kind: 'trade', state: 'in_trade', origin: 'unplanned_broker', createdAt: at('15:05') },
    })
    await db.brokerPosition.create({ data: {
      userId: U, brokerConnectionId: 'bcn_1', symbol: 'TSLA', qty: 2, protection: 'none', mentalStopAt: at('15:20'),
    } })
    await db.calendarEvent.create({
      data: { userId: 'other', symbol: 'AMD', session: S, kind: 'trade', state: 'done', origin: 'unplanned_broker', createdAt: at('15:06') },
    })
    const events = await loadLockEvents(db, { userId: U, session: S, now: at('21:10') })
    expect(events.map((e) => e.kind)).toEqual(['lock', 'unplanned_broker', 'mental_stop'])
    expect(events[0]).toMatchObject({ kind: 'lock', locked: true, lockReason: 'daily_loss' })
    expect(events[1]).toMatchObject({ kind: 'unplanned_broker', symbol: 'AMD' })
    expect(events[2]).toMatchObject({ kind: 'mental_stop', symbol: 'TSLA' })
    expect(unplanned.origin).toBe('unplanned_broker')
    expect((await eveningView(db, { userId: U, session: S, now: at('21:10') })).lockEvents).toEqual(events)
  })

  it('records a manual lock from RiskDayState when fills did not lock the day', async () => {
    const db = memoryPrisma({ riskDays: [{ userId: U, session: S, lockedAt: at('16:00'), lockReason: 'manual' }] })
    expect(await loadLockEvents(db, { userId: U, session: S, now: at('21:10') })).toEqual([
      { kind: 'lock', at: at('16:00').toISOString(), locked: true, lockReason: 'manual' },
    ])
  })

  it('replays consecutive fills into a single lock transition', () => {
    const fills = [
      { eventId: 'a', side: 'buy', price: 10, qty: 10, filledAt: at('14:40') },
      { eventId: 'a', side: 'sell', price: 9, qty: 10, filledAt: at('14:50') },
      { eventId: 'b', side: 'buy', price: 10, qty: 10, filledAt: at('15:00') },
      { eventId: 'b', side: 'sell', price: 9, qty: 10, filledAt: at('15:10') },
    ]
    expect(lockChangesFromFills(fills, null)).toEqual([
      { kind: 'lock', at: at('15:10').toISOString(), locked: true, lockReason: 'consecutive_losses' },
    ])
  })
})

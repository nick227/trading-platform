// Reminders and price alerts: personal schedule items that work with no Alpha Engine plan, no AI and no broker.
// Driven through the worker's alert loop with a controlled clock (same replay style as lifecycleReplay.test.js).
import { describe, it, expect } from 'vitest'
import { createAlertLoop } from '../../../worker/src/v2/alertLoop.js'
import { createReminder, createPriceAlert, cancelItem, crossed } from '../../src/v2/personalItems.js'
import { listAlerts } from '../../src/v2/alertFeed.js'
import { alertMessage } from '../../src/v2/alertDispatcher.js'
import { loadDay } from '../../src/v2/dayView.js'
import { memoryPrisma } from './support/memoryPrisma.js'

const SESSION = '2026-12-21' // a Monday; no Alpha Engine plan is ingested in these tests
const U = 'u_items'
const quiet = { info() {}, warn() {}, error() {} }
const at = (hhmmET) => new Date(`${SESSION}T${hhmmET}:00-05:00`)
const noEarnings = async () => null

async function loop(db, startAt) {
  let clock = startAt
  const pushed = []
  const l = createAlertLoop({ prisma: db, log: quiet, now: () => clock, setTimer: () => 0, clearTimer: () => {}, onFire: (r) => pushed.push(r) })
  await l.start()
  return {
    pushed,
    async trade(symbol, hhmm, price, { delayed = false } = {}) { clock = at(hhmm); l.onObservation({ symbol, kind: 'trade', price, at: clock, delayed }); await l._drain() },
    async tickAt(hhmm) { clock = at(hhmm); l._tick(); await l._drain() },
  }
}
const stateOf = (db, id) => db.calendarEvent.rows.find((e) => e.id === id).state
const fires = (db, id) => db.alertFire.rows.filter((a) => a.eventId === id && a.feed !== 'user').map((a) => a.kind)

describe('reminders', () => {
  it('fires once at its time, pre-market too, and is then done', async () => {
    const db = memoryPrisma()
    const { event } = await createReminder(db, { userId: U, body: { at: at('08:25').toISOString(), title: 'Check the jobs number' }, now: at('07:00') })
    expect(event).toMatchObject({ kind: 'reminder', state: 'watching', symbol: null })
    const w = await loop(db, at('08:00'))
    await w.tickAt('08:20')
    expect(fires(db, event.id)).toEqual([])
    await w.tickAt('08:25')
    await w.tickAt('08:26')
    expect(fires(db, event.id)).toEqual(['reminder'])
    expect(w.pushed.map((r) => r.kind)).toEqual(['reminder'])
    expect(stateOf(db, event.id)).toBe('done')
    const { alerts } = await listAlerts(db, { userId: U, since: at('08:00').toISOString() })
    expect(alerts[0].sentence).toBe('Reminder: Check the jobs number')
  })

  it('refuses a past time, an empty note and a market holiday', async () => {
    const db = memoryPrisma()
    await expect(createReminder(db, { userId: U, body: { at: at('08:00').toISOString(), title: 'x' }, now: at('09:00') })).rejects.toMatchObject({ code: 'PAST_TIME' })
    await expect(createReminder(db, { userId: U, body: { at: at('10:00').toISOString(), title: '  ' }, now: at('09:00') })).rejects.toMatchObject({ code: 'TITLE_REQUIRED' })
    await expect(createReminder(db, { userId: U, body: { at: '2026-12-25T15:00:00Z', title: 'x' }, now: at('09:00') })).rejects.toMatchObject({ code: 'MARKET_CLOSED' })
  })
})

describe('price alerts', () => {
  it('fires on the first LIVE trade at or above the price; delayed prices never fire it', async () => {
    expect(crossed('above', 100, 100)).toBe(true)
    expect(crossed('below', 100, 100.01)).toBe(false)
    const db = memoryPrisma()
    const { event, current } = await createPriceAlert(db, { userId: U, body: { symbol: 'NVDA', price: 145, direction: 'above' }, now: at('09:00') })
    expect(current).toMatchObject({ side: 'above', entryPrice: 145 })
    expect(new Date(current.windowStartAt).getTime()).toBe(at('09:30').getTime()) // from the open
    const w = await loop(db, at('09:30'))
    await w.trade('NVDA', '09:40', 145.5, { delayed: true })
    expect(fires(db, event.id)).toEqual([])
    await w.trade('NVDA', '09:41', 144.9)
    await w.trade('NVDA', '09:42', 145.02)
    await w.trade('NVDA', '09:43', 146)
    expect(fires(db, event.id)).toEqual(['price_alert'])
    expect(stateOf(db, event.id)).toBe('done')
    const msg = alertMessage(db.alertFire.rows.find((r) => r.kind === 'price_alert'), { symbol: 'NVDA', session: SESSION, version: current, appUrl: 'https://x.test' })
    expect(msg.title).toBe('NVDA is at or above $145.00')
    expect(msg.url).toBe(`https://x.test/schedule?day=${SESSION}`)
  })

  it('below: fires on a fall; if the close comes first it ends quietly, with no push', async () => {
    const db = memoryPrisma()
    const { event: down } = await createPriceAlert(db, { userId: U, body: { symbol: 'SPY', price: 600, direction: 'below' }, now: at('10:00') })
    const { event: never } = await createPriceAlert(db, { userId: U, body: { symbol: 'QQQ', price: 400, direction: 'below' }, now: at('10:00') })
    const w = await loop(db, at('10:00'))
    await w.trade('SPY', '10:05', 599.99)
    await w.trade('QQQ', '10:05', 520)
    await w.tickAt('16:00')
    expect(fires(db, down.id)).toEqual(['price_alert'])
    expect(fires(db, never.id)).toEqual(['alert_expired'])
    expect(w.pushed.map((r) => r.kind)).toEqual(['price_alert'])
    expect(stateOf(db, never.id)).toBe('done')
  })

  it('removed before it fires: never fires; another user cannot remove it', async () => {
    const db = memoryPrisma()
    const { event } = await createPriceAlert(db, { userId: U, body: { symbol: 'SPY', price: 700 }, now: at('10:00') })
    await expect(cancelItem(db, { userId: 'intruder', eventId: event.id })).rejects.toMatchObject({ code: 'NOT_FOUND' })
    await cancelItem(db, { userId: U, eventId: event.id })
    const w = await loop(db, at('10:00'))
    await w.trade('SPY', '10:05', 701)
    expect(fires(db, event.id)).toEqual([])
    await expect(cancelItem(db, { userId: U, eventId: event.id })).rejects.toMatchObject({ code: 'ALREADY_DONE' })
  })

  it('refuses an unknown stock, a bad price and a finished session', async () => {
    const db = memoryPrisma()
    await expect(createPriceAlert(db, { userId: U, body: { symbol: 'ZZZZZ', price: 1 }, now: at('10:00') })).rejects.toMatchObject({ code: 'BAD_SYMBOL' })
    await expect(createPriceAlert(db, { userId: U, body: { symbol: 'SPY', price: 0 }, now: at('10:00') })).rejects.toMatchObject({ code: 'BAD_PRICE' })
    await expect(createPriceAlert(db, { userId: U, body: { symbol: 'SPY', price: 1, direction: 'sideways' }, now: at('10:00') })).rejects.toMatchObject({ code: 'BAD_DIRECTION' })
    await expect(createPriceAlert(db, { userId: U, body: { symbol: 'SPY', price: 1 }, now: at('16:30') })).rejects.toMatchObject({ code: 'PAST_SESSION' })
  })
})

describe('on the schedule with no Alpha Engine plan', () => {
  it('the day shows the items with their own type, source and status', async () => {
    const db = memoryPrisma()
    const { event: r } = await createReminder(db, { userId: U, body: { at: at('09:25').toISOString(), title: 'Jobs number' }, now: at('08:00') })
    const { event: a } = await createPriceAlert(db, { userId: U, body: { symbol: 'SPY', price: 700 }, now: at('08:00') })
    const day = await loadDay(db, { userId: U, session: SESSION, now: at('08:00'), loadEarnings: noEarnings, sharedIex: false })
    expect(day.plan.published).toBe(false)
    const byId = new Map(day.events.map((e) => [e.id, e]))
    expect(byId.get(r.id).facets).toMatchObject({ type: 'reminder', source: 'personal', status: 'watching', environment: 'none' })
    expect(byId.get(a.id).facets).toMatchObject({ type: 'price_alert', source: 'personal', status: 'watching', environment: 'none' })
  })
})

describe('editing a reminder or price alert (release consolidation)', () => {
  it('a price alert edited before it fires uses its new price and direction; the old price no longer fires it', async () => {
    const db = memoryPrisma()
    const { event } = await createPriceAlert(db, { userId: U, body: { symbol: 'NVDA', price: 145, direction: 'above', session: SESSION }, now: at('09:00') })
    const { updateItem } = await import('../../src/v2/personalItems.js')
    const out = await updateItem(db, { userId: U, eventId: event.id, body: { symbol: 'NVDA', price: 140, direction: 'below', session: SESSION, title: 'Dip' }, now: at('09:05') })
    expect(out.current).toMatchObject({ version: 2, side: 'below' })
    expect(out.event.title).toBe('Dip')
    const w = await loop(db, at('09:10'))
    await w.trade('NVDA', '09:40', 145.5)
    expect(fires(db, event.id)).toEqual([])
    await w.trade('NVDA', '10:00', 139.9)
    expect(fires(db, event.id)).toEqual(['price_alert'])
    expect(stateOf(db, event.id)).toBe('done')
  })

  it('a reminder can move to a new time; another user cannot edit it; a fired item cannot be edited', async () => {
    const db = memoryPrisma()
    const { updateItem } = await import('../../src/v2/personalItems.js')
    const { event } = await createReminder(db, { userId: U, body: { at: at('09:25').toISOString(), title: 'Jobs' }, now: at('07:00') })
    await expect(updateItem(db, { userId: 'someone_else', eventId: event.id, body: { at: at('10:00').toISOString(), title: 'x' }, now: at('07:05') })).rejects.toMatchObject({ code: 'NOT_FOUND' })
    await expect(updateItem(db, { userId: U, eventId: event.id, body: { at: at('06:00').toISOString(), title: 'Jobs' }, now: at('07:05') })).rejects.toMatchObject({ code: 'PAST_TIME' })
    await updateItem(db, { userId: U, eventId: event.id, body: { at: at('10:00').toISOString(), title: 'Jobs, later' }, now: at('07:05') })
    const w = await loop(db, at('09:00'))
    await w.tickAt('09:30')
    expect(fires(db, event.id)).toEqual([])
    await w.tickAt('10:00')
    expect(fires(db, event.id)).toEqual(['reminder'])
    await expect(updateItem(db, { userId: U, eventId: event.id, body: { at: at('11:00').toISOString(), title: 'Jobs' }, now: at('10:05') })).rejects.toMatchObject({ code: 'ALREADY_DONE' })
  })
})

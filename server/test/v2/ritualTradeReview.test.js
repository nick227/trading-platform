// Part 2 check-ins: the evening's per-trade review (slippage, MFE / MAE, check-in, after-exit move), the next
// morning's fact recap (no score), and the wrap-up's "Skip for today" staying dismissed.
import { describe, it, expect } from 'vitest'
import { afterExit, tradeDigest } from '../../src/v2/review.js'
import { eveningView, morningView, saveEvening } from '../../src/v2/rituals.js'
import { loadDay } from '../../src/v2/dayView.js'
import { memoryPrisma } from './support/memoryPrisma.js'

const U = 'u1'
const S = '2026-12-22' // Tue; regular hours 14:30–21:00 UTC
const at = (hhmm, day = S) => new Date(`${day}T${hhmm}:00.000Z`)
// One bar a minute from 14:30 to 15:30: flat at 100, a rise to 101.5 at 14:50, then 100.5 into the close.
function bars(day = S) {
  const out = []
  for (let m = 0; m <= 60; m += 1) {
    const t = new Date(at('14:30', day).getTime() + m * 60_000)
    const c = m < 15 ? 100 : m < 20 ? 100.8 : m === 20 ? 101.5 : 100.5
    out.push({ symbol: 'NVDA', session: day, feed: 'sip', ts: t, open: c, high: c + 0.1, low: c - 0.1, close: c, volume: 1000 })
  }
  return out
}
const asBars = (rows) => rows.map((r) => ({ t: r.ts.toISOString(), o: r.open, h: r.high, l: r.low, c: r.close }))

async function trade(db, { day = S, checkIn = 'followed', note = 'Took the goal early' } = {}) {
  const ev = await db.calendarEvent.create({ data: { userId: U, symbol: 'NVDA', session: day, kind: 'trade', state: 'done', checkIn, checkInNote: note } })
  await db.calendarEventVersion.create({ data: { eventId: ev.id, version: 1, entryPrice: 100, stopPrice: 99, goalPrice: 101, sizingInputs: { riskCents: 1_000 } } })
  await db.tradeFill.create({ data: { userId: U, eventId: ev.id, session: day, side: 'buy', price: 100.03, qty: 10, filledAt: at('14:40', day) } })
  await db.tradeFill.create({ data: { userId: U, eventId: ev.id, session: day, side: 'sell', price: 100.8, qty: 10, filledAt: at('14:46', day) } })
  return ev
}

describe('afterExit', () => {
  const b = asBars(bars())
  it('high / low in the 30 minutes after the sale and the close, against the sell, in dollars on the shares', () => {
    const a = afterExit({ bars: b, sell: 100.8, soldAt: '2026-12-22T14:46:30Z', qty: 10 })
    expect(a.minutes).toBe(30)
    expect(a.high).toEqual({ price: 101.6, perShare: 0.8, cents: 800 })
    expect(a.low).toEqual({ price: 100.4, perShare: -0.4, cents: -400 })
    expect(a.close).toEqual({ price: 100.5, perShare: -0.3, cents: -300 })
  })
  it('no bars, no sale, or sold in the last minute → nothing to say', () => {
    expect(afterExit({ bars: [], sell: 1, soldAt: '2026-12-22T14:46:00Z', qty: 1 })).toBeNull()
    expect(afterExit({ bars: b, sell: null, soldAt: null, qty: 1 })).toBeNull()
    expect(afterExit({ bars: b, sell: 100, soldAt: '2026-12-22T15:30:10Z', qty: 1 })).toBeNull()
  })
  it('one fact line per trade', () => {
    const ev = { id: 'e', symbol: 'NVDA', current: { entryPrice: 100, stopPrice: 99, goalPrice: 101 },
      fills: [{ side: 'buy', price: 100.03, qty: 10, filledAt: '2026-12-22T14:40:00Z' }, { side: 'sell', price: 100.8, qty: 10, filledAt: '2026-12-22T14:46:00Z' }] }
    expect(tradeDigest(ev, { bars: b }).line).toBe('NVDA +$7.70 · entry cost $0.03/share · exit by hand · ran $0.80 more within 30 min after you sold')
    expect(tradeDigest(ev).line).toBe('NVDA +$7.70 · entry cost $0.03/share · exit by hand')
  })
})

describe('evening review', () => {
  it('lists each trade: planned vs actual, slippage, MFE / MAE, check-in and note, after-exit move', async () => {
    const db = memoryPrisma({ bars: bars() })
    await trade(db)
    const view = await eveningView(db, { userId: U, session: S, now: at('21:10') })
    expect(view.trades).toHaveLength(1)
    const t = view.trades[0]
    expect(t).toMatchObject({ symbol: 'NVDA', qty: 10, buy: 100.03, sell: 100.8, closed: true, pnlCents: 770, checkIn: 'followed', note: 'Took the goal early' })
    expect(t.slippage.entry).toMatchObject({ planned: 100, actual: 100.03, perShare: 0.03, cents: 30 })
    expect(t.slippage.exitKind).toBe('manual')
    expect(t.excursions).toMatchObject({ best: 100.9, mfe: { perShare: 0.87 } })
    expect(t.afterExit.high).toMatchObject({ perShare: 0.8, cents: 800 })
    expect(JSON.stringify(view)).not.toMatch(/score/i)
  })
  it('without stored bars the trade is still listed, just without MFE / MAE or the after-exit move', async () => {
    const db = memoryPrisma()
    await trade(db)
    const [t] = (await eveningView(db, { userId: U, session: S, now: at('21:10') })).trades
    expect(t).toMatchObject({ symbol: 'NVDA', excursions: null, afterExit: null })
  })
  it('only my trades', async () => {
    const db = memoryPrisma({ bars: bars() })
    await trade(db)
    expect((await eveningView(db, { userId: 'someone_else', session: S, now: at('21:10') })).trades).toEqual([])
  })
})

describe('morning recap', () => {
  it("is yesterday's facts and note, not a process label or score", async () => {
    const prev = '2026-12-21'
    const db = memoryPrisma({ bars: bars(prev), riskDays: [{ id: 'rd', userId: U, session: prev, realizedPnlCents: 770, tradesTaken: 1 }] })
    await trade(db, { day: prev })
    await saveEvening(db, { userId: U, session: prev, body: { note: 'Waited for the second push' } })
    const m = await morningView(db, { userId: U, session: S, now: at('13:00') })
    expect(m.carryover).toEqual({ session: prev, realizedPnlCents: 770, tradesTaken: 1, note: 'Waited for the second push',
      trades: ['NVDA +$7.70 · entry cost $0.03/share · exit by hand · ran $0.80 more within 30 min after you sold'] })
  })
})

describe('wrap-up dismissal (spec #12)', () => {
  it('"Skip for today" is stored and comes back with the day, so the prompt stays hidden after a refresh', async () => {
    const db = memoryPrisma()
    const { ritual } = await saveEvening(db, { userId: U, session: S, body: { skip: true }, now: at('21:05') })
    expect(ritual.eveningSkippedAt).toEqual(at('21:05'))
    expect(ritual.eveningCompletedAt ?? null).toBeNull()
    const day = await loadDay(db, { userId: U, session: S, now: at('21:06') })
    expect(day.ritual.eveningSkippedAt).toEqual(at('21:05'))
  })
})

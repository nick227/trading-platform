// Deterministic replay of one trading day through the desk's state machine. TEST FACILITY ONLY: nothing here is
// reachable from the app; there is no sample mode. Inputs are Alpha Engine's recorded day plan
// (test/fixtures/alpha-engine/dayplan.v1.json, recorded from Alpha Engine's own code) and a fixed price path; the
// clock is controlled, so every run produces the same alerts, fills, states, review and portfolio.
//
// Lifecycle covered: setup received → conditional setup waiting → trigger (or expiry) → scheduled → bought →
// holding → sold → closed → check-in → day review → trade history → portfolio reconciliation.
import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, it, expect } from 'vitest'
import { createAlertLoop } from '../../../worker/src/v2/alertLoop.js'
import { ingestDayplan } from '../../src/v2/dayplanIngest.js'
import { planFromIdea, setState } from '../../src/v2/events.js'
import { recordFill, checkIn, undoLastFill } from '../../src/v2/fills.js'
import { loadDay } from '../../src/v2/dayView.js'
import { loadPortfolio, loadTradeHistory, loadTradeDetail } from '../../src/v2/portfolioView.js'
import { reviewOf } from '../../src/v2/review.js'
import { pickSuggestions, conditionLabel } from '../../src/v2/suggestions.js'
import { memoryPrisma } from './support/memoryPrisma.js'

const here = dirname(fileURLToPath(import.meta.url))
const PLAN = JSON.parse(readFileSync(resolve(here, '../fixtures/alpha-engine/dayplan.v1.json'), 'utf8'))
const SESSION = PLAN.session // 2026-12-21, a Monday
const U = 'u_replay'
const OTHER = 'u_other'
const quiet = { info() {}, warn() {}, error() {} }
const at = (hhmmET) => new Date(`${SESSION}T${hhmmET}:00-05:00`) // December: ET = UTC−5
const PRE_OPEN = at('08:45')
const noEarnings = async () => null

/** A fresh desk with the recorded plan ingested, as the API process would on the morning of the session. */
async function morning() {
  const db = memoryPrisma()
  const r = await ingestDayplan(db, { session: SESSION, fetchPlan: async () => PLAN, now: PRE_OPEN })
  return { db, ingest: r }
}
const pred = (db, symbol, setup) => db.setupPrediction.rows.find((p) => p.symbol === symbol && p.setupId === setup)

/** The worker's alert loop with a controlled clock; `replay` feeds a price path as live trades. */
async function alertLoop(db, startAt) {
  let clock = startAt
  const loop = createAlertLoop({ prisma: db, log: quiet, now: () => clock, setTimer: () => 0, clearTimer: () => {} })
  await loop.start()
  return {
    loop,
    async replay(symbol, path, { delayed = false } = {}) {
      for (const [hhmm, price] of path) {
        clock = at(hhmm)
        loop.onObservation({ symbol, kind: 'trade', price, at: clock, delayed })
        await loop._drain()
      }
    },
    async tickAt(hhmm) { clock = at(hhmm); loop._tick(); await loop._drain() },
    async reload() { await loop._reload() },
  }
}
const fired = (db, eventId) => db.alertFire.rows.filter((a) => a.eventId === eventId && a.feed !== 'user').map((a) => a.kind)
const stateOf = (db, id) => db.calendarEvent.rows.find((e) => e.id === id).state

describe('replay: one full trade, from Alpha Engine plan to portfolio', () => {
  it('walks every lifecycle step and the numbers reconcile', async () => {
    const { db, ingest } = await morning()
    // 1. Setup received: the recorded plan becomes frozen predictions, published before the window opens.
    expect(ingest).toMatchObject({ state: 'ingested', created: 9 })
    const spy = pred(db, 'SPY', 'pd_reclaim')
    expect(spy.frozenAt <= spy.windowStartAt).toBe(true)

    // 2. The desk offers it as a conditional suggestion: a condition, never a known future price.
    const day = await loadDay(db, { userId: U, session: SESSION, now: PRE_OPEN, loadEarnings: noEarnings, sharedIex: false })
    expect(day.plan.published).toBe(true)
    const offered = pickSuggestions(day, { count: 3, now: PRE_OPEN.toISOString() })
    expect(offered.picks.map((p) => p.symbol)).toContain('SPY')
    expect(conditionLabel(spy)).toMatch(/^Above \$681\.90$/)
    const orb = pred(db, 'NVDA', 'orb')
    expect(orb.rules.entry).toBeNull() // Morning Breakout: no price until the opening range exists
    expect(conditionLabel(orb)).not.toMatch(/\$/)

    // 3. Scheduled: the user sets the amount; the desk sizes it.
    const { event, current } = await planFromIdea(db, { userId: U, predictionId: spy.id, overrides: { riskCents: 1_000 }, now: PRE_OPEN })
    expect(event.state).toBe('planned')
    expect(current).toMatchObject({ entryPrice: 681.9, stopPrice: 681.69 })
    const qty = current.sizedQty
    expect(qty).toBe(Math.floor(1_000 / 100 / (681.9 - 681.69))) // $10 risk ÷ $0.21 per share
    await setState(db, { userId: U, eventId: event.id, state: 'watching', now: PRE_OPEN })

    // 4. Waiting for the trigger, then the trigger: the price path crosses $681.90 inside the window.
    const w = await alertLoop(db, at('10:00'))
    await w.replay('SPY', [['10:00', 681.5], ['10:05', 681.7], ['10:10', 681.95]])
    expect(fired(db, event.id)).toEqual(['window_open', 'trigger'])
    expect(stateOf(db, event.id)).toBe('watching') // alerts never trade; the person does

    // 5. Bought (paper): the person records what they got. Holding.
    const buy = await recordFill(db, { userId: U, eventId: event.id, side: 'buy', price: 681.96, at: at('10:11'), now: at('10:11') })
    expect(buy.state).toBe('in_trade')

    // 6. Target: the checker reports it; the block stays held until the person sells.
    await w.reload()
    await w.replay('SPY', [['10:30', 682.2], ['10:45', 682.45]])
    expect(fired(db, event.id)).toEqual(['window_open', 'trigger', 'goal'])
    expect(stateOf(db, event.id)).toBe('in_trade')

    // 7. Sold → closed.
    const sell = await recordFill(db, { userId: U, eventId: event.id, side: 'sell', price: 682.38, at: at('10:46'), now: at('10:46') })
    expect(sell.state).toBe('done')

    // 8. Check-in.
    const ci = await checkIn(db, { userId: U, eventId: event.id, answer: 'followed', now: at('10:47') })
    expect(ci.checkIn).toBe('followed')

    // 9. Day review: P&L is exactly (sell − buy) × shares; R uses the planned risk.
    const ev = (await db.calendarEvent.findMany({ where: { id: event.id }, include: { versions: true } }))[0]
    const fills = db.tradeFill.rows.filter((f) => f.eventId === event.id)
    const rv = reviewOf({ ...ev, current: ev.versions[0], fills })
    const pnlCents = Math.round((682.38 - 681.96) * qty * 100)
    expect(rv).toMatchObject({ closed: true, qty, buy: 681.96, sell: 682.38, checkIn: 'followed' })
    expect(rv.pnlCents).toBe(pnlCents)
    expect(rv.r).toBeCloseTo((682.38 - 681.96) / (681.9 - 681.69), 1)
    expect(rv.sales[0].kind).toBe('goal') // sold at or above the target

    // 10. Trade history and detail list it once, closed, paper.
    const hist = await loadTradeHistory(db, { userId: U })
    expect(hist.items).toHaveLength(1)
    // Recorded by the person, no broker: the desk cannot know which account it was, so it never claims one.
    expect(hist.items[0]).toMatchObject({ symbol: 'SPY', environment: 'unspecified', verification: 'self_logged' })
    expect(hist.summary.realizedPnlCents).toBe(pnlCents)
    const detail = await loadTradeDetail(db, { userId: U, eventId: event.id })
    expect(detail).toBeTruthy()

    // 11. Portfolio: nothing is still held (the realized result lives in Trade history, checked above).
    const pf = await loadPortfolio(db, { userId: U, now: at('16:30'), env: {} })
    expect(JSON.stringify(pf)).not.toMatch(/NaN|Infinity/)
    expect(pf.summary.openPositions).toBe(0)

    // Isolation: another user sees none of it and cannot touch it.
    expect((await loadTradeHistory(db, { userId: OTHER })).items).toHaveLength(0)
    await expect(recordFill(db, { userId: OTHER, eventId: event.id, side: 'buy', price: 682, now: at('11:00') })).rejects.toMatchObject({ statusCode: 404 })
  })
})

async function watching(db, symbol, setup, { riskCents = 1_000 } = {}) {
  const p = pred(db, symbol, setup)
  const { event, current } = await planFromIdea(db, { userId: U, predictionId: p.id, overrides: { riskCents }, now: PRE_OPEN })
  await setState(db, { userId: U, eventId: event.id, state: 'watching', now: PRE_OPEN })
  return { event, current, p }
}

describe('replay: unfavourable and failure paths', () => {
  it('a trigger that never comes expires at the end of the window, with nothing bought', async () => {
    const { db } = await morning()
    const { event, p } = await watching(db, 'QQQ', 'pd_reclaim')
    const w = await alertLoop(db, at('10:00'))
    const below = p.rules.entry - 0.5
    await w.replay('QQQ', [['10:00', below], ['12:00', below], ['14:00', below]])
    const endET = new Date(p.windowEndAt).toLocaleTimeString('en-GB', { timeZone: 'America/New_York', hour: '2-digit', minute: '2-digit' })
    await w.replay('QQQ', [[endET, below]])
    expect(fired(db, event.id)).toEqual(['window_open', 'window_close'])
    expect(stateOf(db, event.id)).toBe('done')
    expect(db.tradeFill.rows).toHaveLength(0)
    expect((await loadTradeHistory(db, { userId: U })).items).toHaveLength(0)
    // Expired suggestions are not offered again.
    const day = await loadDay(db, { userId: U, session: SESSION, now: at('15:45'), loadEarnings: noEarnings, sharedIex: false })
    expect(pickSuggestions(day, { now: at('15:45').toISOString() }).picks.map((x) => x.id)).not.toContain(p.id)
  })

  it('a losing trade: the stop is reported, the sale is a loss, and R is about −1', async () => {
    const { db } = await morning()
    const { event, current } = await watching(db, 'SPY', 'pd_reclaim')
    const w = await alertLoop(db, at('10:00'))
    await w.replay('SPY', [['10:00', 681.5], ['10:10', 681.95]])
    await recordFill(db, { userId: U, eventId: event.id, side: 'buy', price: 681.92, now: at('10:11') })
    await w.reload()
    await w.replay('SPY', [['10:20', 681.6]])
    expect(fired(db, event.id)).toContain('stop')
    await recordFill(db, { userId: U, eventId: event.id, side: 'sell', price: 681.68, now: at('10:21') })
    const fills = db.tradeFill.rows.filter((f) => f.eventId === event.id)
    const rv = reviewOf({ ...event, current, fills })
    expect(rv.pnlCents).toBe(Math.round((681.68 - 681.92) * current.sizedQty * 100))
    expect(rv.pnlCents).toBeLessThan(0)
    expect(rv.sales[0].kind).toBe('stop')
    expect((await loadTradeHistory(db, { userId: U })).summary.realizedPnlCents).toBe(rv.pnlCents)
  })

  it('delayed or stale prices never trigger; the person is told once that prices are stale', async () => {
    const { db } = await morning()
    const { event } = await watching(db, 'SPY', 'pd_reclaim')
    const w = await alertLoop(db, at('10:00'))
    await w.replay('SPY', [['10:00', 681.5], ['10:05', 682.5], ['10:06', 682.6]], { delayed: true })
    expect(fired(db, event.id)).toEqual(['stale_feed'])
    expect(stateOf(db, event.id)).toBe('watching')
  })

  it('missing plan: no suggestions and no invented ones; a Morning Breakout waits for its opening range', async () => {
    const db = memoryPrisma()
    expect(await ingestDayplan(db, { session: SESSION, fetchPlan: async () => null, now: PRE_OPEN })).toEqual({ session: SESSION, state: 'no_plan' })
    const empty = await loadDay(db, { userId: U, session: SESSION, now: PRE_OPEN, loadEarnings: noEarnings, sharedIex: false })
    expect(empty.plan).toMatchObject({ published: false, predictions: [] })
    expect(pickSuggestions(empty, { now: PRE_OPEN.toISOString() }).picks).toEqual([])

    const { db: db2 } = await morning()
    const { event } = await watching(db2, 'NVDA', 'orb')
    const w = await alertLoop(db2, at('09:40'))
    await w.replay('NVDA', [['09:40', 139], ['09:45', 150]]) // no opening-range bars stored: no levels, no trigger
    expect(fired(db2, event.id)).toEqual([])
  })

  it('duplicate submissions change nothing: plan, buy, sell, check-in and re-ingest', async () => {
    const { db } = await morning()
    const p = pred(db, 'SPY', 'pd_reclaim')
    const a = await planFromIdea(db, { userId: U, predictionId: p.id, now: PRE_OPEN })
    const b = await planFromIdea(db, { userId: U, predictionId: p.id, now: PRE_OPEN })
    expect(b.event.id).toBe(a.event.id)
    await setState(db, { userId: U, eventId: a.event.id, state: 'watching', now: PRE_OPEN })
    await recordFill(db, { userId: U, eventId: a.event.id, side: 'buy', price: 681.95, now: at('10:11') })
    await expect(recordFill(db, { userId: U, eventId: a.event.id, side: 'buy', price: 681.95, now: at('10:11') })).rejects.toMatchObject({ statusCode: expect.any(Number) })
    expect(db.tradeFill.rows).toHaveLength(1)
    await recordFill(db, { userId: U, eventId: a.event.id, side: 'sell', price: 682.1, now: at('10:30') })
    await expect(recordFill(db, { userId: U, eventId: a.event.id, side: 'sell', price: 682.1, now: at('10:30') })).rejects.toMatchObject({ code: 'NOT_IN' })
    expect(db.tradeFill.rows).toHaveLength(2)
    await checkIn(db, { userId: U, eventId: a.event.id, answer: 'followed', now: at('10:31') })
    await checkIn(db, { userId: U, eventId: a.event.id, answer: 'followed', now: at('10:31') })
    expect(db.calendarEvent.rows.filter((e) => e.checkIn)).toHaveLength(1)
    // Alpha Engine re-sending the plan (even changed) never rewrites a published prediction.
    const before = JSON.stringify(db.setupPrediction.rows)
    const changed = structuredClone(PLAN); changed.tickers[0].setups[1].rules.entry.price = 1
    expect(await ingestDayplan(db, { session: SESSION, fetchPlan: async () => changed, now: at('10:00') })).toMatchObject({ created: 0, kept: 9 })
    expect(JSON.stringify(db.setupPrediction.rows)).toBe(before)
  })

  it('refreshing the day gives the same answer', async () => {
    const { db } = await morning()
    await watching(db, 'SPY', 'pd_reclaim')
    const args = { userId: U, session: SESSION, now: at('10:00'), loadEarnings: noEarnings, sharedIex: false }
    const one = await loadDay(db, args)
    const two = await loadDay(db, args)
    expect(two).toEqual(one)
  })

  it('a worker restart mid-session never fires an alert twice', async () => {
    const { db } = await morning()
    const { event } = await watching(db, 'SPY', 'pd_reclaim')
    const first = await alertLoop(db, at('10:00'))
    await first.replay('SPY', [['10:00', 681.5], ['10:10', 681.95]])
    first.loop.stop()
    const second = await alertLoop(db, at('10:12')) // restarted worker, same database
    await second.replay('SPY', [['10:12', 681.8], ['10:14', 681.95]]) // dips under the entry (above the stop) and crosses again
    expect(fired(db, event.id)).toEqual(['window_open', 'trigger'])
  })

  it('a failure after the fill is written never leaves a bought trade looking unbought', async () => {
    const { db } = await morning()
    const { event } = await watching(db, 'SPY', 'pd_reclaim')
    // The activity log is down: the buy still counts and the block is held.
    const create = db.alertFire.create
    db.alertFire.create = async () => { throw new Error('connection lost') }
    const bought = await recordFill(db, { userId: U, eventId: event.id, side: 'buy', price: 681.95, now: at('10:11') })
    db.alertFire.create = create
    expect(bought.state).toBe('in_trade')
    expect(stateOf(db, event.id)).toBe('in_trade')

    // The state write itself is lost: the day still shows what the fills say, and the next write repairs storage.
    const { db: db2 } = await morning()
    const w2 = await watching(db2, 'SPY', 'pd_reclaim')
    const update = db2.calendarEvent.update
    db2.calendarEvent.update = async () => { throw new Error('connection lost') }
    // The request still succeeds (the buy happened; a retry would be refused as a repeat).
    const partial = await recordFill(db2, { userId: U, eventId: w2.event.id, side: 'buy', price: 681.95, now: at('10:11') })
    db2.calendarEvent.update = update
    expect(partial.fill).toBeTruthy()
    expect(db2.tradeFill.rows).toHaveLength(1) // the fill is kept: it happened
    expect(stateOf(db2, w2.event.id)).toBe('watching')
    const day = await loadDay(db2, { userId: U, session: SESSION, now: at('10:12'), loadEarnings: noEarnings, sharedIex: false })
    expect(day.events.find((e) => e.id === w2.event.id).state).toBe('in_trade')
    const sold = await recordFill(db2, { userId: U, eventId: w2.event.id, side: 'sell', price: 682.1, now: at('10:30') })
    expect(sold.state).toBe('done')
  })

  it('undoing a sale reopens the trade and clears its check-in', async () => {
    const { db } = await morning()
    const { event } = await watching(db, 'SPY', 'pd_reclaim')
    await recordFill(db, { userId: U, eventId: event.id, side: 'buy', price: 681.95, now: at('10:11') })
    await recordFill(db, { userId: U, eventId: event.id, side: 'sell', price: 682.1, now: at('10:30') })
    await checkIn(db, { userId: U, eventId: event.id, answer: 'late', now: at('10:31') })
    const undone = await undoLastFill(db, { userId: U, eventId: event.id })
    expect(undone.state).toBe('in_trade')
    expect(db.calendarEvent.rows.find((e) => e.id === event.id).checkIn).toBeNull()
  })

  it('refuses impossible fills: far from the plan, in the future, a sale before the buy', async () => {
    const { db } = await morning()
    const { event } = await watching(db, 'SPY', 'pd_reclaim')
    await expect(recordFill(db, { userId: U, eventId: event.id, side: 'buy', price: 900, now: at('10:11') })).rejects.toMatchObject({ code: 'PRICE_FAR_FROM_PLAN' })
    await expect(recordFill(db, { userId: U, eventId: event.id, side: 'buy', price: 681.95, at: at('12:00'), now: at('10:11') })).rejects.toMatchObject({ code: 'BAD_TIME' })
    await recordFill(db, { userId: U, eventId: event.id, side: 'buy', price: 681.95, at: at('10:11'), now: at('10:12') })
    await expect(recordFill(db, { userId: U, eventId: event.id, side: 'sell', price: 682, at: at('10:05'), now: at('10:13') })).rejects.toMatchObject({ code: 'BAD_TIME' })
  })
})

describe('replay: calendar and clock', () => {
  it('on the Christmas holiday the desk fetches Monday’s plan, never one for the closed day', async () => {
    const { ingestTick } = await import('../../src/v2/dayplanIngest.js')
    const { isSimulationTradingDay } = await import('../../src/execution/simulation/calendar.js')
    const { previousSession } = await import('../../src/v2/chart.js')
    const asked = []
    const db = memoryPrisma()
    await ingestTick(db, { now: new Date('2026-12-25T15:00:00Z'), fetchPlan: async (s) => { asked.push(s); return null }, fetchOutcomes: async () => null,
      isTradingDay: isSimulationTradingDay, previousSession, log: quiet })
    expect(asked).toEqual(['2026-12-28'])
  })

  it('close-out follows the half-day bell and daylight saving', async () => {
    const { closeOutFor } = await import('../../../worker/src/v2/alertLoop.js')
    expect(closeOutFor('2026-12-24', 5).toISOString()).toBe('2026-12-24T17:55:00.000Z') // 1:00 PM ET close, EST
    expect(closeOutFor('2026-12-21', 5).toISOString()).toBe('2026-12-21T20:55:00.000Z') // 4:00 PM ET, EST
    expect(closeOutFor('2027-03-15', 5).toISOString()).toBe('2027-03-15T19:55:00.000Z') // 4:00 PM ET, EDT
    expect(closeOutFor('2026-12-25', 5)).toBeNull() // closed
  })
})

describe('replay: concurrent double submission', () => {
  it('two simultaneous "I bought" requests record one buy', async () => {
    const { db } = await morning()
    const { event } = await watching(db, 'SPY', 'pd_reclaim')
    const req = () => recordFill(db, { userId: U, eventId: event.id, side: 'buy', price: 681.95, now: at('10:11') })
    const results = await Promise.allSettled([req(), req()])
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1)
    expect(db.tradeFill.rows).toHaveLength(1)
  })
})

describe('replay: concurrent double scheduling', () => {
  it('two simultaneous "Add to schedule" requests make one trade', async () => {
    const { db } = await morning()
    const p = pred(db, 'SPY', 'pd_reclaim')
    const req = () => planFromIdea(db, { userId: U, predictionId: p.id, now: PRE_OPEN })
    const [a, b] = await Promise.all([req(), req()])
    expect(b.event.id).toBe(a.event.id)
    expect(db.calendarEvent.rows).toHaveLength(1)
  })
})

describe('replay: Morning Breakout levels', () => {
  const OPEN = at('09:30')
  const bar = (min, h, l) => ({ symbol: 'NVDA', feed: 'iex', session: SESSION, ts: new Date(OPEN.getTime() + min * 60_000), open: l, high: h, low: l, close: h, volume: 100 })

  it('waits for the whole opening range: a high in the last minute is never missed', async () => {
    const { openingRangeLevels } = await import('../../src/v2/orbLevels.js')
    const four = [bar(0, 140.2, 139.8), bar(1, 140.3, 139.9), bar(2, 140.1, 139.7), bar(3, 140.4, 140.0)]
    expect(openingRangeLevels(four, OPEN, { now: at('09:35') })).toEqual({ reason: 'OPENING_RANGE_INCOMPLETE' })
    const five = [...four, bar(4, 141.0, 140.3)]
    expect(openingRangeLevels(five, OPEN, { now: at('09:35') })).toMatchObject({ entry: 141.01, stop: 139.69 })
    // A minute with no IEX trade: after the grace, the bars there are decide.
    expect(openingRangeLevels(four, OPEN, { now: at('09:37') })).toMatchObject({ entry: 140.41, stop: 139.69 })
  })

  it('sizes the trade with the amount the person chose, not their default', async () => {
    const db = memoryPrisma()
    await ingestDayplan(db, { session: SESSION, fetchPlan: async () => PLAN, now: PRE_OPEN })
    for (const [i, h, l] of [[0, 140.2, 139.8], [1, 140.3, 139.9], [2, 140.1, 139.7], [3, 140.4, 140.0], [4, 141.0, 140.3]]) await db.intradayBar.create({ data: bar(i, h, l) })
    const { event } = await watching(db, 'NVDA', 'orb', { riskCents: 25_000 })
    const w = await alertLoop(db, at('09:35'))
    await w.reload()
    const v = db.calendarEventVersion.rows.filter((x) => x.eventId === event.id).sort((a, b) => b.version - a.version)[0]
    expect(v).toMatchObject({ entryPrice: 141.01, stopPrice: 139.69, author: 'system' })
    expect(v.sizingInputs.riskCents).toBe(25_000)
    expect(v.sizedQty).toBe(Math.floor(25_000 / 100 / (141.01 - 139.69)))
  })
})

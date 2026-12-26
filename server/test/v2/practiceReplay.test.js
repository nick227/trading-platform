// The isolated practice simulator (Morning Plan MP2) on the recorded day. TEST FACILITY ONLY. Same recorded Alpha
// Engine plan and controlled clock as lifecycleReplay.test.js; here the simulator records the entries and exits.
// The point of these tests is as much what does NOT happen: no TradeFill, no push alert, no change to the real day,
// portfolio, trade history or risk budget.
import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, it, expect } from 'vitest'
import { createAlertLoop } from '../../../worker/src/v2/alertLoop.js'
import { ingestDayplan } from '../../src/v2/dayplanIngest.js'
import { planFromIdea, setState } from '../../src/v2/events.js'
import { recordFill } from '../../src/v2/fills.js'
import { loadDay } from '../../src/v2/dayView.js'
import { loadPortfolio, loadTradeHistory } from '../../src/v2/portfolioView.js'
import { listAlerts } from '../../src/v2/alertFeed.js'
import { setPractice, simEntry, simExit, practiceQty, FRICTION_PER_SIDE } from '../../src/v2/practice.js'
import { memoryPrisma } from './support/memoryPrisma.js'

// The simulator is switched on for these tests; production keeps it off until the live-session check passes.
process.env.V2_PRACTICE_ENABLED = 'true'

const here = dirname(fileURLToPath(import.meta.url))
const PLAN = JSON.parse(readFileSync(resolve(here, '../fixtures/alpha-engine/dayplan.v1.json'), 'utf8'))
const SESSION = PLAN.session
const U = 'u_practice'
const quiet = { info() {}, warn() {}, error() {} }
const at = (hhmmET) => new Date(`${SESSION}T${hhmmET}:00-05:00`)
const PRE_OPEN = at('08:45')
const noEarnings = async () => null

async function morning() {
  const db = memoryPrisma()
  await ingestDayplan(db, { session: SESSION, fetchPlan: async () => PLAN, now: PRE_OPEN })
  return db
}
const pred = (db, symbol, setup) => db.setupPrediction.rows.find((p) => p.symbol === symbol && p.setupId === setup)

async function alertLoop(db, startAt) {
  let clock = startAt
  const pushed = []
  const loop = createAlertLoop({ prisma: db, log: quiet, now: () => clock, setTimer: () => 0, clearTimer: () => {}, onFire: (r) => pushed.push(r) })
  await loop.start()
  return {
    pushed,
    async replay(symbol, path, { delayed = false } = {}) {
      for (const [hhmm, price] of path) {
        clock = at(hhmm)
        loop.onObservation({ symbol, kind: 'trade', price, at: clock, delayed })
        await loop._drain()
      }
    },
    async tickAt(hhmm) { clock = at(hhmm); loop._tick(); await loop._drain() },
    async reload() { await loop._reload() },
    stop() { loop.stop?.() },
  }
}
const sim = (db, eventId) => db.practiceTrade.rows.find((r) => r.eventId === eventId) ?? null
const stateOf = (db, id) => db.calendarEvent.rows.find((e) => e.id === id).state

/** A scheduled SPY "back above yesterday's high" plan ($681.90 / stop $681.69), switched to practice. */
async function practicing(db, symbol = 'SPY', setup = 'pd_reclaim', { riskCents = 1_000 } = {}) {
  const p = pred(db, symbol, setup)
  const { event, current } = await planFromIdea(db, { userId: U, predictionId: p.id, overrides: { riskCents }, now: PRE_OPEN })
  const r = await setPractice(db, { userId: U, eventId: event.id, on: true, now: PRE_OPEN })
  return { event: r.event, current: r.current, planned: current, p }
}

describe('practice: fill assumptions (pure)', () => {
  it('entry pays one cent over the observed trade; stop and sell-by get one cent under; target fills at target less a cent', () => {
    expect(FRICTION_PER_SIDE).toBe(0.01) // Alpha Engine's backtest: $0.02 a share round trip
    expect(simEntry(681.95)).toBe(681.96)
    expect(simExit('stop', { observed: 681.6, goal: 682.3 })).toBe(681.59)
    expect(simExit('goal', { observed: 682.45, goal: 682.3 })).toBe(682.29) // never the better observed price
    expect(simExit('sell_by', { observed: 682.1, goal: 682.3 })).toBe(682.09)
  })
  it('shares: the planned size, else the risk divided by the actual distance to the stop', () => {
    expect(practiceQty({ sizedQty: 47 }, 681.96)).toBe(47)
    expect(practiceQty({ sizingInputs: { riskCents: 1_000 }, stopPrice: 681.69 }, 681.96)).toBe(37) // $10 / $0.27
    expect(practiceQty({ sizingInputs: { riskCents: 1_000 }, stopPrice: 682 }, 681.96)).toBeNull() // entry under the stop
  })
})

describe('practice: the simulator runs the plan on the recorded day', () => {
  it('trigger → simulated buy → target → simulated sale; nothing real is touched', async () => {
    const db = await morning()
    const { event, current, planned } = await practicing(db)
    expect(current.mode).toBe('practice')
    expect(stateOf(db, event.id)).toBe('watching')
    const w = await alertLoop(db, at('10:00'))
    await w.replay('SPY', [['10:00', 681.5], ['10:05', 681.7], ['10:10', 681.95]])
    const open = sim(db, event.id)
    expect(open).toMatchObject({ status: 'open', entryPrice: 681.96, qty: planned.sizedQty })
    expect(open.assumptions).toMatchObject({ frictionPerShare: 0.02, entryRef: 681.95 })
    expect(stateOf(db, event.id)).toBe('watching') // practice never becomes a real holding

    await w.replay('SPY', [['10:30', 682.2], ['10:45', 682.45]])
    const closed = sim(db, event.id)
    const goal = Number(planned.goalPrice)
    expect(closed).toMatchObject({ status: 'closed', exitReason: 'goal', exitPrice: Math.round((goal - 0.01) * 1e4) / 1e4 })
    expect(closed.pnlCents).toBe(Math.round((closed.exitPrice - 681.96) * closed.qty * 100))
    expect(stateOf(db, event.id)).toBe('done')

    // Isolation: no real fills, no pushes, no listed alerts, nothing in the real records.
    expect(db.tradeFill.rows).toHaveLength(0)
    expect(w.pushed).toHaveLength(0)
    expect((await listAlerts(db, { userId: U, since: at('09:00').toISOString() })).alerts).toEqual([])
    expect((await loadTradeHistory(db, { userId: U })).items).toHaveLength(0)
    const port = await loadPortfolio(db, { userId: U, now: at('15:45') })
    expect(JSON.stringify(port)).not.toMatch(/681\.96/)
    const day = await loadDay(db, { userId: U, session: SESSION, now: at('11:00'), loadEarnings: noEarnings, sharedIex: false })
    const row = day.events.find((e) => e.id === event.id)
    expect(row.facets).toMatchObject({ type: 'trade', source: 'suggested', environment: 'simulated', status: 'completed' })
    expect(row.practice).toMatchObject({ status: 'closed', exitReason: 'goal' })
    expect(row.fills).toEqual([])
    expect(day.risk?.usedCents ?? 0).toBe(0)
  })

  it('a losing practice trade: the stop sells it one cent under the trade that hit it', async () => {
    const db = await morning()
    const { event } = await practicing(db)
    const w = await alertLoop(db, at('10:00'))
    await w.replay('SPY', [['10:00', 681.5], ['10:10', 681.95], ['10:20', 681.6]])
    expect(sim(db, event.id)).toMatchObject({ status: 'closed', exitReason: 'stop', exitPrice: 681.59 })
    expect(sim(db, event.id).pnlCents).toBeLessThan(0)
    expect(db.tradeFill.rows).toHaveLength(0)
  })

  it('sell-by: an open practice trade is sold at the last live price, and its age is recorded', async () => {
    const db = await morning()
    const { event } = await practicing(db)
    const w = await alertLoop(db, at('10:00'))
    await w.replay('SPY', [['10:00', 681.5], ['10:10', 681.95], ['14:40', 682.1]])
    expect(sim(db, event.id).status).toBe('open')
    await w.tickAt('15:56') // close-out: five minutes before the close
    const row = sim(db, event.id)
    expect(row).toMatchObject({ status: 'closed', exitReason: 'sell_by', exitPrice: 682.09 })
    expect(row.assumptions.exitQuoteAgeMs).toBeGreaterThan(0)
    expect(stateOf(db, event.id)).toBe('done')
    expect(w.pushed).toHaveLength(0) // no "close out now" push for a simulated trade
  })

  it('a trigger that never comes: expired, nothing simulated', async () => {
    const db = await morning()
    const { event, p } = await practicing(db, 'QQQ')
    const w = await alertLoop(db, at('10:00'))
    const below = p.rules.entry - 0.5
    const endET = new Date(p.windowEndAt).toLocaleTimeString('en-GB', { timeZone: 'America/New_York', hour: '2-digit', minute: '2-digit' })
    await w.replay('QQQ', [['10:00', below], ['12:00', below], [endET, below]])
    expect(sim(db, event.id)).toMatchObject({ status: 'expired', exitReason: 'window_closed' })
    expect(sim(db, event.id).entryPrice ?? null).toBeNull()
    expect(stateOf(db, event.id)).toBe('done')
    const day = await loadDay(db, { userId: U, session: SESSION, now: at('15:45'), loadEarnings: noEarnings, sharedIex: false })
    expect(day.events.find((e) => e.id === event.id).facets).toMatchObject({ environment: 'simulated', status: 'expired' })
  })

  it('delayed or stale prices never fill a practice trade', async () => {
    const db = await morning()
    const { event } = await practicing(db)
    const w = await alertLoop(db, at('10:00'))
    await w.replay('SPY', [['10:00', 681.5], ['10:05', 682.5]], { delayed: true })
    expect(sim(db, event.id)).toBeNull()
  })

  it('restart-safe: a new worker process picks up the open trade and closes it once', async () => {
    const db = await morning()
    const { event } = await practicing(db)
    const w1 = await alertLoop(db, at('10:00'))
    await w1.replay('SPY', [['10:00', 681.5], ['10:10', 681.95]])
    w1.stop()
    const w2 = await alertLoop(db, at('10:20'))
    await w2.replay('SPY', [['10:20', 681.6], ['10:21', 681.5]])
    expect(db.practiceTrade.rows.filter((r) => r.eventId === event.id)).toHaveLength(1)
    expect(sim(db, event.id)).toMatchObject({ status: 'closed', exitReason: 'stop' })
  })
})

describe('practice: guards', () => {
  it('a real "I bought" is refused on a practice plan, and practice is refused once a real fill exists', async () => {
    const db = await morning()
    const { event } = await practicing(db)
    await expect(recordFill(db, { userId: U, eventId: event.id, side: 'buy', price: 681.95, now: at('10:11') })).rejects.toMatchObject({ code: 'PRACTICE_BLOCK' })
    const p2 = pred(db, 'QQQ', 'pd_reclaim')
    const { event: real } = await planFromIdea(db, { userId: U, predictionId: p2.id, overrides: { riskCents: 1_000 }, now: PRE_OPEN })
    await setState(db, { userId: U, eventId: real.id, state: 'watching', now: PRE_OPEN })
    await recordFill(db, { userId: U, eventId: real.id, side: 'buy', price: p2.rules.entry, now: at('10:11') })
    await expect(setPractice(db, { userId: U, eventId: real.id, on: true, now: at('10:12') })).rejects.toMatchObject({ code: 'HAS_FILLS' })
  })

  it('undo before the entry returns the plan to scheduled; after the entry it runs to its plan', async () => {
    const db = await morning()
    const { event } = await practicing(db)
    const off = await setPractice(db, { userId: U, eventId: event.id, on: false, now: PRE_OPEN })
    expect(off.current.mode).toBe('watching')
    expect(off.event.state).toBe('planned')
    await setPractice(db, { userId: U, eventId: event.id, on: true, now: PRE_OPEN })
    const w = await alertLoop(db, at('10:00'))
    await w.replay('SPY', [['10:00', 681.5], ['10:10', 681.95]])
    await expect(setPractice(db, { userId: U, eventId: event.id, on: false, now: at('10:11') })).rejects.toMatchObject({ code: 'PRACTICE_STARTED' })
  })

  it('refused for another user, for a moving-level setup and after the window', async () => {
    const db = await morning()
    const p = pred(db, 'SPY', 'pd_reclaim')
    const { event } = await planFromIdea(db, { userId: U, predictionId: p.id, overrides: { riskCents: 1_000 }, now: PRE_OPEN })
    await expect(setPractice(db, { userId: 'intruder', eventId: event.id, on: true, now: PRE_OPEN })).rejects.toMatchObject({ code: 'NOT_FOUND' })
    await expect(setPractice(db, { userId: U, eventId: event.id, on: true, now: new Date(p.windowEndAt) })).rejects.toMatchObject({ code: 'WINDOW_CLOSED' })
    const vw = pred(db, 'SPY', 'vwap_reclaim')
    const { event: moving } = await planFromIdea(db, { userId: U, predictionId: vw.id, overrides: { riskCents: 1_000 }, now: PRE_OPEN })
    await expect(setPractice(db, { userId: U, eventId: moving.id, on: true, now: PRE_OPEN })).rejects.toMatchObject({ code: 'MOVING_LEVEL' })
  })
})


describe('switched off (production default until the live-session check)', () => {
  it('Practice is refused, and the worker neither simulates nor alerts a practice plan', async () => {
    const { setPractice, practiceEnabled } = await import('../../src/v2/practice.js')
    expect(practiceEnabled({})).toBe(false)
    expect(practiceEnabled({ V2_PRACTICE_ENABLED: 'false' })).toBe(false)
    expect(practiceEnabled({ V2_PRACTICE_ENABLED: 'true' })).toBe(true)
    await expect(setPractice(memoryPrisma(), { userId: 'u', eventId: 'e', on: true, env: {} })).rejects.toMatchObject({ code: 'PRACTICE_OFF', statusCode: 403 })
  })
})

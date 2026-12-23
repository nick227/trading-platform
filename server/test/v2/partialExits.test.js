// #17 partial exits: split buys up to the planned shares, scale-outs, average-cost P&L, open risk on the shares still
// held, trades counted per idea, losing streak and step-back on the final sale, undo recomputing the state.
import { describe, it, expect } from 'vitest'
import { planFromIdea } from '../../src/v2/events.js'
import { recordFill, undoLastFill, checkIn, tradesFromFills, moveStop } from '../../src/v2/fills.js'
import { riskDayFromFills } from '../../src/v2/ledger.js'
import { positionOf, openRiskCents } from '../../src/v2/position.js'
import { computeRiskBudget } from '../../src/v2/risk.js'
import { reviewOf } from '../../src/v2/review.js'
import { memoryPrisma } from './support/memoryPrisma.js'

const S = '2026-12-21'
const at = (hhmm) => new Date(`2026-12-21T${hhmm}:00Z`)
const U = 'u1'
// NVDA: buy 138.40, get-out 136.90 ($1.50 a share) → 66 shares for $100 of risk.
const idea = (id, symbol, entry, stop, goal) => ({ id, session: S, symbol, setupId: 'orb', windowStartAt: at('14:35'), windowEndAt: at('19:30'), rules: { entry, stop, goal } })

async function setup() {
  const db = memoryPrisma({ predictions: [idea('p1', 'NVDA', 138.4, 136.9, 141.4), idea('p2', 'AMD', 160, 159, 162)] })
  const nvda = (await planFromIdea(db, { userId: U, predictionId: 'p1', now: at('14:00') })).event.id
  const amd = (await planFromIdea(db, { userId: U, predictionId: 'p2', now: at('14:00') })).event.id
  return { db, nvda, amd }
}
const fill = (eventId, side, price, qty, hhmm) => ({ eventId, side, price, qty, filledAt: at(hhmm) })
const eventWith = (db, id) => {
  const e = db.calendarEvent.rows.find((x) => x.id === id)
  const current = db.calendarEventVersion.rows.filter((v) => v.eventId === id).sort((a, b) => b.version - a.version)[0]
  return { ...e, current, fills: db.tradeFill.rows.filter((f) => f.eventId === id).map((f) => ({ ...f, price: Number(f.price) })) }
}

describe('positionOf (average cost)', () => {
  it('one buy and one sale give exactly the single-fill numbers', () => {
    const p = positionOf([fill('e', 'buy', 100, 10, '14:40'), fill('e', 'sell', 101.5, 10, '14:50')], 100, 99)
    expect(p).toMatchObject({ qty: 10, openQty: 0, soldQty: 10, closed: true, buy: 100, sell: 101.5, pnlCents: 1500, r: 1.5 })
  })
  it('split buys average into one cost; a partial sale realizes against it and leaves the trade open', () => {
    const p = positionOf([fill('e', 'buy', 100, 40, '14:40'), fill('e', 'buy', 100.5, 20, '14:41'), fill('e', 'sell', 102, 30, '14:50')], 100, 99)
    expect(p.buy).toBeCloseTo(100 + 1 / 6, 10) // (4000 + 2010) / 60
    expect(p).toMatchObject({ qty: 60, openQty: 30, soldQty: 30, closed: false, sell: null, pnlCents: null, r: null, realizedCents: 5500 })
    expect(p.realizedR).toBeCloseTo(55 / 60, 10) // $55 realized on $60 planned risk
    expect(openRiskCents(p, 99)).toBe(3500) // 30 × (100.1667 − 99)
    expect(openRiskCents(p, 101)).toBe(0) // stop above cost: nothing at stake
  })
})

describe('recording split buys and scale-outs', () => {
  it('66 shares: split entry, half out at 1R, rest at the get-out — P&L, R, open risk and the day at each step', async () => {
    const { db, nvda } = await setup()
    // The broker filled 66 shares as 40 + 26.
    const b1 = await recordFill(db, { userId: U, eventId: nvda, side: 'buy', price: 138.4, qty: 40, now: at('14:41') })
    expect(b1).toMatchObject({ state: 'in_trade', day: { tradesTaken: 1 } })
    const b2 = await recordFill(db, { userId: U, eventId: nvda, side: 'buy', price: 138.5, qty: 26, now: at('14:42') })
    expect(b2).toMatchObject({ state: 'in_trade', day: { tradesTaken: 1 } }) // still one trade
    await expect(recordFill(db, { userId: U, eventId: nvda, side: 'buy', price: 138.5, qty: 1, now: at('14:43') })).rejects.toMatchObject({ code: 'OVER_PLAN' })

    const cost = (40 * 138.4 + 26 * 138.5) / 66
    const heldRisk = computeRiskBudget({ events: [{ ...eventWith(db, nvda), state: 'in_trade' }] }).openTradeRiskCents
    expect(heldRisk).toBe(Math.round((cost - 136.9) * 66 * 100))

    // Half out at about 1R.
    const half = await recordFill(db, { userId: U, eventId: nvda, side: 'sell', price: 139.94, qty: 33, now: at('14:55') })
    expect(half.state).toBe('in_trade')
    const realizedHalf = Math.round((139.94 - cost) * 33 * 100)
    expect(half.day).toMatchObject({ realizedPnlCents: realizedHalf, consecutiveLosses: 0, cooldownUntil: null, tradesTaken: 1 })
    expect(computeRiskBudget({ events: [{ ...eventWith(db, nvda), state: 'in_trade' }] }).openTradeRiskCents).toBe(Math.round((cost - 136.9) * 33 * 100))
    await expect(checkIn(db, { userId: U, eventId: nvda, answer: 'followed' })).rejects.toMatchObject({ code: 'NOT_SOLD' })
    await expect(recordFill(db, { userId: U, eventId: nvda, side: 'buy', price: 139, qty: 1, now: at('14:56') })).rejects.toMatchObject({ code: 'ONE_TRADE_PER_BLOCK' })
    await expect(recordFill(db, { userId: U, eventId: nvda, side: 'sell', price: 139, qty: 34, now: at('14:56') })).rejects.toMatchObject({ code: 'OVER_SELL' })

    // The get-out moves on the shares still held.
    const moved = await moveStop(db, { userId: U, eventId: nvda, stopPrice: 137.5 })
    expect(moved.lossCents).toBe(Math.round((cost - 137.5) * 33 * 100))

    // The rest goes at the (moved) get-out.
    const rest = await recordFill(db, { userId: U, eventId: nvda, side: 'sell', price: 137.5, qty: 33, now: at('15:10') })
    expect(rest.state).toBe('done')
    const total = Math.round((139.94 - cost) * 33 * 100 + (137.5 - cost) * 33 * 100)
    expect(rest.day.realizedPnlCents).toBe(total)
    const pos = positionOf(eventWith(db, nvda).fills, 138.4, 136.9)
    expect(pos).toMatchObject({ closed: true, qty: 66, pnlCents: total })
    expect(pos.sell).toBeCloseTo((139.94 + 137.5) / 2, 10)
    expect(pos.r).toBeCloseTo(total / 100 / (1.5 * 66), 10)
    await checkIn(db, { userId: U, eventId: nvda, answer: 'followed' })
  })

  it('a split buy gives the same trade as one buy of the same shares at the same average', async () => {
    const split = riskDayFromFills([fill('a', 'buy', 100, 30, '14:40'), fill('a', 'buy', 101, 30, '14:41'), fill('a', 'sell', 102, 60, '14:50')], null)
    const single = riskDayFromFills([fill('a', 'buy', 100.5, 60, '14:40'), fill('a', 'sell', 102, 60, '14:50')], null)
    expect(split).toEqual(single)
    expect(split).toMatchObject({ tradesTaken: 1, realizedPnlCents: 9000 })
  })

  it('the losing streak and step-back are judged on the final sale, not a losing partial', () => {
    const day = riskDayFromFills([
      fill('a', 'buy', 100, 60, '14:40'), fill('a', 'sell', 99.5, 20, '14:45'), fill('a', 'sell', 102, 40, '14:55'),
    ], null)
    expect(day).toMatchObject({ realizedPnlCents: -1000 + 8000, consecutiveLosses: 0, cooldownUntil: null, lockedAt: null })
    const losing = riskDayFromFills([fill('a', 'buy', 100, 60, '14:40'), fill('a', 'sell', 101, 20, '14:45'), fill('a', 'sell', 98, 40, '14:55')], null)
    expect(losing).toMatchObject({ realizedPnlCents: 2000 - 8000, consecutiveLosses: 1 })
    expect(losing.cooldownUntil).toEqual(new Date(at('14:55').getTime() + 10 * 60_000))
  })

  it('a partial sale counts toward the daily loss limit the moment it happens', () => {
    const day = riskDayFromFills([fill('a', 'buy', 100, 300, '14:40'), fill('a', 'sell', 99, 260, '14:45')], { dailyLossLimitCents: 25_000 })
    expect(day).toMatchObject({ realizedPnlCents: -26_000, lockReason: 'daily_loss', consecutiveLosses: 0 })
    expect(day.lockedAt).toEqual(at('14:45'))
  })

  it('tradesFromFills: one closed trade per idea once flat, partly sold ideas stay open with what they realized', () => {
    const { closed, open } = tradesFromFills([
      fill('a', 'buy', 100, 60, '14:40'), fill('a', 'sell', 101, 30, '14:45'), fill('a', 'sell', 102, 30, '14:50'),
      fill('b', 'buy', 50, 10, '14:41'), fill('b', 'sell', 51, 4, '14:46'),
    ])
    expect(closed).toEqual([expect.objectContaining({ eventId: 'a', qty: 60, buy: 100, sell: 101.5, pnlCents: 9000, sales: 2 })])
    expect(open).toEqual([expect.objectContaining({ eventId: 'b', qty: 6, boughtQty: 10, soldQty: 4, realizedCents: 400 })])
  })

  it('undo removes the latest fill and works the state out again', async () => {
    const { db, nvda } = await setup()
    await recordFill(db, { userId: U, eventId: nvda, side: 'buy', price: 138.4, qty: 40, now: at('14:41') })
    await recordFill(db, { userId: U, eventId: nvda, side: 'buy', price: 138.5, qty: 26, now: at('14:42') })
    await recordFill(db, { userId: U, eventId: nvda, side: 'sell', price: 139.9, qty: 33, now: at('14:55') })
    await recordFill(db, { userId: U, eventId: nvda, side: 'sell', price: 136.9, qty: 33, now: at('15:05') })
    await checkIn(db, { userId: U, eventId: nvda, answer: 'late' })
    const u1 = await undoLastFill(db, { userId: U, eventId: nvda }) // the last sale
    expect(u1.state).toBe('in_trade')
    expect(db.calendarEvent.rows.find((e) => e.id === nvda).checkIn).toBeNull()
    expect(u1.day.consecutiveLosses).toBe(0)
    expect((await undoLastFill(db, { userId: U, eventId: nvda })).state).toBe('in_trade') // the partial sale
    expect((await undoLastFill(db, { userId: U, eventId: nvda })).state).toBe('in_trade') // second buy fill
    const u4 = await undoLastFill(db, { userId: U, eventId: nvda }) // first buy fill
    expect(u4).toMatchObject({ state: 'planned', day: { tradesTaken: 0, realizedPnlCents: 0 } })
  })

  it('the review lists each sale and judges exit slippage per sale', async () => {
    const { db, nvda } = await setup()
    await recordFill(db, { userId: U, eventId: nvda, side: 'buy', price: 138.45, qty: 66, now: at('14:41') })
    await recordFill(db, { userId: U, eventId: nvda, side: 'sell', price: 140.1, qty: 33, now: at('14:55') }) // by hand
    await recordFill(db, { userId: U, eventId: nvda, side: 'sell', price: 141.35, qty: 33, now: at('15:20') }) // at the goal (141.40)
    const rv = reviewOf(eventWith(db, nvda))
    expect(rv.sales.map((s) => [s.qty, s.price, s.kind])).toEqual([[33, 140.1, 'manual'], [33, 141.35, 'goal']])
    expect(rv.slippage.exitKind).toBe('goal')
    expect(rv.slippage.exit).toMatchObject({ planned: 141.4, shares: 33, perShare: 0.05, cents: 165 })
    expect(rv).toMatchObject({ closed: true, qty: 66, openQty: 0 })
  })
})

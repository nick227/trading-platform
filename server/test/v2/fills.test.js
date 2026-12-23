import { describe, it, expect } from 'vitest'
import { planFromIdea, setState } from '../../src/v2/events.js'
import { recordFill, undoLastFill, checkIn, tradesFromFills, moveStop } from '../../src/v2/fills.js'
import { riskDayFromFills } from '../../src/v2/ledger.js'
import { positionOf } from '../../src/v2/explain.js'
import { canEnter } from '../../src/v2/risk.js'
import { memoryPrisma } from './support/memoryPrisma.js'

const S = '2026-12-21'
const idea = (id, symbol, entry, stop, goal) => ({ id, session: S, symbol, setupId: 'orb', windowStartAt: new Date('2026-12-21T14:35:00Z'),
  windowEndAt: new Date('2026-12-21T19:30:00Z'), rules: { entry, stop, goal } })
const at = (hhmm) => new Date(`2026-12-21T${hhmm}:00Z`)
const U = 'u1'

async function setup() {
  const db = memoryPrisma({ predictions: [idea('p1', 'NVDA', 138.4, 136.9, 141.4), idea('p2', 'AMD', 160, 159, 162), idea('p3', 'TSLA', 400, 398, 404)] })
  const ids = []
  for (const p of ['p1', 'p2', 'p3']) ids.push((await planFromIdea(db, { userId: U, predictionId: p, now: at('14:00') })).event.id)
  return { db, ids }
}

describe('reported fills', () => {
  it('a buy and a sell make a real trade: P&L, count, state and a step-back after a loss', async () => {
    const { db, ids: [nvda, amd] } = await setup()
    const buy = await recordFill(db, { userId: U, eventId: nvda, side: 'buy', price: 138.55, now: at('14:41') })
    expect(buy).toMatchObject({ state: 'in_trade', fill: { qty: 66, price: 138.55 }, day: { tradesTaken: 1, realizedPnlCents: 0 } })
    const sell = await recordFill(db, { userId: U, eventId: nvda, side: 'sell', price: 136.85, now: at('14:52') })
    expect(sell.state).toBe('done')
    expect(sell.day).toMatchObject({ realizedPnlCents: -11220, consecutiveLosses: 1, lockedAt: null })
    expect(sell.day.cooldownUntil).toEqual(at('15:02'))
    expect(canEnter({ day: sell.day, profile: null, now: at('14:55') })).toMatchObject({ ok: false, reason: 'cooldown' })
    await expect(setState(db, { userId: U, eventId: amd, state: 'watching', now: at('14:55') }))
      .rejects.toThrow('Step back after a loss — new watching opens at 9:02 AM CT')
    await setState(db, { userId: U, eventId: amd, state: 'watching', now: at('15:03') })
  })

  it('locks the day after two losses in a row or the loss limit, and still records what happened', async () => {
    const { db, ids: [nvda, amd, tsla] } = await setup()
    await recordFill(db, { userId: U, eventId: nvda, side: 'buy', price: 138.4, now: at('14:41') })
    await recordFill(db, { userId: U, eventId: nvda, side: 'sell', price: 136.9, now: at('14:50') })
    await recordFill(db, { userId: U, eventId: amd, side: 'buy', price: 160, now: at('15:20') })
    const r = await recordFill(db, { userId: U, eventId: amd, side: 'sell', price: 159, now: at('15:30') })
    expect(r.day).toMatchObject({ consecutiveLosses: 2, lockReason: 'consecutive_losses', tradesTaken: 2 })
    await expect(setState(db, { userId: U, eventId: tsla, state: 'watching', now: at('16:00') })).rejects.toThrow('two losses in a row')
    const late = await recordFill(db, { userId: U, eventId: tsla, side: 'buy', price: 400, now: at('16:05') })
    expect(late.day.tradesTaken).toBe(3)
  })

  it('refuses typos and impossible sequences, and undo is exact', async () => {
    const { db, ids: [nvda] } = await setup()
    await expect(recordFill(db, { userId: U, eventId: nvda, side: 'sell', price: 138, now: at('14:41') })).rejects.toMatchObject({ code: 'NOT_IN' })
    await expect(recordFill(db, { userId: U, eventId: nvda, side: 'buy', price: 13.84, now: at('14:41') })).rejects.toMatchObject({ code: 'PRICE_FAR_FROM_PLAN' })
    await recordFill(db, { userId: U, eventId: nvda, side: 'buy', price: 138.4, now: at('14:41') })
    await expect(recordFill(db, { userId: U, eventId: nvda, side: 'sell', price: 139, qty: 100_000, now: at('14:45') })).rejects.toMatchObject({ code: 'OVER_SELL' })
    await recordFill(db, { userId: U, eventId: nvda, side: 'sell', price: 136, now: at('14:45') })
    const undone = await undoLastFill(db, { userId: U, eventId: nvda })
    expect(undone).toMatchObject({ state: 'in_trade', day: { realizedPnlCents: 0, consecutiveLosses: 0, cooldownUntil: null } })
    await recordFill(db, { userId: U, eventId: nvda, side: 'sell', price: 141.4, now: at('14:50') })
    expect(db.riskDayState.rows[0]).toMatchObject({ realizedPnlCents: 19800, consecutiveLosses: 0 })
  })

  it('asks for the check-in only after the sale', async () => {
    const { db, ids: [nvda] } = await setup()
    await expect(checkIn(db, { userId: U, eventId: nvda, answer: 'followed' })).rejects.toMatchObject({ code: 'NOT_SOLD' })
    await recordFill(db, { userId: U, eventId: nvda, side: 'buy', price: 138.4, now: at('14:41') })
    await recordFill(db, { userId: U, eventId: nvda, side: 'sell', price: 137, now: at('14:44') })
    expect((await checkIn(db, { userId: U, eventId: nvda, answer: 'late', now: at('14:46') })).checkIn).toBe('late')
  })

  it('derives the day from fills alone and keeps a manual lock', () => {
    const f = (eventId, side, price, hhmm, qty = 10) => ({ eventId, side, price, qty, filledAt: at(hhmm) })
    const fills = [f('a', 'buy', 10, '14:40'), f('a', 'sell', 9, '14:50'), f('b', 'buy', 20, '15:00'), f('b', 'sell', 21, '15:10')]
    expect(tradesFromFills(fills).closed.map((t) => t.pnlCents)).toEqual([-1000, 1000])
    expect(riskDayFromFills(fills, null)).toMatchObject({ realizedPnlCents: 0, tradesTaken: 2, consecutiveLosses: 0 })
    expect(riskDayFromFills(fills, { dailyLossLimitCents: 500 })).toMatchObject({ lockReason: 'daily_loss', lockedAt: at('14:50') })
    expect(riskDayFromFills([], null, { lockReason: 'manual', lockedAt: at('14:00') })).toMatchObject({ lockReason: 'manual' })
  })
})

describe('L1 move the get-out while holding', () => {
  it('tightens instantly, keeps shares and the planned R, and logs it', async () => {
    const { db, ids: [nvda] } = await setup()
    await expect(moveStop(db, { userId: U, eventId: nvda, stopPrice: 137.5 })).rejects.toMatchObject({ code: 'NOT_IN_TRADE' })
    await recordFill(db, { userId: U, eventId: nvda, side: 'buy', price: 138.4, now: at('14:41') })
    const r = await moveStop(db, { userId: U, eventId: nvda, stopPrice: 138.4 }) // break-even
    expect(r).toMatchObject({ widened: false, lossCents: 0 })
    expect(r.current).toMatchObject({ version: 2, stopPrice: 138.4, sizedQty: 66, entryPrice: 138.4 })
    expect(r.current.sizingInputs).toMatchObject({ riskStop: 136.9, note: 'moved_stop' })
    const again = await moveStop(db, { userId: U, eventId: nvda, stopPrice: 139 })
    expect(again.current.sizingInputs.riskStop).toBe(136.9)
    expect(db.alertFire.rows.filter((a) => a.feed === 'user').map((a) => a.kind)).toContain('stop_moved')
    await expect(moveStop(db, { userId: U, eventId: nvda, stopPrice: 141.4 })).rejects.toMatchObject({ code: 'BAD_STOP' })
    await expect(moveStop(db, { userId: U, eventId: nvda, stopPrice: 139 })).rejects.toMatchObject({ code: 'NO_CHANGE' })
    // R is measured against the planned risk (138.4 − 136.9), not the moved stop.
    await recordFill(db, { userId: U, eventId: nvda, side: 'sell', price: 139.9, now: at('14:52') })
    const fills = db.tradeFill.rows.filter((f) => f.eventId === nvda)
    expect(positionOf(fills, 138.4, 136.9).r).toBeCloseTo(1, 5)
  })

  it('widening needs confirmation and must fit the loss budget left', async () => {
    const { db, ids: [nvda] } = await setup()
    await recordFill(db, { userId: U, eventId: nvda, side: 'buy', price: 138.4, now: at('14:41') })
    await expect(moveStop(db, { userId: U, eventId: nvda, stopPrice: 136 })).rejects.toMatchObject({ code: 'CONFIRM_WIDEN', message: expect.stringContaining('$158.40') })
    const ok = await moveStop(db, { userId: U, eventId: nvda, stopPrice: 136, confirmWiden: true })
    expect(ok).toMatchObject({ widened: true, lossCents: 15840 })
    expect(ok.current.sizingInputs.note).toBe('widened_stop')
    await expect(moveStop(db, { userId: U, eventId: nvda, stopPrice: 134, confirmWiden: true })).rejects.toMatchObject({ code: 'OVER_BUDGET' })
  })
})

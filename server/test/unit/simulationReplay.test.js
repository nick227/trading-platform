import { describe, expect, it } from 'vitest'
import { createDailyReplayBook } from '../../src/execution/simulation/replay.js'
import { runBacktest } from '../../../worker/src/backtest/historicalRunner.js'

const start = '2026-11-25T22:00:00Z', receipt = '2026-11-27T18:00:00.000Z'
const order = { id: 'r1', ticker: 'SPY', direction: 'buy', quantity: 1, price: 100 }
const bar = { symbol: 'SPY', session: '2026-11-27', timeframe: '1d', open: '105', complete: true,
  source: 'frozen_fixture', sourceVersion: 'snapshot-1', adjustmentBasis: 'unadjusted', observedAt: receipt, availableAt: receipt }
const book = (startingCash = 1000) => createDailyReplayBook({ at: start, startingCash })
const confirm = replay => { replay.advance(receipt); replay.observe(bar); return replay.advance(receipt) }

describe('isolated daily replay book', () => {
  it('uses an independent clock and confirms a future opening only after completed evidence', () => {
    const replay = book(); const accepted = replay.submit(order)
    expect(accepted.simulationEligibleSession).toBe('2026-11-27')
    expect(replay.advance('2026-11-27T15:00:00Z').orders[0].status).toBe('queued')
    const state = confirm(replay)
    expect(state.cash).toBe(895)
    expect(state.orders[0]).toMatchObject({ status: 'filled', filledPrice: 105, simulationEventAt: new Date('2026-11-27T14:30:00Z'), filledAt: new Date(receipt) })
    expect(replay.advance(receipt)).toEqual(state)
  })
  it('reserves cash and refuses a gap without changing holdings', () => {
    const replay = book(100); replay.submit(order)
    expect(replay.submit({ ...order, id: 'r2' }).status).toBe('refused')
    const state = confirm(replay)
    expect(state.orders[0]).toMatchObject({ status: 'refused', refusalReason: 'insufficient_funds_at_execution' })
    expect(state.cash).toBe(100); expect(state.positions).toEqual({})
  })
  it('cancellation wins a receipt tie and cannot resurrect', () => {
    const replay = book(); replay.submit(order); replay.advance(receipt); replay.cancel('r1'); replay.observe(bar)
    expect(replay.advance(receipt).orders[0].status).toBe('cancelled')
    expect(replay.advance('2026-11-30T15:00:00Z').cash).toBe(1000)
  })
  it('expires missing DAY data at the next exchange opening', () => {
    const replay = book(); replay.submit(order)
    expect(replay.advance('2026-11-30T14:29:59Z').orders[0].status).toBe('queued')
    expect(replay.advance('2026-11-30T14:30:00Z').orders[0].status).toBe('expired')
  })
  it('does not infer limit touches from the high or low and pins first evidence', () => {
    const replay = book(); replay.submit({ ...order, orderType: 'limit', timeInForce: 'gtc', limitPrice: 100 })
    replay.advance(receipt); replay.observe({ ...bar, low: 90 }); replay.advance(receipt)
    replay.observe({ ...bar, open: '95', sourceVersion: 'correction' })
    expect(replay.advance(receipt).orders[0].status).toBe('queued')
  })
  it('forbids backward clocks, retrospectively injected receipts and naked sells', () => {
    const replay = book()
    expect(replay.submit({ ...order, direction: 'sell' }).status).toBe('refused')
    expect(() => replay.observe(bar)).toThrow('receipt_clock')
    replay.advance('2026-11-30T15:00:00Z')
    expect(() => replay.observe(bar)).toThrow('receipt_clock')
    expect(() => replay.advance(start)).toThrow('backwards')
  })
  it('returns detached research values with no operational identity or write adapter', () => {
    const replay = book(); replay.submit({ ...order, portfolioId: 'operational', userId: 'u' })
    const copy = replay.snapshot(); copy.orders[0].status = 'filled'; copy.cash = 0
    expect(replay.snapshot().cash).toBe(1000)
    expect(replay.snapshot().orders[0]).not.toHaveProperty('portfolioId')
    expect(replay.snapshot().orders[0].status).toBe('queued')
  })
  it('offers an explicit new backtest model and refuses unversioned evidence', async () => {
    const input = { bot: { id: 'b', config: { direction: 'buy', allocatedAmount: 5000, maxOrderNotional: 1000 }, rules: [{ type: 'price_threshold', config: { operator: 'above', price: 1 } }] },
      symbols: ['SPY'], start: '2026-11-25', end: '2026-11-27', startingCash: 100000, executionModel: 'daily_session_v1',
      data: { calendar: ['2026-11-25', '2026-11-27'], bars: { SPY: [['2026-11-25',100,101,99,100,2000000],['2026-11-27',105,106,104,105,2000000]] }, unusable: [] } }
    await expect(runBacktest(input)).rejects.toThrow('frozen observations')
    const result = await runBacktest({ ...input, data: { ...input.data, observations: [bar] } })
    expect(result.simulationModelVersion).toBe('daily_session_v1')
    expect(result.trades[0]).toMatchObject({ session: '2026-11-27', price: 105, decidedSession: '2026-11-25' })
  })
})

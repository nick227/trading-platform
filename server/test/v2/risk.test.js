import { describe, it, expect } from 'vitest'
import { sizeLong, canEnter } from '../../src/v2/risk.js'

describe('sizeLong', () => {
  it('sizes to the $ risk and reports reward and notional', () => {
    expect(sizeLong({ entry: 138.4, stop: 136.9, goal: 141.4, riskCents: 10000 }))
      .toMatchObject({ ok: true, qty: 66, riskCents: 9900, rewardCents: 19800, notionalCents: 913440, reasons: [] })
  })
  it('caps by buying power', () => {
    expect(sizeLong({ entry: 100, stop: 99.9, riskCents: 10000, buyingPowerCents: 50000 }))
      .toMatchObject({ ok: true, qty: 5, reasons: ['BUYING_POWER_CAPPED'] })
  })
  it('refuses non-long, tight, missing and zero-size plans', () => {
    expect(sizeLong({ entry: 10, stop: 11, riskCents: 10000 }).reasons).toEqual(['NOT_LONG'])
    expect(sizeLong({ entry: 10, stop: 9.999, riskCents: 10000 }).reasons).toEqual(['STOP_TOO_TIGHT'])
    expect(sizeLong({ entry: null, stop: 9, riskCents: 10000 }).reasons).toEqual(['MISSING_LEVELS'])
    expect(sizeLong({ entry: 500, stop: 1, riskCents: 10000 })).toMatchObject({ ok: false, qty: 0, reasons: ['ZERO_QTY'] })
    expect(sizeLong({ entry: 10, stop: 9, goal: 9.5, riskCents: 10000 })).toMatchObject({ ok: false, reasons: ['GOAL_NOT_ABOVE_ENTRY'] })
  })
})

describe('canEnter', () => {
  it('never blocks: a locked day, trades taken and open positions all still allow watching (cockpit lift)', () => {
    expect(canEnter({ day: null, profile: null })).toEqual({ ok: true, reason: null })
    expect(canEnter({ day: { lockedAt: new Date(), lockReason: 'daily_loss' } })).toEqual({ ok: true, reason: null })
    expect(canEnter({ day: { tradesTaken: 3 } })).toEqual({ ok: true, reason: null })
    expect(canEnter({ day: null, activeCount: 3 })).toEqual({ ok: true, reason: null })
  })})

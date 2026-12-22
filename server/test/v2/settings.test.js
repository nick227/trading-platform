import { describe, it, expect } from 'vitest'
import { loadSettings, updateRisk, updatePreferences, updateWatchlist, loadRiskProfile, nextTradingSession } from '../../src/v2/settings.js'
import { createCustom } from '../../src/v2/events.js'
import { recordFill } from '../../src/v2/fills.js'
import { loadDay } from '../../src/v2/dayView.js'
import { memoryPrisma } from './support/memoryPrisma.js'

const U = 'u1'
const PRE = new Date('2026-12-21T13:00:00Z') // 7 AM CT, before the open
const OPEN = new Date('2026-12-21T16:00:00Z') // 10 AM CT
const noEarnings = async () => null
const traded = () => memoryPrisma({ riskDays: [{ userId: U, session: '2026-12-21', tradesTaken: 1, realizedPnlCents: -5000 }] })

describe('L5 risk settings and the mid-session ratchet', () => {
  it('returns defaults for a new user', async () => {
    const s = await loadSettings(memoryPrisma(), { userId: U, now: PRE })
    expect(s.riskProfile).toMatchObject({ riskPerTradeCents: 10_000, dailyLossLimitCents: 25_000, maxTradesPerDay: 3, cooldownMinutes: 10, closeOutMinutesBeforeClose: 5 })
    expect(s.pendingRiskChanges).toBeNull()
    expect(s.preferences.displayTimezone).toBe('America/Chicago')
    expect(s.watchlist).toHaveLength(10)
  })

  it('outside an active session every valid change applies now', async () => {
    const db = memoryPrisma()
    const r = await updateRisk(db, { userId: U, changes: { dailyLossLimitCents: 40_000, maxTradesPerDay: 5 }, now: PRE })
    expect(r.appliedNow.sort()).toEqual(['dailyLossLimitCents', 'maxTradesPerDay'])
    expect(r.riskProfile.dailyLossLimitCents).toBe(40_000)
    expect(r.pendingRiskChanges).toBeNull()
  })

  it('mid-session: stricter applies now, looser waits for the next XNYS session, then promotes', async () => {
    const db = traded()
    const tight = await updateRisk(db, { userId: U, changes: { dailyLossLimitCents: 15_000 }, now: OPEN })
    expect(tight).toMatchObject({ appliedNow: ['dailyLossLimitCents'], sessionActive: true })
    const loose = await updateRisk(db, { userId: U, changes: { dailyLossLimitCents: 40_000, cooldownMinutes: 1 }, now: OPEN })
    expect(loose.appliedNow).toEqual([])
    expect(loose.queuedForNextSession.sort()).toEqual(['cooldownMinutes', 'dailyLossLimitCents'])
    expect(loose.riskProfile.dailyLossLimitCents).toBe(15_000)
    expect(loose.pendingRiskChanges).toEqual({ effectiveSession: '2026-12-22', changes: { dailyLossLimitCents: 40_000, cooldownMinutes: 1 } })
    expect((await loadRiskProfile(db, U, OPEN)).dailyLossLimitCents).toBe(15_000)
    const tue = await loadRiskProfile(db, U, new Date('2026-12-22T13:00:00Z'))
    expect(tue).toMatchObject({ dailyLossLimitCents: 40_000, cooldownMinutes: 1, pendingChanges: null, pendingEffectiveSession: null })
  })

  it('a locked day counts as active even after the bell; queued changes can be cancelled', async () => {
    const db = memoryPrisma({ riskDays: [{ userId: U, session: '2026-12-21', lockedAt: new Date(), lockReason: 'daily_loss' }] })
    const r = await updateRisk(db, { userId: U, changes: { maxTradesPerDay: 6 }, now: new Date('2026-12-21T22:00:00Z') })
    expect(r.queuedForNextSession).toEqual(['maxTradesPerDay'])
    const c = await updateRisk(db, { userId: U, changes: { cancelPending: true }, now: new Date('2026-12-21T22:00:00Z') })
    expect(c.pendingRiskChanges).toBeNull()
  })

  it('Christmas: changes queued on Thu Dec 24 wait for Mon Dec 28', () => {
    expect(nextTradingSession('2026-12-24')).toBe('2026-12-28')
  })

  it('enforces bounds and keeps the daily limit at least the risk per trade', async () => {
    const db = memoryPrisma()
    await expect(updateRisk(db, { userId: U, changes: { maxTradesPerDay: 0 }, now: PRE })).rejects.toMatchObject({ code: 'OUT_OF_RANGE', field: 'maxTradesPerDay' })
    await expect(updateRisk(db, { userId: U, changes: { riskPerTradeCents: 12.5 }, now: PRE })).rejects.toMatchObject({ code: 'OUT_OF_RANGE' })
    await expect(updateRisk(db, { userId: U, changes: { riskPerTradeCents: 30_000 }, now: PRE })).rejects.toMatchObject({ code: 'LIMIT_BELOW_RISK' })
    await expect(updateRisk(db, { userId: U, changes: { bogus: 1 }, now: PRE })).rejects.toMatchObject({ code: 'UNKNOWN_FIELD' })
  })

  it('cooldown and close-out settings drive the step-back and window rules', async () => {
    const db = memoryPrisma()
    await updateRisk(db, { userId: U, changes: { cooldownMinutes: 20, closeOutMinutesBeforeClose: 30 }, now: PRE })
    await expect(createCustom(db, { userId: U, now: PRE, body: { custom: true, symbol: 'SPY', state: 'planned', windowStartAt: '2026-12-21T19:00:00Z', windowEndAt: '2026-12-21T20:45:00Z' } }))
      .rejects.toMatchObject({ code: 'WINDOW_PAST_CLOSEOUT' }) // 3:45 PM ET > 3:30 PM ET close-out
    const { event } = await createCustom(db, { userId: U, now: PRE, body: { custom: true, symbol: 'SPY', state: 'planned', entryPrice: 600, stopPrice: 599, goalPrice: 602, windowStartAt: '2026-12-21T15:00:00Z', windowEndAt: '2026-12-21T16:00:00Z' } })
    await recordFill(db, { userId: U, eventId: event.id, side: 'buy', price: 600, now: new Date('2026-12-21T15:10:00Z') })
    await recordFill(db, { userId: U, eventId: event.id, side: 'sell', price: 599, now: new Date('2026-12-21T15:20:00Z') })
    const day = db.riskDayState.rows.find((d) => d.session === '2026-12-21')
    expect(day.cooldownUntil.toISOString()).toBe('2026-12-21T15:40:00.000Z')
  })
})

describe('L5 preferences and watchlist', () => {
  it('validates time zones and flags', async () => {
    const db = memoryPrisma()
    expect(await updatePreferences(db, { userId: U, changes: { displayTimezone: 'America/Denver', soundEnabled: false } })).toMatchObject({ displayTimezone: 'America/Denver', soundEnabled: false, browserNotifications: true })
    await expect(updatePreferences(db, { userId: U, changes: { displayTimezone: 'Invalid/Zone' } })).rejects.toMatchObject({ code: 'BAD_TIMEZONE' })
    await expect(updatePreferences(db, { userId: U, changes: { soundEnabled: 'yes' } })).rejects.toMatchObject({ code: 'BAD_VALUE' })
  })

  it('normalizes, dedupes and caps the watchlist at 15; malformed tickers are refused', async () => {
    const db = memoryPrisma()
    const w = await updateWatchlist(db, { userId: U, symbols: ['nvda', ' SPY', 'NVDA', 'qqq'] })
    expect(w.map((x) => x.symbol)).toEqual(['NVDA', 'SPY', 'QQQ'])
    expect(w.every((x) => x.hasMorningIdeas)).toBe(true)
    await expect(updateWatchlist(db, { userId: U, symbols: ['NOT-A-TICKER'] })).rejects.toMatchObject({ code: 'BAD_SYMBOL' })
    await expect(updateWatchlist(db, { userId: U, symbols: [] })).rejects.toMatchObject({ code: 'EMPTY_WATCHLIST' })
    await expect(updateWatchlist(db, { userId: U, symbols: Array.from({ length: 16 }, (_, i) => `S${String.fromCharCode(65 + i)}`) })).rejects.toMatchObject({ code: 'TOO_MANY' })
  })

  it('the day shows only watched tickers, in watchlist order, and only their ideas', async () => {
    const db = memoryPrisma({ predictions: [
      { id: 'a', session: '2026-12-21', symbol: 'SPY', setupId: 'orb', windowStartAt: new Date('2026-12-21T14:35:00Z'), windowEndAt: new Date('2026-12-21T15:30:00Z'), rules: { entry: 1, stop: 0.5, goal: 2 } },
      { id: 'b', session: '2026-12-21', symbol: 'AMD', setupId: 'orb', windowStartAt: new Date('2026-12-21T14:35:00Z'), windowEndAt: new Date('2026-12-21T15:30:00Z'), rules: { entry: 1, stop: 0.5, goal: 2 } }] })
    await updateWatchlist(db, { userId: U, symbols: ['NVDA', 'SPY'] })
    const day = await loadDay(db, { userId: U, session: '2026-12-21', now: PRE, loadEarnings: noEarnings })
    expect(day.feed.symbols.map((s) => s.symbol)).toEqual(['NVDA', 'SPY'])
    expect(day.plan.predictions.map((p) => p.symbol)).toEqual(['SPY'])
    expect(day.plan.published).toBe(true)
  })
})

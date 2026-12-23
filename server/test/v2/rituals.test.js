import { describe, it, expect } from 'vitest'
import { computeRiskBudget, budgetWarnings, closeOutTimer } from '../../src/v2/risk.js'
import { tradingSessionsElapsed, sweepStaleDrafts, restoreDraft, draftAge, carryDrafts } from '../../src/v2/drafts.js'
import { saveMorning, saveEvening, morningView } from '../../src/v2/rituals.js'
import { createCustom, editBlock } from '../../src/v2/events.js'
import { loadDay } from '../../src/v2/dayView.js'
import { memoryPrisma } from './support/memoryPrisma.js'

const v = (riskCents, extra = {}) => ({ sizingInputs: { riskCents, ...(extra.practice ? { practiceOnly: true } : {}) }, stopPrice: extra.stop ?? 99, entryPrice: 100, sizedQty: 100, holdThroughClose: Boolean(extra.hold) })
const blk = (state, riskCents = 10_000, extra = {}) => ({ kind: 'trade', state, symbol: extra.symbol ?? 'SPY', current: v(riskCents, extra), fills: extra.fills ?? [] })

describe('L9 risk budget (spec cases 1–5)', () => {
  it('1. a winning day leaves realized loss at 0 and does not raise the budget', () => {
    const b = computeRiskBudget({ day: { realizedPnlCents: 15_000 } })
    expect(b).toMatchObject({ realizedLossCents: 0, remainingLossBudgetCents: 25_000, dailyLossLimitCents: 25_000 })
  })
  it('2. a stop at break-even or above leaves the open trade $0 at risk', () => {
    const buy = [{ side: 'buy', price: 100, qty: 100 }]
    expect(computeRiskBudget({ events: [blk('in_trade', 10_000, { fills: buy, stop: 99 })] }).openTradeRiskCents).toBe(10_000)
    expect(computeRiskBudget({ events: [blk('in_trade', 10_000, { fills: buy, stop: 100 })] }).openTradeRiskCents).toBe(0)
    expect(computeRiskBudget({ events: [blk('in_trade', 10_000, { fills: buy, stop: 101 })] }).openTradeRiskCents).toBe(0)
  })
  it('3. Long Shots stay out of real dollars and only count as practice', () => {
    const b = computeRiskBudget({ events: [blk('planned', 2_500, { practice: true }), blk('watching', 2_500, { practice: true })] })
    expect(b).toMatchObject({ plannedRiskCents: 0, watchingRiskCents: 0, openTradeRiskCents: 0, practiceBlocksUsed: 2, practiceBlocksMax: 2 })
  })
  it('4. three $100 planned blocks against a $250 limit: over the planned cap, not the simultaneous one', () => {
    const b = computeRiskBudget({ events: [blk('planned'), blk('planned'), blk('planned')] })
    expect(b).toMatchObject({ plannedRiskCents: 30_000, plannedOverCapCents: 5_000, simultaneousOverCapCents: 0 })
    expect(budgetWarnings(computeRiskBudget({ events: [blk('planned'), blk('planned')] }), { addPlannedCents: 10_000, plannedWindows: 3 }).plannedCap)
      .toBe('Planned risk is now $300 — $50 above your $250 daily limit. You can still plan 3 windows; your daily lock stops new trades once losses reach $250.')
  })
  it('5. two $100 blocks watching with $150 left trips the simultaneous warning', () => {
    const b = computeRiskBudget({ day: { realizedPnlCents: -10_000 }, events: [blk('watching'), blk('watching')] })
    expect(b).toMatchObject({ remainingLossBudgetCents: 15_000, simultaneousExposureCents: 20_000, simultaneousOverCapCents: 5_000 })
    const before = computeRiskBudget({ day: { realizedPnlCents: -10_000 }, events: [blk('watching'), blk('planned')] })
    expect(budgetWarnings(before, { addWatchingCents: 10_000, movingFromPlanned: true }).simultaneous)
      .toBe('Active trades and watching blocks carry $200 of simultaneous risk — $50 above your $150 remaining budget.')
  })
})

describe('L9 close-out timer (spec case 7)', () => {
  const normal = '2026-12-21T21:00:00.000Z' // 4 PM ET
  const held = [{ state: 'in_trade', symbol: 'NVDA', current: { holdThroughClose: false } }]
  it('hidden > 30 min out, neutral 30–10, warning inside 10, reached after', () => {
    expect(closeOutTimer({ closeAt: normal, events: held, now: new Date('2026-12-21T20:20:00Z') }).visible).toBe(false)
    expect(closeOutTimer({ closeAt: normal, events: held, now: new Date('2026-12-21T20:33:00Z') })).toMatchObject({ visible: true, level: 'neutral', minutesRemaining: 22 })
    expect(closeOutTimer({ closeAt: normal, events: held, now: new Date('2026-12-21T20:47:00Z') })).toMatchObject({ level: 'warning', minutesRemaining: 8, openTradeSymbols: ['NVDA'] })
    expect(closeOutTimer({ closeAt: normal, events: held, now: new Date('2026-12-21T20:56:00Z') })).toMatchObject({ level: 'reached', closeOutAt: '2026-12-21T20:55:00.000Z' })
  })
  it('tracks 12:55 PM ET on a half day and stays hidden with no open trades', () => {
    const half = '2027-11-26T18:00:00.000Z' // 1 PM ET
    expect(closeOutTimer({ closeAt: half, events: held, now: new Date('2027-11-26T17:50:00Z') })).toMatchObject({ closeOutAt: '2027-11-26T17:55:00.000Z', level: 'warning' })
    expect(closeOutTimer({ closeAt: half, events: [], now: new Date('2027-11-26T17:50:00Z') })).toMatchObject({ visible: false, wrapUp: false })
    expect(closeOutTimer({ closeAt: half, events: [], now: new Date('2027-11-26T18:05:00Z') }).wrapUp).toBe(true)
  })
  it('ignores trades planned to hold through the close', () => {
    expect(closeOutTimer({ closeAt: normal, events: [{ state: 'in_trade', symbol: 'X', current: { holdThroughClose: true } }], now: new Date('2026-12-21T20:50:00Z') }).visible).toBe(false)
  })
})

describe('L9 draft auto-archive (spec cases 8–10)', () => {
  const U = 'u1'
  const draft = async (db, session, over = {}) => db.calendarEvent.create({ data: { userId: U, session, symbol: 'SPY', kind: 'trade', state: 'unscheduled', predictionId: null, lastTouchedSession: session, title: 'My idea', thesis: 'why', ...over,
    versions: { create: [{ version: 1, author: 'user', entryPrice: 100, stopPrice: 99, goalPrice: 103, sizedQty: 100 }] } } })
  const at = (iso) => new Date(iso)

  it('8. counts trading sessions only: a Friday draft survives the weekend and Christmas', () => {
    expect(tradingSessionsElapsed('2026-12-18', '2026-12-21')).toBe(2) // Fri, Mon
    expect(tradingSessionsElapsed('2026-12-24', '2026-12-28')).toBe(2) // Thu (half day), Fri 25th closed, Mon
    expect(draftAge({ session: '2026-12-18', lastTouchedSession: '2026-12-18' }, { today: '2026-12-22', after: 3 })).toEqual({ day: 3, of: 3, archivesTonight: true })
  })
  it('8b. archives after the 3rd completed session, not before', async () => {
    const db = memoryPrisma()
    const d = await draft(db, '2026-12-18')
    expect((await sweepStaleDrafts(db, { now: at('2026-12-22T20:00:00Z') })).archived).toEqual([]) // Tue before close: 2 completed
    expect((await sweepStaleDrafts(db, { now: at('2026-12-22T21:30:00Z') })).archived).toEqual([d.id]) // after Tue close: 3
    expect(db.calendarEvent.rows.find((r) => r.id === d.id)).toMatchObject({ state: 'archived', archiveReason: 'stale_draft' })
  })
  it('skips Idea Lab rows, drafts with fills, and honours a 5-session setting', async () => {
    const db = memoryPrisma()
    await draft(db, '2026-12-14', { predictionId: 'p1' })
    const filled = await draft(db, '2026-12-14')
    await db.tradeFill.create({ data: { userId: U, eventId: filled.id, side: 'buy', price: 100, qty: 1, filledAt: new Date() } })
    await db.userPreference.create({ data: { userId: U, draftArchiveAfterSessions: 5 } })
    const four = await draft(db, '2026-12-16') // Wed..Mon = 4 sessions by Mon close
    expect((await sweepStaleDrafts(db, { now: at('2026-12-21T21:30:00Z') })).archived).toEqual([])
    expect((await sweepStaleDrafts(db, { now: at('2026-12-22T21:30:00Z') })).archived).toEqual([four.id])
  })
  it('9. editing a draft or carrying it to tomorrow resets its age', async () => {
    const db = memoryPrisma()
    const a = await draft(db, '2026-12-17')
    const b = await draft(db, '2026-12-17')
    a.currentVersionId = db.calendarEventVersion.rows.find((x) => x.eventId === a.id).id
    await editBlock(db, { userId: U, eventId: a.id, changes: { title: 'Renamed' } })
    expect(a.lastTouchedSession).not.toBe('2026-12-17')
    a.lastTouchedSession = '2026-12-22' // edited "today" for the deterministic check below
    const r = await carryDrafts(db, { userId: U, eventIds: [b.id], session: '2026-12-21' })
    expect(r).toEqual({ carried: 1, to: '2026-12-22' })
    expect((await sweepStaleDrafts(db, { now: at('2026-12-22T21:30:00Z') })).archived).toEqual([])
  })
  it('10. the sweep is idempotent and Restore keeps title, note and levels', async () => {
    const db = memoryPrisma()
    const d = await draft(db, '2026-12-15')
    const now = at('2026-12-22T21:30:00Z')
    expect((await sweepStaleDrafts(db, { now })).archived).toEqual([d.id])
    expect((await sweepStaleDrafts(db, { now })).archived).toEqual([])
    const back = await restoreDraft(db, { userId: U, eventId: d.id, now: at('2026-12-23T14:00:00Z') })
    expect(back).toMatchObject({ state: 'unscheduled', session: '2026-12-23', lastTouchedSession: '2026-12-23', archivedAt: null, title: 'My idea', thesis: 'why' })
    expect(db.calendarEventVersion.rows.find((x) => x.eventId === d.id)).toMatchObject({ entryPrice: 100, stopPrice: 99 })
    await expect(restoreDraft(db, { userId: U, eventId: d.id })).rejects.toMatchObject({ code: 'BAD_TRANSITION' })
  })
})

describe('L9 rituals', () => {
  it('half risk today lowers sizing for today only', async () => {
    const db = memoryPrisma()
    await saveMorning(db, { userId: 'u1', session: '2026-12-22', body: { readiness: 'tired', halfRisk: true, confirmLimits: true }, now: new Date('2026-12-22T13:00:00Z') })
    expect(db.sessionRitual.rows[0]).toMatchObject({ readiness: 'tired', riskOverrideCents: 5_000 })
    const now = new Date('2026-12-22T14:00:00Z')
    const today = await createCustom(db, { userId: 'u1', body: { symbol: 'SPY', session: '2026-12-22', entryPrice: 100, stopPrice: 99 }, now })
    expect(today.current.sizedQty).toBe(50)
    const tomorrow = await createCustom(db, { userId: 'u1', body: { symbol: 'SPY', session: '2026-12-23', entryPrice: 100, stopPrice: 99 }, now })
    expect(tomorrow.current.sizedQty).toBe(100)
  })
  it('refuses unknown readiness tags and long notes; records the evening', async () => {
    const db = memoryPrisma()
    await expect(saveMorning(db, { userId: 'u1', session: '2026-12-22', body: { readiness: 'great' } })).rejects.toMatchObject({ code: 'BAD_READINESS' })
    await expect(saveEvening(db, { userId: 'u1', session: '2026-12-22', body: { note: 'x'.repeat(281) } })).rejects.toMatchObject({ code: 'NOTE_TOO_LONG' })
    const { ritual } = await saveEvening(db, { userId: 'u1', session: '2026-12-22', body: { note: '  calm  day ', complete: true } })
    expect(ritual).toMatchObject({ sessionNote: 'calm day' })
    expect(ritual.eveningCompletedAt).toBeInstanceOf(Date)
    await expect(saveMorning(db, { userId: 'u1', session: '2026-12-26', body: {} })).rejects.toMatchObject({ code: 'BAD_SESSION' })
  })
  it('morning view lists the releases, limits and close-out time; the day shows the confirmed badge', async () => {
    const db = memoryPrisma()
    const m = await morningView(db, { userId: 'u1', session: '2027-01-08', now: new Date('2027-01-08T12:00:00Z') })
    expect(m.releases.map((r) => r.label).join(' ')).toMatch(/Jobs/)
    expect(m.limits).toMatchObject({ riskPerTradeCents: 10_000, dailyLossLimitCents: 25_000, closeOutAt: '2027-01-08T20:55:00.000Z' })
    await saveMorning(db, { userId: 'u1', session: '2026-12-22', body: { confirmLimits: true } })
    const day = await loadDay(db, { userId: 'u1', session: '2026-12-22', now: new Date('2026-12-22T14:00:00Z'), loadEarnings: async () => null })
    expect(day.riskBudget).toMatchObject({ limitsConfirmed: true, dailyLossLimitCents: 25_000 })
    expect(day.closeOutTimer).toMatchObject({ visible: false })
  })
  it('evening view includes canonical AE regimeBackdrop and falls back to Not checked outside Core 10', async () => {
    const db = memoryPrisma()
    const { eveningView } = await import('../../src/v2/rituals.js')
    const spyView = await eveningView(db, {
      userId: 'u1',
      session: '2026-12-22',
      now: new Date('2026-12-22T21:10:00Z'),
      loadAeContext: async (symbol) => ({
        symbol,
        regimeTag: {
          status: 'available',
          label: 'Uptrend · Calm VIX',
          detail: 'AE daily · 5d episodes n=84 · descriptive, not a forecast',
          tone: 'up',
          source: 'alpha_engine',
          horizon: 'multi_session',
          descriptiveOnly: true,
          asOfSession: '2026-12-22',
        },
      }),
    })
    expect(spyView.regimeBackdrop).toMatchObject({
      symbol: 'SPY',
      status: 'available',
      label: 'Uptrend · Calm VIX',
      source: 'alpha_engine',
      descriptiveOnly: true,
    })

    // Single traded expanded symbol (COIN) -> Not checked / Core 10 only without calling Alpha Engine.
    await db.symbolBackfillStatus.create({ data: { symbol: 'COIN', tier: 'expanded', exchange: 'NASDAQ', status: 'ready', progressPct: 100 } })
    const { event: evt } = await createCustom(db, { userId: 'u1', body: { symbol: 'COIN', session: '2026-12-22', entryPrice: 200, stopPrice: 195 }, now: new Date('2026-12-22T14:00:00Z') })
    await db.tradeFill.create({ data: { userId: 'u1', eventId: evt.id, session: '2026-12-22', side: 'buy', price: 200, qty: 1, filledAt: new Date('2026-12-22T15:00:00Z'), source: 'manual' } })
    const coinView = await eveningView(db, { userId: 'u1', session: '2026-12-22', now: new Date('2026-12-22T21:10:00Z') })
    expect(coinView.regimeBackdrop).toMatchObject({
      symbol: 'COIN',
      status: 'not_checked',
      label: 'Not checked',
      detail: 'Core 10 only · AE daily bars',
    })
  })
})

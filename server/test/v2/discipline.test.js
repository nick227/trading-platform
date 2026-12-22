import { describe, it, expect } from 'vitest'
import { classifyProcessDay, formatCalendarTooltip, widenFigures, reasonPhrases } from '../../src/v2/discipline.js'

// A plan: buy $100.00, get-out $99.00 ($1 stop distance), $100 risk → 100 shares; window 9:00–10:00 CT.
const S = '2026-12-21'
const at = (hhmm) => `${S}T${String(Number(hhmm.slice(0, 2)) + 6).padStart(2, '0')}:${hhmm.slice(3)}:00.000Z` // CT → UTC (winter)
const CTX = { closeAt: `${S}T21:00:00.000Z`, closeOutMin: 5, cooldowns: [], lockedAt: null }
function trade(over = {}) {
  return { plannedEntry: 100, riskStop: 99, riskCents: 10_000, windowStartAt: at('09:00'), windowEndAt: at('10:00'), holdThroughClose: false,
    firstVersionAt: at('08:00'), buy: { price: 100.02, qty: 100, at: at('09:20') }, sell: { price: 102, at: at('09:50') }, widened: false,
    checkIn: 'followed', gapThroughStop: false, ...over }
}
const day = (trades, extra = {}) => classifyProcessDay({ ...CTX, trades, ...extra })

describe('L8 process dots — the 8 spec scenarios (P&L never an input)', () => {
  it('1–2. a clean trade is clean whether it won (+$200) or lost (−$200)', () => {
    expect(day([trade({ sell: { price: 102, at: at('09:50') } })]).state).toBe('clean')
    expect(day([trade({ sell: { price: 98.98, at: at('09:50') } })]).state).toBe('clean') // stopped out at the plan: still clean
  })
  it('3. missing check-in only → minor slip', () => {
    expect(day([trade({ checkIn: null, sell: { price: 100.9, at: at('09:50') } })])).toMatchObject({ state: 'minor_slip', reasons: [{ key: 'check_in', hard: false }] })
  })
  it('4. mild chase (18% of the stop distance) and outside its window → minor slip', () => {
    const r = day([trade({ buy: { price: 100.18, qty: 100, at: at('10:05') }, sell: { price: 99.38, at: at('10:30') } })])
    expect(r.state).toBe('minor_slip')
    expect(r.reasons.map((x) => x.key).sort()).toEqual(['chased', 'window'])
  })
  it('5. a widened stop that later recovered (+$150) is still a rule break', () => {
    expect(day([trade({ widened: true, sell: { price: 101.5, at: at('09:55') } })])).toMatchObject({ state: 'rule_break', reasons: [{ key: 'widened', hard: true }] })
  })
  it('6. two clean trades plus one entry during a cooldown → rule break (precedence)', () => {
    const cooldowns = [{ from: at('09:30'), to: at('09:35') }]
    const r = day([trade(), trade({ buy: { price: 100, qty: 100, at: at('09:10') } }), trade({ buy: { price: 100, qty: 100, at: at('09:32') }, sell: { price: 101, at: at('09:58') } })], { cooldowns })
    expect(r.state).toBe('rule_break')
    expect(r.reasons).toEqual([{ key: 'cooldown', hard: true, trade: 2 }])
  })
  it('7. no trades, 2 armed blocks, no triggers → watched, no triggers', () => {
    expect(day([], { armedCount: 2 }).state).toBe('disciplined_wait')
  })
  it('8. no trades, a buy signal fired with no fill and no skip reason → buy signal missed', () => {
    expect(day([], { armedCount: 1, missedSignalCount: 1 }).state).toBe('missed_trigger')
  })
})

describe('L8 rule thresholds', () => {
  it('size: 1.05–1.25× is a slip, above 1.25× a break', () => {
    expect(day([trade({ buy: { price: 100, qty: 110, at: at('09:20') } })]).state).toBe('minor_slip')
    expect(day([trade({ buy: { price: 100, qty: 130, at: at('09:20') } })]).reasons[0]).toMatchObject({ key: 'oversized', hard: true })
  })
  it('chase: up to max($0.05, 10%) is fine, past 25% is a break', () => {
    expect(day([trade({ buy: { price: 100.10, qty: 100, at: at('09:20') } })]).state).toBe('clean')
    expect(day([trade({ buy: { price: 100.30, qty: 100, at: at('09:20') } })]).reasons[0]).toMatchObject({ key: 'chased', hard: true })
  })
  it('exiting well below the get-out is a break unless the price gapped through it', () => {
    expect(day([trade({ sell: { price: 98.80, at: at('09:50') } })]).reasons[0]).toMatchObject({ key: 'below_stop', hard: true })
    expect(day([trade({ sell: { price: 98.80, at: at('09:50') }, gapThroughStop: true })]).state).toBe('clean')
  })
  it('entering while locked, or before the plan existed, is a break; selling after close-out without a hold plan is a slip', () => {
    expect(day([trade()], { lockedAt: at('09:00') }).reasons[0].key).toBe('locked')
    expect(day([trade({ firstVersionAt: at('09:30') })]).reasons[0].key).toBe('unplanned')
    expect(day([trade({ sell: { price: 101, at: `${S}T20:57:00.000Z` } })]).reasons[0]).toMatchObject({ key: 'close_out', hard: false })
    expect(day([trade({ holdThroughClose: true, sell: { price: 101, at: `${S}T20:57:00.000Z` } })]).state).toBe('clean')
  })
  it('refuses P&L as an input', () => {
    expect(() => classifyProcessDay({ trades: [], realizedPnlCents: 100 })).toThrow('must not see P&L')
  })
  it('quiet days: inactive for the past, future_planned only when something is scheduled', () => {
    expect(day([]).state).toBe('inactive')
    expect(day([], { isFuture: true, scheduledCount: 1 }).state).toBe('future_planned')
    expect(day([], { isFuture: true }).state).toBeNull()
  })
})

describe('L8 tooltips', () => {
  it('words each state in one factual line, both modes', () => {
    expect(formatCalendarTooltip({ session: S, state: 'clean', tradeCount: 2, realizedPnlCents: -9500 }))
      .toEqual({ tooltipProcess: 'Mon, Dec 21 · Clean · 2 trades · All rules followed · −$95', tooltipPnl: 'Mon, Dec 21 · −$95 · 2 trades · Clean' })
    expect(formatCalendarTooltip({ session: '2026-12-22', state: 'minor_slip', tradeCount: 2, realizedPnlCents: 11000, reasons: [{ key: 'chased', hard: false }] }).tooltipProcess)
      .toBe('Tue, Dec 22 · Minor slip · 2 trades · 1 chased entry · +$110')
    expect(formatCalendarTooltip({ session: '2026-12-23', state: 'rule_break', tradeCount: 1, realizedPnlCents: -25000, tiltTaxCents: 15000, reasons: [{ key: 'widened', hard: true }] }).tooltipProcess)
      .toBe('Wed, Dec 23 · Rule break · 1 trade · Widened stop ($150 Tilt Tax) · −$250')
    expect(formatCalendarTooltip({ session: '2026-12-23', state: 'rule_break', tradeCount: 1, realizedPnlCents: 15000, unpaidRiskCents: 10000, reasons: [{ key: 'widened', hard: true }] }).tooltipProcess)
      .toBe('Wed, Dec 23 · Rule break · 1 trade · Widened stop ($100 extra risk) · +$150')
    expect(formatCalendarTooltip({ session: '2026-12-24', state: 'disciplined_wait', armedCount: 2 }).tooltipProcess).toBe('Thu, Dec 24 · Watched, no triggers · 2 blocks armed · $0')
    expect(formatCalendarTooltip({ session: '2026-12-28', state: 'missed_trigger', missedSignalCount: 1 }))
      .toEqual({ tooltipProcess: 'Mon, Dec 28 · 1 buy signal missed · 0 trades · $0', tooltipPnl: 'Mon, Dec 28 · $0 · 0 trades · 1 buy signal missed' })
    expect(formatCalendarTooltip({ session: '2026-12-29', state: 'inactive' }).tooltipProcess).toBe('Tue, Dec 29 · No blocks planned')
  })
  it('shows two reasons, then “+N more”', () => {
    expect(reasonPhrases([{ key: 'chased', hard: false }, { key: 'window', hard: false }, { key: 'check_in', hard: false }]))
      .toEqual(['1 chased entry', '1 outside window', '+1 more'])
  })
  it('Tilt Tax is the loss beyond the planned risk; on a win it is the extra risk taken', () => {
    const buy = { price: 100, qty: 100 }
    expect(widenFigures({ buy, riskStop: 99, widestStop: 97.5, pnlCents: -25_000 })).toEqual({ tiltTaxCents: 15_000, unpaidRiskCents: 0 })
    expect(widenFigures({ buy, riskStop: 99, widestStop: 98, pnlCents: 15_000 })).toEqual({ tiltTaxCents: 0, unpaidRiskCents: 10_000 })
    expect(widenFigures({ buy, riskStop: 99, widestStop: null, pnlCents: -100 })).toEqual({ tiltTaxCents: 0, unpaidRiskCents: 0 })
  })
})

import { memoryPrisma } from './support/memoryPrisma.js'
import { loadMonth } from '../../src/v2/dayView.js'
import { recordFill, moveStop } from '../../src/v2/fills.js'

describe('L8 month payload from real fills and stop moves', () => {
  it('builds the dots and tooltips for a month', async () => {
    const db = memoryPrisma()
    db.calendarEvent.groupBy = async () => []
    db.setupPrediction.groupBy = async () => []
    const U = 'u1'
    const block = (session, state, over = {}) => db.calendarEvent.create({ data: { userId: U, session, symbol: 'SPY', kind: 'trade', state, ...over,
      versions: { create: [{ version: 1, author: 'user', entryPrice: 100, stopPrice: 99, goalPrice: 102, sizedQty: 100,
        windowStartAt: new Date(at('09:00').replace(S, session)), windowEndAt: new Date(at('10:00').replace(S, session)), sizingInputs: { riskCents: 10_000, riskStop: 99 }, createdAt: new Date(`${session}T13:00:00Z`) }] } } })
    // Mon 12-21: bought, widened the get-out, sold for a gain → still a rule break.
    const a = await block('2026-12-21', 'watching')
    a.currentVersionId = db.calendarEventVersion.rows.find((v) => v.eventId === a.id).id
    await recordFill(db, { userId: U, eventId: a.id, side: 'buy', price: 100.02, at: at('09:20'), now: new Date(at('09:20')) })
    await moveStop(db, { userId: U, eventId: a.id, stopPrice: 98, confirmWiden: true })
    await recordFill(db, { userId: U, eventId: a.id, side: 'sell', price: 101.5, at: at('09:55'), now: new Date(at('09:55')) })
    // Fri 12-18: a buy alert fired, no fill, no skip reason.
    const b = await block('2026-12-18', 'done')
    await db.alertFire.create({ data: { eventId: b.id, versionId: 'v', kind: 'trigger', price: 100.01, feed: 'iex', firedAt: new Date('2026-12-18T15:10:00Z') } })
    // Thu 12-17: watched to the end, nothing fired.
    await block('2026-12-17', 'done')
    await block('2026-12-22', 'planned') // today, before anything is armed
    await block('2026-12-15', 'planned') // a past block never armed
    const m = await loadMonth(db, { userId: U, month: '2026-12', now: new Date('2026-12-22T15:00:00Z'), loadEarnings: async () => null })
    const d = Object.fromEntries(m.days.map((x) => [x.date, x]))
    expect(d['2026-12-21']).toMatchObject({ processState: 'rule_break', tradeCount: 1, unpaidRiskCents: 10_000, tiltTaxCents: 0,
      tooltipProcess: 'Mon, Dec 21 · Rule break · 1 trade · Widened stop ($100 extra risk), 1 missing check-in · +$148',
      tooltipPnl: 'Mon, Dec 21 · +$148 · 1 trade · Rule break' })
    expect(d['2026-12-18']).toMatchObject({ processState: 'missed_trigger', missedSignalCount: 1, tooltipProcess: 'Fri, Dec 18 · 1 buy signal missed · 0 trades · $0' })
    expect(d['2026-12-17']).toMatchObject({ processState: 'disciplined_wait', tooltipProcess: 'Thu, Dec 17 · Watched, no triggers · 1 block armed · $0' })
    expect(d['2026-12-16']).toMatchObject({ processState: 'inactive', tooltipProcess: 'Wed, Dec 16 · No blocks planned' })
    expect(d['2026-12-29'].processState).toBeNull()
    expect(d['2026-12-22']).toMatchObject({ processState: 'future_planned', tooltipProcess: 'Tue, Dec 22 · Scheduled · 1 block planned' }) // today, not armed yet
    expect(d['2026-12-15']).toMatchObject({ processState: 'inactive', tooltipProcess: 'Tue, Dec 15 · 1 block planned, none armed' })
    expect(d['2026-12-25'].processState).toBeNull() // market closed
  })
})

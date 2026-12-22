import { describe, it, expect } from 'vitest'
import { ctMinutes, minutesLabel, dollars, layoutLanes, shiftMonth, shiftDay } from '../format.js'
import { buildBlocks, flattenRule } from '../blocks.js'
import { sizeLong, evidenceSentence } from '../sizing.js'
import { budgetText } from '../TopBar.jsx'
import { dayDot, processDot, dayLabel } from '../monthDots.js'

describe('format', () => {
  it('converts instants to CT minutes across DST', () => {
    expect(ctMinutes('2026-12-21T14:30:00Z')).toBe(8 * 60 + 30) // CST
    expect(ctMinutes('2026-07-01T13:30:00Z')).toBe(8 * 60 + 30) // CDT
  })
  it('labels times with AM/PM and money in dollars', () => {
    expect(minutesLabel(14 * 60 + 55)).toBe('2:55 PM')
    expect(minutesLabel(12 * 60)).toBe('12 PM')
    expect(dollars(15000)).toBe('$150')
    expect(dollars(8550, { signed: true })).toBe('+$85.50')
    expect(dollars(-10000, { signed: true })).toBe('−$100')
  })
  it('moves months and days', () => {
    expect(shiftMonth('2026-12', 1)).toBe('2027-01')
    expect(shiftMonth('2026-01', -1)).toBe('2025-12')
    expect(shiftDay('2026-12-31', 1)).toBe('2027-01-01')
  })
  it('puts overlapping blocks in side-by-side lanes', () => {
    const out = layoutLanes([{ id: 'a', start: 0, end: 60 }, { id: 'b', start: 30, end: 90 }, { id: 'c', start: 100, end: 120 }])
    const by = Object.fromEntries(out.map((o) => [o.id, o]))
    expect([by.a.lane, by.a.lanes, by.b.lane, by.b.lanes]).toEqual([0, 2, 1, 2])
    expect([by.c.lane, by.c.lanes]).toEqual([0, 1])
  })
})

const DAY = {
  session: '2026-12-21', today: '2026-12-21', previousSession: '2026-12-18', now: '2026-12-21T13:00:00.000Z',
  calendar: { openAt: '2026-12-21T14:30:00.000Z', closeAt: '2026-12-21T21:00:00.000Z', earlyClose: false },
  risk: { autoFlattenAtCt: '14:55' },
  plan: { published: true, predictions: [
    { id: 'p1', symbol: 'NVDA', setupId: 'orb', windowStartAt: '2026-12-21T14:35:00Z', windowEndAt: '2026-12-21T15:30:00Z' },
    { id: 'p2', symbol: 'SPY', setupId: 'vwap_reclaim', windowStartAt: '2026-12-21T15:00:00Z', windowEndAt: '2026-12-21T19:30:00Z' },
  ] },
  events: [{ id: 'e1', symbol: 'AMD', kind: 'trade', state: 'watching',
    current: { mode: 'watching', entryPrice: '164.20', stopPrice: '162.70', goalPrice: '167.20', sizedQty: 66,
      windowStartAt: '2026-12-21T16:00:00Z', windowEndAt: '2026-12-21T17:00:00Z' } }],
}

describe('blocks', () => {
  it('writes blocks as plain sentences', () => {
    const { blocks, rule } = buildBlocks(DAY)
    const by = Object.fromEntries(blocks.map((b) => [b.id, b]))
    expect(by['idea:p1']).toMatchObject({ kind: 'idea', badge: 'Idea', start: 8 * 60 + 35, windowEnd: 9 * 60 + 30,
      title: 'NVDA · Morning breakout: buy a push above the first 5-minute high', subtitle: '8:35 – 9:30 AM · Risk $100 · level set at 8:35 AM' })
    expect(by['idea:p2']).toMatchObject({ title: 'SPY · Watch for a move back above today’s average price', subtitle: '9 AM – 1:30 PM' })
    expect(by['event:e1']).toMatchObject({ kind: 'watching', badge: 'Watching',
      title: 'Watching AMD for a push above $164.20', subtitle: '10 – 11 AM · Starts 10 AM · Risk $99 to make $198' })
    expect(by['event:e1'].parts.map((p) => p.key)).toEqual(['window', 'status', 'money'])
    expect(rule).toMatchObject({ title: '2:55 PM · Close-out time', subtitle: 'Sell anything you bought for today’s ideas — we don’t hold overnight', start: 14 * 60 + 55 })
  })
  it('shows an idea once when a trade was planned from it, and lays cards out by their visual height', () => {
    const planned = { ...DAY, events: [{ ...DAY.events[0], predictionId: 'p1' }] }
    expect(buildBlocks(planned).blocks.map((b) => b.id).sort()).toEqual(['event:e1', 'idea:p2'])
    const { blocks } = buildBlocks(DAY, { visualMinutes: 20 })
    expect(blocks.every((b) => b.lanes === 1)).toBe(true) // 8:35, 9:00, 10:00 do not collide at 20 min tall
  })

  it('shows the level and the money once a breakout level exists', () => {
    const day = { ...DAY, now: '2026-12-21T14:40:00.000Z', risk: { ...DAY.risk, riskPerTradeCents: 10000 },
      plan: { published: true, predictions: [{ ...DAY.plan.predictions[0], rules: { entry: 138.4, stop: 136.9, goal: 141.4 } }] } }
    expect(buildBlocks(day).blocks.find((b) => b.id === 'idea:p1')).toMatchObject({
      title: 'NVDA · Watch for a push above the first 5-minute high, $138.40', subtitle: '8:35 – 9:30 AM · Risk $99 to make $198' })
  })

  it('filters by stock and keeps the rule', () => {
    const { blocks, rule } = buildBlocks(DAY, { symbol: 'NVDA' })
    expect(blocks.map((b) => b.symbol)).toEqual(['NVDA'])
    expect(rule).not.toBeNull()
  })
  it('moves the close-all rule before a half-day close and drops it on closed days', () => {
    const half = { ...DAY, calendar: { openAt: '2026-11-27T14:30:00.000Z', closeAt: '2026-11-27T18:00:00.000Z', earlyClose: true } }
    expect(flattenRule(half).title).toBe('11:55 AM · Close-out time')
    expect(flattenRule({ ...DAY, calendar: null })).toBeNull()
    expect(flattenRule({ ...DAY, risk: { autoFlattenAtCt: null } })).toBeNull()
  })
  it('distinguishes watching from in_trade block kinds for amber vs emerald styling', () => {
    const day = {
      ...DAY,
      events: [
        { ...DAY.events[0], id: 'e-watch', state: 'watching' },
        { ...DAY.events[0], id: 'e-trade', state: 'in_trade', fills: [{ side: 'buy', price: 164.2, qty: 66, filledAt: '2026-12-21T16:05:00Z' }] },
      ],
    }
    const by = Object.fromEntries(buildBlocks(day).blocks.map((b) => [b.id, b]))
    expect(by['event:e-watch'].kind).toBe('watching')
    expect(by['event:e-trade'].kind).toBe('in_trade')
  })
})

describe('sizing and evidence copy', () => {
  it('sizes a long trade to the $ risk', () => {
    expect(sizeLong({ entry: 138.4, stop: 136.9, goal: 141.4, riskCents: 10000 })).toMatchObject({ qty: 66, sentence: 'Risk $99 to make $198 · 66 shares' })
    expect(sizeLong({ entry: 10, stop: 11, riskCents: 10000 })).toMatchObject({ ok: false, sentence: 'Get out price must be below the buy price' })
    expect(sizeLong({ entry: 500, stop: 1, riskCents: 10000 })).toMatchObject({ ok: false, sentence: 'Get out price is too far away for the risk per trade' })
    expect(sizeLong({ riskCents: 10000 })).toBeNull()
  })
  it('never shows a win rate without its count and label', () => {
    expect(evidenceSentence({ n: 14, validated: false })).toBe('Practice test · only 14 past examples')
    expect(evidenceSentence({ n: 140, validated: false })).toBe('Not proven live yet · 140 past examples')
    expect(evidenceSentence({ n: 112, validated: true, hitRate: 0.58, baseline: 0.52 })).toBe('Proven live · 112 live examples · won 58% vs 52% normally')
    expect(evidenceSentence(null)).toBe('No track record yet')
  })
  it('words the budget pill and lockouts', () => {
    expect(budgetText({ locked: false, lossBudgetLeftCents: 15000, tradesLeft: 2 })).toBe('Budget left: $150 · 2 trades left')
    expect(budgetText({ locked: true, lockReason: 'daily_loss' })).toBe('Done for today — loss budget used')
    expect(budgetText({ locked: true, lockReason: 'consecutive_losses', maxConsecutiveLosses: 2 })).toBe('Done for today — 2 losses in a row')
  })
  it('colours month dots only from recorded results', () => {
    expect(dayDot({ isSession: true, isPast: true, realizedPnlCents: 100 })).toBe('up')
    expect(dayDot({ isSession: true, isPast: true, realizedPnlCents: -1 })).toBe('down')
    expect(dayDot({ isSession: true, isPast: true, realizedPnlCents: null, ideas: 3, trades: 0 })).toBe('hollow')
    expect(dayDot({ isSession: true, isPast: true, realizedPnlCents: null, ideas: 0, trades: 0 })).toBeNull()
    expect(dayDot({ isSession: false, isPast: true })).toBeNull()
  })
})

describe('L8 process dots', () => {
  it('maps the process state to a dot and uses the active mode’s tooltip as the label', () => {
    const d = { date: '2026-12-21', isSession: true, processState: 'rule_break', tooltipProcess: 'Mon, Dec 21 · Rule break · 1 trade · Widened stop · +$150', tooltipPnl: 'Mon, Dec 21 · +$150 · 1 trade · Rule break' }
    expect(processDot(d)).toBe('p-break')
    expect(processDot({ ...d, processState: 'disciplined_wait' })).toBe('p-wait')
    expect(processDot({ ...d, isSession: false })).toBeNull()
    expect(dayLabel(d, 'process')).toBe(d.tooltipProcess)
    expect(dayLabel(d, 'pnl')).toBe(d.tooltipPnl)
    expect(dayLabel({ date: '2026-12-25', isSession: false }, 'process')).toBe('2026-12-25 (market closed)')
  })
})

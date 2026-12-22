import { describe, it, expect } from 'vitest'
import { explainBlock, checklist, whyLines, headsUp, explainCloseOut, previousDayName, money, orderTicket, dayVerdict } from '../../src/v2/explain.js'

// Monday 2026-12-21; NVDA morning breakout 8:35–9:30 AM CT (14:35–15:30Z).
const BASE = { symbol: 'NVDA', setupId: 'orb', kind: 'idea', state: 'idea', session: '2026-12-21', previousSession: '2026-12-18',
  entry: 141.87, stop: 140.74, goal: 144.13, windowStartAt: '2026-12-21T14:35:00Z', windowEndAt: '2026-12-21T15:30:00Z', riskCents: 10000 }
const at = (hhmm) => `2026-12-21T${hhmm}:00Z`

describe('card copy', () => {
  it('morning breakout before 8:35 never shows a made-up level', () => {
    const c = explainBlock({ ...BASE, now: at('13:00') })
    expect(c.line1).toBe('NVDA · Morning breakout: buy a push above the first 5-minute high')
    expect(c.line2).toBe('8:35 – 9:30 AM · Risk $100 · level set at 8:35 AM')
    expect(c.status).toBe('Window opens in 95 min')
  })

  it('names the day and the level for yesterday\u2019s-high ideas', () => {
    const c = explainBlock({ ...BASE, symbol: 'AMD', setupId: 'pd_reclaim', entry: 164.2, stop: 162.7, goal: 167.2,
      windowStartAt: at('15:15'), windowEndAt: at('19:30'), now: at('13:00') })
    expect(c.line1).toBe('AMD · Watch for buyers to push back above Friday’s high, $164.20')
    expect(c.line2).toBe('9:15 AM – 1:30 PM · Risk $99 to make $198')
    expect(c.pill.label).toBe('Idea')
  })

  it('treats today\u2019s average price as a moving level', () => {
    const c = explainBlock({ ...BASE, symbol: 'SPY', setupId: 'vwap_reclaim', entry: 727.32, stop: 721.5, goal: 738.96, measured: { vwapNow: 727.9 }, now: at('13:00') })
    expect(c.line1).toBe('SPY · Watch for a move back above today’s average price (now $727.90)')
  })

  it('planned and watching cards lead with the condition and show the live distance', () => {
    expect(explainBlock({ ...BASE, kind: 'trade', state: 'planned', now: at('14:40') }).line1).toBe('NVDA · Ready: buy 88 shares on a push above $141.87')
    const w = explainBlock({ ...BASE, kind: 'trade', state: 'watching', now: at('14:40'), live: { state: 'LIVE', price: 141.45 } })
    expect(w.line1).toBe('Watching NVDA for a push above $141.87')
    expect(w.line2).toBe('8:35 – 9:30 AM · $0.42 away · Risk $99.44 to make $198.88')
    expect(w.pill.label).toBe('Watching')
    const delayed = explainBlock({ ...BASE, kind: 'trade', state: 'watching', now: at('14:40'), live: { state: 'DELAYED', price: 141.45 } })
    expect(delayed.parts.find((p) => p.key === 'status').text).toBe('15s delayed poll — alerts paused')
    expect(delayed.pill.label).toBe('Delayed · 15s')
    const stale = explainBlock({ ...BASE, kind: 'trade', state: 'watching', now: at('14:40'), live: { state: 'STALE', price: 141.45 } })
    expect(stale.parts.find((p) => p.key === 'status').text).toBe('Feed is stale — not watching')
    expect(stale.pill.label).toBe('Stale feed')
    const noFeed = explainBlock({ ...BASE, kind: 'trade', state: 'watching', now: at('14:40'), live: { state: 'NO_FEED', price: null } })
    expect(noFeed.parts.find((p) => p.key === 'status').text).toBe('No live feed — not watching')
    expect(noFeed.pill.label).toBe('No feed')
  })

  it('says what happened, with "would have" while alerts are the only action', () => {
    const t = (alerts, state = 'watching') => explainBlock({ ...BASE, kind: 'trade', state, alerts, now: at('15:00') })
    expect(t([{ kind: 'trigger', price: 141.9 }]).line1).toBe('NVDA hit $141.90 — your buy price')
    expect(t([{ kind: 'trigger', price: 141.9 }]).line2).toBe('Sell at $140.74 if it drops · goal $144.13')
    const goal = t([{ kind: 'trigger' }, { kind: 'goal', price: 144.2 }], 'done')
    expect([goal.line1, goal.line2, goal.pill.label]).toEqual(['NVDA reached the goal, $144.13', '8:35 – 9:30 AM · would have made $198.88', 'Hit goal'])
    expect(t([{ kind: 'trigger' }, { kind: 'stop' }], 'done').line2).toBe('8:35 – 9:30 AM · would have lost $99.44')
    const missed = t([{ kind: 'window_close' }], 'done')
    expect([missed.line1, missed.line2]).toEqual(['NVDA never pushed above $141.87', 'Window closed 9:30 AM · no trade, no loss'])
    expect(explainBlock({ ...BASE, kind: 'trade', state: 'skipped', skipReason: 'chop', now: at('15:00') }).line1).toBe('NVDA · Skipped (choppy)')
  })

  it('the close-out rule tells you to sell while TradeLoom only alerts', () => {
    expect(explainCloseOut({ at: at('20:55') })).toMatchObject({ line1: '2:55 PM · Close-out time', line2: 'Sell anything you bought for today’s ideas — we don’t hold overnight' })
    expect(explainCloseOut({ at: at('20:55'), autoClose: true }).line2).toBe('Open practice trades close automatically at market')
  })
})

describe('checklist', () => {
  it('moves from waiting to met or broken', () => {
    const states = (o) => checklist({ ...BASE, kind: 'trade', state: 'watching', ...o }).map((r) => `${r.id}:${r.state}`)
    expect(states({ now: at('14:00') })).toEqual(['window:waiting', 'trigger:waiting', 'walkaway:waiting'])
    expect(states({ now: at('14:40'), live: { state: 'LIVE', price: 141.5 } })).toEqual(['window:met', 'trigger:waiting', 'walkaway:waiting'])
    expect(states({ now: at('14:40'), live: { state: 'LIVE', price: 140.7 } })).toEqual(['window:met', 'trigger:waiting', 'walkaway:broken'])
    expect(states({ now: at('14:50'), alerts: [{ kind: 'trigger' }] })).toEqual(['window:met', 'trigger:met', 'walkaway:waiting'])
    expect(states({ now: at('15:31') })).toEqual(['window:broken', 'trigger:broken', 'walkaway:broken'])
    expect(states({ now: at('16:00'), state: 'done' })).toEqual(['window:unknown', 'trigger:unknown', 'walkaway:unknown'])
    expect(checklist({ ...BASE, triggerMode: 'bar_close', now: at('14:40') })[1].text).toBe('A 1-minute candle closes above $141.87')
    expect(checklist({ ...BASE, now: at('14:40') })[2].text).toBe('Walk away if it drops to $140.74 first, or 9:30 AM passes without a push')
  })
})

describe('why these numbers', () => {
  it('claims a measured level only when it matches the measurement', () => {
    const measured = { openingRange: { high: 141.87, low: 140.74 }, typicalRange: 5.6, typicalSessions: 20 }
    const lines = Object.fromEntries(whyLines({ ...BASE, now: at('14:40'), measured }).map((l) => [l.key, l]))
    expect(lines.entry).toMatchObject({ label: 'Why $141.87?', source: 'measured', text: 'The highest price in the first 5 minutes after the open. A push past it means buyers won the opening fight.' })
    expect(lines.stop.source).toBe('measured')
    expect(lines.goal.text).toBe('Twice what you risk. It’s a $2.26 move — about 40% of NVDA’s typical day ($5.60 average high-to-low over the last 20 sessions).')
    expect(lines.size.text).toBe('$1.13 from buy to get-out × 88 shares = $99.44, inside your $100 per trade.')
    const other = Object.fromEntries(whyLines({ ...BASE, now: at('14:40'), measured: { openingRange: { high: 142.5, low: 140 } } }).map((l) => [l.key, l]))
    expect(other.entry).toMatchObject({ source: 'idea', text: 'The idea’s buy price.' })
    expect(other.stop.text).toBe('$1.13 below the buy price. If it gets there the idea is wrong, and selling keeps the loss to $99.44.')
    expect(other.goal).toMatchObject({ source: 'rule', text: 'Twice what you risk.' })
  })

  it('flags a goal that is a big ask for one day, and explains yesterday\u2019s high', () => {
    const big = whyLines({ ...BASE, now: at('14:40'), measured: { typicalRange: 2.5 } }).find((l) => l.key === 'goal')
    expect(big.text).toMatch(/about 90% of NVDA’s typical day .* A big ask for one day\.$/)
    const pd = whyLines({ ...BASE, setupId: 'pd_reclaim', now: at('14:40'), measured: { previousHigh: 141.87 } })[0]
    expect(pd.text).toBe('Friday’s highest price. Getting back above it means buyers are beating the sellers who stopped it there.')
  })
})

describe('heads-up and helpers', () => {
  it('only says what is true', () => {
    expect(headsUp({ ...BASE, now: at('14:00') })).toEqual([])
    expect(headsUp({ ...BASE, now: at('14:40'), openAt: at('14:30'), earlyClose: true, closeAt: '2026-12-24T18:00:00Z', marketOpen: true, live: { state: 'STALE' } })).toEqual([
      'Half day — the market closes at 12 PM CT.',
      'Starts in the first 15 minutes after the open, when prices swing the most.',
      'Prices are stale right now — alerts won’t fire until they’re live.',
    ])
    expect(headsUp({ ...BASE, now: at('14:40'), marketOpen: true, live: { state: 'DELAYED' } })).toEqual([
      '15-second delayed poll — alerts won’t fire until prices are live.',
    ])
    expect(headsUp({ ...BASE, now: at('14:40'), marketOpen: true, live: { state: 'NO_FEED' } })).toEqual([
      'No live price feed right now — alerts won’t fire until prices are live.',
    ])
    expect(headsUp({ ...BASE, stop: 141.6, now: at('14:00') })).toEqual(['The get-out price is very close (0.2%) — normal wiggles can reach it.'])
  })
  it('formats days and money', () => {
    expect(previousDayName('2026-12-21', '2026-12-18')).toBe('Friday’s')
    expect(previousDayName('2026-12-22', '2026-12-21', { capital: true })).toBe('Yesterday’s')
    expect([money(9944), money(10000), money(-9944, { signed: true }), money(1250000)]).toEqual(['$99.44', '$100', '−$99.44', '$12,500'])
  })
})

describe('the user’s own trade (B3)', () => {
  const T = { symbol: 'NVDA', setupId: 'orb', kind: 'trade', session: '2026-12-21', previousSession: '2026-12-18',
    entry: 141.87, stop: 140.74, goal: 144.13, windowStartAt: '2026-12-21T14:35:00Z', windowEndAt: '2026-12-21T15:30:00Z', now: '2026-12-21T14:50:00Z', riskCents: 10000 }
  const buy = { side: 'buy', price: 142.05, qty: 88, filledAt: '2026-12-21T14:41:00Z' }
  it('holds with live P&L, then says sell now at the get-out or close-out', () => {
    const held = explainBlock({ ...T, state: 'in_trade', fills: [buy], live: { state: 'LIVE', price: 142.5 } })
    expect(held).toMatchObject({ line1: 'In NVDA: 88 shares at $142.05', line2: 'Sell at $140.74 if it drops · goal $144.13 · now +$39.60', pill: { label: 'In trade' } })
    expect(explainBlock({ ...T, state: 'in_trade', fills: [buy], alerts: [{ kind: 'stop', price: 140.7 }] }).line2).toBe('Hit your get-out, $140.74 — sell now')
    expect(explainBlock({ ...T, state: 'in_trade', fills: [buy], alerts: [{ kind: 'close_out' }] }).pill.label).toBe('Sell now')
  })
  it('a closed trade shows real dollars and R, not "would have"', () => {
    const done = explainBlock({ ...T, state: 'done', fills: [buy, { side: 'sell', price: 140.7, qty: 88, filledAt: '2026-12-21T14:52:00Z' }] })
    expect(done).toMatchObject({ line1: 'NVDA: bought $142.05, sold $140.70', line2: 'lost $118.80 (−1.2R)', pill: { label: 'Lost', tone: 'down' } })
    const even = explainBlock({ ...T, state: 'done', fills: [buy, { side: 'sell', price: 142.05, qty: 88, filledAt: '2026-12-21T14:52:00Z' }] })
    expect(even).toMatchObject({ line1: 'NVDA: bought $142.05, sold $142.05', line2: 'broke even ($0) (+0.0R)', pill: { label: 'Even', tone: 'plain' } })
  })
  it('order ticket: limit a hair above, bracket, max risk at limit, only when the level is known', () => {
    expect(orderTicket({ ...T, state: 'watching' }).text).toBe('BUY 88 NVDA LIMIT $141.94\nSTOP $140.74 · TARGET $144.13 (bracket / OCO)\nMax risk $105.60 at limit $141.94 ($99.44 at $141.87)')
    expect(orderTicket({ ...T, kind: 'idea', entry: null, now: '2026-12-21T14:00:00Z' })).toBeNull()
    expect(orderTicket({ ...T, setupId: 'vwap_reclaim' })).toBeNull()
  })
  it('praises following the plan, not inactivity', () => {
    expect(dayVerdict({ events: [], sessionOver: true }).text).toBe('0 trades — nothing met its rules, so you kept all $250 of today’s loss budget. That’s following the plan.')
    expect(dayVerdict({ events: [{ symbol: 'NVDA', alerts: [{ kind: 'trigger' }], fills: [] }], sessionOver: true }).text).toMatch(/^No trades\. NVDA hit its trigger price/)
    const lost = { symbol: 'NVDA', checkIn: 'followed', fills: [buy, { side: 'sell', price: 140.7, qty: 88 }] }
    expect(dayVerdict({ events: [lost], sessionOver: true }).text).toBe('1 trade · −$118.80. Every trade followed the plan — losses inside the rules are part of the job.')
    expect(dayVerdict({ events: [{ ...lost, checkIn: 'late' }] }).text).toBe('1 trade · −$118.80. 1 didn’t follow the plan — worth a look before tomorrow.')
  })
})

import { describe, it, expect } from 'vitest'
import { generateTray, fillTray, chaseCheck, pastDayRows, pastDayMatches, BANNED_JARGON, TIERS } from '../../src/v2/ideaLab.js'
import { loadTray, promoteCard } from '../../src/v2/ideaLabService.js'
import { editBlock } from '../../src/v2/events.js'
import { updateWatchlist } from '../../src/v2/settings.js'
import { simulationSession } from '../../src/execution/simulation/calendar.js'
import { previousSession } from '../../src/v2/chart.js'
import { memoryPrisma } from './support/memoryPrisma.js'

const S = '2026-12-21' // Monday; prior session Fri Dec 18
const OPEN = Date.parse(simulationSession(S).openAt) // 9:30 ET
const at = (minAfterOpen) => new Date(OPEN + minAfterOpen * 60_000)
const U = 'u1'

// Synthetic history: ~300 calm sessions (range $2), then a quiet Friday (101 / 100 / close 100.5).
function sessionsBefore(session, n) { const out = []; let s = session; for (let i = 0; i < n; i++) { s = previousSession(s); out.unshift(s) } return out }
const DAYS = sessionsBefore(S, 300)
// Alternating sessions: even ones open like today (small gap down, first-15-minute range $0.65, prior close mid-range),
// odd ones don't (bigger gap, $1.50 first 15 minutes). Friday is quiet: 101 / 100, close 100.50.
function daily(symbol) {
  const off = symbol === 'NVDA' ? 39 : 0
  let c = 220
  return DAYS.map((d, i) => {
    if (i === DAYS.length - 1) return { t: `${d}T05:00:00Z`, o: 100.2 + off, h: 101 + off, l: 100 + off, c: 100.5 + off }
    const o = i % 2 === 0 ? c - 0.1 : c - 0.7
    c = o
    return { t: `${d}T05:00:00Z`, o: o + off, h: o + 1 + off, l: o - 1 + off, c: o + off }
  })
}
function quarter() { return DAYS.flatMap((d, i) => { const o = Date.parse(simulationSession(d).openAt); const r = i % 2 === 0 ? 0.65 : 1.5; return [{ t: new Date(o).toISOString(), o: 100, h: 100 + r / 2, l: 100 - r / 2, c: 100 }, { t: new Date(o + 900_000).toISOString(), o: 100, h: 100.5, l: 99.5, c: 100 }] }) }
const fetchBars = async ({ symbol, timeframe }) => (timeframe === '1Day' ? daily(symbol) : timeframe === '15Min' ? quarter() : [])

// Today, SPY: opens 100.4, dips to 99.80 (under Friday's low of 100), closes back above, last 100.30.
function todayBars(symbol, upTo = 60) {
  const out = []
  for (let m = 0; m < upTo; m++) {
    const p = symbol === 'NVDA' ? 139.5 : m < 8 ? 100.4 - m * 0.07 : 100.05 + Math.min(m - 8, 5) * 0.05
    out.push({ symbol, feed: 'iex', session: S, ts: new Date(OPEN + m * 60_000), open: p, high: p + 0.05, low: m === 8 ? 99.8 : p - 0.05, close: p, volume: 1000n })
  }
  return out
}
function db({ live = true, now = at(60) } = {}) {
  const d = memoryPrisma({ bars: [...todayBars('SPY'), ...todayBars('QQQ'), ...todayBars('NVDA')] })
  for (const [symbol, p] of [['SPY', 100.3], ['QQQ', 100.3], ['NVDA', 139.6]]) {
    d.marketFeedState.rows.push({ symbol, lastPrice: p, lastObservedAt: live ? new Date(now.getTime() - 1000) : new Date(now.getTime() - 3600_000), streamConnected: live, disconnectedAt: live ? null : new Date(now.getTime() - 60_000) })
  }
  return d
}

describe('L6 Idea Lab generation (pure)', () => {
  const pred = (i) => ({ id: `p${i}`, symbol: ['SPY', 'QQQ', 'NVDA', 'AMD', 'AAPL', 'MSFT', 'TSLA', 'META'][i], setupId: 'pd_reclaim', windowStartAt: at(30), windowEndAt: at(240), rules: { entry: 100, stop: 99, goal: 102 }, evidence: null })
  const base = (over = {}) => ({ session: S, now: at(60), today: true, openAt: simulationSession(S).openAt, closeAt: simulationSession(S).closeAt, previousSession: '2026-12-18',
    closeOutMin: 5, riskCents: 10_000, predictions: [], symbols: [], promoted: new Set(), promotedPredictions: new Set(), cooldownUntil: null, ...over })

  it('caps the tray at 12 in priority order, keeping at least 2 slots for each tier that has cards', () => {
    const symbols = ['SPY', 'QQQ', 'NVDA', 'AMD', 'AAPL', 'MSFT', 'TSLA', 'META', 'AMZN', 'IWM'].map((symbol) => ({ symbol, prevHigh: 101, prevLow: 100, prevClose: 100.5, typical: 2, bars: [], live: null }))
    const { cards, countsByTier } = generateTray(base({ now: at(-60), predictions: Array.from({ length: 8 }, (_, i) => pred(i)), symbols, cooldownUntil: new Date(at(-60).getTime() + 600_000).toISOString() }))
    expect(cards.length).toBe(12)
    expect(countsByTier).toMatchObject({ sit_out: 1, tested: 6, price_level: 5 })
    const crowded = generateTray(base({ now: at(-60), predictions: Array.from({ length: 8 }, (_, i) => pred(i)), symbols }))
    expect(crowded.countsByTier).toMatchObject({ tested: 6, price_level: 6 })
    const many = (tier, n) => Array.from({ length: n }, (_, i) => ({ id: `${tier}${i}`, tier }))
    const filled = fillTray([...many('long_shot', 3), ...many('price_level', 9), ...many('tested', 9), ...many('past_days', 3)])
    expect(filled.map((c) => c.tier)).toEqual([...Array(6).fill('tested'), ...Array(2).fill('price_level'), ...Array(2).fill('past_days'), ...Array(2).fill('long_shot')])
    const order = cards.map((c) => TIERS.indexOf(c.tier))
    expect([...order].sort((a, b) => a - b)).toEqual(order)
  })

  it('uses no jargon on any card face', () => {
    const symbols = [{ symbol: 'SPY', prevHigh: 101, prevLow: 100, prevClose: 100.5, typical: 2, live: { state: 'LIVE', price: 100.3 },
      bars: todayBars('SPY').map((b) => ({ t: b.ts.toISOString(), o: b.open, h: b.high, l: b.low, c: b.close })) }]
    const { cards } = generateTray(base({ symbols, predictions: [pred(0)] }))
    expect(cards.length).toBeGreaterThan(1)
    for (const c of cards) for (const t of [c.headline, c.evidence.summary, ...c.whyLines.map((w) => w.text)]) expect(t).not.toMatch(BANNED_JARGON)
  })

  it('never shows a first 5-minute level before 9:35 ET', () => {
    const bars = Array.from({ length: 4 }, (_, m) => ({ t: new Date(OPEN + m * 60_000).toISOString(), o: 100, h: 100.2, l: 99.9, c: 100 }))
    const s = [{ symbol: 'SPY', prevHigh: 110, prevLow: 90, prevClose: 100, typical: 2, bars, live: null }]
    expect(generateTray(base({ now: at(4), symbols: s })).cards.some((c) => c.ruleId === 'level_orh_push')).toBe(false)
    const more = Array.from({ length: 6 }, (_, m) => ({ t: new Date(OPEN + m * 60_000).toISOString(), o: 100, h: 100.2, l: 99.9, c: 100 }))
    expect(generateTray(base({ now: at(6), symbols: [{ ...s[0], bars: more }] })).cards.some((c) => c.ruleId === 'level_orh_push')).toBe(true)
  })

  it('ignores minute bars that had not finished at `now` (no lookahead)', () => {
    const bars = [{ t: new Date(OPEN).toISOString(), o: 100, h: 100.1, l: 99.95, c: 100 }, { t: new Date(OPEN + 10 * 60_000).toISOString(), o: 100, h: 130, l: 99, c: 120 }]
    const s = [{ symbol: 'SPY', prevHigh: 100.5, prevLow: 99.5, prevClose: 100, typical: 2, bars, live: null }]
    const c = generateTray(base({ now: at(6), symbols: s })).cards.find((x) => x.ruleId === 'level_orh_push')
    expect(c.levels.entryPrice).toBe(100.1)
  })

  it('Past Days needs at least 12 matching sessions and carries the caveat', () => {
    const mk = (n, gap) => Array.from({ length: n }, (_, i) => ({ d: `2026-${String(1 + Math.floor(i / 28)).padStart(2, '0')}-${String(1 + (i % 28)).padStart(2, '0')}`, gapZ: gap(i), orZ: 0.2, pos: 0.5, regime: 'risk_on', outcome: i % 2 ? 0.01 : -0.004 }))
    const far = mk(200, (i) => (i < 11 ? 0 : 3 + (i % 5)))
    expect(pastDayMatches(far, { gapZ: 0, orZ: 0.2, pos: 0.5, regime: 'risk_on' }).matches.length).toBe(11)
    const rows = pastDayRows({ daily: daily('SPY').map((b) => ({ d: b.t.slice(0, 10), o: b.o, h: b.h, l: b.l, c: b.c })), first15: Object.fromEntries(DAYS.map((d) => [d, { h: 100.4, l: 99.8 }])), spyRegime: Object.fromEntries(DAYS.map((d) => [d, 'risk_on'])) })
    expect(rows.length).toBeGreaterThan(250)
  })
})

describe('L6 promotion contract', () => {
  it('serves the tray with priority order and the Sit Out source link', async () => {
    const d = db()
    await updateWatchlist(d, { userId: U, symbols: ['SPY', 'QQQ', 'NVDA'] })
    const tray = await loadTray(d, { userId: U, session: S, now: at(60), fetchBars })
    expect(tray.feedState).toBe('LIVE')
    expect(tray.cards.length).toBeLessThanOrEqual(12)
    const kinds = tray.cards.map((c) => c.ruleId)
    expect(kinds).toEqual(expect.arrayContaining(['level_range_compression', 'level_failed_breakdown_long', 'spec_round_number']))
    const pd = tray.cards.find((c) => c.tier === 'past_days')
    expect(pd.evidence).toMatchObject({ status: 'analog_lookup', caveat: 'Past days are examples, not a forecast.' })
    expect(pd.evidence.matchCount).toBeGreaterThanOrEqual(12)
  })

  it('a Long Shot is capped at $25 and practice-only, whatever the request says, and stays capped on edit', async () => {
    const d = db()
    await updateWatchlist(d, { userId: U, symbols: ['NVDA'] })
    const tray = await loadTray(d, { userId: U, session: S, now: at(60), fetchBars })
    const ls = tray.cards.find((c) => c.tier === 'long_shot')
    const r = await promoteCard(d, { userId: U, cardId: ls.id, body: { riskCapCents: 10_000, practiceOnly: false, tier: 'price_level' }, now: at(60), fetchBars })
    expect(r.current.sizingInputs).toMatchObject({ riskCents: 2500, practiceOnly: true, tier: 'long_shot' })
    expect(r.event).toMatchObject({ originTier: 'long_shot', originRuleId: 'spec_round_number', state: 'planned' })
    const e = await editBlock(d, { userId: U, eventId: r.event.id, changes: { stopPrice: 138.5 } })
    expect(e.current.sizingInputs).toMatchObject({ riskCents: 2500, practiceOnly: true })
    await expect(promoteCard(d, { userId: U, cardId: ls.id, now: at(60), fetchBars })).rejects.toMatchObject({ code: 'ALREADY_PROMOTED' })
    expect((await loadTray(d, { userId: U, session: S, now: at(60), fetchBars })).cards.some((c) => c.id === ls.id)).toBe(false)
  })

  it('warns about the paired opposite level, and runs the chase check only on LIVE prices', async () => {
    const d = db()
    await updateWatchlist(d, { userId: U, symbols: ['SPY'] })
    const tray = await loadTray(d, { userId: U, session: S, now: at(60), fetchBars })
    const push = tray.cards.find((c) => c.ruleId === 'level_range_compression')
    const back = tray.cards.find((c) => c.ruleId === 'level_failed_breakdown_long')
    expect(push.pairedCardId).toBe(back.id)
    const a = await promoteCard(d, { userId: U, cardId: back.id, now: at(60), fetchBars })
    expect(a.pairedWarning).toBeNull()
    expect(a.chaseCheck).toMatchObject({ chased: true })
    expect(a.chaseCheck.message).toMatch(/^Already \$0\.\d\d above your planned buy price — reward drops from \$200 to \$\d+ per \$100 risked\.$/)
    const b = await promoteCard(d, { userId: U, cardId: push.id, now: at(60), fetchBars })
    expect(b.pairedWarning.message).toBe('You already have the opposite level on SPY planned — double-check before watching both.')
    const stale = db({ live: false })
    await updateWatchlist(stale, { userId: U, symbols: ['SPY'] })
    const t2 = await loadTray(stale, { userId: U, session: S, now: at(60), fetchBars })
    const c2 = await promoteCard(stale, { userId: U, cardId: t2.cards.find((c) => c.tier === 'price_level').id, now: at(60), fetchBars })
    expect(c2.chaseCheck).toBeNull()
  })

  it('a Sit Out card becomes a $0 rule block and only pauses overlapping watching blocks when asked', async () => {
    const fomc = '2027-01-27'
    const now = new Date(Date.parse(simulationSession(fomc).openAt) + 60 * 60_000)
    const d = memoryPrisma()
    const tray = await loadTray(d, { userId: U, session: fomc, now, fetchBars: null })
    const so = tray.cards.find((c) => c.tier === 'sit_out')
    expect(so).toMatchObject({ kind: 'rule', headline: 'Sit out · Fed rate decision at 1:00 PM CT' })
    expect(so.evidence.sourceUrl).toBe('https://www.federalreserve.gov/monetarypolicy/fomccalendars.htm')
    const w = await d.calendarEvent.create({ data: { userId: U, session: fomc, symbol: 'SPY', kind: 'trade', state: 'watching', versions: { create: [{ version: 1, author: 'user', windowStartAt: new Date(so.suggestedWindow.startAt), windowEndAt: new Date(so.suggestedWindow.endAt), entryPrice: 1, stopPrice: 0.5, goalPrice: 2, sizedQty: 1 }] } } })
    const r = await promoteCard(d, { userId: U, cardId: so.id, now, fetchBars: null })
    expect(r.event).toMatchObject({ kind: 'rule', state: 'active_rule', originTier: 'sit_out' })
    expect(r.current.sizingInputs.riskCents).toBe(0)
    expect(r.overlappingEvents).toEqual([{ id: w.id, symbol: 'SPY', paused: false }])
    expect((await d.calendarEvent.findUnique({ where: { id: w.id } })).state).toBe('watching')
  })

  it('refuses expired or vanished cards', async () => {
    const d = db()
    await updateWatchlist(d, { userId: U, symbols: ['SPY'] })
    await expect(promoteCard(d, { userId: U, cardId: `il:${S}:SPY:price_level:level_pdh_push`, now: at(60), fetchBars })).rejects.toMatchObject({ code: 'CARD_GONE' })
  })

  it('chase check arithmetic', () => {
    expect(chaseCheck({ feedState: 'LIVE', livePrice: 136.85, entryPrice: 136.4, stopPrice: 135.2, goalPrice: 138.8, riskCents: 10_000 }))
      .toMatchObject({ chased: true, deltaDollars: 0.45, plannedRR: 2, liveRR: 1.18, message: 'Already $0.45 above your planned buy price — reward drops from $200 to $118 per $100 risked.' })
    expect(chaseCheck({ feedState: 'LIVE', livePrice: 135, entryPrice: 136.4, stopPrice: 135.2, goalPrice: 138.8, riskCents: 10_000 })).toMatchObject({ alreadyBroken: true })
    expect(chaseCheck({ feedState: 'STALE', livePrice: 140, entryPrice: 136.4, stopPrice: 135.2, goalPrice: 138.8, riskCents: 10_000 })).toBeNull()
  })

  it('promoteCard applies optional level, window, title, thesis, and future-session overrides', async () => {
    const d = db()
    await updateWatchlist(d, { userId: U, symbols: ['SPY'] })
    const tray = await loadTray(d, { userId: U, session: S, now: at(60), fetchBars })
    const card = tray.cards.find((c) => c.tier === 'price_level')
    const r = await promoteCard(d, {
      userId: U,
      cardId: card.id,
      body: {
        session: '2026-12-22',
        entryPrice: 602,
        stopPrice: 600,
        goalPrice: 606,
        windowStartAt: '2026-12-22T15:30:00Z',
        windowEndAt: '2026-12-22T17:00:00Z',
        title: 'Tomorrow SPY break',
        thesis: 'Hold above Friday high',
      },
      now: at(60),
      fetchBars,
    })
    expect(r.event).toMatchObject({ session: '2026-12-22', title: 'Tomorrow SPY break', thesis: 'Hold above Friday high', state: 'planned' })
    expect(r.current).toMatchObject({ entryPrice: 602, stopPrice: 600, goalPrice: 606, sizedQty: 50 })
    expect(new Date(r.current.windowStartAt).toISOString()).toBe('2026-12-22T15:30:00.000Z')
    expect(new Date(r.current.windowEndAt).toISOString()).toBe('2026-12-22T17:00:00.000Z')
  })
})

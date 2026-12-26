import { describe, it, expect, beforeEach } from 'vitest'
import { caseAgainst, originOf, ruleText, deskBriefFromDay, CAUTION_RULES } from '../../src/v2/brief.js'
import { universeEarnings, resetEarningsCache, newsFor } from '../../src/v2/marketContext.js'
import { loadJournal } from '../../src/v2/dayView.js'
import { memoryPrisma } from './support/memoryPrisma.js'

const EV = { backtest: { n: 83, avg_r: -0.0827 }, forward: { n: 0 }, verdict: 'no_proven_edge' }
const PD = {
  id: 'dp1:2026-12-21:NVDA:pd_reclaim:v1', symbol: 'NVDA', setupId: 'pd_reclaim', session: '2026-12-21',
  windowStartAt: '2026-12-21T15:00:00Z', windowEndAt: '2026-12-21T19:30:00Z', publishedAt: '2026-12-21T10:35:07Z',
  rules: { entry: 141.72, stop: 139.9, goal: 145.36 },
  staticLevels: { prevHigh: 141.715, prevLow: 134.57, prevClose: 141.3, typicalRange: 7.28, typicalSessions: 20 }, evidence: EV,
}
const RISK = { riskPerTradeCents: 10_000, lossBudgetLeftCents: 25_000, tradesLeft: 3, locked: false }
const day = (over = {}) => ({
  session: '2026-12-21', previousSession: '2026-12-18', today: '2026-12-21', now: '2026-12-21T14:00:00Z',
  plan: { predictions: [PD] }, events: [], risk: RISK, earnings: { items: [] }, journal: [], opens: {}, ...over,
})
const keys = (d, p = PD) => caseAgainst(d, { prediction: p }).map((c) => c.key)

describe('Case against (measured, deterministic)', () => {
  it('a plain day shows only the record, last', () => {
    const c = caseAgainst(day(), { prediction: PD })
    expect(c).toEqual([{ key: 'no_edge', level: 'note', source: 'record', text: 'Practice · no proven edge · past year: −0.08R a trade over 83 tries · live: 0 so far' }])
  })

  it('says when earnings could not be checked instead of implying none', () => {
    expect(keys(day({ earnings: null }))).toContain('earnings_unknown')
  })

  it('flags earnings today, soon and just past by calendar days', () => {
    const at = (date) => keys(day({ earnings: { items: [{ symbol: 'NVDA', date }] } }))
    expect(at('2026-12-21')[0]).toBe('earnings_today')
    expect(at('2026-12-23')).toContain('earnings_soon')
    expect(at('2026-12-18')).toContain('earnings_recent')
    expect(at('2027-02-24')).toEqual(['no_edge'])
    const soon = caseAgainst(day({ earnings: { items: [{ symbol: 'NVDA', date: '2026-12-23' }] } }), { prediction: PD })[0]
    expect(soon.text).toBe('NVDA reports earnings Wed, Dec 23, 2 days away — moves before a report are often nervous.')
  })

  it('measures stretch, extension, tight stop and gap against the typical day', () => {
    const stretched = { ...PD, rules: { entry: 145.0, stop: 144.2, goal: 149.8 } }
    const c = caseAgainst(day({ opens: { NVDA: 145.5 } }), { prediction: stretched })
    const by = Object.fromEntries(c.map((x) => [x.key, x.text]))
    expect(by.goal_stretch).toBe('The goal needs a $4.80 rise after buying — 66% of NVDA’s typical day ($7.28 high-to-low over 20 sessions).')
    expect(by.extended_entry).toBe('The buy price is $3.70 above Friday’s close — 51% of a typical day already used.')
    expect(by.tight_stop).toBe('The stop is only $0.80 below the buy — 11% of a typical day, so ordinary wiggles can reach it.')
    expect(by.gap).toMatch(/^NVDA opened \$4\.20 above Friday’s close \(58% of a typical day\)/)
    expect(CAUTION_RULES.goalStretch).toBe(0.6)
  })

  it('never reads hard limits; notes only when a trade goes past the suggested count', () => {
    expect(keys(day({ risk: { ...RISK, tradesLeft: 0, locked: true, lossBudgetLeftCents: 0 } }))).not.toEqual(expect.arrayContaining(['no_trades_left', 'budget_thin', 'last_trade']))
    const c = Object.fromEntries(caseAgainst(day({ risk: { ...RISK, tradesTaken: 3, maxTradesPerDay: 3 } }), { prediction: PD }).map((x) => [x.key, x.text]))
    expect(c.past_suggested_count).toBe('You have taken 3 trades today; your risk style suggests 3.')
    const done = { id: 'e1', predictionId: PD.id, symbol: 'NVDA', state: 'done', kind: 'trade', current: { entryPrice: 141.72, stopPrice: 139.9, goalPrice: 145.36, windowStartAt: PD.windowStartAt, windowEndAt: PD.windowEndAt } }
    expect(caseAgainst(day({ risk: { ...RISK, tradesTaken: 3, maxTradesPerDay: 3 }, events: [done] }), { event: done }).map((c) => c.key)).not.toContain('past_suggested_count')
  })

  it('reads your own record on this setup and your stop habit', () => {
    const t = (pnlCents, checkIn = 'followed', setupId = 'pd_reclaim') => ({ setupId, pnlCents, checkIn })
    const journal = [t(-9_800), t(-10_100, 'moved_stop'), t(19_000), t(-9_900, 'moved_stop')]
    const c = Object.fromEntries(caseAgainst(day({ journal }), { prediction: PD }).map((x) => [x.key, x.text]))
    expect(c.journal_losses).toBe('You lost on 3 of your last 4 Back Above Previous Day’s High trades (−$108 in total).')
    expect(c.moved_stops).toBe('You moved your stop on 2 of your last 4 trades — decide now where you’ll get out.')
    expect(keys(day({ journal: journal.slice(0, 2) }))).not.toContain('journal_losses')
  })
})

describe('origin and rule', () => {
  it('names where the idea comes from and the exact rule', () => {
    const o = originOf(day(), { prediction: PD })
    expect(o.kind).toBe('alpha_engine')
    expect(o.text).toBe('Alpha Engine’s practice menu — the same Back Above Previous Day’s High rule on SPY, QQQ and NVDA every day, fixed in advance, published Mon 4:35 AM CT. Not picked because it worked recently.')
    expect(ruleText(PD)[0]).toBe('Buy if the price trades 1¢ above the previous day’s high ($141.72 + 1¢) between 9 AM and 1:30 PM CT.')
    expect(originOf(day(), { event: { id: 'e', predictionId: null, current: {} } }).kind).toBe('user')
  })

  it('the desk brief carries every idea worded once', () => {
    const b = deskBriefFromDay(day())
    expect(b.ideas).toHaveLength(1)
    expect(b.ideas[0]).toMatchObject({ symbol: 'NVDA', levels: { entry: 141.72, stop: 139.9, goal: 145.36 }, origin: { kind: 'alpha_engine' } })
    expect(b.ideas[0].copy.line1).toBe('NVDA · Watch for buyers to push back above Friday’s high, $141.72')
  })
})

describe('market context', () => {
  beforeEach(() => resetEarningsCache())

  it('earnings: refuses unknown contracts as unavailable, caches an hour', async () => {
    let calls = 0
    const ok = async () => { calls += 1; return { contract: 'alpha-engine-earnings/v1', fetched_at: 'x', source: 'fmp', items: [{ symbol: 'NVDA', date: '2027-02-24', eps_estimated: 2 }] } }
    const now = new Date('2026-12-21T14:00:00Z')
    expect(await universeEarnings({ now, fetchEarnings: async () => ({ contract: 'v9' }), log: {} })).toBeNull()
    expect((await universeEarnings({ now, fetchEarnings: ok })).items).toEqual([{ symbol: 'NVDA', date: '2027-02-24' }])
    await universeEarnings({ now: new Date(now.getTime() + 30 * 60_000), fetchEarnings: ok })
    expect(calls).toBe(1)
  })

  it('news: universe only, shapes headlines, reports failure as an error', async () => {
    const creds = { apiKey: 'k', apiSecret: 's' }
    await expect(newsFor('GME', { credentials: creds })).rejects.toMatchObject({ code: 'UNKNOWN_SYMBOL' })
    let seen = null
    const fetchImpl = async (url, opts) => { seen = { url, opts }; return { ok: true, json: async () => ({ news: [{ id: 1, headline: 'H', summary: 'S', source: 'src', url: 'https://x', created_at: '2026-12-21T02:01:25Z', symbols: ['QQQ'] }] }) } }
    const r = await newsFor('QQQ', { now: new Date('2026-12-21T14:00:00Z'), credentials: creds, fetchImpl })
    expect(seen.url).toContain('symbols=QQQ') && expect(seen.opts.headers['APCA-API-KEY-ID']).toBe('k')
    expect(r.items[0]).toMatchObject({ headline: 'H', source: 'src', publishedAt: '2026-12-21T02:01:25Z' })
    await expect(newsFor('IWM', { credentials: creds, fetchImpl: async () => ({ ok: false, status: 429 }) })).rejects.toMatchObject({ code: 'UPSTREAM' })
  })

  it('news for ALL: one call for the whole desk, tags kept to desk tickers', async () => {
    let seen = null
    const fetchImpl = async (url) => { seen = new URL(url); return { ok: true, json: async () => ({ news: [{ id: 2, headline: 'Chips rally', created_at: '2026-12-21T13:00:00Z', symbols: ['NVDA', 'AMD', 'INTC', 'TSM'] }] }) } }
    const r = await newsFor('ALL', { now: new Date('2026-12-21T14:01:00Z'), credentials: { apiKey: 'k', apiSecret: 's' }, fetchImpl, hours: 24 })
    expect(seen.searchParams.get('symbols').split(',')).toEqual(expect.arrayContaining(['SPY', 'NVDA', 'AMZN']))
    expect(seen.searchParams.get('limit')).toBe('50')
    expect(seen.searchParams.get('start')).toBe('2026-12-20T14:01:00.000Z')
    expect(r.items[0].symbols).toEqual(['NVDA', 'AMD'])
  })
})

describe('journal', () => {
  it('pairs your fills into closed trades with their setup and check-in', async () => {
    const db = memoryPrisma({ predictions: [{ ...PD }] })
    db.calendarEvent.rows.push({ id: 'e1', userId: 'u1', session: '2026-12-18', symbol: 'NVDA', predictionId: PD.id, checkIn: 'moved_stop' })
    db.tradeFill.rows.push(
      { id: 'f1', userId: 'u1', eventId: 'e1', side: 'buy', price: 141.8, qty: 50, supersededById: null, filledAt: new Date('2026-12-18T16:00:00Z') },
      { id: 'f2', userId: 'u1', eventId: 'e1', side: 'sell', price: 139.8, qty: 50, supersededById: null, filledAt: new Date('2026-12-18T16:40:00Z') })
    const j = await loadJournal(db, { userId: 'u1', now: new Date('2026-12-21T14:00:00Z') })
    expect(j).toEqual([{ session: '2026-12-18', symbol: 'NVDA', setupId: 'pd_reclaim', pnlCents: -10_000, checkIn: 'moved_stop', soldAt: new Date('2026-12-18T16:40:00Z') }])
  })
})

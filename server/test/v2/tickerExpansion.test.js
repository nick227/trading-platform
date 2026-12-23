import { describe, it, expect, vi } from 'vitest'
import { memoryPrisma } from './support/memoryPrisma.js'
import { validateSymbol, requestBackfill, backfillDone, capabilitiesFor, tokenBucket, withRetry, adHocSymbol, knownSymbol } from '../../src/v2/symbols.js'
import { updateWatchlist, loadSettings } from '../../src/v2/settings.js'
import { generateTray, pastDayMatches } from '../../src/v2/ideaLab.js'
import { classifyFeed, UNIVERSE } from '../../src/v2/feedState.js'
import { allocate } from '../../../worker/src/v2/streamAllocator.js'
import { createSnapshotPoller } from '../../../worker/src/v2/snapshotPoller.js'
import { createIexStream } from '../../../worker/src/v2/iexStream.js'

const NOW = new Date('2026-12-21T15:00:00Z')
const ASSETS = {
  COIN: { symbol: 'COIN', class: 'us_equity', exchange: 'NASDAQ', status: 'active', tradable: true },
  PLTR: { symbol: 'PLTR', class: 'us_equity', exchange: 'NASDAQ', status: 'active', tradable: true },
  HOOD: { symbol: 'HOOD', class: 'us_equity', exchange: 'NASDAQ', status: 'active', tradable: true },
  SOFI: { symbol: 'SOFI', class: 'us_equity', exchange: 'NASDAQ', status: 'active', tradable: true },
  RIVN: { symbol: 'RIVN', class: 'us_equity', exchange: 'NASDAQ', status: 'active', tradable: true },
  ARM: { symbol: 'ARM', class: 'us_equity', exchange: 'NASDAQ', status: 'active', tradable: true },
  GLD: { symbol: 'GLD', class: 'us_equity', exchange: 'ARCA', status: 'active', tradable: true },
  TSNP: { symbol: 'TSNP', class: 'us_equity', exchange: 'OTC', status: 'active', tradable: true },
  BTCUSD: { symbol: 'BTCUSD', class: 'crypto', exchange: 'CRYPTO', status: 'active', tradable: true },
  DEAD: { symbol: 'DEAD', class: 'us_equity', exchange: 'NYSE', status: 'inactive', tradable: false },
}
function deps({ sessions = 260 } = {}) {
  const calls = { asset: 0, bars: 0, snapshot: 0, history: 0 }
  const daily = Array.from({ length: 30 }, (_, i) => ({ t: `2026-11-${String(i + 1).padStart(2, '0')}T05:00:00Z`, o: 100, h: 102, l: 98, c: 101 }))
  return {
    calls,
    fetchAsset: async (s) => { calls.asset += 1; return ASSETS[s] ?? null },
    fetchBars: async ({ timeframe }) => { calls.bars += 1; return timeframe === '1Day' ? daily : [{ t: '2026-12-18T15:00:00Z', o: 1, h: 1, l: 1, c: 1, v: 10 }] },
    fetchSnapshot: async (syms) => { calls.snapshot += 1; return Object.fromEntries(syms.map((s) => [s, { latestTrade: { p: 250.5, t: '2026-12-21T14:59:58Z' } }])) },
    loadHistory: async () => { calls.history += 1; return { daily: [], first15: Object.fromEntries(Array.from({ length: sessions }, (_, i) => [`d${i}`, { h: 1, l: 0 }])) } },
    countSessions: (h) => Object.keys(h.first15).length,
  }
}

describe('L7 ticker expansion — symbols and backfill', () => {
  it('1. rejects OTC, crypto, inactive, unknown and malformed tickers (BAD_SYMBOL)', async () => {
    const db = memoryPrisma(); const d = deps()
    for (const s of ['TSNP', 'BTCUSD', 'DEAD', 'NOPE', 'not a stock', 'SPY240119C00500000']) {
      await expect(validateSymbol(db, s, d)).rejects.toMatchObject({ code: 'BAD_SYMBOL' })
    }
    expect(await validateSymbol(db, 'gld', d)).toMatchObject({ symbol: 'GLD', exchange: 'ARCA', tier: 'expanded' })
    expect(await validateSymbol(db, 'SPY', d)).toMatchObject({ tier: 'core' })
  })

  it('2. a new symbol runs Phase A at once (daily bars + a price), then the background phases', async () => {
    const db = memoryPrisma(); const d = deps()
    const row = await requestBackfill(db, { userId: 'u1', symbol: 'COIN', now: NOW, deps: d })
    expect(row).toMatchObject({ symbol: 'COIN', tier: 'expanded', status: 'warming', progressPct: 10 })
    expect(d.calls.snapshot).toBe(1)
    expect(await db.marketFeedState.findUnique({ where: { symbol: 'COIN' } })).toMatchObject({ lastPrice: 250.5, feed: 'poll' })
    await backfillDone('COIN')
    expect(await db.symbolBackfillStatus.findUnique({ where: { symbol: 'COIN' } })).toMatchObject({ status: 'ready', progressPct: 100, storedSessions: 260 })
    expect(db.intradayBar.rows.some((b) => b.symbol === 'COIN' && b.feed === 'sip')).toBe(true)
    expect(await knownSymbol(db, 'COIN')).toBe(true)
  })

  it('3. a second user adding a cached symbol starts no new backfill and costs nothing', async () => {
    const db = memoryPrisma(); const d = deps()
    await requestBackfill(db, { userId: 'u1', symbol: 'PLTR', now: NOW, deps: d }); await backfillDone('PLTR')
    const before = { ...d.calls }
    await updateWatchlist(db, { userId: 'u2', symbols: ['SPY', 'PLTR'], now: NOW, deps: d })
    expect(d.calls).toEqual(before)
    expect(await db.symbolBackfillRequest.count({ where: { userId: 'u2' } })).toBe(0)
  })

  it('6. one token bucket caps everyone’s backfill requests at 120 a minute', async () => {
    let t = 0; const waits = []
    const bucket = tokenBucket({ perMinute: 120, now: () => t, sleep: async (ms) => { waits.push(ms); t += ms } })
    for (let i = 0; i < 180; i += 1) await bucket.take()
    expect(t).toBeGreaterThanOrEqual(29_500) // the 60 past the first 120 needed ~30 s of refill
    expect(t).toBeLessThan(31_000)
    expect(bucket.stats().taken).toBe(180)
  })

  it('retries rate limits and server errors, not bad requests', async () => {
    const sleep = async () => {}
    let n = 0
    expect(await withRetry(async () => { n += 1; if (n < 3) throw new Error('alpaca bars 429'); return 'ok' }, { sleep })).toBe('ok')
    await expect(withRetry(async () => { throw new Error('alpaca bars 422') }, { sleep })).rejects.toThrow('422')
  })

  it('8. a 6th new uncached stock in one Eastern day is refused (BACKFILL_DAILY_LIMIT, 429)', async () => {
    const db = memoryPrisma(); const d = deps()
    await updateWatchlist(db, { userId: 'u1', symbols: ['SPY', 'COIN', 'PLTR', 'HOOD', 'SOFI', 'RIVN'], now: NOW, deps: d })
    await expect(updateWatchlist(db, { userId: 'u1', symbols: ['SPY', 'COIN', 'PLTR', 'HOOD', 'SOFI', 'RIVN', 'ARM'], now: NOW, deps: d }))
      .rejects.toMatchObject({ code: 'BACKFILL_DAILY_LIMIT', statusCode: 429 })
    // Cached ones never count, and the next Eastern day resets it.
    await updateWatchlist(db, { userId: 'u1', symbols: ['SPY', 'ARM'], now: new Date('2026-12-22T15:00:00Z'), deps: d })
  })

  it('caps the watchlist at 15 (10 live + 5 radar) and reports capabilities per symbol', async () => {
    const db = memoryPrisma(); const d = deps({ sessions: 140 })
    const list = [...UNIVERSE, 'COIN', 'GLD']
    const w = await updateWatchlist(db, { userId: 'u1', symbols: list, now: NOW, deps: d })
    await backfillDone('COIN'); await backfillDone('GLD')
    expect(w.map((x) => x.streamEligible)).toEqual([...Array(10).fill(true), false, false])
    const s = await loadSettings(db, { userId: 'u1', now: NOW })
    expect(s.watchlist[10].capabilities).toMatchObject({ symbol: 'COIN', tier: 'expanded', morningIdeas: false, priceLevels: true, pastDaysStatus: 'partial', pastDaysSessions: 140, earningsChecked: false, radar: true })
    expect(s.watchlist[0].capabilities).toMatchObject({ tier: 'core', morningIdeas: true, pastDaysStatus: 'full', earningsChecked: true, radar: false })
    expect(s.limits).toMatchObject({ maxWatchlistSymbols: 15, streamEligible: 10, newStocksPerDay: 5 })
  })

  it('an ad-hoc lookup gets daily context only, and saving it later upgrades it (and counts)', async () => {
    const db = memoryPrisma(); const d = deps()
    expect(await adHocSymbol(db, { symbol: 'HOOD', now: NOW, deps: d })).toMatchObject({ tier: 'ad_hoc' })
    expect(d.calls.history).toBe(0)
    const [caps] = await capabilitiesFor(db, ['HOOD'])
    expect(caps).toMatchObject({ tier: 'ad_hoc', pastDaysStatus: 'unavailable', priceLevels: true })
    await updateWatchlist(db, { userId: 'u1', symbols: ['SPY', 'HOOD'], now: NOW, deps: d }); await backfillDone('HOOD')
    expect(await db.symbolBackfillStatus.findUnique({ where: { symbol: 'HOOD' } })).toMatchObject({ tier: 'expanded', status: 'ready' })
    expect(await db.symbolBackfillRequest.count({ where: { userId: 'u1' } })).toBe(1)
  })

  it('a backfill that keeps failing is marked failed with its error, not retried forever', async () => {
    const db = memoryPrisma(); const d = { ...deps(), loadHistory: async () => { throw Object.assign(new Error('alpaca bars 403'), { status: 403 }) } }
    await requestBackfill(db, { userId: 'u1', symbol: 'SOFI', now: NOW, deps: d }); await backfillDone('SOFI')
    expect(await db.symbolBackfillStatus.findUnique({ where: { symbol: 'SOFI' } })).toMatchObject({ status: 'failed', lastError: 'alpaca bars 403' })
  })
})

describe('L7 Past Days with less than a year stored', () => {
  const row = (i, gapZ) => ({ d: `d${String(i).padStart(3, '0')}`, gapZ, orZ: 0.2, pos: 0.5, regime: 'risk_on', outcome: 0.01 })
  const today = { gapZ: 0, orZ: 0.2, pos: 0.5, regime: 'risk_on' }
  const hist = (n) => Array.from({ length: n }, (_, i) => row(i, i % 3 === 0 ? 0 : 4))

  it('4. at 45 stored sessions there is no Past Days card', () => {
    expect(pastDayMatches(hist(45), today).matches).toEqual([])
    expect(capabilitiesForSessions(45)).toBe('unavailable')
  })

  it('5. at 140 sessions a card needs ≥ 12 matches and says “partial year, not a forecast”', () => {
    const open = Date.parse('2026-12-21T14:30:00Z')
    const bars = Array.from({ length: 20 }, (_, m) => ({ t: new Date(open + m * 60_000).toISOString(), o: 100, h: 100.3, l: 99.9, c: 100 }))
    const daily = Array.from({ length: 30 }, () => ({ d: 'x', o: 100, h: 101, l: 99, c: 100 }))
    const ctx = (rows) => ({ session: '2026-12-21', now: new Date(open + 30 * 60_000), today: true, openAt: new Date(open).toISOString(), closeAt: new Date(open + 390 * 60_000).toISOString(),
      previousSession: '2026-12-18', closeOutMin: 5, riskCents: 10_000, predictions: [], promoted: new Set(), promotedPredictions: new Set(), spyRegimeToday: 'risk_on',
      symbols: [{ symbol: 'COIN', prevHigh: 200, prevLow: 50, prevClose: 100, typical: 2, bars, live: null, history: { daily, rows } }] })
    const near = (n, k) => Array.from({ length: n }, (_, i) => ({ ...row(i, i < k ? 0.15 : 6), orZ: 0.2, pos: 0.5 }))
    const pd = generateTray(ctx(near(140, 13))).cards.find((c) => c.tier === 'past_days')
    expect(pd.evidence.summary).toBe('13 similar past days out of 140 stored — partial year, not a forecast.')
    expect(pd.evidence).toMatchObject({ partial: true, storedSessions: 140, matchCount: 13 })
    expect(generateTray(ctx(near(140, 11))).cards.some((c) => c.tier === 'past_days')).toBe(false)
  })
})
import { pastDaysStatus } from '../../src/v2/symbols.js'
const capabilitiesForSessions = (n) => pastDaysStatus(n)

describe('L7 shared stream budget', () => {
  it('7. pins the core 10, never displaces an armed symbol, and polls the overflow', () => {
    const many = Array.from({ length: 25 }, (_, i) => `X${String.fromCharCode(65 + i)}`)
    const { stream, poll } = allocate({ armed: ['COIN', 'NVDA'], viewing: ['PLTR'], recent: many })
    expect(stream).toHaveLength(30)
    expect(stream.slice(0, 10)).toEqual([...UNIVERSE])
    expect(stream.slice(10, 12)).toEqual(['COIN', 'PLTR']) // NVDA is already core; armed first, then open in Live
    expect(poll).toEqual(many.slice(18))
    const crowd = allocate({ armed: Array.from({ length: 22 }, (_, i) => `A${String.fromCharCode(65 + i)}`), viewing: ['PLTR'] })
    expect(crowd.poll).toEqual(['AU', 'AV', 'PLTR']) // more than 20 armed: the overflow is armed ones in order, never one displacing another
  })

  it('polled prices are written as DELAYED, never LIVE, and reach alerts marked delayed', async () => {
    const db = memoryPrisma(); const seen = []
    const poller = createSnapshotPoller({ prisma: db, now: () => NOW, onObservation: (o) => seen.push(o), log: { warn() {} },
      fetchSnapshot: async () => ({ COIN: { latestTrade: { p: 251, t: '2026-12-21T14:59:59Z' }, minuteBar: { t: '2026-12-21T14:58:00Z', o: 250, h: 252, l: 249, c: 251, v: 900 } } }) })
    await poller.setSymbols(['COIN'])
    await poller._poll()
    const row = await db.marketFeedState.findUnique({ where: { symbol: 'COIN' } })
    expect(row).toMatchObject({ feed: 'poll', lastPrice: 251, streamConnected: true })
    expect(classifyFeed(row, NOW.getTime()).state).toBe('DELAYED') // 1 s old, still not LIVE
    expect(seen[0]).toMatchObject({ symbol: 'COIN', delayed: true })
    expect(db.intradayBar.rows).toHaveLength(1)
    await poller.setSymbols([])
    expect((await db.marketFeedState.findUnique({ where: { symbol: 'COIN' } })).streamConnected).toBe(false)
  })

  it('the stream re-subscribes without reconnecting when the allocation changes', async () => {
    class Sock { static last; constructor() { this.sent = []; Sock.last = this } send(m) { this.sent.push(JSON.parse(m)) } close() {} }
    const prisma = { marketFeedState: { upsert: vi.fn(async () => ({})), updateMany: vi.fn(async () => ({ count: 1 })) }, intradayBar: { upsert: vi.fn() } }
    const s = createIexStream({ prisma, credentials: { apiKey: 'k', apiSecret: 's' }, WebSocketImpl: Sock, log: { info() {}, warn() {}, error() {} }, setTimer: () => 0, clearTimer: () => {} })
    s.start(); Sock.last.onopen()
    await s._handle(JSON.stringify([{ T: 'success', msg: 'authenticated' }]))
    const r = await s.setSymbols([...UNIVERSE.filter((x) => x !== 'AMZN'), 'COIN'])
    expect(r).toEqual({ add: ['COIN'], drop: ['AMZN'] })
    expect(Sock.last.sent.slice(-2)).toEqual([
      { action: 'unsubscribe', trades: ['AMZN'], quotes: ['AMZN'], bars: ['AMZN'], updatedBars: ['AMZN'] },
      { action: 'subscribe', trades: ['COIN'], quotes: ['COIN'], bars: ['COIN'], updatedBars: ['COIN'] }])
    expect(prisma.marketFeedState.updateMany).toHaveBeenLastCalledWith(expect.objectContaining({ where: { symbol: { in: ['AMZN'] }, feed: 'iex' } }))
    expect(s.health().symbols).toContain('COIN')
  })
})

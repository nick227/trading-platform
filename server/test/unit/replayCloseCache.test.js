/**
 * Replay feed session-close cache (P7): fewer Alpha Engine reads, identical replay results.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

process.env.ENGINE_URL ??= 'http://127.0.0.1:1'
const { engineClient } = await import('../../src/clients/engine.js')
const { replayTick, replayCloseCacheConfig, resetReplayCloseCache } = await import('../../../worker/src/market/replayFeed.js')
const { priceCache } = await import('../../../worker/src/market/priceCache.js')

const prismaClient = { bot: { findMany: async () => [{ config: { tickers: ['SPY', 'aapl', 'VRTX'] } }] } }
// Alpha Engine as seen by the feed: closes per session; VRTX unsupported; AAPL's 12-08 bar not yet ingested.
let bars
function engine() {
  return vi.spyOn(engineClient, 'getSessionClose').mockImplementation(async (t, s) => {
    const row = bars[t]?.[s]
    if (row === 'fallback') return { ticker: t, session: '2026-12-04', close: 190 } // latest on/before
    if (!row) { const e = new Error('no daily bar'); e.statusCode = 404; throw e }
    return { ticker: t, session: s, close: row, volume: 1000 }
  })
}

async function run(ticks, { ttlMs, sessions }) {
  replayCloseCacheConfig.ttlMs = ttlMs
  resetReplayCloseCache()
  priceCache.clear()
  const seen = []
  for (let i = 0; i < ticks; i++) {
    vi.setSystemTime(new Date(Date.UTC(2026, 11, 8, 23, 0, 0) + i * 30_000))
    const session = sessions(i)
    const priced = await replayTick({ session, prismaClient, onTick: async (t) => { seen.push([i, session, t, priceCache.get(t)?.last]) } })
    seen.push([i, 'priced', priced.join(',')])
  }
  return seen
}

beforeEach(() => {
  priceCache.clear()
  vi.useFakeTimers({ toFake: ['Date'] })
  bars = { SPY: { '2026-12-05': 600, '2026-12-08': 610 }, AAPL: { '2026-12-05': 200, '2026-12-08': 'fallback' } }
})
afterEach(() => { vi.restoreAllMocks(); vi.useRealTimers(); replayCloseCacheConfig.ttlMs = 10 * 60_000; resetReplayCloseCache() })

describe('replay feed session-close cache', () => {
  it('gives identical replay results with and without the cache, with far fewer reads', async () => {
    const sessions = (i) => (i < 20 ? '2026-12-05' : '2026-12-08') // a session change mid-run
    let spy = engine()
    const uncached = await run(40, { ttlMs: 0, sessions })
    const uncachedReads = spy.mock.calls.length
    vi.restoreAllMocks(); spy = engine()
    const cached = await run(40, { ttlMs: 10 * 60_000, sessions })
    expect(cached).toEqual(uncached)
    expect(uncachedReads).toBe(120)
    // SPY: one read per session. AAPL 12-05: one; AAPL 12-08 (fallback, uncached): every tick. VRTX (404): every tick.
    expect(spy.mock.calls.length).toBe(2 + 1 + 20 + 40)
  })

  it('never reuses one session for another', async () => {
    const spy = engine()
    await run(1, { ttlMs: 60_000, sessions: () => '2026-12-05' })
    const out = await run(1, { ttlMs: 60_000, sessions: () => '2026-12-08' })
    expect(out).toContainEqual([0, '2026-12-08', 'SPY', 610])
    expect(spy.mock.calls.filter(([t]) => t === 'SPY').map(([, s]) => s)).toEqual(['2026-12-05', '2026-12-08'])
  })

  it('does not cache a missing bar: it is priced on the first tick after it lands', async () => {
    engine()
    replayCloseCacheConfig.ttlMs = 10 * 60_000; resetReplayCloseCache()
    vi.setSystemTime(new Date('2026-12-08T23:00:00Z'))
    const tick = () => replayTick({ session: '2026-12-08', prismaClient, onTick: async () => {} })
    expect(await tick()).toEqual(['SPY'])
    bars.AAPL['2026-12-08'] = 205
    vi.setSystemTime(new Date('2026-12-08T23:00:30Z'))
    expect(await tick()).toEqual(['SPY', 'AAPL'])
    expect(priceCache.get('AAPL').last).toBe(205)
  })

  it('picks up a corrected bar once the entry expires', async () => {
    engine()
    replayCloseCacheConfig.ttlMs = 10 * 60_000; resetReplayCloseCache()
    const tick = () => replayTick({ session: '2026-12-05', prismaClient, onTick: async () => {} })
    vi.setSystemTime(new Date('2026-12-08T23:00:00Z')); await tick()
    bars.SPY['2026-12-05'] = 601 // revision
    vi.setSystemTime(new Date('2026-12-08T23:09:59Z')); await tick()
    expect(priceCache.get('SPY').last).toBe(600)
    vi.setSystemTime(new Date('2026-12-08T23:10:00Z')); await tick()
    expect(priceCache.get('SPY').last).toBe(601)
  })

  it('leaves an injected reader uncached', async () => {
    const injected = vi.fn(async (t, s) => ({ session: s, close: 1 }))
    vi.setSystemTime(new Date('2026-12-08T23:00:00Z'))
    for (let i = 0; i < 3; i++) await replayTick({ session: '2026-12-05', prismaClient, sessionClose: injected, onTick: async () => {} })
    expect(injected).toHaveBeenCalledTimes(9)
  })
})

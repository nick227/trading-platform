import { describe, it, expect, beforeEach } from 'vitest'
import { liveBarsUniverse, resetLiveBarsUniverse } from '../../src/services/securities/liveBarsUniverse.js'
import { createBroadBarsEngine } from '../../src/services/ai/stockDiscoveryService.js'

const registry = { securities: [
  { symbol: 'AAPL', monitoring: { live_bars: true } },
  { symbol: 'SPY', monitoring: { live_bars: true } },
  { symbol: 'VRTX', monitoring: { live_bars: false } }
] }

function fakeEngine({ registryResponse = registry } = {}) {
  const calls = { daily: [], candles: [], securities: 0 }
  return {
    calls,
    async getSecurities() { calls.securities++; if (registryResponse instanceof Error) throw registryResponse; return registryResponse },
    async getDailyBars(symbol) {
      calls.daily.push(symbol)
      if (!['AAPL', 'SPY'].includes(symbol)) { const e = new Error('Alpha Engine 404: ticker not in live universe'); e.statusCode = 404; throw e }
      return { bars: [['2026-12-04', 1, 2, 0.5, 1.5, 100]] }
    },
    async getCandles(symbol) {
      calls.candles.push(symbol)
      return { candles: [{ t: '2026-12-04T00:00:00Z', o: 10, h: 11, l: 9, c: 10.5, v: 5 }] }
    }
  }
}

describe('live-bars universe (P5: no certain-404 requests for uncovered symbols)', () => {
  beforeEach(() => resetLiveBarsUniverse())

  it('reads live_bars membership from the registry, once per TTL, with concurrent callers sharing one request', async () => {
    const engine = fakeEngine()
    const [a, b] = await Promise.all([liveBarsUniverse({ engine }), liveBarsUniverse({ engine })])
    expect([...a]).toEqual(['AAPL', 'SPY'])
    expect(b).toBe(a)
    await liveBarsUniverse({ engine })
    expect(engine.calls.securities).toBe(1)
  })

  it('returns null (no skipping) when the registry fails or carries no coverage', async () => {
    expect(await liveBarsUniverse({ engine: fakeEngine({ registryResponse: new Error('down') }) })).toBeNull()
    expect(await liveBarsUniverse({ engine: fakeEngine({ registryResponse: { securities: [{ symbol: 'AAPL' }] } }) })).toBeNull()
  })

  it('returns the same bars as before while skipping the daily-bars request for uncovered symbols', async () => {
    const before = fakeEngine({ registryResponse: new Error('registry unavailable') })
    const after = fakeEngine()
    const old = createBroadBarsEngine(before)
    resetLiveBarsUniverse()
    const now = createBroadBarsEngine(after)
    for (const sym of ['AAPL', 'VRTX', 'SPY']) {
      resetLiveBarsUniverse()
      const expected = await old.getDailyBars(sym, '2026-07-01', '2026-12-07')
      const got = await now.getDailyBars(sym, '2026-07-01', '2026-12-07')
      expect(got).toEqual(expected)
    }
    expect(before.calls.daily).toEqual(['AAPL', 'VRTX', 'SPY'])
    expect(after.calls.daily).toEqual(['AAPL', 'SPY'])
    expect(after.calls.candles).toEqual(['VRTX'])
  })
})

import { describe, it, expect, vi, beforeEach } from 'vitest'
import { aeContextFor, resetAeContextCache } from '../../src/v2/marketContext.js'

function nvdaPayload(overrides = {}) {
  return {
    contract: 'alpha-engine-market-research/v1.2',
    symbol: 'NVDA',
    asOfSession: '2026-12-18',
    status: 'available',
    priceRange: {
      method: 'price_range/v2',
      featureSession: '2026-12-18',
      close: 135.2,
      horizons: {
        5: { lower80: 126.1, upper80: 144.3, lower50: 130.5, upper50: 139.9, width80Pct: 0.1346 },
      },
    },
    rangeReliability: {
      historicalSimulation: [
        { horizonSessions: 5, coverage80: 0.794, coverage50: 0.502, n: 1200 },
      ],
    },
    baseRates: {
      status: 'available',
      tableAsOf: '2026-12-01',
      minEpisodes: 30,
      summary: 'Historically, situations like today’s (84 independent episodes) were followed by a rise 54% of the time over 5 sessions; no reliable difference from a normal week.',
      views: [
        {
          view: 'move_only',
          dimensions: ['move1'],
          horizons: { 5: { n: 900, episodes: 210, pct_up: 0.51, median: 0.004, label: 'not_different' } },
        },
        {
          view: 'full',
          dimensions: ['move1', 'volst', 'dhigh', 'mkt'],
          horizons: { 5: { n: 320, episodes: 84, pct_up: 0.54, median: 0.008, label: 'not_different', std_spread_ratio: 1.12, std_spread_label: 'normal' } },
        },
      ],
    },
    regime: { regime: 'uptrend', close: 135.2 },
    marketState: {
      vixClose: 16.4,
      interpretations: { volatilityLevel: { state: 'calm' } },
    },
    ...overrides,
  }
}

describe('aeContextFor (Alpha Engine multi-session backdrop)', () => {
  beforeEach(() => resetAeContextCache())

  it('projects price_range, most specific base_rate_table cell, and regime for a core ticker and caches hits', async () => {
    const fetchContext = vi.fn(async () => nvdaPayload())
    const first = await aeContextFor('nvda', { session: '2026-12-18', fetchContext })
    expect(first).toMatchObject({
      symbol: 'NVDA',
      session: '2026-12-18',
      asOfSession: '2026-12-18',
      covered: true,
      status: 'available',
      reason: null,
      priceRange: {
        horizonSessions: 5,
        featureSession: '2026-12-18',
        close: 135.2,
        lower80: 126.1,
        upper80: 144.3,
        lower50: 130.5,
        upper50: 139.9,
        width80Pct: 13.5,
        coverage80Pct: 79,
      },
      baseRate: {
        horizonSessions: 5,
        view: 'full',
        episodes: 84,
        insufficient: false,
        pctUp: 54,
        medianPct: 0.8,
        label: 'not_different',
        spreadRatio: 1.12,
        spreadLabel: 'normal',
        tableAsOf: '2026-12-01',
      },
      regime: { label: 'uptrend', close: 135.2 },
      marketState: { vixClose: 16.4, volatilityState: 'calm' },
      regimeTag: {
        status: 'available',
        label: 'Uptrend · Calm VIX',
        detail: 'AE daily · 5d episodes n=84 · descriptive, not a forecast',
        tone: 'up',
        source: 'alpha_engine',
        horizon: 'multi_session',
        descriptiveOnly: true,
        asOfSession: '2026-12-18',
      },
    })

    const second = await aeContextFor('NVDA', { session: '2026-12-18', fetchContext })
    expect(second).toEqual(first)
    expect(fetchContext).toHaveBeenCalledTimes(1)
  })

  it('supports core ETFs without a forecast price_range when base rates and regime exist', async () => {
    const fetchContext = vi.fn(async () => ({
      contract: 'alpha-engine-market-research/v1.2',
      symbol: 'SPY',
      asOfSession: '2026-12-18',
      status: 'available',
      baseRates: {
        status: 'available',
        minEpisodes: 30,
        summary: 'Historically, similar moves rose 52% of the time over 5 sessions.',
        views: [{ view: 'full', dimensions: ['move1', 'mkt'], horizons: { 5: { n: 400, episodes: 110, pct_up: 0.52, median: 0.005, label: 'not_different' } } }],
      },
      regime: { regime: 'uptrend', close: 601.5 },
    }))
    const res = await aeContextFor('SPY', { session: '2026-12-18', fetchContext })
    expect(res).toMatchObject({
      symbol: 'SPY',
      covered: true,
      status: 'available',
      priceRange: null,
      baseRate: { view: 'full', episodes: 110, pctUp: 52, insufficient: false },
      regime: { label: 'uptrend', close: 601.5 },
    })
  })

  it('falls back to the previous session when the current session bar is not yet stored in AE', async () => {
    const fetchContext = vi.fn(async (_sym, sess) => {
      if (sess === '2026-12-21') {
        return {
          contract: 'alpha-engine-market-research/v1.2',
          symbol: 'NVDA',
          asOfSession: '2026-12-21',
          status: 'unavailable',
          priceRange: nvdaPayload().priceRange,
          rangeReliability: nvdaPayload().rangeReliability,
        }
      }
      return nvdaPayload({ asOfSession: '2026-12-18', priceRange: null, rangeReliability: null })
    })
    const res = await aeContextFor('NVDA', { session: '2026-12-21', fetchContext })
    expect(fetchContext).toHaveBeenCalledTimes(2)
    expect(fetchContext).toHaveBeenNthCalledWith(1, 'NVDA', '2026-12-21')
    expect(fetchContext).toHaveBeenNthCalledWith(2, 'NVDA', '2026-12-18')
    expect(res).toMatchObject({
      symbol: 'NVDA',
      session: '2026-12-21',
      asOfSession: '2026-12-18',
      covered: true,
      status: 'available',
      priceRange: { lower80: 126.1, upper80: 144.3 },
      baseRate: { view: 'full', episodes: 84, pctUp: 54 },
    })
  })

  it('returns not_covered (core_10_only) for expanded tickers without calling Alpha Engine', async () => {
    const fetchContext = vi.fn(async () => nvdaPayload())
    const res = await aeContextFor('COIN', { session: '2026-12-18', fetchContext })
    expect(res).toEqual({
      symbol: 'COIN',
      session: '2026-12-18',
      asOfSession: null,
      covered: false,
      status: 'not_covered',
      reason: 'core_10_only',
      priceRange: null,
      baseRate: null,
      regime: null,
      marketState: null,
      regimeTag: {
        status: 'not_checked',
        label: 'Not checked',
        detail: 'Core 10 only · AE daily bars',
        tone: 'neutral',
        source: 'alpha_engine',
        horizon: 'multi_session',
        descriptiveOnly: true,
        asOfSession: null,
      },
    })
    expect(fetchContext).not.toHaveBeenCalled()
  })

  it('degrades gracefully on upstream error without throwing or caching the failure', async () => {
    const log = { warn: vi.fn() }
    const fetchContext = vi.fn()
      .mockRejectedValueOnce(Object.assign(new Error('Alpha Engine 502'), { statusCode: 502 }))
      .mockResolvedValueOnce(nvdaPayload())

    const failed = await aeContextFor('NVDA', { session: '2026-12-18', fetchContext, log })
    expect(failed).toMatchObject({
      symbol: 'NVDA',
      covered: true,
      status: 'unavailable',
      reason: 'upstream_error',
      priceRange: null,
      baseRate: null,
      regime: null,
      regimeTag: {
        status: 'unavailable',
        label: 'Couldn’t check',
        detail: 'AE backdrop unavailable',
        tone: 'neutral',
        source: 'alpha_engine',
        horizon: 'multi_session',
        descriptiveOnly: true,
        asOfSession: null,
      },
    })
    expect(log.warn).toHaveBeenCalledTimes(1)

    const recovered = await aeContextFor('NVDA', { session: '2026-12-18', fetchContext, log })
    expect(recovered.status).toBe('available')
    expect(fetchContext).toHaveBeenCalledTimes(2)
  })

  it('degrades gracefully with reason timeout when Alpha Engine stalls past timeoutMs', async () => {
    const log = { warn: vi.fn() }
    const fetchContext = vi.fn(() => new Promise(() => {}))
    const res = await aeContextFor('NVDA', { session: '2026-12-18', fetchContext, timeoutMs: 25, log })
    expect(res).toMatchObject({
      symbol: 'NVDA',
      covered: true,
      status: 'unavailable',
      reason: 'timeout',
      priceRange: null,
      baseRate: null,
      regime: null,
      regimeTag: {
        status: 'unavailable',
        label: 'Couldn’t check',
        detail: 'Timed out · AE daily bars',
        tone: 'neutral',
        source: 'alpha_engine',
        horizon: 'multi_session',
        descriptiveOnly: true,
        asOfSession: null,
      },
    })
    expect(log.warn).toHaveBeenCalledTimes(1)
  })
})

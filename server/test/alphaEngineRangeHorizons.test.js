import { describe, it, expect } from 'vitest'
import Fastify from 'fastify'
import { stripWithdrawnRanges, USER_FACING_RANGE_HORIZONS } from '../src/services/alphaEngine/rangeHorizons.js'

describe('withdrawn range horizons', () => {
  it('only the 5-session band is user-facing', () => {
    expect(USER_FACING_RANGE_HORIZONS).toEqual(['5'])
  })

  it('drops the 21-session band from range maps and calibration rows at any depth, keeping everything else', () => {
    const payload = {
      data: {
        priceRange: { close: 600, horizons: { 5: { lower80: 580, upper80: 620 }, 21: { lower80: 560, upper80: 640 } } },
        backtest: [{ horizonSessions: 5, coverage80: 0.8 }, { horizonSessions: 21, coverage80: 0.746, status: 'too_narrow' }],
        calibration: { historical_simulation: [{ horizon_sessions: 21, coverage80: 0.75 }, { horizon_sessions: 5, coverage80: 0.8 }] },
        baseRate: { horizons: { 1: { pct_up: 0.52 }, 5: { pct_up: 0.55 }, 21: { pct_up: 0.6 } } },
        studies: [{ horizonSessions: 21, title: 'Multi-horizon return study' }],
      },
    }
    const out = stripWithdrawnRanges(payload)
    expect(Object.keys(out.data.priceRange.horizons)).toEqual(['5'])
    expect(out.data.backtest.map((r) => r.horizonSessions)).toEqual([5])
    expect(out.data.calibration.historical_simulation.map((r) => r.horizon_sessions)).toEqual([5])
    expect(Object.keys(out.data.baseRate.horizons)).toEqual(['1', '5', '21'])
    expect(out.data.studies).toHaveLength(1)
    expect(payload.data.backtest).toHaveLength(2) // input untouched
  })

  it('the public Alpha Engine routes strip it before sending', async () => {
    const app = Fastify()
    const { default: routes } = await import('../src/routes/alphaEnginePublic.js')
    const engine = {
      getResearchConsole: async () => ({ lifecycle: { market_session: '2026-12-24' }, price_range_forecasts: {
        historical_simulation: [{ horizon_sessions: 5, coverage80: 0.805, status: 'calibrated' }, { horizon_sessions: 21, coverage80: 0.746, status: 'too_narrow' }],
        forward: [{ horizon_sessions: 5, coverage80: 0.759 }],
      } }),
      getResearchTask: async () => null,
    }
    await app.register(routes, { prefix: '/p', engine, prisma: {} })
    const res = await app.inject({ method: 'GET', url: '/p/accuracy' })
    await app.close()
    expect(res.statusCode).toBe(200)
    const body = res.json()
    expect(body.data.backtest.map((r) => r.horizonSessions)).toEqual([5])
    expect(JSON.stringify(body)).not.toMatch(/"horizonSessions":21/)
  })
})

import { describe, expect, it } from 'vitest'
import { resolveInformationAccess } from '../../src/services/ai/agentInformationCatalog.js'
import { validateAgentConfiguration } from '../../src/services/ai/agentConfiguration.js'
import { projectForecast, readEngineMarket, readStatisticalForecast } from '../../src/services/ai/agentAnalyticalContext.js'
import { createDefaultAiResearchTools } from '../../src/services/ai/researchToolGateway.js'

const forecastPayload = {
  method: { not_forecast: { direction: 'no validated direction', price_target: 'none' } },
  latest: { rows: [{
    ticker: 'AAPL', horizon_sessions: 21, close: 100,
    lower80: 90, upper80: 110, median: 101, sigma_daily: 0.01,
    experimental_direction: { tilt: 'above the universe median', qualified: false, supported: false },
    research_lab: { panel: 'do not copy' }
  }] }
}

describe('agent information access', () => {
  it('selects a forecast tool only when that source is selected', () => {
    const access = resolveInformationAccess({
      sources: ['engine_forecast'],
      tools: ['get_statistical_forecast']
    })
    expect(access.tools).toEqual(['get_statistical_forecast'])
    expect(() => resolveInformationAccess({
      sources: ['engine_forecast'],
      tools: ['get_discovery_score']
    })).toThrow(/tools/)
    expect(() => validateAgentConfiguration({
      sources: ['engine_market'], tools: ['get_engine_market'], personality: 'skeptical'
    })).toThrow(/configuration/)
  })

  it('returns the published forecast range and does not keep the lab blob', () => {
    const projected = projectForecast(forecastPayload)
    expect(projected.forecasts[0].lower80).toBe(90)
    expect(projected.forecasts[0].experimental_direction.supported).toBe(false)
    expect(projected.forecasts[0].research_lab).toBeUndefined()
    expect(projected.notForecast.direction).toBe('no validated direction')
  })

  it('fetches a forecast from the engine console instead of calculating one', async () => {
    const engine = {
      getResearchConsole: async (section, params) => {
        expect(section).toBe('forecasts')
        expect(params.ticker).toBe('AAPL')
        return forecastPayload
      }
    }
    const result = await readStatisticalForecast(engine, 'AAPL')
    expect(result.forecasts[0].upper80).toBe(110)
  })

  it('lets a later dated read use a catalog peer returned by research', async () => {
    const context = {
      asOfSession: '2026-11-25',
      screening: { shortlist: [{ symbol: 'AAPL', eligible: true, indicators: {} }] },
      portfolio: { positions: [] },
      engine: {
        getConsensusSignals: async () => ({ signals: [{ ticker: 'AAPL', pFinal: 0.7 }] }),
        getTopRankings: async () => ({ rankings: [{ ticker: 'MSFT', score: 0.4 }] }),
        getStats: async symbol => ({ symbol, price: symbol === 'MSFT' ? 200 : 100 }),
        getRegime: async () => ({ regime: 'risk_on', sma20: 190, close: 200 }),
        getMarketResearchContext: async (symbol, asOfSession) => ({
          contract: 'alpha-engine-market-research/v1', symbol, asOfSession, status: 'available',
          metrics: { entry_price: 200 }, regime: { sma20: 190 }
        })
      }
    }
    const session = createDefaultAiResearchTools().createSession({
      permittedTools: ['get_related_assets', 'get_engine_market'],
      context
    })
    const related = await session.execute('get_related_assets', { symbol: 'AAPL' })
    expect(related.peers[0].ticker).toBe('MSFT')
    await expect(session.execute('get_engine_market', { symbol: 'MSFT' })).resolves.toMatchObject({
      symbol: 'MSFT', metrics: { entry_price: 200 }, regime: { sma20: 190 }
    })
  })

  it('accepts research-context v1.1 and v1.2 context packs and rejects unsupported versions', async () => {
    const v12 = {
      contract: 'alpha-engine-market-research/v1.2',
      symbol: 'AAPL',
      asOfSession: '2026-12-04',
      status: 'available',
      metrics: { entry_price: 345.87 },
      priceRange: { method: 'price_range/v2', horizons: { 5: { lower80: 329.69, upper80: 363.92 } } },
      rangeReliability: { target: { coverage80: 0.8 } },
      marketState: { vixClose: 21.7, spyRealizedVol21: 0.14 },
      directionalSignal: { status: 'none_validated', validatedStrategies: 0 },
      baseRates: { status: 'available', cells: { full: { horizon5: { std_spread_ratio: 1.1 } } } },
      regime: { regime: 'risk_off', asOf: '2026-12-04' },
      summary: 'AAPL closed at $345.87 on 2026-12-04.'
    }
    const res12 = await readEngineMarket({ getMarketResearchContext: async () => v12 }, 'AAPL', { asOfSession: '2026-12-04' })
    expect(res12.contract).toBe('alpha-engine-market-research/v1.2')
    expect(res12.priceRange.horizons[5].lower80).toBe(329.69)
    expect(res12.baseRates.status).toBe('available')
    expect(res12.marketState.vixClose).toBe(21.7)
    expect(res12.directionalSignal.status).toBe('none_validated')

    const res11 = await readEngineMarket(
      { getMarketResearchContext: async () => ({ ...v12, contract: 'alpha-engine-market-research/v1.1' }) },
      'AAPL',
      { asOfSession: '2026-12-04' }
    )
    expect(res11.contract).toBe('alpha-engine-market-research/v1.1')

    const resV2 = await readEngineMarket(
      { getMarketResearchContext: async () => ({ ...v12, contract: 'alpha-engine-market-research/v2' }) },
      'AAPL',
      { asOfSession: '2026-12-04' }
    )
    expect(resV2).toEqual({ symbol: 'AAPL', status: 'unavailable', reason: 'dated_market_context_unavailable' })

    const resMismatch = await readEngineMarket(
      { getMarketResearchContext: async () => ({ ...v12, asOfSession: '2026-12-05' }) },
      'AAPL',
      { asOfSession: '2026-12-04' }
    )
    expect(resMismatch).toEqual({ symbol: 'AAPL', status: 'unavailable', reason: 'dated_market_context_unavailable' })
  })
})

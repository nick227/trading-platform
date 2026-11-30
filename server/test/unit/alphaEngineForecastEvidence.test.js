import { describe, expect, it, vi } from 'vitest'
import { fetchAlphaEngineForecastEvidence } from '../../src/services/ai/evidence/alphaEngineForecastEvidence.js'
import { createProductionExternalEvidenceRegistry } from '../../src/services/ai/evidence/productionEvidenceFetchers.js'
import { createDefaultAiResearchTools } from '../../src/services/ai/researchToolGateway.js'

const cutoff = '2026-11-25T22:00:00.000Z'
const clock = () => new Date(cutoff)
const options = { symbols: ['AAPL'], asOfSession: '2026-11-25', retrievedCutoff: cutoff, clock }
function payload(symbol = 'AAPL') {
  return {
    dataset_status: 'available', research_context: {
      contract: 'alpha-engine-forecast-evidence/v1', cutoff, method: 'price_range/v2',
      outcomes_included: false, limitations: ['Ranges do not establish directional skill.']
    },
    method: { not_forecast: { direction: 'no validated directional skill', confidence: 'not produced' } },
    calibration: { historical_simulation: [], forward: [{ forecasts: 8, status: 'insufficient_forward_history' }] },
    latest: { rows: [{ ticker: symbol, feature_session: '2026-11-25', available_at: cutoff,
      horizon_sessions: 5, method: 'price_range/v2', close: 100, lower80: 90, lower50: 95,
      median: 101, upper50: 105, upper80: 110, sigma_daily: .02, width80_pct: .2, width50_pct: .1,
      outcome: null, experimental_direction: null }] }
  }
}

describe('Optional Alpha Engine forecast evidence', () => {
  it('carries engine-calculated ranges and limitations through the shared registry and research tool', async () => {
    const engine = { getResearchConsole: vi.fn(async () => payload()) }
    const fetcher = vi.fn(args => fetchAlphaEngineForecastEvidence({ ...args, engine, clock }))
    const registry = createProductionExternalEvidenceRegistry({ alphaEngineForecasts: fetcher })
    expect(registry.list()).toContain('alpha_engine_forecasts')
    const evidence = await registry.assemble({ sourceIds: ['alpha_engine_forecasts'],
      asOfSession: options.asOfSession, retrievedCutoff: cutoff,
      input: { screening: { shortlist: [{ symbol: 'AAPL' }] } } })
    const tools = createDefaultAiResearchTools().createSession({
      permittedTools: ['get_research_evidence'], context: { asOfSession: options.asOfSession, evidence }
    })
    const result = await tools.execute('get_research_evidence', { sourceId: 'alpha_engine_forecasts' })
    expect(engine.getResearchConsole).toHaveBeenCalledWith('forecasts', { ticker: 'AAPL', as_of: cutoff, limit: 10 })
    expect(result.records[0].content.forecast).toMatchObject({ lower80: 90, median: 101, upper80: 110 })
    expect(result.records[0].content.calibration.forward[0].status).toBe('insufficient_forward_history')
    expect(result.records[0].content.interpretation.direction).toBe('no validated directional skill')
    expect(result.records[0].content.units.width80_pct).toBe('fraction')
  })

  it('does not fetch a source merely because it is registered', async () => {
    const fetcher = vi.fn()
    const registry = createProductionExternalEvidenceRegistry({ alphaEngineForecasts: fetcher, news: async () => [] })
    await registry.assemble({ sourceIds: ['news'], asOfSession: options.asOfSession, retrievedCutoff: cutoff })
    expect(fetcher).not.toHaveBeenCalled()
  })

  it.each(['legacy', 'future', 'outcome', 'wrong_symbol'])(
    'rejects %s payloads rather than supplying misleading evidence', async failure => {
      const body = payload()
      if (failure === 'legacy') delete body.research_context
      if (failure === 'future') body.latest.rows[0].available_at = '2026-11-26T00:00:00Z'
      if (failure === 'outcome') body.latest.rows[0].outcome = { realized_close: 110 }
      if (failure === 'wrong_symbol') body.latest.rows[0].ticker = 'MSFT'
      await expect(fetchAlphaEngineForecastEvidence({ ...options,
        engine: { getResearchConsole: async () => body } })).rejects.toThrow()
    })

  it('does not falsify retrieval time for historical research', async () => {
    const engine = { getResearchConsole: vi.fn() }
    await expect(fetchAlphaEngineForecastEvidence({ ...options, engine,
      clock: () => new Date('2026-11-26T22:00:00Z') })).rejects.toThrow(/cannot be backdated/)
    expect(engine.getResearchConsole).not.toHaveBeenCalled()
  })

  it('bounds requests and reports unavailable data without inventing a forecast', async () => {
    const engine = { getResearchConsole: vi.fn(async () => ({ ...payload(), dataset_status: 'empty', latest: { rows: [] } })) }
    expect(await fetchAlphaEngineForecastEvidence({ ...options, symbols: ['AAPL', 'MSFT', 'NVDA', 'JPM'], engine }))
      .toEqual([])
    expect(engine.getResearchConsole).toHaveBeenCalledTimes(3)
  })
})

import { describe, expect, it, vi } from 'vitest'
import {
  ALPHA_EVIDENCE_GATEWAY_CONTRACT,
  ENGINE_LEDGER_PROVENANCE_CONTRACT,
  formatEngineEvidenceForLedger,
  MAX_GRADED_HORIZON,
  fetchContradictions,
  fetchSyntheses,
  fetchStockDossier,
  readHistoricalBaseRates,
  readMarketRegime,
  readPortfolioRisk,
  readResearchKnowledge
} from '../../src/services/ai/evidence/alphaEngineEvidenceGateway.js'
import { resolveInformationAccess } from '../../src/services/ai/agentInformationCatalog.js'
import { createDefaultAiResearchTools } from '../../src/services/ai/researchToolGateway.js'

const KNOWLEDGE_RESPONSE = {
  contract: 'alpha-engine-research-knowledge/v1',
  generated_at: '2026-12-05T10:00:00Z',
  as_of_session: '2026-12-04',
  summary: {
    total_findings: 2,
    directional_hypotheses_tested: 16,
    directional_hypotheses_supported: 0,
    base_rate_cells: 404,
    base_rate_std_dispersion_differences: 41
  },
  findings: [
    {
      id: 'pit:H01',
      category: 'directional_hypothesis',
      title: 'H01: short-term reversal (5d)',
      status: 'unsupported',
      evidence_kind: 'historical_simulation',
      horizon_sessions: 5,
      sample: { dates: 436, nonoverlapping_dates: 88 },
      metrics: { rank_ic: 0.018, p_holm: 1.0 },
      limitations: ['Failed Holm-Bonferroni gate.'],
      source_ref: 'alpha-engine:pit-findings:H01'
    }
  ],
  experiments: {
    holdout_governance: { policy: 'rolling_monthly_single_use', agent_holdout_access: 'forbidden', spent_periods: [{ period: '2026-05-28..2026-11-30' }] },
    closed_paths: [{ id: 'fm_zero_shot:closed', family: 'fm_zero_shot', reason: 'Worse than v2' }]
  },
  limitations: ['Directional edge is currently unsupported.']
}

describe('alphaEngineEvidenceGateway', () => {
  it('reads canonical Research Knowledge Registry and formats ledger provenance', async () => {
    const engine = { getResearchKnowledge: vi.fn(async () => KNOWLEDGE_RESPONSE) }
    const out = await readResearchKnowledge(engine, { asOfSession: '2026-12-04', category: 'directional_hypothesis' })
    expect(out.gatewayContract).toBe(ALPHA_EVIDENCE_GATEWAY_CONTRACT)
    expect(out.status).toBe('available')
    expect(out.findings).toHaveLength(1)
    expect(out.holdoutGovernance.agent_holdout_access).toBe('forbidden')
    expect(out.contentHash).toMatch(/^[a-f0-9]{64}$/)

    const ledgerItem = formatEngineEvidenceForLedger(out)
    expect(ledgerItem.provenanceContract).toBe(ENGINE_LEDGER_PROVENANCE_CONTRACT)
    expect(ledgerItem.sourceKind).toBe('engine')
    expect(ledgerItem.sourceRef).toBe('alpha-engine:knowledge:2026-12-04:directional_hypothesis:all')
    expect(ledgerItem.summary).toContain('0/16 directional hypotheses supported')
    expect(ledgerItem.summary).not.toContain('[object Object]')
  })

  it('falls back cleanly to console/summary when /api/research/knowledge returns 404', async () => {
    const engine = {
      getResearchKnowledge: vi.fn(async () => { const e = new Error('nf'); e.statusCode = 404; throw e }),
      getResearchConsole: vi.fn(async () => ({
        research_lab: {
          panel: { last: '2026-11-27' },
          hypotheses: [{ id: 'H01', name: 'short-term reversal (5d)', horizon_sessions: 5, supported: false, rank_ic: 0.018, p_holm: 1 }]
        },
        price_range_forecasts: { historical_simulation: [{ horizon_sessions: 5, coverage80: 0.801, forecasts: 6892 }] },
        strategy_effectiveness: { forward: [] },
        headline: { items: [] }
      }))
    }
    const out = await readResearchKnowledge(engine, { asOfSession: '2026-12-04' })
    expect(out.status).toBe('available')
    expect(out.fallback).toBe('console_summary')
    expect(out.findings.some(f => f.id === 'pit:H01')).toBe(true)
  })

  it('reads historical base rates from v1.2 and handles v1 missing baseRates gracefully', async () => {
    const v12 = {
      contract: 'alpha-engine-market-research/v1.2',
      symbol: 'AAPL',
      asOfSession: '2026-12-04',
      status: 'available',
      baseRates: { status: 'available', builtAt: '2026-12-01T08:57:10+00:00', state: { move1: { bucket: '-1..1' } } },
      priceRange: { method: 'price_range/v2', horizons: { 5: { lower80: 329.69, upper80: 363.92 } } },
      limitations: ['Historical frequencies, not a forecast.'],
      summary: 'AAPL closed at $345.87 on 2026-12-04.'
    }
    const ok = await readHistoricalBaseRates({ getMarketResearchContext: async () => v12 }, 'AAPL', { asOfSession: '2026-12-04' })
    expect(ok.status).toBe('available')
    expect(ok.baseRates.state.move1.bucket).toBe('-1..1')
    const prov = formatEngineEvidenceForLedger(ok)
    expect(prov.sourceRef).toBe('alpha-engine:base-rates:AAPL:2026-12-04')

    const v1 = await readHistoricalBaseRates(
      { getMarketResearchContext: async () => ({ contract: 'alpha-engine-market-research/v1', symbol: 'AAPL', asOfSession: '2026-12-04', status: 'available', limitations: [] }) },
      'AAPL',
      { asOfSession: '2026-12-04' }
    )
    expect(v1.status).toBe('unavailable')
    expect(v1.reason).toBe('base_rates_unavailable')
  })

  it('rejects future regime history rows beyond asOfSession', async () => {
    const engine = {
      getMarketResearchContext: async (symbol, asOfSession) => ({
        contract: 'alpha-engine-market-research/v1.2', symbol, asOfSession, status: 'available',
        regime: { regime: 'risk_off', asOf: asOfSession }, marketState: { vixClose: 21.7 }
      }),
      getRegimeHistory: async () => ({ history: [{ asOf: '2026-12-04', regime: 'risk_off' }, { asOf: '2026-12-05', regime: 'risk_on' }] })
    }
    await expect(readMarketRegime(engine, 'SPY', { asOfSession: '2026-12-04', lookbackDays: 10 }))
      .rejects.toThrow(/cutoff/)
  })

  it('reads portfolio risk cleanly and validates positions bounds', async () => {
    const engine = {
      getPortfolioRisk: vi.fn(async (positions) => ({
        contract: 'alpha-engine-portfolio-risk/v1',
        portfolioRange: { lower80Pct: -0.03, upper80Pct: 0.03 },
        details: { positions: positions.map(p => ({ ticker: p.ticker, weight: 0.5 })) }
      }))
    }
    const risk = await readPortfolioRisk(engine, [{ ticker: 'AAPL', shares: 10 }, { ticker: 'SPY', shares: 5 }], { asOfSession: '2026-12-04' })
    expect(risk.status).toBe('available')
    expect(risk.positionsSummary).toHaveLength(2)
    await expect(readPortfolioRisk(engine, [{ ticker: 'AAPL', shares: 0 }])).rejects.toThrow(/Invalid portfolio position/)
  })

  it('executes all four new gateway tools through the bounded researchToolGateway', async () => {
    const access = resolveInformationAccess({
      sources: ['engine_knowledge', 'engine_base_rates', 'engine_regime', 'engine_portfolio_risk'],
      tools: ['get_research_knowledge', 'get_historical_base_rates', 'get_market_regime', 'get_portfolio_risk']
    })
    expect(access.tools).toHaveLength(4)

    const session = createDefaultAiResearchTools().createSession({
      permittedTools: access.tools,
      context: {
        asOfSession: '2026-12-04',
        screening: { shortlist: [{ symbol: 'AAPL', eligible: true }] },
        portfolio: { positions: [{ symbol: 'AAPL', quantity: 10 }] },
        engine: {
          getResearchKnowledge: async () => KNOWLEDGE_RESPONSE,
          getMarketResearchContext: async (symbol, asOfSession) => ({
            contract: 'alpha-engine-market-research/v1.2', symbol, asOfSession, status: 'available',
            baseRates: { status: 'available', state: { move1: { bucket: '-1..1' } } },
            regime: { regime: 'risk_off' },
            marketState: { vixClose: 21.7 }
          }),
          getRegimeHistory: async () => ({ history: [{ asOf: '2026-12-04', regime: 'risk_off' }] }),
          getPortfolioRisk: async () => ({
            contract: 'alpha-engine-portfolio-risk/v1',
            portfolioRange: { lower80Pct: -0.04, upper80Pct: 0.04 },
            details: { positions: [{ ticker: 'AAPL', weight: 1 }] }
          })
        }
      }
    })

    const k = await session.execute('get_research_knowledge', { category: 'directional_hypothesis' })
    expect(k.findings[0].id).toBe('pit:H01')
    const br = await session.execute('get_historical_base_rates', { symbol: 'AAPL' })
    expect(br.baseRates.status).toBe('available')
    const rg = await session.execute('get_market_regime', { symbol: 'AAPL', lookbackDays: 10 })
    expect(rg.regime.regime).toBe('risk_off')
    const pr = await session.execute('get_portfolio_risk', {})
    expect(pr.positionsSummary[0].ticker).toBe('AAPL')
    expect(session.getTrace()).toHaveLength(4)
  })

  it('supports extended 252s grading horizon and bounded contradiction, synthesis, and dossier reads', async () => {
    expect(MAX_GRADED_HORIZON).toBe(252)
    const engine = {
      getResearchContradictions: vi.fn(async () => ({ contract: 'alpha-engine-contradictions/v1', contradictions: [] })),
      getResearchSyntheses: vi.fn(async () => ({ contract: 'alpha-engine-research-syntheses/v1', syntheses: [] })),
      getResearchStockDossier: vi.fn(async (sym) => ({ contract: 'alpha-engine-stock-dossier/v1', identity: { ticker: sym } })),
    }
    const c = await fetchContradictions(engine, { kind: 'regime_divergence' })
    expect(c.status).toBe('available')
    const s = await fetchSyntheses(engine)
    expect(s.status).toBe('available')
    const d = await fetchStockDossier(engine, 'nvda')
    expect(d.data.identity.ticker).toBe('NVDA')
    expect(engine.getResearchStockDossier).toHaveBeenCalledWith('NVDA', {})
  })
})

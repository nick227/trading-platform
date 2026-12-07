import { describe, it, expect, vi } from 'vitest'
import { acquireQuantEvents } from '../../src/services/researchSources/quantAcquisition.js'
import { runJulianQuantitativeScience } from '../../src/services/researchSources/eventDrivenAnalysts.js'

describe('AD5 Julian Quantitative Science (Read-Only AE Consumer)', () => {
  it('consumes read-only AE contracts, preserves negative results & limitations, and never commissions experiments', async () => {
    const engine = {
      getResearchExperiments: vi.fn(async () => ({
        contract: 'alpha-engine-experiments/v1',
        experiments: [
          {
            request_id: 'exp_mom_001',
            family: 'momentum',
            hypothesis: '21d mega-cap breakout outperforms SPY net of costs',
            verdict: 'not_supported',
            study_period: '2016-01-01..2023-11-30',
            sample_size: 1980,
            summary: 'OOS Sharpe -0.18, p=0.74; turnover drag eliminated alpha.',
            limitations: ['Pre-holdout window only', 'Mega-cap universe (n=10)'],
            published_at: '2026-12-01T15:00:00Z'
          },
          {
            request_id: 'exp_pending_002',
            verdict: 'queued'
          }
        ]
      })),
      getResearchContradictions: vi.fn(async () => ({
        contract: 'alpha-engine-contradictions/v1',
        contradictions: [
          {
            id: 'contra_01',
            kind: 'regime_divergence',
            status: 'open',
            title: 'Value factor positive in steep-curve regime but negative post-2020',
            study_period: '2010-2023',
            sample_size: 3200,
            limitations: ['Regime sample imbalance'],
            detected_at: '2026-12-02'
          }
        ]
      })),
      getResearchDiscoveries: vi.fn(async () => ({ contract: 'alpha-engine-discoveries/v1', discoveries: [] })),
      getResearchGraph: vi.fn(async () => ({ contract: 'alpha-engine-scientific-knowledge-graph/v1', nodes: [{}, {}], edges: [{}] })),
      postResearchExperiment: vi.fn(() => { throw new Error('Must never commission experiments') })
    }

    const modelClient = {
      completeStructured: vi.fn(async () => ({
        structured: {
          shouldPublish: true,
          evidenceAssessment: 'sufficient',
          changeRelationship: 'supplemental',
          title: 'Mega-Cap Momentum Hypothesis Refuted & Value Regime Contradiction',
          summary: 'Alpha Engine experiment exp_mom_001 (n=1980, 2016-2023) is not_supported (Sharpe -0.18); contradiction contra_01 remains open.',
          factualContext: ['exp_mom_001 verdict: not_supported (n=1980)'],
          verifiedFacts: ['OOS Sharpe -0.18, p=0.74'],
          newQuestions: [],
          resolvedQuestions: [],
          citations: [{ ref: 'E1', support: 'exp_mom_001 not_supported' }],
          limitations: ['Pre-holdout window only', 'Mega-cap universe (n=10)']
        },
        usage: { prompt_tokens: 350, completion_tokens: 140 }
      }))
    }

    const run1 = await runJulianQuantitativeScience({
      asOfSession: '2026-12-06',
      processedAccessions: new Set(),
      engine,
      modelClient
    })

    expect(run1.triggered).toBe(true)
    expect(engine.postResearchExperiment).not.toHaveBeenCalled()
    expect(run1.draft.quantFindings).toHaveLength(2)
    expect(run1.draft.quantFindings[0]).toMatchObject({
      eventKind: 'experiment_verdict',
      verdict: 'not_supported',
      isNegativeResult: true,
      sampleSize: 1980,
      studyPeriod: '2016-01-01..2023-11-30'
    })

    // Re-run with processed keys -> zero LLM calls
    const seen = new Set(run1.draft.quantFindings.map(q => q.quantEventKey))
    const run2 = await acquireQuantEvents({ engine, asOfSession: '2026-12-06', processedAccessions: seen })
    expect(run2.events).toHaveLength(0)
  })
})

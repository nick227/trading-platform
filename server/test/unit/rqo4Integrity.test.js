import { describe, it, expect, vi } from 'vitest'
import { createGovernedOriginalSourceProvider, createProspectiveBudgetProvider } from '../../src/services/researchSources/productionPipeline.js'
import { validateDraftDeterministically } from '../../src/services/researchSources/researchVerifier.js'
import { acquireMacroReleases } from '../../src/services/researchSources/macroAcquisition.js'
import { buildCohortEvidenceItems } from '../../src/services/researchSources/competitiveIntelligence.js'

describe('RQO4 Governor Integration, P3 Tagging & Deterministic Citation/Conversion Checks', () => {
  it('routes all paid calls through aiUsageGovernor while preserving prospective backfill ceiling', async () => {
    const reserve = vi.fn(async ({ jobKey }) => ({ id: `res_${jobKey}`, botId: 'eleanor', period: '2026-12', reservedCents: 5 }))
    const settle = vi.fn(async () => ({ settled: true, actualCents: 2 }))
    const release = vi.fn(async () => ({ released: true }))
    const inner = {
      completeStructured: vi.fn(async ({ model }) => ({ structured: {}, model, usage: { prompt_tokens: 500, completion_tokens: 100, costUsd: 0.02 } }))
    }

    const budgeted = createProspectiveBudgetProvider({ provider: inner, maxCumulativeCostUsd: 0.06 })
    const governed = createGovernedOriginalSourceProvider({
      provider: budgeted,
      governor: { reserve, settle, release },
      handle: 'eleanor',
      session: '2026-12-07'
    })

    await governed.completeStructured({ model: 'gpt-4o-mini' })
    await governed.completeStructured({ model: 'gpt-4o' })
    expect(reserve).toHaveBeenCalledTimes(2)
    expect(settle).toHaveBeenCalledTimes(2)
    expect(governed.getBudgetState().spentUsd).toBe(0.04)

    // Next call exceeds 0.05 prospective ceiling -> releases governor reservation cleanly
    await expect(governed.completeStructured({ model: 'gpt-4o' })).rejects.toThrow()
    expect(release).toHaveBeenCalledTimes(1)
  })

  it('allows exact M<->B numerical conversions while catching citation_metric_mismatch', () => {
    const validConv = validateDraftDeterministically({
      draft: {
        title: 'MSFT Cloud Revenue',
        summary: 'Microsoft Cloud revenue reached $63.9 billion.',
        citations: [{ ref: 'E1', support: 'cloud' }],
        limitations: ['Based on 10-Q.']
      },
      evidenceItems: [{
        ref: 'E1',
        filingDate: '2026-10-28',
        provenance: { evidenceSnapshot: '(in millions): Microsoft Cloud revenue was $63,900.' }
      }]
    })
    expect(validConv.ok).toBe(true)

    const mismatch = validateDraftDeterministically({
      draft: {
        title: 'Cloud Peer Comparison',
        summary: 'Microsoft Cloud revenue reached $63.9 billion.',
        citations: [{ ref: 'E1', support: 'old Q3 filing' }],
        limitations: ['Based on 10-Q.']
      },
      evidenceItems: [
        { ref: 'E1', filingDate: '2026-04-29', provenance: { evidenceSnapshot: 'Q3 FY26 Microsoft Cloud revenue was $54.5 billion.' } },
        { ref: 'E2', filingDate: '2026-10-28', provenance: { evidenceSnapshot: 'Q1 FY27 Microsoft Cloud revenue was $63.9 billion.' } }
      ]
    })
    expect(mismatch.ok).toBe(false)
    expect(mismatch.flags).toContain('citation_metric_mismatch:$63.9 billion')
  })

  it('enforces historical publication lag on Treasury data, fetchedAt on AE macro_series, and P3 alpha-engine:// urls', async () => {
    const engine = {
      getResearchMacro: async () => ({ contract: 'alpha-engine-macro-intelligence/v1', current_regimes: { yield_curve: 'steep' } }),
      getResearchDataTable: async (_t, { series_id }) => series_id === 'UNRATE'
        ? { rows: [{ date: '2026-05-01', value: 4.0, fetched_at: '2026-06-05T12:00:00Z' }] }
        : { rows: [] }
    }
    const fetchImpl = async (url) => {
      if (String(url).includes('api.fiscaldata.treasury.gov')) {
        return new Response(JSON.stringify({
          data: [
            { record_date: '2026-05-31', security_desc: 'Total Marketable', avg_interest_rate_amt: '3.60' }, // not published by 2026-06-01!
            { record_date: '2026-04-30', security_desc: 'Total Marketable', avg_interest_rate_amt: '3.55' }  // published in May <= 2026-06-01
          ]
        }), { status: 200 })
      }
      return new Response('<rss><channel></channel></rss>', { status: 200 })
    }

    const out = await acquireMacroReleases({
      asOfSession: '2026-06-01',
      retrievedCutoff: '2026-06-01T23:59:59Z',
      executionMode: 'historical_backfill',
      engine,
      fetchImpl,
      env: { RAILWAY_ENVIRONMENT: 'staging' }
    })
    const treas = out.releases.find(r => r.seriesId === 'TREASURY_AVG_RATE_MKT')
    expect(treas.observationDate).toBe('2026-04-30')
    expect(out.releases.some(r => r.seriesId === 'UNRATE')).toBe(false)
    expect(out.releases.some(r => r.url === 'alpha-engine://api/research/macro')).toBe(true)

    const cohortItems = buildCohortEvidenceItems({
      cohort: { industryKey: 'SEMICONDUCTORS', symbol: 'IND.SEMI', label: 'Semis', aeContract: 'alpha-engine-industry-research/v1', aeClassificationCount: 2 },
      peerSnapshots: [
        { symbol: 'NVDA', accession: 'a1', filingDate: '2026-11-20', evidence: [{ summary: 'NVDA' }], metrics: [], verifiedFacts: [] },
        { symbol: 'AMD', accession: 'a2', filingDate: '2026-11-05', evidence: [{ summary: 'AMD' }], metrics: [], verifiedFacts: [] }
      ],
      comparison: { comparableMetrics: [], excludedComparisons: [] }
    })
    expect(cohortItems.some(i => i.provenance?.url === 'alpha-engine://api/research/industries')).toBe(true)
  })
})

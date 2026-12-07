import { describe, it, expect, vi } from 'vitest'
import {
  buildCohortEvidenceItems,
  buildCohortTriggerKey,
  buildDeterministicPeerComparison,
  getIndustryCohort,
  resolveIndustryCohorts
} from '../../src/services/researchSources/competitiveIntelligence.js'
import { runClaireCompetitiveIntelligence } from '../../src/services/researchSources/eventDrivenAnalysts.js'

describe('AD4 Claire Competitive Intelligence', () => {
  it('uses industry-specific templates and reuses Alpha Engine industry classifications', async () => {
    const engine = {
      getResearchIndustries: vi.fn(async () => ({
        contract: 'alpha-engine-industry-research/v1',
        companies: [{ ticker: 'NVDA' }, { ticker: 'AMD' }, { ticker: 'MSFT' }]
      }))
    }
    const cohorts = await resolveIndustryCohorts({ engine })
    const semi = cohorts.find(c => c.industryKey === 'SEMICONDUCTORS')
    const bank = cohorts.find(c => c.industryKey === 'FINANCIALS_BANKING')
    expect(semi.aeClassificationCount).toBe(2)
    expect(semi.preferredMetrics.map(m => m.metricKey)).toContain('data_center_revenue')
    expect(bank.preferredMetrics.map(m => m.metricKey)).toContain('cet1_ratio')
    expect(bank.preferredMetrics.map(m => m.metricKey)).not.toContain('data_center_revenue')
  })

  it('enforces periodType, accountingBasis, unit normalization, and segment boundaries deterministically', () => {
    const cohort = getIndustryCohort('SEMICONDUCTORS')
    const comparison = buildDeterministicPeerComparison({
      cohort,
      peerSnapshots: [
        {
          symbol: 'NVDA',
          accession: 'acc-nvda',
          filingDate: '2026-11-20',
          evidence: [{ summary: 'NVDA Q3 revenue $35.1B' }],
          metrics: [
            { metricKey: 'revenue', label: 'Total Revenue', fiscalPeriod: 'Q3 FY27', periodType: 'quarter', accountingBasis: 'gaap', currency: 'USD', value: 35.1, unit: 'USD_B' },
            { metricKey: 'gross_margin', label: 'Gross Margin', fiscalPeriod: 'Q3 FY27', periodType: 'quarter', accountingBasis: 'gaap', currency: 'USD', value: 74.6, unit: 'PCT' }
          ]
        },
        {
          symbol: 'AMD',
          accession: 'acc-amd',
          filingDate: '2026-11-05',
          evidence: [{ summary: 'AMD Q3 revenue $6,819M' }],
          metrics: [
            { metricKey: 'revenue', label: 'Total Revenue', fiscalPeriod: 'Q3 2026', periodType: 'quarter', accountingBasis: 'gaap', currency: 'USD', value: 6819, unit: 'USD_M' },
            // Non-GAAP gross margin must NOT be silently mixed with NVDA's GAAP gross margin
            { metricKey: 'gross_margin', label: 'Non-GAAP Gross Margin', fiscalPeriod: 'Q3 2026', periodType: 'quarter', accountingBasis: 'non_gaap', currency: 'USD', value: 54.0, unit: 'PCT' }
          ]
        }
      ]
    })

    expect(comparison.sufficientCoverage).toBe(true)
    expect(comparison.comparableMetrics).toHaveLength(1)
    expect(comparison.comparableMetrics[0]).toMatchObject({
      metricKey: 'revenue',
      unit: 'USD_B',
      leader: { symbol: 'NVDA', value: 35.1 },
      laggard: { symbol: 'AMD', value: 6.819 },
      spread: 28.281
    })
    expect(comparison.excludedComparisons.some(e => e.symbol === 'AMD' && e.metricKey === 'gross_margin')).toBe(true)

    const items = buildCohortEvidenceItems({
      cohort,
      peerSnapshots: [
        { symbol: 'NVDA', accession: 'acc-nvda', filingDate: '2026-11-20', evidence: [{ summary: 'NVDA' }], metrics: [], verifiedFacts: [] },
        { symbol: 'AMD', accession: 'acc-amd', filingDate: '2026-11-05', evidence: [{ summary: 'AMD' }], metrics: [], verifiedFacts: [] }
      ],
      comparison
    })
    const matrixItem = items.find(i => i.kind === 'deterministic_peer_matrix')
    expect(matrixItem.framedText).toContain('NOT total market share')
  })

  it('skips when fewer than 2 peers have verified evidence or when triggerKey is already processed', async () => {
    const emptyPrisma = {
      researchLedgerEntry: { findUnique: async () => null },
      researchLedgerEvidence: { findMany: async () => [] }
    }
    const modelClient = { completeStructured: vi.fn() }
    const insufficient = await runClaireCompetitiveIntelligence({
      symbol: 'IND.SEMI',
      asOfSession: '2026-12-06',
      prismaClient: emptyPrisma,
      modelClient
    })
    expect(insufficient.triggered).toBe(false)
    expect(insufficient.reason).toBe('insufficient_peer_coverage')
    expect(modelClient.completeStructured).not.toHaveBeenCalled()

    const triggerKey = buildCohortTriggerKey('SEMICONDUCTORS', [
      { symbol: 'NVDA', accession: 'acc-1' },
      { symbol: 'AMD', accession: 'acc-2' }
    ])
    const twoPeerPrisma = {
      researchLedgerEntry: {
        findUnique: async ({ where }) => ({ id: where.naturalKey, currentRevision: 1 })
      },
      researchLedgerRevision: {
        findFirst: async ({ where }) => ({
          body: {
            dossier: {
              lastAccession: where.entryId.includes('NVDA') ? 'acc-1' : 'acc-2',
              lastFilingDate: '2026-11-20',
              verifiedFacts: []
            }
          }
        })
      },
      researchLedgerEvidence: {
        findMany: async () => [
          { title: 'NVDA 10-Q', session: '2026-11-20', sourceRef: 'acc-1', summary: 'NVDA' },
          { title: 'AMD 10-Q', session: '2026-11-05', sourceRef: 'acc-2', summary: 'AMD' }
        ]
      }
    }
    const skipped = await runClaireCompetitiveIntelligence({
      symbol: 'IND.SEMI',
      asOfSession: '2026-12-06',
      processedAccessions: new Set([triggerKey]),
      prismaClient: twoPeerPrisma,
      modelClient
    })
    expect(skipped.triggered).toBe(false)
    expect(skipped.reason).toBe('no_new_peer_disclosures')
    expect(modelClient.completeStructured).not.toHaveBeenCalled()
  })

  it('rejects quantitative comparisons between unrelated business models (AAPL vs COST)', () => {
    const cohort = getIndustryCohort('CONSUMER_RETAIL')
    const comparison = buildDeterministicPeerComparison({
      cohort,
      peerSnapshots: [
        {
          symbol: 'AAPL',
          businessModel: 'consumer_hardware_ecosystem',
          accession: 'acc-aapl',
          filingDate: '2026-11-01',
          evidence: [{ summary: 'AAPL net sales' }],
          metrics: [{ metricKey: 'net_sales', label: 'Net Sales', fiscalPeriod: 'FY26', periodType: 'annual', accountingBasis: 'gaap', currency: 'USD', value: 478.8, unit: 'USD_B' }]
        },
        {
          symbol: 'COST',
          businessModel: 'membership_mass_retail',
          accession: 'acc-cost',
          filingDate: '2026-10-15',
          evidence: [{ summary: 'COST net sales' }],
          metrics: [{ metricKey: 'net_sales', label: 'Net Sales', fiscalPeriod: 'FY26', periodType: 'annual', accountingBasis: 'gaap', currency: 'USD', value: 275.0, unit: 'USD_B' }]
        }
      ]
    })
    expect(comparison.sufficientCoverage).toBe(false)
    expect(comparison.comparableMetrics).toHaveLength(0)
    expect(comparison.excludedComparisons.length).toBeGreaterThan(0)
  })
})

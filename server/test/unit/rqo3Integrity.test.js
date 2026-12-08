import { describe, it, expect, vi } from 'vitest'
import { validateDraftDeterministically } from '../../src/services/researchSources/researchVerifier.js'
import { acquireMacroReleases } from '../../src/services/researchSources/macroAcquisition.js'
import { getPublication } from '../../src/services/researchLedger/publications.js'
import { symbolResearch } from '../../src/services/researchLedger/symbolResearch.js'

describe('RQO3 Research Quality & Integrity Hardening', () => {
  it('deterministically rejects unit scale mismatches in disclosedRisks and (in millions) tables before Marcus', () => {
    const res = validateDraftDeterministically({
      draft: {
        discipline: 'corporate_risk',
        title: 'NVDA Supply Commitments Risk',
        summary: 'Supply commitments rose to $390 billion.',
        disclosedRisks: [{ title: 'Supply commitment $390 billion', quantifiedExposure: '$390 billion', citedRef: 'E1' }],
        citations: [{ ref: 'E1', support: 'commitments' }],
        limitations: ['Based on 10-Q.']
      },
      evidenceItems: [{
        ref: 'E1',
        filingDate: '2026-08-26',
        provenance: { evidenceSnapshot: 'Note 12 Commitments (amounts in millions): Supply commitments totaled $390 as of July 26, 2026.' }
      }]
    })
    expect(res.ok).toBe(false)
    expect(res.decision).toBe('revise')
    expect(res.flags.some(f => f.startsWith('unit_scale_mismatch:'))).toBe(true)
  })

  it('deterministically rejects Claire prose juxtaposing cloud segment revenue with total revenue without scope qualification', () => {
    const res = validateDraftDeterministically({
      draft: {
        discipline: 'competitive_intelligence',
        title: 'Cloud Peer Revenue Analysis',
        summary: "Microsoft's cloud revenue increased 30% to $63.9 billion while Oracle's total revenues increased 30% to $19.3 billion.",
        citations: [{ ref: 'E1', support: 'MSFT' }],
        limitations: ['Fiscal calendars differ.']
      },
      evidenceItems: [{
        ref: 'E1',
        filingDate: '2026-10-28',
        provenance: { evidenceSnapshot: 'Microsoft Cloud revenue $63.9 billion; Oracle total revenues $19.3 billion.' }
      }]
    })
    expect(res.ok).toBe(false)
    expect(res.flags).toContain('metric_scope_mismatch:cloud_segment_vs_total_revenue')
  })

  it('excludes keyless FRED CSV and BLS observations lacking historical vintages during historical backfills', async () => {
    const fetchImpl = vi.fn(async (url) => {
      const s = String(url)
      if (s.includes('api.fiscaldata.treasury.gov')) {
        return new Response(JSON.stringify({
          data: [{ record_date: '2026-04-30', security_desc: 'Total Marketable', avg_interest_rate_amt: '3.550' }]
        }), { status: 200 })
      }
      if (s.includes('federalreserve.gov')) {
        return new Response('<rss><channel></channel></rss>', { status: 200 })
      }
      throw new Error(`Unexpected fetch to keyless endpoint without PIT vintage: ${s}`)
    })

    const out = await acquireMacroReleases({
      asOfSession: '2026-06-01',
      retrievedCutoff: '2026-06-01T23:59:59Z',
      executionMode: 'historical_backfill',
      fetchImpl,
      env: { RAILWAY_ENVIRONMENT: 'staging' }
    })
    expect(out.releases.some(r => r.seriesId === 'TREASURY_AVG_RATE_MKT')).toBe(true)
    expect(out.releases.some(r => r.sourceKind === 'fred_alfred' || r.sourceKind === 'bls_public')).toBe(false)
    expect(out.coverageGaps.some(g => g.includes('Excluded keyless FRED CSV'))).toBe(true)
    expect(out.coverageGaps.some(g => g.includes('Excluded keyless BLS Public API'))).toBe(true)
  })

  it('exposes sourceRef on Victor/Julian citations and specialized dossier fields in symbolResearch', async () => {
    const mockPrisma = {
      publicProfile: { findMany: async () => [{ handle: 'victor' }, { handle: 'adrian' }] },
      bot: { findMany: async () => [{ profileHandle: 'victor' }, { profileHandle: 'adrian' }] },
      researchLedgerEntry: {
        findFirst: async () => ({
          id: 'f1', ownerKind: 'platform_agent', ownerId: 'victor', kind: 'finding',
          status: 'published', title: 'Macro Update', symbol: 'MACRO', openedSession: '2026-12-07', parentId: null
        }),
        findMany: async ({ where }) => {
          const wantThesis = !where?.kind || where.kind === 'thesis' || (Array.isArray(where.kind?.in) && where.kind.in.includes('thesis'))
          if (wantThesis && (!where?.ownerId || where.ownerId === 'victor' || (Array.isArray(where.ownerId?.in) && where.ownerId.in.includes('victor')))) {
            return [{
              id: 't1', ownerKind: 'platform_agent', ownerId: 'victor', kind: 'thesis',
              status: 'investigating', title: 'US Macro Dossier', symbol: 'MACRO', openedSession: '2026-12-07'
            }]
          }
          return []
        }
      },
      researchLedgerRevision: {
        findFirst: async ({ where }) => (where.entryId === 'f1'
          ? { revision: 1, session: '2026-12-07', status: 'published', actor: 'model', body: { claim: 'c', basis: 'b', limitations: ['l'], evidenceRefs: ['ref1'] } }
          : { revision: 1, session: '2026-12-07', status: 'investigating', actor: 'model', body: { statement: 's', dossier: { recordKind: 'factual_company_dossier', macroObservations: [{ seriesId: 'DGS10', value: 5.01 }], disclosedRisks: [], industryComparisons: [], quantFindings: [] } } }),
        findMany: async ({ where }) => where.entryId === 'f1'
          ? [{ revision: 1, session: '2026-12-07', status: 'published', actor: 'model', body: { claim: 'c', basis: 'b', limitations: ['l'], evidenceRefs: ['ref1'] } }]
          : [{ revision: 1, session: '2026-12-07', status: 'investigating', actor: 'model', body: { statement: 's', dossier: { recordKind: 'factual_company_dossier', macroObservations: [{ seriesId: 'DGS10', value: 5.01 }], disclosedRisks: [], industryComparisons: [], quantFindings: [] } } }]
      },
      researchLedgerLink: { findMany: async ({ where }) => where.fromEntryId === 'f1' ? [{ relation: 'supports', evidenceId: 'ev1' }] : [] },
      researchLedgerEvidence: {
        findMany: async () => [{ id: 'ev1', title: 'MACRO', sourceKind: 'engine', sourceRef: 'fred:DGS10:2026-12-04:5.01', session: '2026-12-07', provenance: {} }]
      }
    }

    const pub = await getPublication('f1', { prismaClient: mockPrisma })
    expect(pub.citations[0].sourceRef).toBe('fred:DGS10:2026-12-04:5.01')
    expect(pub.citations[0].accession).toBe('fred:DGS10:2026-12-04:5.01')

    const sym = await symbolResearch('MACRO', { prismaClient: mockPrisma })
    const victorPersp = sym.perspectives.find(p => p.author.handle === 'victor')
    expect(victorPersp.thesis.dossier.macroObservations).toHaveLength(1)
  })
})

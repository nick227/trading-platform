import { describe, it, expect, vi } from 'vitest'
import {
  loadCompanyResearchContext,
  loadFullMetricHistory,
  upsertCompanyDossier
} from '../../src/services/researchSources/companyDossier.js'
import { acquireMacroReleases } from '../../src/services/researchSources/macroAcquisition.js'
import { acquireQuantEvents } from '../../src/services/researchSources/quantAcquisition.js'
import {
  BudgetCeilingExceededError,
  createProspectiveBudgetProvider
} from '../../src/services/researchSources/productionPipeline.js'

function createPitTestPrisma() {
  const entries = [
    {
      id: 'dossier_aapl',
      naturalKey: 'dossier:eleanor:AAPL',
      ownerKind: 'platform_agent',
      ownerId: 'eleanor',
      kind: 'thesis',
      status: 'investigating',
      symbol: 'AAPL',
      currentRevision: 2,
      openedSession: '2026-06-01'
    }
  ]
  const revisions = [
    {
      id: 'rev_1',
      entryId: 'dossier_aapl',
      revision: 1,
      session: '2026-06-01',
      status: 'investigating',
      body: {
        statement: 'Q2 FY26 baseline',
        dossier: {
          recordKind: 'factual_company_dossier',
          lastAccession: 'acc-q2',
          lastFilingDate: '2026-05-01',
          verifiedFacts: [{ text: 'Q2 sales $95B', accession: 'acc-q2', period: '2026-05-01' }],
          reportedMetrics: [{ metricKey: 'revenue', label: 'Revenue', fiscalPeriod: 'Q2 FY26', periodType: 'quarter', value: 95, unit: 'USD_B', accountingBasis: 'gaap', accession: 'acc-q2' }],
          managementStatements: [],
          disclosedRisks: [],
          macroObservations: [],
          industryComparisons: [],
          quantFindings: [],
          historicalInterpretations: []
        }
      }
    },
    {
      id: 'rev_2',
      entryId: 'dossier_aapl',
      revision: 2,
      session: '2026-12-06',
      status: 'investigating',
      body: {
        statement: 'FY26 annual update',
        dossier: {
          recordKind: 'factual_company_dossier',
          lastAccession: 'acc-fy26',
          lastFilingDate: '2026-11-01',
          verifiedFacts: [{ text: 'FY26 sales $478.8B', accession: 'acc-fy26', period: '2026-11-01' }],
          reportedMetrics: [{ metricKey: 'revenue', label: 'Revenue', fiscalPeriod: 'FY26', periodType: 'annual', value: 478.8, unit: 'USD_B', accountingBasis: 'gaap', accession: 'acc-fy26' }],
          managementStatements: [],
          disclosedRisks: [],
          macroObservations: [],
          industryComparisons: [],
          quantFindings: [],
          historicalInterpretations: []
        }
      }
    }
  ]

  return {
    _state: { entries, revisions },
    async $transaction(fn) { return fn(this) },
    researchLedgerEntry: {
      findUnique: async ({ where }) => entries.find(e => e.naturalKey === where.naturalKey || e.id === where.id) ?? null,
      findMany: async () => []
    },
    researchLedgerRevision: {
      findFirst: async ({ where, orderBy }) => {
        let m = revisions.filter(r => r.entryId === where.entryId)
        if (where.revision != null) m = m.filter(r => r.revision === where.revision)
        if (where.session?.lte) m = m.filter(r => r.session <= where.session.lte)
        if (orderBy?.revision === 'desc') m = [...m].sort((a, b) => b.revision - a.revision)
        return m[0] ?? null
      },
      findMany: async ({ where }) => revisions.filter(r => r.entryId === where.entryId).sort((a, b) => a.revision - b.revision)
    },
    researchLedgerEvidence: { findMany: async () => [] },
    researchLedgerLink: { create: async () => ({}) }
  }
}

describe('RQO2 Backfill Safeguards', () => {
  it('enforces revision-level PIT on read and prevents historical revisions from overwriting newer dossier state', async () => {
    const db = createPitTestPrisma()

    // Reading as of 2026-06-01 must load rev 1 (Q2 sales $95B), never rev 2 (FY26 sales $478.8B)
    const ctxJune = await loadCompanyResearchContext({
      handle: 'eleanor',
      symbol: 'AAPL',
      asOfSession: '2026-06-01',
      prismaClient: db
    })
    expect(ctxJune.dossier.lastAccession).toBe('acc-q2')
    expect(ctxJune.contextText).toContain('Q2 sales $95B')
    expect(ctxJune.contextText).not.toContain('478.8')

    const metricsJune = await loadFullMetricHistory({
      handle: 'eleanor',
      symbol: 'AAPL',
      asOfSession: '2026-06-01',
      prismaClient: db
    })
    expect(metricsJune).toHaveLength(1)
    expect(metricsJune[0].fiscalPeriod).toBe('Q2 FY26')

    // Attempting to upsert an older historical session (2026-09-30) onto a 2026-12-06 dossier must NOT overwrite
    const upsertRes = await upsertCompanyDossier({
      handle: 'eleanor',
      symbol: 'AAPL',
      session: '2026-09-30',
      draft: { summary: 'Older Q3 backfill', accession: 'acc-q3', verifiedFacts: ['Old fact'] },
      prismaClient: db
    })
    expect(upsertRes.skippedOlderSession).toBe(true)
    expect(upsertRes.revision).toBe(2)
    expect(db._state.revisions).toHaveLength(2)
  })

  it('excludes future economic vintages and future scientific artifacts', async () => {
    const engine = {
      getResearchDataTable: async (_t, { series_id }) => {
        if (series_id !== 'UNRATE') return { rows: [] }
        return {
          rows: [
            { date: '2026-05-01', value: 4.0, fetched_at: '2026-06-05T12:00:00Z' }, // vintage AFTER 2026-06-01
            { date: '2026-04-01', value: 3.9, fetched_at: '2026-05-02T12:00:00Z' }  // vintage <= 2026-06-01
          ]
        }
      },
      getResearchExperiments: async () => ({
        experiments: [
          { request_id: 'exp_old', verdict: 'supported', published_at: '2026-05-15T10:00:00Z' },
          { request_id: 'exp_future', verdict: 'not_supported', published_at: '2026-10-01T10:00:00Z' }
        ]
      })
    }

    const fetchImpl = async () => new Response('', { status: 404 })
    const macro = await acquireMacroReleases({
      asOfSession: '2026-06-01',
      retrievedCutoff: '2026-06-01T23:59:59Z',
      engine,
      fetchImpl,
      env: {}
    })
    const unrate = macro.releases.find(r => r.seriesId === 'UNRATE')
    expect(unrate.observationDate).toBe('2026-04-01')

    const quant = await acquireQuantEvents({
      engine,
      asOfSession: '2026-06-01',
      retrievedCutoff: '2026-06-01T23:59:59Z'
    })
    expect(quant.events).toHaveLength(1)
    expect(quant.events[0].title).toContain('exp_old')
  })

  it('enforces prospective budget ceiling BEFORE every paid call (including Marcus verification and revisions)', async () => {
    const inner = {
      completeStructured: vi.fn(async ({ model }) => ({
        structured: {},
        model,
        usage: { costUsd: model.includes('mini') ? 0.01 : 0.03 }
      }))
    }
    const guarded = createProspectiveBudgetProvider({
      provider: inner,
      maxCumulativeCostUsd: 0.05,
      initialSpentUsd: 0.02
    })

    // First mini call: spent 0.02 + projected 0.015 = 0.035 <= 0.05 -> allowed (actual becomes 0.03)
    await guarded.completeStructured({ model: 'gpt-4o-mini' })
    expect(inner.completeStructured).toHaveBeenCalledTimes(1)

    // Marcus gpt-4o verification call: spent 0.03 + projected 0.035 = 0.065 > 0.05 -> blocked BEFORE calling inner!
    await expect(guarded.completeStructured({ model: 'gpt-4o' })).rejects.toThrow(BudgetCeilingExceededError)
    expect(inner.completeStructured).toHaveBeenCalledTimes(1)
    expect(guarded.getBudgetState().callsBlocked).toBe(1)
  })
})

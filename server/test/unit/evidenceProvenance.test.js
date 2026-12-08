import { beforeEach, describe, expect, it } from 'vitest'
import fastify from 'fastify'
import { createMemoryPrisma } from '../support/memoryPrisma.js'
import { AE_OUTPUTS } from '../../src/clients/engineOutputs.js'
import {
  citationOutputs, decisionInputs, describeEvidence, offeredRecord, resetRegimeSnapshotCache
} from '../../src/services/evidence/evidenceProvenance.js'
import { evidenceUsage } from '../../src/services/evidence/evidenceUsage.js'
import { recordBotEvaluation } from '../../src/services/fleet/botEvaluationService.js'

const { default: routes, cache } = await import('../../src/routes/alphaEnginePublic.js')

const baseRates = { recordType: 'base_rates', symbol: 'AAPL', asOfSession: '2026-12-04', baseRates: { builtAt: '2026-05-27T10:00:00Z' } }
const finding = { category: 'directional_hypothesis', status: 'unsupported', source_ref: 'alpha-engine:pit-findings:H01', sample: { dates: 436 } }

describe('describeEvidence', () => {
  it('splits a combined record into its outputs, each with class, status and its own time anchor', () => {
    const d = describeEvidence({ type: 'engine', record: baseRates })
    expect(d.source).toBe('alpha_engine')
    expect(d.outputs).toEqual([
      { id: 'price_range', family: 'calculation', class: 'session_calculation', status: 'production', anchor: { type: 'as_of_session', value: '2026-12-04' } },
      { id: 'base_rate_table', family: 'calculation', class: 'reference_dataset', status: 'production', anchor: { type: 'vintage', value: '2026-05-27' } }
    ])
  })

  it('gives a finding its verdict as status and a study-period anchor, and says when the period is not published', () => {
    const [o] = describeEvidence({ type: 'engine', record: finding }).outputs
    expect(o).toMatchObject({ id: 'directional_hypotheses', family: 'finding', class: 'study', status: 'unsupported' })
    expect(o.anchor).toMatchObject({ type: 'study_period', value: null, sample: { dates: 436 } })
    expect(o.anchor.note).toMatch(/not published/)
  })

  it('labels SEC filings as external and views by their parts', () => {
    expect(describeEvidence({ type: 'filing', sourceRef: 'https://sec.gov/x', observedAt: '2026-11-03T00:00:00Z' }))
      .toMatchObject({ source: 'sec_edgar', outputs: [], anchor: { type: 'filed', value: '2026-11-03' } })
    const dossier = describeEvidence({ type: 'engine', record: { recordType: 'company_dossier', asOfSession: '2026-12-04' } })
    expect(dossier.view).toBe('company_dossier')
    expect(dossier.outputs.map(o => o.class)).toEqual(['session_calculation', 'reference_dataset', 'reference_dataset'])
  })

  it('every mapped output exists in the Alpha Engine inventory', () => {
    const records = ['base_rates', 'market_regime', 'portfolio_risk', 'fundamentals', 'company_dossier', 'historical_analogs',
      'horizon_statistics', 'macro_regimes', 'research_synthesis', 'research_contradiction'].map(recordType => ({ recordType }))
    const cats = ['directional_hypothesis', 'price_range', 'base_rates', 'forward_strategy', 'lab_experiment', 'closed_path'].map(category => ({ category }))
    for (const r of [...records, ...cats]) {
      const outs = describeEvidence(r).outputs
      expect(outs.length, JSON.stringify(r)).toBeGreaterThan(0)
      for (const o of outs) expect(AE_OUTPUTS[o.id], o.id).toBeDefined()
    }
  })

  it('infers outputs for citations stored before P3, and marks them inferred', () => {
    // As stored in production: the evidence kind is 'market' / 'historical_simulation'; the source_ref names the record.
    expect(citationOutputs({ sourceKind: 'engine', sourceRef: 'alpha-engine:regime:SPY:2026-12-04', session: '2026-12-04', provenance: { evidenceKind: 'market' } }))
      .toMatchObject({ inferred: true, outputs: [{ id: 'market_regime', anchor: { value: '2026-12-04' } }] })
    expect(citationOutputs({ sourceKind: 'engine', sourceRef: 'alpha-engine:base-rates:V:2026-12-04', provenance: { evidenceKind: 'historical_simulation' } }).outputs.map(o => o.id))
      .toEqual(['price_range', 'base_rate_table'])
    expect(citationOutputs({ sourceKind: 'engine', sourceRef: 'alpha-engine:knowledge:latest:all:all', provenance: {} }).outputs).toEqual([])
    expect(citationOutputs({ sourceKind: 'engine', provenance: { category: 'forward_strategy', status: 'supported' } }).outputs[0].id)
      .toBe('strategy_forward_evaluation')
    expect(citationOutputs({ sourceKind: 'engine', provenance: { outputs: [{ id: 'x' }] } })).toEqual({ outputs: [{ id: 'x' }], inferred: false })
    expect(citationOutputs({ sourceKind: 'filing', provenance: {} })).toEqual({ outputs: [], inferred: false })
  })
})

describe('offeredRecord', () => {
  it('records each offered item by output, and only cites refs that were offered', () => {
    const pack = { items: [{ ref: 'E1', kind: 'engine_finding', cite: { type: 'engine', record: finding } },
      { ref: 'E2', kind: 'range_and_base_rates', cite: { type: 'engine', record: baseRates } }], errors: ['x'] }
    const rec = offeredRecord(pack, { citedRefs: ['E2', 'E2', 'E9'] })
    expect(rec).toMatchObject({ contract: 'tradeloom-evidence-usage/v1', cited: ['E2'], errors: 1,
      byOutput: { directional_hypotheses: 1, price_range: 1, base_rate_table: 1 } })
    expect(rec.offered[1].outputs[1]).toEqual({ id: 'base_rate_table', class: 'reference_dataset', status: 'production', anchor: '2026-05-27' })
  })
})

describe('bot evaluation inputs', () => {
  let db
  beforeEach(() => { db = createMemoryPrisma(); resetRegimeSnapshotCache() })

  it('declares the outputs a scheduled evaluation reads, with the regime snapshot as-of', () => {
    const d = decisionInputs('scheduled_rule', { session: '2026-12-04', regimeAsOf: '2026-12-03' })
    expect(d.basis).toBe('declared')
    expect(d.inputs.find(i => i.output === 'market_regime')).toMatchObject({ asOf: '2026-12-03', status: 'production' })
    expect(d.inputs.find(i => i.output === 'session_close').asOf).toBe('2026-12-04')
    expect(d.inputs.every(i => AE_OUTPUTS[i.output].status === 'production')).toBe(true)
    expect(decisionInputs('manual_override')).toBeNull()
  })

  it('names the real regime reader: the trend_filter rule, not the risk gate (P7)', () => {
    const rule = decisionInputs('scheduled_rule', { session: '2026-12-04', regimeAsOf: '2026-12-03' })
    expect(rule.inputs.find(i => i.output === 'market_regime').via).toMatch(/trend_filter/)
    const all = ['scheduled_rule', 'scheduled_ai_close', 'scheduled_ai_open']
      .flatMap(k => decisionInputs(k, { session: '2026-12-04', regimeAsOf: '2026-12-03' }).inputs)
    expect(all.some(i => /risk gate/i.test(i.via))).toBe(false)
    // AI evaluations read Alpha Engine's regime in their research context at the session, not the snapshot.
    const aiClose = decisionInputs('scheduled_ai_close', { session: '2026-12-04', regimeAsOf: '2026-12-03' })
    expect(aiClose.inputs.find(i => i.output === 'market_regime')).toMatchObject({ asOf: '2026-12-04' })
    expect(decisionInputs('scheduled_ai_open').inputs.some(i => i.output === 'market_regime')).toBe(false)
  })

  it('records inputs beside the caller details without changing them', async () => {
    db.marketRegime = { findFirst: async () => ({ asOf: new Date('2026-12-03T00:00:00Z') }) }
    await recordBotEvaluation({ prismaClient: db, botId: 'b1', portfolioId: 'p1', session: '2026-12-04', evaluationKind: 'scheduled_rule',
      symbolScope: 'AAPL', outcome: 'hold', humanSummary: 'hold', details: { signal: 'hold' } })
    const [row] = await db.botEvaluation.findMany({})
    expect(row.details.signal).toBe('hold')
    expect(row.details.inputs.inputs.find(i => i.output === 'market_regime').asOf).toBe('2026-12-03')
    // Unknown kinds and callers that already set inputs are left alone.
    await recordBotEvaluation({ prismaClient: db, botId: 'b2', portfolioId: 'p1', session: '2026-12-04', evaluationKind: 'other',
      outcome: 'hold', humanSummary: 'x', details: null })
    expect((await db.botEvaluation.findMany({ where: { botId: 'b2' } }))[0].details ?? null).toBeNull()
  })
})

describe('evidenceUsage', () => {
  it('counts offered, cited, declared and observed per output and session, with definitions, and lists unused outputs', async () => {
    const db = createMemoryPrisma()
    const pack = { items: [{ ref: 'E1', kind: 'range_and_base_rates', cite: { type: 'engine', record: baseRates } }] }
    await db.researchRun.create({ data: { id: 'r1', ownerKind: 'platform_agent', ownerId: 'a', session: '2026-12-04', workflow: 'w', status: 'completed', evidence: offeredRecord(pack, { citedRefs: ['E1'] }) } })
    await db.researchRun.create({ data: { id: 'r0', ownerKind: 'platform_agent', ownerId: 'a', session: '2026-12-03', workflow: 'w', status: 'completed' } })
    await db.researchLedgerEvidence.create({ data: { id: 'e1', ownerKind: 'platform_agent', ownerId: 'a', sourceKind: 'engine', sourceRef: 'alpha-engine:regime:SPY:2026-12-03', session: '2026-12-03', title: 't', contentHash: 'h', provenance: { evidenceKind: 'market' } } })
    await db.botEvaluation.create({ data: { id: 'v1', botId: 'b', portfolioId: 'p', session: '2026-12-04', evaluationKind: 'scheduled_rule', symbolScope: 'AAPL', symbolsEvaluated: [], outcome: 'hold', humanSummary: 'h',
      details: { inputs: decisionInputs('scheduled_rule', { session: '2026-12-04', regimeAsOf: '2026-12-03' }) } } })

    db.engineReadDay = { findMany: async () => [
      { day: '2026-12-04', process: 'worker', method: 'getRegime', outcome: 'ok', count: 2 },
      { day: '2026-12-04', process: 'worker', method: 'fetchAlphaEngineRegime', outcome: 'ok', count: 1 },
      { day: '2026-12-04', process: 'api', method: 'getRegime', outcome: 'error', count: 1 }] }
    // Real Prisma returns only selected fields; the memory store does not, so project here.
    for (const name of ['researchRun', 'researchLedgerEvidence', 'botEvaluation']) {
      const findMany = db[name].findMany.bind(db[name])
      db[name].findMany = async (args = {}) => (await findMany(args)).map(r => args.select
        ? Object.fromEntries(Object.keys(args.select).filter(k => args.select[k]).map(k => [k, r[k]])) : r)
    }
    const u = await evidenceUsage(db, { sessions: 10 })
    expect(u.contract).toBe('tradeloom-evidence-usage/v1')
    expect(u.sessions.map(s => s.session)).toEqual(['2026-12-04', '2026-12-03'])
    const [d4, d3] = u.sessions
    expect(d4.researchRuns).toMatchObject({ total: 1, withEvidenceRecord: 1 })
    expect(d4.offered).toEqual({ price_range: 1, base_rate_table: 1 })
    expect(d4.declared).toMatchObject({ daily_bars: 1, session_close: 1, market_regime: 1 })
    expect(d3.researchRuns.withEvidenceRecord).toBe(0)
    expect(d3.citations).toEqual({ total: 1, alphaEngine: 1, inferred: 1, originalSource: 0, withheld: 0, other: 0 })
    expect(u.outputs.market_regime).toMatchObject({ cited: 1, declared: 1, lastCited: '2026-12-03', lastDeclared: '2026-12-04' })
    // Observed reads (EngineReadDay) are kept apart from declared inputs and attributed through the method map.
    expect(u.outputs.market_regime).toMatchObject({ observed: 3, observedErrors: 1, lastObserved: '2026-12-04' })
    expect(u.outputs.price_range.observed).toBe(0)
    expect(u.observed.days[0]).toMatchObject({ day: '2026-12-04', reads: 3, errors: 1, byProcess: { worker: 3, api: 1 } })
    expect(u.observed.days[0].byOutput.market_regime.byUse).toEqual({ application: 3 })
    expect(u.outputs.syntheses).toMatchObject({ offered: 0, cited: 0, declared: 0, observed: 0, class: 'synthesis' })
    expect(u.outputs.rankings).toBeUndefined()
    expect(Object.keys(u.definitions)).toEqual(expect.arrayContaining(['offered', 'cited', 'declared', 'observed']))
  })

  it('serves the usage route', async () => {
    const app = fastify()
    app.register(routes, { engine: {}, cache: cache(), sessionCache: cache(), prisma: createMemoryPrisma(), usageCache: cache() })
    const res = await app.inject({ method: 'GET', url: '/usage?sessions=5' })
    expect(res.statusCode).toBe(200)
    expect(res.json().data).toMatchObject({ contract: 'tradeloom-evidence-usage/v1', sessions: [] })
  })
})

describe('original-source Alpha Engine citations (P3 gap)', () => {
  it('maps alpha-engine:// provenance URLs to outputs and counts offered vs cited per analyst', async () => {
    const { citationOutputs } = await import('../../src/services/evidence/evidenceProvenance.js')
    const { evidenceUsage } = await import('../../src/services/evidence/evidenceUsage.js')
    const julian = (ref, url, evidenceClass = 'measured') => ({ session: '2026-12-07', ownerId: 'julian', sourceKind: 'filing', sourceRef: ref, evidenceClass,
      provenance: { url, sourceKind: 'alpha_engine_quant' } })
    expect(citationOutputs(julian('ae_contra:x', 'alpha-engine://api/research/contradictions')).outputs.map(o => o.id)).toEqual(['contradictions'])
    expect(citationOutputs({ sourceKind: 'filing', provenance: { url: 'https://www.sec.gov/x' } }).outputs).toEqual([])
    const rows = [
      julian('ae_contra:a', 'alpha-engine://api/research/contradictions'),
      julian('ae_contra:b', 'alpha-engine://api/research/contradictions'),
      julian('ae_disc:c', 'alpha-engine://api/research/discoveries', 'rejected'),
      { session: '2026-12-07', ownerId: 'victor', sourceKind: 'filing', sourceRef: 'fred:x', evidenceClass: 'measured', provenance: { url: 'alpha-engine://api/research/data/macro_series' } },
      { session: '2026-12-07', ownerId: 'eleanor', sourceKind: 'filing', sourceRef: '0000320193-26-000026', evidenceClass: 'measured', provenance: { url: 'https://www.sec.gov/a' } }
    ]
    const prisma = {
      botEvaluation: { groupBy: async () => [], findMany: async () => [] },
      researchRun: { groupBy: async () => [{ session: '2026-12-07' }], findMany: async () => [] },
      researchLedgerEvidence: { findMany: async () => rows },
      engineReadDay: { findMany: async () => [] }
    }
    const out = await evidenceUsage(prisma, { sessions: 1 })
    const s = out.sessions[0]
    expect(s.citations).toMatchObject({ total: 5, alphaEngine: 4, originalSource: 4, withheld: 1, other: 1 })
    expect(s.offered).toEqual({ contradictions: 1, discoveries: 1, macro_series: 1 })
    expect(s.cited).toEqual({ contradictions: 2, macro_series: 1 })
    expect(out.outputs.discoveries).toMatchObject({ offered: 1, cited: 0 })
  })
})

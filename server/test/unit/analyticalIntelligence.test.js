import { describe, expect, it, vi } from 'vitest'
import { validateSelectivePlan, validateAnalyticalReview } from '../../src/services/ai/analyticalIntelligence.js'
import { loadAiDecisionMemory, loadResearchDecisionMemory } from '../../src/services/ai/decisionMemory.js'
import { collectAnalyticalToolEvidence } from '../../src/services/researchPartner/researchAnalyticalTools.js'
const question = { toolId: 'get_engine_market', args: { symbol: 'AAPL' }, question: 'Does behavior support the explanation?', purpose: 'verify' }
const hypothesis = { statement: 'Demand explains relative strength', status: 'active', confidence: 0.6, assumptions: ['Demand accelerates'], invalidationCondition: 'Dated evidence shows contraction', reason: 'Test demand', evidenceIds: [] }
describe('Shared intelligence', () => {
  it('enforces different investigation requirements against identical capabilities', () => {
    const tools = ['get_engine_market']
    expect(validateSelectivePlan({ requests: [question] }, tools).requests).toHaveLength(1)
    expect(() => validateSelectivePlan({ requests: [question] }, tools, 'contradiction_seeking')).toThrow(/methodology/)
    expect(validateSelectivePlan({ requests: [{ ...question, purpose: 'challenge' }] }, tools, 'contradiction_seeking').requests).toHaveLength(1)
    expect(() => validateSelectivePlan({ requests: [{ ...question, purpose: 'discriminate' }] }, tools, 'hypothesis_seeking')).toThrow(/alternative/)
    expect(validateSelectivePlan({ requests: [{ ...question, purpose: 'discriminate', alternative: 'Broad market beta', expectedObservation: 'No relative strength' }] }, tools, 'hypothesis_seeking').requests).toHaveLength(1)
  })
  it('deduplicates reads and rejects unmotivated/unauthorized investigation', () => {
    expect(validateSelectivePlan({ requests: [question, question] }, ['get_engine_market']).requests).toHaveLength(1)
    expect(() => validateSelectivePlan({ requests: [{ ...question, question: '' }] }, ['get_engine_market'])).toThrow(/question/)
    expect(() => validateSelectivePlan({ requests: [question] }, [])).toThrow(/unauthorized/)
  })
  it('carries, challenges, revises and retires hypotheses without rewriting history', () => {
    const original = validateAnalyticalReview({ hypotheses: [hypothesis] }, { scope: 'p' })
    const before = structuredClone(original), id = original.hypotheses[0].id
    let previous = original.hypotheses
    for (const status of ['challenged','revised','retired']) {
      previous = validateAnalyticalReview({ hypotheses: [{ ...hypothesis, id, status, evidenceIds: ['e1'], invalidatedAssumptions: ['Demand accelerates'] }] }, { previous, evidenceIds: ['e1'], scope: 'p' }).hypotheses
      expect(previous[0].status).toBe(status)
    }
    expect(original).toEqual(before)
    expect(() => validateAnalyticalReview({ hypotheses: [{ ...hypothesis, id, evidenceIds: ['e1'] }] }, { previous, evidenceIds: ['e1'] })).toThrow(/Retired/)
  })
  it('rejects invented evidence and unsupported incorrect-assumption claims', () => {
    for (const update of [{ status: 'challenged' }, { invalidatedAssumptions: ['Demand fell'] }]) {
      expect(() => validateAnalyticalReview({ hypotheses: [{ ...hypothesis, ...update }] }, { scope: 'p' })).toThrow(/requires evidence/)
    }
    expect(() => validateAnalyticalReview({ hypotheses: [{ ...hypothesis, evidenceIds: ['invented'] }] }, { scope: 'p' })).toThrow(/unavailable/)
    expect(() => validateAnalyticalReview({ hypotheses: [{ ...hypothesis, id: 'foreign' }] }, { scope: 'p' })).toThrow(/Unknown/)
  })
  it('does not sweep tools or turn unavailable reads into citable evidence', async () => {
    const engine = { getMarketResearchContext: vi.fn(async () => ({ status: 'unavailable' })) }
    const args = { configuration: { sources: ['engine_market'], tools: ['get_engine_market'] }, mandate: { watchlist: ['AAPL','MSFT'] }, asOfSession: '2026-11-25', engine }
    expect((await collectAnalyticalToolEvidence(args)).usage.calls).toBe(0)
    expect(engine.getMarketResearchContext).not.toHaveBeenCalled()
    const result = await collectAnalyticalToolEvidence({ ...args, requests: [question] })
    expect(engine.getMarketResearchContext).toHaveBeenCalledTimes(1)
    expect(result.records).toEqual([])
    expect(result.results[0].status).toBe('unavailable')
  })
  it('does not fetch unselected sources', async () => {
    const evidenceLoader = vi.fn()
    const result = await collectAnalyticalToolEvidence({ configuration: { sources: ['news'], tools: ['get_research_evidence'] }, mandate: { watchlist: ['AAPL'] }, asOfSession: '2026-11-25', evidenceLoader,
      requests: [{ toolId: 'get_research_evidence', args: { sourceId: 'filings' } }] })
    expect(result.records).toEqual([])
    expect(evidenceLoader).not.toHaveBeenCalled()
  })
})
describe('Outcome memory boundaries', () => {
  const event = (id, date, createdAt = date + 'T23:00:00Z') => ({ id, botId: 'b', type: 'decision_made', createdAt, metadata: { status: 'completed', decision: { asOfSession: date, decisions: [{ symbol: 'AAPL', action: 'HOLD', confidence: 0.7, thesis: 'Uncertain demand', evidence: ['market:AAPL'], risks: [] }] } } })
  it('retains HOLD/confidence, marks pending horizons and rejects backfilled future knowledge', async () => {
    const db = { botEvent: { findMany: async () => [event('old','2026-11-10'),event('recent','2026-11-24'),event('backfill','2026-11-09','2026-12-01')] } }
    const engine = { getSessionClose: vi.fn(async (_, session) => ({ session, close: session === '2026-11-10' ? 100 : 110 })) }
    const result = await loadAiDecisionMemory({ bot: { id: 'b' }, asOfSession: '2026-11-25', prismaClient: db, engine })
    expect(result.history.map(h => h.researchEventId)).toEqual(['recent','old'])
    expect(result.history[0].decisions[0]).toMatchObject({ action: 'HOLD', confidence: 0.7, fixedHorizonOutcome: { status: 'pending', priceChangePct: null } })
    expect(result.history[1].decisions[0].fixedHorizonOutcome).toMatchObject({ targetSession: '2026-11-17', status: 'observed', priceChangePct: 10 })
    expect(engine.getSessionClose.mock.calls.every(([,date]) => date <= '2026-11-25')).toBe(true)
  })
  it('reads Momentum evaluations as well as Stock Trader decisions', async () => {
    const row = event('momentum','2026-11-10')
    row.metadata = { researchBundle: { decision: { asOfSession: '2026-11-10', symbolEvaluations: row.metadata.decision.decisions } } }
    const result = await loadAiDecisionMemory({ bot: { id: 'b' }, asOfSession: '2026-11-25', prismaClient: { botEvent: { findMany: async () => [row] } } })
    expect(result.history[0].decisions[0].action).toBe('HOLD')
  })
  it('excludes private viewer, foreign and future reports from owner memory', async () => {
    const row = { id: 's', partnerId: 'p', viewerUserId: null, status: 'completed', completedAt: '2026-11-20', report: { summary: 'owner' } }
    const db = { researchSession: { findMany: vi.fn(async () => [row,{ ...row, id: 'foreign', partnerId: 'other' },{ ...row, id: 'viewer', viewerUserId: 'v' },{ ...row, id: 'future', completedAt: '2026-12-01' }]) } }
    const result = await loadResearchDecisionMemory({ partnerId: 'p', asOf: '2026-11-25', db })
    expect(result.history.map(h => h.sessionId)).toEqual(['s'])
    expect(db.researchSession.findMany.mock.calls[0][0].where.viewerUserId).toBeNull()
  })
})

describe('Evidence capture integrity', () => {
  it('does not backdate fresh news or filing retrieval to a historical cutoff', async () => {
    const { fetchNewsEvidence } = await import('../../src/services/ai/evidence/newsEvidenceFetcher.js')
    const { fetchSecFilingsEvidence } = await import('../../src/services/ai/evidence/secFilingsEvidenceFetcher.js')
    const row = { id: 'source-1', title: 'Evidence', url: 'https://example.com/evidence', publishedAt: '2026-11-10T10:00:00Z', availableAt: '2026-11-10T10:00:00Z', retrievedAt: '2026-11-30T10:00:00Z' }
    const args = { symbols: ['AAPL'], asOfSession: '2026-11-10', retrievedCutoff: '2026-11-10T23:59:59Z', env: {} }
    const news = await fetchNewsEvidence({ ...args, client: { getNews: async () => [row] } })
    const filings = await fetchSecFilingsEvidence({ ...args, client: { getFilings: async () => [row] } })
    expect(news[0].retrievedAt).toBe('2026-11-30T10:00:00.000Z')
    expect(filings[0].retrievedAt).toBe('2026-11-30T10:00:00.000Z')
  })
})

describe('Live evidence knowledge and capture cutoffs', () => {
  it('allows honest capture after request time without admitting later knowledge or historical refetches', async () => {
    const { createEvidenceRegistry } = await import('../../src/services/ai/evidenceRegistry.js')
    let availableAt = '2026-11-30T10:00:00.000Z'
    const registry = createEvidenceRegistry().register({ id: 'news', version: '1', collect: async () => [{
      id: 'n', sourceId: 'news', kind: 'text', quality: 'reported', title: 'News', content: 'Observed evidence',
      publishedAt: availableAt, availableAt, retrievedAt: '2026-11-30T12:00:01.000Z'
    }] })
    const args = { sourceIds: ['news'], asOfSession: '2026-11-30', retrievedCutoff: '2026-11-30T12:00:00.000Z', captureClock: () => new Date('2026-11-30T12:00:02.000Z') }
    expect((await registry.assemble(args)).records[0].retrievedAt).toBe('2026-11-30T12:00:01.000Z')
    availableAt = '2026-11-30T12:00:00.500Z'
    expect((await registry.assemble(args)).records).toHaveLength(0)
    await expect(registry.assemble({ ...args, asOfSession: '2026-11-29' })).rejects.toThrow(/current session/)
  })
})

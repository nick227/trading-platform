import { describe, expect, it, vi } from 'vitest'
import { createEvidenceRegistry } from '../../src/services/ai/evidenceRegistry.js'
import { createDefaultAiResearchTools } from '../../src/services/ai/researchToolGateway.js'
import { createResearchPartnerEvidenceCollector } from '../../src/services/researchPartner/evidenceBridge.js'
import { validateResearchReport } from '../../src/services/researchPartner/researchSession.js'
import { defaultMandate } from '../../src/services/researchPartner/mandate.js'
import { loadAiDecisionMemory } from '../../src/services/ai/decisionMemory.js'
import { buildStockTraderPrompts } from '../../src/services/ai/strategies/stockTraderDecision.js'

// Codex-owned cross-service acceptance guards. No network, database or paid model calls.
const session = '2026-11-25'
const cutoff = session + 'T20:00:00.000Z'
const source = {
  id: 'news:fixture', sourceId: 'news', kind: 'text', quality: 'reported',
  title: 'Company reports demand uncertainty', url: 'https://example.com/report',
  publishedAt: session + 'T10:00:00.000Z', availableAt: session + 'T10:00:00.000Z',
  retrievedAt: cutoff, content: 'Management reports that demand remains uncertain.'
}
const reportFor = id => ({
  summary: 'Demand remains uncertain.',
  findings: [{ claim: 'Management reports uncertainty.', assessment: 'supported',
    reasoning: 'The supplied source states this.', evidenceIds: [id] }],
  uncertainties: [], followUpQuestions: []
})
function registryFor(record = source) {
  return createEvidenceRegistry()
    .register({ id: 'news', version: '1.0.0', collect: async () => [record] })
    .register({ id: 'filings', version: '1.0.0', collect: async () => [] })
}
const mandate = { ...defaultMandate('Investigate demand'), watchlist: ['AAPL'] }

describe('Shared agent intelligence boundaries', () => {
  it('preserves source identity and content from the registry through both research consumers', async () => {
    const registry = registryFor()
    const evidence = await registry.assemble({ sourceIds: ['news'], asOfSession: session,
      retrievedCutoff: cutoff })
    const tools = createDefaultAiResearchTools().createSession({
      permittedTools: ['get_research_evidence'], context: { asOfSession: session, evidence }
    })
    const traderEvidence = await tools.execute('get_research_evidence', { sourceId: 'news' })
    const collect = createResearchPartnerEvidenceCollector({ registry, clock: () => new Date(cutoff) })
    const partnerEvidence = await collect({ mandate })
    expect(partnerEvidence.records[0].id).toBe(traderEvidence.records[0].id)
    expect(partnerEvidence.records[0].contentHash).toBe(traderEvidence.records[0].contentHash)
    expect(partnerEvidence.records[0].content).toBe(source.content)
    expect(partnerEvidence.records[0].trustBoundary).toBe('untrusted_text')
    expect(validateResearchReport(reportFor(source.id), partnerEvidence.records)
      .findings[0].evidenceIds).toEqual([source.id])
  })

  it('does not let future evidence become a citable report source or a trader tool result', async () => {
    const registry = registryFor({ ...source,
      publishedAt: '2026-11-26T10:00:00.000Z', availableAt: '2026-11-26T10:00:00.000Z',
      retrievedAt: '2026-11-26T11:00:00.000Z' })
    const evidence = await registry.assemble({ sourceIds: ['news'], asOfSession: session,
      retrievedCutoff: cutoff })
    const tools = createDefaultAiResearchTools().createSession({
      permittedTools: ['get_research_evidence'], context: { asOfSession: session, evidence }
    })
    await expect(tools.execute('get_research_evidence', { sourceId: 'news' }))
      .rejects.toMatchObject({ code: 'evidence_source_unavailable' })
    const collect = createResearchPartnerEvidenceCollector({ registry, clock: () => new Date(cutoff) })
    const partnerEvidence = await collect({ mandate })
    expect(partnerEvidence.records).toEqual([])
    expect(() => validateResearchReport(reportFor(source.id), partnerEvidence.records))
      .toThrow(/unavailable evidence/)
  })

  it('rejects future historical bars before they can enter a model investigation', async () => {
    const engine = { getDailyBars: vi.fn(async () => ({
      bars: [['2026-11-26', 100, 102, 99, 101, 1000]]
    })) }
    const tools = createDefaultAiResearchTools().createSession({
      permittedTools: ['get_historical_prices'], context: {
        asOfSession: session, screening: { shortlist: [{ symbol: 'AAPL' }] },
        portfolio: { positions: [] }, engine
      }
    })
    await expect(tools.execute('get_historical_prices', { symbol: 'AAPL', lookbackDays: 30 }))
      .rejects.toMatchObject({ code: 'research_tool_unavailable' })
    expect(engine.getDailyBars).toHaveBeenCalledWith('AAPL', '2026-10-26', session)
    expect(tools.getTrace()).toEqual([])
  })

  it('excludes another bot and same-session conclusions before serializing decision memory into a prompt', async () => {
    const event = (id, botId, day, thesis) => ({ id, botId, createdAt: new Date(day + 'T23:00:00Z'), metadata: {
      status: 'completed', decision: { asOfSession: day, marketSummary: '',
        decisions: [{ symbol: 'AAPL', action: 'BUY', thesis, evidence: [], risks: [] }] }
    } })
    const prismaClient = {
      botEvent: { findMany: vi.fn(async () => [
        event('owned', 'bot-a', '2026-11-24', 'Owned earlier conclusion'),
        event('foreign', 'bot-b', '2026-11-24', 'PRIVATE_OTHER_OWNER'),
        event('same-day', 'bot-a', session, 'NOT_PRIOR_RESEARCH')
      ]) }, execution: { findMany: vi.fn(async () => []) }
    }
    const memory = await loadAiDecisionMemory({ bot: { id: 'bot-a' },
      asOfSession: session, prismaClient })
    const { userPrompt } = buildStockTraderPrompts({ asOfSession: session, memory, context: {
      market: { data: { shortlist: [] } }, portfolio: { data: { cash: 1000, positions: [] } },
      objectives: { data: { objective: 'Research' } }, risk: { data: { maxPositionPct: 0.2 } }
    } })
    expect(userPrompt).toContain('Owned earlier conclusion')
    expect(userPrompt).not.toContain('PRIVATE_OTHER_OWNER')
    expect(userPrompt).not.toContain('NOT_PRIOR_RESEARCH')
    expect(JSON.parse(userPrompt).decisionMemory.history[0].decisions[0].observationStatus)
      .toBe('unavailable')
  })
})

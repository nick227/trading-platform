/** Execute only planner-selected questions through the existing shared gateway. */
import { createDefaultAiResearchTools, AiResearchToolError } from '../ai/researchToolGateway.js'
import { resolveInformationAccess } from '../ai/agentInformationCatalog.js'

export async function collectAnalyticalToolEvidence({ configuration, mandate, asOfSession, engine,
  requests = [], evidenceLoader = null, createTools = createDefaultAiResearchTools }) {
  const empty = { records: [], results: [], trace: [], usage: { calls: 0, outputBytes: 0 } }
  if (!configuration || !requests.length) return empty
  const access = resolveInformationAccess(configuration)
  const symbols = [...new Set(mandate?.watchlist || [])].filter(symbol => /^[A-Z][A-Z0-9.]{0,9}$/.test(symbol) && !mandate.exclusions?.includes(symbol)).slice(0, 40)
  const session = createTools().createSession({ permittedTools: access.tools, maxCalls: 3, maxOutputBytes: 24000,
    context: { asOfSession, screening: { shortlist: symbols.map(symbol => ({ symbol, eligible: false })) },
      portfolio: { positions: [] }, engine, evidenceLoader,
      allowedEvidenceSources: access.sources.filter(id => ['news','filings'].includes(id)),
      researchScope: { excludedSymbols: mandate.exclusions || [], maxRelatedSymbols: 4 } } })
  const records = [], results = []
  for (const request of requests) {
    try {
      const result = await session.execute(request.toolId, request.args)
      const id = `tool:${results.length}`
      const unavailable = result?.status === 'unavailable' || result?.available === false
      results.push({ ...request, evidenceId: id, status: unavailable ? 'unavailable' : 'ok', result })
      if (request.toolId === 'get_research_evidence') records.push(...(result.records || []))
      else if (!unavailable) records.push({ id, source: 'alpha_engine', title: request.question,
        kind: 'analytical_tool', quality: 'published', content: JSON.stringify(result),
        availableAt: asOfSession, trustBoundary: 'published_engine' })
    } catch (error) {
      if (!(error instanceof AiResearchToolError) || !['research_tool_unavailable','tool_output_budget_exceeded','evidence_source_unavailable'].includes(error.code)) throw error
      results.push({ ...request, status: 'unavailable', reason: error.code })
    }
  }
  return { records: [...new Map(records.map(r => [r.id, r])).values()], results, trace: session.getTrace(), usage: session.getUsage() }
}

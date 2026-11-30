/**
 * Research Partner investigations read published analytical tools through the
 * same gateway the stock trader uses. Tool output is evidence, not an order.
 */
import { createDefaultAiResearchTools } from '../ai/researchToolGateway.js'
import { resolveInformationAccess } from '../ai/agentInformationCatalog.js'

const ANALYTICAL_TOOLS = [
  'get_engine_market',
  'get_discovery_score',
  'get_statistical_forecast',
  'get_related_assets',
  'get_historical_behavior'
]

export async function collectAnalyticalToolEvidence({
  configuration,
  mandate,
  asOfSession,
  engine,
  createTools = createDefaultAiResearchTools
}) {
  if (!configuration?.sources || !configuration?.tools) return []
  let access
  try { access = resolveInformationAccess(configuration) }
  catch { return [] }
  const tools = ANALYTICAL_TOOLS.filter(id => access.tools.includes(id))
  const symbols = [...new Set(mandate?.watchlist || [])]
    .filter(symbol => /^[A-Z][A-Z0-9.]{0,9}$/.test(symbol))
    .slice(0, 2)
  if (!tools.length || !symbols.length || !asOfSession) return []
  const session = createTools().createSession({
    permittedTools: tools,
    maxCalls: 12,
    context: {
      asOfSession,
      screening: { shortlist: symbols.map(symbol => ({ symbol, eligible: true })) },
      portfolio: { positions: [] },
      engine,
      researchScope: {
        excludedSymbols: Array.isArray(mandate?.exclusions) ? mandate.exclusions : [],
        maxRelatedSymbols: 4
      }
    }
  })
  const records = []
  for (const symbol of symbols) {
    for (const toolId of tools) {
      try {
        const result = await session.execute(toolId, { symbol })
        records.push({
          id: `tool:${toolId}:${symbol}`,
          source: 'alpha_engine',
          title: `${toolId} ${symbol}`,
          url: null,
          kind: 'analytical_tool',
          quality: 'published',
          content: JSON.stringify(result).slice(0, 4000),
          publishedAt: null,
          availableAt: asOfSession,
          retrievedAt: null,
          contentHash: null,
          trustBoundary: 'published_engine'
        })
      } catch {
        records.push({
          id: `tool:${toolId}:${symbol}:unavailable`,
          source: 'alpha_engine',
          title: `${toolId} ${symbol} unavailable`,
          url: null,
          kind: 'analytical_tool',
          quality: 'unverified',
          content: 'The published read was unavailable.',
          publishedAt: null,
          availableAt: asOfSession,
          retrievedAt: null,
          contentHash: null,
          trustBoundary: 'published_engine'
        })
      }
    }
  }
  return records
}

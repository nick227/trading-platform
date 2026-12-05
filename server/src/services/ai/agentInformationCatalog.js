/**
 * Information sources an AgentConfigurationVersion may select.
 * Each source grants published reads. It does not add a data provider.
 */

export const AGENT_INFORMATION_SOURCES = Object.freeze({
  screening_snapshot: Object.freeze({
    tools: Object.freeze(['get_stock_metrics', 'compare_candidates'])
  }),
  portfolio: Object.freeze({ tools: Object.freeze(['get_portfolio_state']) }),
  price_history: Object.freeze({ tools: Object.freeze(['get_historical_prices']) }),
  news: Object.freeze({ tools: Object.freeze(['get_research_evidence']) }),
  filings: Object.freeze({ tools: Object.freeze(['get_research_evidence']) }),
  engine_market: Object.freeze({ tools: Object.freeze(['get_engine_market']) }),
  engine_discovery: Object.freeze({ tools: Object.freeze(['get_discovery_score']) }),
  engine_forecast: Object.freeze({ tools: Object.freeze(['get_statistical_forecast']) }),
  engine_related: Object.freeze({ tools: Object.freeze(['get_related_assets']) }),
  engine_history: Object.freeze({ tools: Object.freeze(['get_historical_behavior']) }),
  engine_knowledge: Object.freeze({ tools: Object.freeze(['get_research_knowledge']) }),
  engine_base_rates: Object.freeze({ tools: Object.freeze(['get_historical_base_rates']) }),
  engine_regime: Object.freeze({ tools: Object.freeze(['get_market_regime']) }),
  engine_portfolio_risk: Object.freeze({ tools: Object.freeze(['get_portfolio_risk']) })
})

const TOOL_USAGE = Object.freeze({
  get_stock_metrics: '{symbol} uppercase ticker from the shortlist, holdings, or a related symbol already returned.',
  compare_candidates: '{symbols} array of 2–5 authorized tickers.',
  get_portfolio_state: '{}',
  get_historical_prices: '{symbol,lookbackDays} where 1 <= lookbackDays <= 120.',
  get_research_evidence: '{sourceId,symbol?} news or filings, only if the configuration grants that source. Optional symbol narrows retrieval to an authorized ticker.',
  get_engine_market: '{symbol} dated Alpha Engine market metrics, regime and benchmark-relative returns. Do not recompute them.',
  get_discovery_score: '{symbol} published discovery candidates and scores.',
  get_statistical_forecast: '{symbol} published price-range forecast. Median drift is not a direction call.',
  get_related_assets: '{symbol} current catalog sector/industry peer proxies. Only authorizedResearchSymbols grant further research; no trade eligibility.',
  get_historical_behavior: '{symbol} dated Alpha Engine market behavior and benchmark-relative returns; not realized trading profit.',
  get_research_knowledge: '{category?,status?} Alpha Engine Research Knowledge Registry: tested hypotheses, calibrated ranges, closed paths and limitations.',
  get_historical_base_rates: '{symbol} dated Alpha Engine historical base-rate cell, dispersion ratios and calibrated price range. Not a directional forecast.',
  get_market_regime: '{symbol,lookbackDays?} dated ticker regime, VIX/term-structure market state and bounded regime history (1..90 days).',
  get_portfolio_risk: '{} calibrated portfolio range and concentration across current paper holdings. Never invent holdings.'
})

function uniqueList(values, allowed, field) {
  if (!Array.isArray(values) || values.length === 0 || values.length > 20) {
    throw new Error('Invalid agent information ' + field)
  }
  if (values.some(id => typeof id !== 'string' || !allowed.has(id))) {
    throw new Error('Invalid agent information ' + field)
  }
  if (new Set(values).size !== values.length) throw new Error('Invalid agent information ' + field)
  return [...values].sort()
}

export function resolveInformationAccess(content) {
  if (!content || typeof content !== 'object' || Array.isArray(content)) {
    throw new Error('Invalid agent information access')
  }
  const sourceIds = uniqueList(content.sources, new Set(Object.keys(AGENT_INFORMATION_SOURCES)), 'sources')
  const selected = new Set(sourceIds)
  const granted = new Set()
  for (const sourceId of sourceIds) {
    for (const toolId of AGENT_INFORMATION_SOURCES[sourceId].tools) granted.add(toolId)
  }
  const tools = uniqueList(content.tools, granted, 'tools')
  for (const toolId of tools) {
    const sources = Object.entries(AGENT_INFORMATION_SOURCES)
      .filter(([, source]) => source.tools.includes(toolId))
      .map(([id]) => id)
    if (!sources.some(id => selected.has(id))) throw new Error('Invalid agent information tools')
  }
  return Object.freeze({ sources: Object.freeze(sourceIds), tools: Object.freeze(tools) })
}

export function toolInstructionLines(toolIds) {
  return toolIds.map(id => `${id}: ${TOOL_USAGE[id]}`).join('\n')
}

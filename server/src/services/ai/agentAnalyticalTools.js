/**
 * Research tools that fetch published engine output at call time.
 * Symbols stay on the shortlist, holdings, or peers returned earlier in the session.
 */
import {
  peerSymbols, readDiscoveryScore, readEngineMarket, readHistoricalBehavior,
  readRelatedAssets, readStatisticalForecast
} from './agentAnalyticalContext.js'

function authorize(symbol, ctx, ToolError) {
  if (typeof symbol !== 'string' || !/^[A-Z][A-Z0-9.]{0,9}$/.test(symbol)) {
    throw new ToolError('invalid_symbol')
  }
  const known = new Set([
    ...(ctx.screening?.shortlist || []).map(row => row.symbol),
    ...(ctx.portfolio?.positions || []).map(row => row.symbol),
    ...(ctx.relatedSymbols || [])
  ])
  if (!known.has(symbol)) throw new ToolError('symbol_not_authorized')
  return symbol
}

function argsOf(args, fields, ToolError) {
  if (!args || typeof args !== 'object' || Array.isArray(args)) {
    throw new ToolError('invalid_arguments')
  }
  if (Object.keys(args).some(key => !fields.includes(key))) {
    throw new ToolError('unknown_arguments')
  }
  return args
}

function symbolTool(id, read, ToolError) {
  return {
    id, version: '1.0.0',
    validate: (args, ctx) => {
      argsOf(args, ['symbol'], ToolError)
      return { symbol: authorize(args.symbol, ctx, ToolError) }
    },
    run: ({ symbol }, ctx) => read(ctx.engine, symbol)
  }
}

export function registerAgentAnalyticalTools(registry, ToolError) {
  return registry
    .register(symbolTool('get_engine_market', readEngineMarket, ToolError))
    .register(symbolTool('get_discovery_score', readDiscoveryScore, ToolError))
    .register(symbolTool('get_statistical_forecast', readStatisticalForecast, ToolError))
    .register(symbolTool('get_historical_behavior', readHistoricalBehavior, ToolError))
    .register({
      id: 'get_related_assets', version: '1.0.0',
      validate: (args, ctx) => {
        argsOf(args, ['symbol'], ToolError)
        return { symbol: authorize(args.symbol, ctx, ToolError) }
      },
      run: async ({ symbol }, ctx) => {
        const related = await readRelatedAssets(ctx.engine, symbol)
        const peers = peerSymbols(related).filter(peer => peer !== symbol).slice(0, 8)
        ctx.relatedSymbols = [...new Set([...(ctx.relatedSymbols || []), ...peers])]
        return related
      }
    })
}

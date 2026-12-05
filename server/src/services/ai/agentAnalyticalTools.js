/**
 * Research tools that fetch published engine output at call time.
 * Symbols stay on the shortlist, holdings, or peers returned earlier in the session.
 */
import {
  peerSymbols, readDiscoveryScore, readEngineMarket, readHistoricalBehavior,
  readRelatedAssets, readStatisticalForecast
} from './agentAnalyticalContext.js'
import {
  readHistoricalBaseRates,
  readMarketRegime,
  readPortfolioRisk,
  readResearchKnowledge
} from './evidence/alphaEngineEvidenceGateway.js'

const KNOWLEDGE_CATEGORIES = new Set([
  'directional_hypothesis', 'price_range', 'base_rates', 'forward_strategy', 'lab_experiment', 'closed_path'
])
const KNOWLEDGE_STATUSES = new Set(['supported', 'unsupported', 'experimental', 'closed', 'calibration'])

function authorize(symbol, ctx, ToolError) {
  if (typeof symbol !== 'string' || !/^[A-Z][A-Z0-9.]{0,9}$/.test(symbol)) {
    throw new ToolError('invalid_symbol')
  }
  if ((ctx.researchScope?.excludedSymbols || []).includes(symbol)) throw new ToolError('symbol_excluded')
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
    id, version: '1.1.0',
    validate: (args, ctx) => {
      argsOf(args, ['symbol'], ToolError)
      return { symbol: authorize(args.symbol, ctx, ToolError) }
    },
    run: ({ symbol }, ctx) => read(ctx.engine, symbol, ctx)
  }
}

export function registerAgentAnalyticalTools(registry, ToolError) {
  return registry
    .register(symbolTool('get_engine_market', readEngineMarket, ToolError))
    .register(symbolTool('get_discovery_score', readDiscoveryScore, ToolError))
    .register(symbolTool('get_statistical_forecast', readStatisticalForecast, ToolError))
    .register(symbolTool('get_historical_behavior', readHistoricalBehavior, ToolError))
    .register({
      id: 'get_related_assets', version: '1.1.0',
      validate: (args, ctx) => {
        argsOf(args, ['symbol'], ToolError)
        return { symbol: authorize(args.symbol, ctx, ToolError) }
      },
      run: async ({ symbol }, ctx) => {
        const related = await readRelatedAssets(ctx.engine, symbol, ctx)
        const previous = ctx.relatedSymbols || []
        const configured = ctx.researchScope?.maxRelatedSymbols
        const cap = Number.isInteger(configured) ? Math.max(0, Math.min(8, configured)) : 8
        const peers = peerSymbols(related).filter(peer => peer !== symbol && !previous.includes(peer))
          .slice(0, Math.max(0, cap - previous.length))
        ctx.relatedSymbols = [...new Set([...previous, ...peers])]
        return { ...related, authorizedResearchSymbols: ctx.relatedSymbols,
          expansionLimit: cap, tradeEligibilityChanged: false }
      }
    })
    .register({
      id: 'get_research_knowledge', version: '1.0.0',
      validate: (args) => {
        argsOf(args, ['category', 'status'], ToolError)
        if (args.category != null && !KNOWLEDGE_CATEGORIES.has(args.category)) {
          throw new ToolError('invalid_arguments')
        }
        if (args.status != null && !KNOWLEDGE_STATUSES.has(args.status)) {
          throw new ToolError('invalid_arguments')
        }
        return {
          ...(args.category != null ? { category: args.category } : {}),
          ...(args.status != null ? { status: args.status } : {})
        }
      },
      run: (args, ctx) => readResearchKnowledge(ctx.engine, {
        asOfSession: ctx.asOfSession,
        ...args
      })
    })
    .register(symbolTool('get_historical_base_rates', (engine, symbol, ctx) =>
      readHistoricalBaseRates(engine, symbol, { asOfSession: ctx.asOfSession }), ToolError))
    .register({
      id: 'get_market_regime', version: '1.0.0',
      validate: (args, ctx) => {
        argsOf(args, ['symbol', 'lookbackDays'], ToolError)
        const symbol = authorize(args.symbol, ctx, ToolError)
        let lookbackDays = 20
        if (args.lookbackDays != null) {
          lookbackDays = Number(args.lookbackDays)
          if (!Number.isInteger(lookbackDays) || lookbackDays < 1 || lookbackDays > 90) {
            throw new ToolError('invalid_lookback')
          }
        }
        return { symbol, lookbackDays }
      },
      run: ({ symbol, lookbackDays }, ctx) => readMarketRegime(ctx.engine, symbol, {
        asOfSession: ctx.asOfSession,
        lookbackDays
      })
    })
    .register({
      id: 'get_portfolio_risk', version: '1.0.0',
      validate: (args) => {
        argsOf(args, [], ToolError)
        return {}
      },
      run: (_, ctx) => {
        const positions = (ctx.portfolio?.positions || [])
          .filter(p => Number(p?.shares ?? p?.quantity) > 0 && typeof (p?.ticker ?? p?.symbol) === 'string')
          .map(p => ({ ticker: String(p.ticker ?? p.symbol).toUpperCase(), shares: Number(p.shares ?? p.quantity) }))
        if (!positions.length) {
          return { status: 'unavailable', reason: 'no_positions', asOfSession: ctx.asOfSession }
        }
        return readPortfolioRisk(ctx.engine, positions, { asOfSession: ctx.asOfSession })
      }
    })
}

/**
 * Read published Alpha Engine outputs. No indicator, score, or forecast math.
 */
import { COMPANY_DIRECTORY, ETF_AND_BENCHMARK_SYMBOLS } from './stockUniverseCatalog.js'

export const SUPPORTED_MARKET_RESEARCH_CONTRACTS = Object.freeze([
  'alpha-engine-market-research/v1',
  'alpha-engine-market-research/v1.1',
  'alpha-engine-market-research/v1.2'
])
const SUPPORTED_MARKET_RESEARCH_SET = new Set(SUPPORTED_MARKET_RESEARCH_CONTRACTS)

const FORECAST_FIELDS = [
  'ticker', 'horizon_sessions', 'feature_session', 'method', 'close',
  'lower80', 'lower50', 'median', 'upper50', 'upper80', 'median_move_pct',
  'lower80_move_pct', 'upper80_move_pct', 'width80_pct', 'width50_pct', 'sigma_daily'
]

function primitives(row, limit = 12) {
  if (!row || typeof row !== 'object' || Array.isArray(row)) return null
  const out = {}
  for (const key of Object.keys(row).sort()) {
    if (Object.keys(out).length >= limit) break
    const value = row[key]
    if (value == null || ['string', 'number', 'boolean'].includes(typeof value)) out[key] = value
  }
  return out
}

function pick(row, keys) {
  if (!row || typeof row !== 'object') return null
  const out = {}
  for (const key of keys) if (row[key] != null) out[key] = row[key]
  return out
}

function pageRows(node) {
  if (Array.isArray(node)) return node
  if (Array.isArray(node?.rows)) return node.rows
  return []
}

async function readOrUnavailable(read) {
  try { return await read() }
  catch { return { status: 'unavailable' } }
}

export function projectForecast(payload) {
  const rows = pageRows(payload?.latest).slice(0, 4).map(row => {
    const forecast = pick(row, FORECAST_FIELDS)
    const direction = row?.experimental_direction
    if (direction && typeof direction === 'object') {
      forecast.experimental_direction = pick(direction, ['tilt', 'qualified', 'supported'])
    }
    return forecast
  })
  const notForecast = payload?.method?.not_forecast
  return {
    source: 'alpha_engine_forecasts',
    notForecast: notForecast && typeof notForecast === 'object' ? primitives(notForecast, 6) : null,
    forecasts: rows
  }
}

export function projectDiscovery(payload) {
  return {
    source: 'alpha_engine_discovery',
    candidates: pageRows(payload?.candidates).slice(0, 5).map(row =>
      pick(row, ['symbol', 'strategy_type', 'score', 'as_of_date', 'evidence_kind']))
  }
}

export function projectRelated(consensus, rankings) {
  const signals = pageRows(consensus?.signals).slice(0, 3).map(row => primitives(row, 8))
  const peers = (Array.isArray(rankings?.rankings) ? rankings.rankings : []).slice(0, 5).map(row =>
    pick(row, ['ticker', 'symbol', 'score', 'conviction', 'regime']))
  return { source: 'alpha_engine_related', consensus: signals, peers }
}

async function datedMarket(engine, symbol, ctx) {
  if (!engine?.getMarketResearchContext) return { symbol, status: 'unavailable', reason: 'dated_market_read_required' }
  const result = await readOrUnavailable(() => engine.getMarketResearchContext(symbol, ctx.asOfSession))
  if (!SUPPORTED_MARKET_RESEARCH_SET.has(result?.contract) || result.symbol !== symbol ||
      result.asOfSession !== ctx.asOfSession || result.status !== 'available') {
    return { symbol, status: 'unavailable', reason: 'dated_market_context_unavailable' }
  }
  const projected = {
    contract: result.contract,
    symbol: result.symbol,
    asOfSession: result.asOfSession,
    status: result.status,
    ...(result.source ? { source: result.source } : {}),
    ...(result.method ? { method: result.method } : {}),
    ...(result.units ? { units: result.units } : {}),
    ...(result.metrics ? { metrics: result.metrics } : {}),
    ...(result.benchmarks ? { benchmarks: result.benchmarks } : {}),
    ...(result.relativeReturns ? { relativeReturns: result.relativeReturns } : {}),
    ...(result.regime ? { regime: result.regime } : {}),
    ...(result.priceRange ? { priceRange: result.priceRange } : {}),
    ...(result.rangeReliability ? { rangeReliability: result.rangeReliability } : {}),
    ...(result.marketState ? { marketState: result.marketState } : {}),
    ...(result.directionalSignal ? { directionalSignal: result.directionalSignal } : {}),
    ...(result.baseRates ? { baseRates: result.baseRates } : {}),
    ...(result.summary ? { summary: result.summary } : {}),
    ...(Array.isArray(result.limitations) ? { limitations: result.limitations } : {})
  }
  return projected
}

export async function readEngineMarket(engine, symbol, ctx = null) {
  if (ctx?.asOfSession) return datedMarket(engine, symbol, ctx)
  if (!engine?.getStats || !engine?.getRegime) return { symbol, status: 'unavailable' }
  const [stats, regime] = await Promise.all([
    readOrUnavailable(() => engine.getStats(symbol)),
    readOrUnavailable(() => engine.getRegime(symbol))
  ])
  return { symbol, source: 'alpha_engine_market', stats: primitives(stats), regime: primitives(regime) }
}

export async function readDiscoveryScore(engine, symbol, ctx = null) {
  if (!engine?.getResearchConsole) return { symbol, status: 'unavailable' }
  const payload = await readOrUnavailable(() => engine.getResearchConsole('discovery', {
    symbol, limit: 5, ...(ctx?.asOfSession ? { as_of: ctx.asOfSession } : {})
  }))
  if (payload?.status === 'unavailable') return { symbol, status: 'unavailable' }
  const projected = projectDiscovery(payload)
  if (ctx?.asOfSession) projected.candidates = projected.candidates.filter(row => row.as_of_date === ctx.asOfSession)
  return { symbol, ...projected,
    ...(ctx?.asOfSession ? { asOfSession: ctx.asOfSession,
      limitations: ['Filtered by feature date; original publication availability is not established.'] } : {}) }
}

export async function readStatisticalForecast(engine, symbol, ctx = null) {
  if (!engine?.getResearchConsole) return { symbol, status: 'unavailable' }
  const cutoff = ctx?.asOfSession ? ctx.asOfSession + 'T23:59:59.999Z' : null
  const payload = await readOrUnavailable(() => engine.getResearchConsole('forecasts', {
    ticker: symbol, limit: 4, ...(cutoff ? { as_of: cutoff } : {})
  }))
  if (payload?.status === 'unavailable') return { symbol, status: 'unavailable' }
  if (cutoff && (payload.research_context?.contract !== 'alpha-engine-forecast-evidence/v1' ||
      payload.research_context.cutoff !== cutoff || payload.research_context.outcomes_included !== false ||
      !Array.isArray(payload.latest?.rows) || payload.latest.rows.some(row =>
        row.ticker !== symbol || row.feature_session > ctx.asOfSession || row.outcome != null ||
        row.experimental_direction != null))) {
    return { symbol, status: 'unavailable', reason: 'dated_forecast_contract_required' }
  }
  return { symbol, ...projectForecast(payload), ...(cutoff ? {
    cutoff, calibration: payload.calibration, limitations: payload.research_context.limitations
  } : {}) }
}

export async function readRelatedAssets(_engine, symbol, ctx = null) {
  const company = COMPANY_DIRECTORY[symbol]
  if (!company) return { symbol, status: 'unavailable', reason: 'company_relationship_metadata_unavailable', peers: [] }
  const excluded = new Set(ctx?.researchScope?.excludedSymbols || [])
  const peers = Object.entries(COMPANY_DIRECTORY)
    .filter(([ticker, row]) => ticker !== symbol && !excluded.has(ticker) && row.sector === company.sector)
    .sort(([, a], [, b]) => Number(b.industry === company.industry) - Number(a.industry === company.industry))
    .slice(0, 8).map(([ticker, row]) => ({ ticker, sector: row.sector, industry: row.industry,
      relationship: row.industry === company.industry ? 'same_industry_proxy' : 'same_sector_proxy',
      source: 'tradeloom_company_directory', tradeEligibility: 'not_granted' }))
  return { symbol, status: 'available', source: 'tradeloom_company_directory', peers,
    historicalMembershipVerified: false,
    limitations: ['Current catalog metadata, not historical constituent evidence.',
      'Sector/industry peers are proxies, not verified suppliers, customers or competitors.'],
    benchmarkSymbols: ['SPY', 'QQQ', 'XLK', 'HYG', 'LQD'].filter(s => ETF_AND_BENCHMARK_SYMBOLS.includes(s)) }
}

export async function readHistoricalBehavior(engine, symbol, ctx = null) {
  if (ctx?.asOfSession) return datedMarket(engine, symbol, ctx)
  if (!engine?.getTickerPerformance || !engine?.getTickerAccuracy) return { symbol, status: 'unavailable' }
  const [performance, accuracy] = await Promise.all([
    readOrUnavailable(() => engine.getTickerPerformance(symbol)),
    readOrUnavailable(() => engine.getTickerAccuracy(symbol))
  ])
  return {
    symbol,
    source: 'alpha_engine_history',
    performance: primitives(performance),
    accuracy: primitives(accuracy)
  }
}

export function peerSymbols(related) {
  return (related?.peers || [])
    .map(row => row?.ticker || row?.symbol)
    .filter(symbol => typeof symbol === 'string')
}

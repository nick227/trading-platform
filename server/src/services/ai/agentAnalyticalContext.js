/**
 * Read published Alpha Engine outputs. No indicator, score, or forecast math.
 */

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

export async function readEngineMarket(engine, symbol) {
  if (!engine?.getStats || !engine?.getRegime) return { symbol, status: 'unavailable' }
  const [stats, regime] = await Promise.all([
    readOrUnavailable(() => engine.getStats(symbol)),
    readOrUnavailable(() => engine.getRegime(symbol))
  ])
  return { symbol, source: 'alpha_engine_market', stats: primitives(stats), regime: primitives(regime) }
}

export async function readDiscoveryScore(engine, symbol) {
  if (!engine?.getResearchConsole) return { symbol, status: 'unavailable' }
  const payload = await readOrUnavailable(() => engine.getResearchConsole('discovery', { symbol, limit: 5 }))
  if (payload?.status === 'unavailable') return { symbol, status: 'unavailable' }
  return { symbol, ...projectDiscovery(payload) }
}

export async function readStatisticalForecast(engine, symbol) {
  if (!engine?.getResearchConsole) return { symbol, status: 'unavailable' }
  const payload = await readOrUnavailable(() => engine.getResearchConsole('forecasts', { ticker: symbol, limit: 4 }))
  if (payload?.status === 'unavailable') return { symbol, status: 'unavailable' }
  return { symbol, ...projectForecast(payload) }
}

export async function readRelatedAssets(engine, symbol) {
  if (!engine?.getConsensusSignals || !engine?.getTopRankings) return { symbol, status: 'unavailable' }
  const [consensus, rankings] = await Promise.all([
    readOrUnavailable(() => engine.getConsensusSignals(symbol)),
    readOrUnavailable(() => engine.getTopRankings(5))
  ])
  return { symbol, ...projectRelated(
    consensus?.status === 'unavailable' ? {} : consensus,
    rankings?.status === 'unavailable' ? {} : rankings
  ) }
}

export async function readHistoricalBehavior(engine, symbol) {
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

import { createHash } from 'node:crypto'
import { engineClient } from '../../../clients/engine.js'
import { USER_FACING_RANGE_HORIZONS, stripWithdrawnRanges } from '../../alphaEngine/rangeHorizons.js'

export const ALPHA_ENGINE_FORECAST_SOURCE = 'alpha_engine_forecasts'
const CONTRACT = 'alpha-engine-forecast-evidence/v1'
const SYMBOL = /^[A-Z][A-Z0-9.]{0,9}$/
const MAX_SYMBOLS = 3

function timestamp(value) {
  if (typeof value !== 'string' || !/(?:Z|[+-]\d\d:\d\d)$/.test(value)) return null
  const ms = Date.parse(value)
  return Number.isFinite(ms) ? new Date(ms).toISOString() : null
}

/** Consume Alpha Engine's stored calculations, never calculate forecasts in JavaScript.
 * Strict registry capture semantics: replay captured evidence rather than backdate a fresh fetch.
 */
export async function fetchAlphaEngineForecastEvidence({
  symbols, asOfSession, retrievedCutoff, engine = engineClient, clock = () => new Date()
}) {
  const retrievedAt = clock().toISOString()
  const requestedCutoff = timestamp(retrievedCutoff)
  if (!requestedCutoff || !/^\d{4}-\d{2}-\d{2}$/.test(asOfSession || '')) {
    throw new Error('Valid forecast evidence session and retrieval cutoff required')
  }
  if (retrievedAt > requestedCutoff) {
    throw new Error('Historical evidence requires a captured snapshot; retrieval cannot be backdated')
  }
  const cutoff = [retrievedAt, asOfSession + 'T23:59:59.999Z'].sort()[0]
  const selected = [...new Set((symbols || []).filter(s => typeof s === 'string' && SYMBOL.test(s)))]
    .slice(0, MAX_SYMBOLS)
  const records = []
  for (const symbol of selected) {
    const response = await engine.getResearchConsole('forecasts', { ticker: symbol, as_of: cutoff, limit: 10 })
    if (response?.research_context?.contract !== CONTRACT || response.research_context.cutoff !== cutoff ||
        response.research_context.outcomes_included !== false) {
      throw new Error('Alpha Engine does not support the required cutoff-safe forecast contract')
    }
    if (['empty', 'unavailable'].includes(response.dataset_status)) continue
    if (response.dataset_status !== 'available' || !Array.isArray(response.latest?.rows) ||
        response.latest.rows.length > 10) throw new Error('Invalid Alpha Engine forecast response')
    for (const row of response.latest.rows) {
      const publishedAt = timestamp(row.available_at)
      const prices = [row.lower80, row.lower50, row.median, row.upper50, row.upper80]
      if (row.ticker !== symbol || !publishedAt || publishedAt > cutoff ||
          !/^\d{4}-\d{2}-\d{2}$/.test(row.feature_session || '') || row.feature_session > cutoff.slice(0, 10) ||
          row.method !== response.research_context.method ||
          !Number.isInteger(row.horizon_sessions) || row.horizon_sessions <= 0 ||
          !Number.isFinite(row.close) || row.close <= 0 ||
          !['sigma_daily', 'width80_pct', 'width50_pct'].every(k => Number.isFinite(row[k]) && row[k] >= 0) ||
          typeof response.method?.not_forecast?.direction !== 'string' ||
          !prices.every((n, i) => Number.isFinite(n) && n > 0 && (!i || n >= prices[i - 1])) ||
          row.outcome != null || row.experimental_direction != null) {
        throw new Error('Invalid, future or outcome-contaminated forecast evidence')
      }
      if (!USER_FACING_RANGE_HORIZONS.includes(String(row.horizon_sessions))) continue // withdrawn band (21-session): research only
      const content = {
        symbol, featureSession: row.feature_session, horizonSessions: row.horizon_sessions,
        method: row.method,
        forecast: Object.fromEntries(['close', 'lower80', 'lower50', 'median', 'upper50', 'upper80',
          'sigma_daily', 'width80_pct', 'width50_pct'].map(k => [k, row[k]])),
        calibration: stripWithdrawnRanges(response.calibration),
        interpretation: response.method?.not_forecast,
        limitations: response.research_context.limitations,
        cutoff, units: { prices: 'USD', width80_pct: 'fraction', width50_pct: 'fraction' },
        sourceContract: CONTRACT
      }
      const hash = createHash('sha256').update(JSON.stringify(content)).digest('hex')
      records.push({
        id: `alpha_engine_forecasts:${hash}`, sourceId: ALPHA_ENGINE_FORECAST_SOURCE,
        kind: 'structured', quality: 'reported',
        title: `${symbol} ${row.horizon_sessions}-session price range`,
        publishedAt, availableAt: cutoff, retrievedAt, content
      })
    }
  }
  return records
}

export function registerAlphaEngineForecastEvidence(registry, fetcher = fetchAlphaEngineForecastEvidence) {
  return registry.register({
    id: ALPHA_ENGINE_FORECAST_SOURCE, version: '1.0.0', required: false,
    collect: ({ asOfSession, retrievedCutoff, input }) => fetcher({
      asOfSession, retrievedCutoff,
      symbols: [...(input?.screening?.shortlist || []), ...(input?.portfolio?.positions || [])]
        .map(row => row.symbol)
    })
  })
}

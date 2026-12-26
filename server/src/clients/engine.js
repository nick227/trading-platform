import { engineAvailability } from '../services/alphaEngineSessions.js'
import { meterClient } from './engineReadMeter.js'
import { BoundedCache } from '../utils/boundedCache.js'

const ENGINE_URL = process.env.ENGINE_URL ?? 'http://localhost:8090'
const INTERNAL_READ_KEY = process.env.INTERNAL_READ_KEY
const ENGINE_FETCH_TIMEOUT_MS = Number(process.env.ENGINE_FETCH_TIMEOUT_MS ?? 15_000)

const ENGINE_SYMBOL_ALIASES = {
  // Yahoo-style aliases commonly used by the UI.
  'BRK.B': ['BRK-B'],
  'BF.B': ['BF-B'],
  VIX: ['^VIX'],
  DXY: ['DX-Y.NYB', '^DXY']
}

// Crypto pair normalization - convert to Alpha Engine compatible format
function normalizeCryptoSymbol(symbol) {
  const normalized = String(symbol ?? '').toUpperCase().trim()
  // Convert BTC-USD -> BTC, ETH-USD -> ETH, etc. (strip currency suffix entirely)
  if (/-USD$/.test(normalized)) {
    return normalized.replace('-USD', '')
  }
  if (/-USDT$/.test(normalized)) {
    return normalized.replace('-USDT', '')
  }
  if (/-USDC$/.test(normalized)) {
    return normalized.replace('-USDC', '')
  }
  return normalized
}

const SYMBOL_RETRY_STATUS = new Set([400, 404, 422, 500])

function normalizeSymbol(symbol) {
  return normalizeCryptoSymbol(symbol)
}

function symbolCandidates(symbol) {
  const base = normalizeSymbol(symbol)
  if (!base) return []
  const aliases = ENGINE_SYMBOL_ALIASES[base] ?? []
  return [base, ...aliases].filter((value, idx, arr) => arr.indexOf(value) === idx)
}

// Ticker → ranked predictionId index for bot research decisions (whole target universe).
const researchIndexCache = new BoundedCache({ maxSize: 1000, defaultTtlMs: Number(process.env.RESEARCH_INDEX_TTL_MS ?? 30_000) })
const RESEARCH_INDEX_TTL_MS = Number(process.env.RESEARCH_INDEX_TTL_MS ?? 30_000)

// Separate cache for quotes with shorter TTL (more time-sensitive)
const quotesCache = new Map()
const QUOTES_CACHE_TTL_MS = 5_000
const QUOTES_STALE_TTL_MS = 15_000

// Cache metrics tracking
const cacheMetrics = {
  rankings: { hit: 0, stale: 0, emergency: 0, miss: 0, dedupe: 0, error: 0 },
  movers: { hit: 0, stale: 0, miss: 0, error: 0 },
  quotes: { hit: 0, stale: 0, miss: 0, error: 0 }
}

async function engineFetch(endpoint, options = {}) {
  const url = `${ENGINE_URL}${endpoint}`
  const headers = {
    'Content-Type': 'application/json',
    ...options.headers
  }

  // Add internal API key for authentication (skip for health checks)
  if (INTERNAL_READ_KEY && !endpoint.includes('/health')) {
    headers['X-Internal-Key'] = INTERNAL_READ_KEY
  }

  let response
  const t0 = Date.now()
  try {
    response = await fetch(url, {
      ...options,
      signal: options.signal ?? (Number.isFinite(ENGINE_FETCH_TIMEOUT_MS) && ENGINE_FETCH_TIMEOUT_MS > 0
        ? AbortSignal.timeout(ENGINE_FETCH_TIMEOUT_MS)
        : undefined),
      headers
    })
  } catch (error) {
    const err = new Error('Alpha Engine unreachable')
    err.statusCode = 502
    err.cause = error
    throw err
  }

  const t1 = Date.now()
  const networkTime = t1 - t0

  if (!response.ok) {
    const errorText = await response.text().catch(() => '')
    const snippet = errorText && errorText.length > 500 ? `${errorText.slice(0, 500)}…` : errorText
    const err = new Error(`Alpha Engine ${response.status}: ${snippet}`)
    err.statusCode = response.status
    try { err.body = errorText ? JSON.parse(errorText) : null } catch { err.body = null }
    throw err
  }

  const json = await response.json()
  const t2 = Date.now()
  const parseTime = t2 - t1

  // Log timing for ranking endpoints
  if (endpoint.includes('/ranking/')) {
    console.log(`[engine_fetch] endpoint=${endpoint} network=${networkTime}ms parse=${parseTime}ms total=${t2 - t0}ms`)
  }

  return json
}

async function engineFetchWithSymbolFallback(makeEndpoint, symbol, options) {
  const candidates = symbolCandidates(symbol)
  if (candidates.length === 0) {
    const err = new Error('Symbol is required')
    err.statusCode = 400
    throw err
  }

  let lastError = null
  for (let idx = 0; idx < candidates.length; idx += 1) {
    const candidate = candidates[idx]
    try {
      const data = await engineFetch(makeEndpoint(candidate), options)
      return { data, requested: candidates[0], resolved: candidate }
    } catch (error) {
      lastError = error
      const canRetry = idx < candidates.length - 1 && SYMBOL_RETRY_STATUS.has(error?.statusCode)
      if (!canRetry) throw error
    }
  }

  throw lastError
}

function normalizeRecommendationsPayload(data) {
  if (Array.isArray(data)) {
    return { recommendations: data }
  }
  if (!data || typeof data !== 'object') {
    return { recommendations: [] }
  }
  if (Array.isArray(data.recommendations)) {
    return data
  }

  const fromItems = Array.isArray(data.items) ? data.items : null
  const fromResults = Array.isArray(data.results) ? data.results : null
  const fromCandidates = Array.isArray(data.candidates) ? data.candidates : null
  const fromSingle = data.recommendation && typeof data.recommendation === 'object' ? [data.recommendation] : null

  const recommendations = fromItems ?? fromResults ?? fromCandidates ?? fromSingle ?? []
  return { ...data, recommendations }
}

/** TradeLoom v2 day plans: null when Alpha Engine has no plan for the session (404 = NO_PLAN). */
export async function fetchDayplan(session) {
  try { return await engineFetch(`/api/daytrade/dayplan?session=${encodeURIComponent(session)}`) } catch (err) {
    if (err.statusCode === 404) return null
    throw err
  }
}
export async function fetchEarnings(symbols) {
  return engineFetch(`/api/daytrade/earnings?symbols=${encodeURIComponent(symbols.join(','))}`)
}
export async function fetchSetupOutcomes(session) {
  return engineFetch(`/api/daytrade/outcomes?session=${encodeURIComponent(session)}`)
}

export const engineClient = {
  // Alpha Engine health check
  async checkHealth() {
    try {
      return await engineFetch('/health')
    } catch (error) {
      // 503 "initializing" (database verification after a deploy) is not a failure; see alpha-engine-session/v1.
      const availability = engineAvailability(error)
      return { ...availability, status: availability.status === 'error' ? 'unreachable' : availability.status, error: error.message }
    }
  },

  /** Recorded market sessions, newest first (alpha-engine-session/v1). */
  async getSessions({ limit, before } = {}) {
    const params = new URLSearchParams()
    if (limit) params.set('limit', String(limit))
    if (before) params.set('before', String(before))
    const qs = params.toString()
    return engineFetch('/api/sessions' + (qs ? `?${qs}` : ''))
  },

  /** Alpha Engine's output inventory (alpha-engine-outputs/v1): every output with its family, class, status and method. */
  async getOutputs({ family, status } = {}) {
    const params = new URLSearchParams()
    if (family) params.set('family', family)
    if (status) params.set('status', status)
    const qs = params.toString()
    return engineFetch('/api/outputs' + (qs ? `?${qs}` : ''))
  },

  /** The newest recorded session's full record. */
  async getLatestSession() {
    return engineFetch('/api/sessions/latest')
  },

  /** Canonical identity and coverage (alpha-engine-securities/v1). */
  async getSecurities({ scope, kind, listed, monitored, q, limit, offset } = {}) {
    const params = new URLSearchParams()
    for (const [k, v] of Object.entries({ scope, kind, listed, monitored, q, limit, offset })) {
      if (v !== undefined && v !== null && v !== '') params.set(k, String(v))
    }
    const qs = params.toString()
    return engineFetch('/api/securities' + (qs ? `?${qs}` : ''))
  },

  /** One security by any spelling (aliases resolve to the canonical symbol). */
  async getSecurity(symbol) {
    return engineFetch(`/api/securities/${encodeURIComponent(symbol)}`)
  },

  /** One session's full record (YYYY-MM-DD). */
  async getSession(session) {
    return engineFetch(`/api/sessions/${encodeURIComponent(session)}`)
  },

  async getResearchConsole(section, params = {}) {
    const search = new URLSearchParams()
    for (const [key, value] of Object.entries(params)) {
      if (value !== undefined && value !== null && value !== '') search.set(key, String(value))
    }
    const query = search.toString()
    return engineFetch(`/api/console/${encodeURIComponent(section)}${query ? `?${query}` : ''}`)
  },

  async getResearchTask(taskId, params = {}) {
    const search = new URLSearchParams()
    for (const [key, value] of Object.entries(params)) {
      if (value !== undefined && value !== null && value !== '') search.set(key, String(value))
    }
    const query = search.toString()
    return engineFetch(`/api/console/tasks/${encodeURIComponent(taskId)}${query ? `?${query}` : ''}`)
  },

  async setResearchTaskEnabled(taskId, enabled, params = {}) {
    const search = new URLSearchParams()
    for (const [key, value] of Object.entries(params)) {
      if (value !== undefined && value !== null && value !== '') search.set(key, String(value))
    }
    const query = search.toString()
    return engineFetch(`/api/console/tasks/${encodeURIComponent(taskId)}${query ? `?${query}` : ''}`, {
      method: 'POST',
      body: JSON.stringify({ enabled: Boolean(enabled) })
    })
  },

  // Uncached, tenant-specific original Alpha Engine research evidence.
  async getPredictionTrace(predictionId, tenantId = 'default') {
    if (!predictionId || typeof predictionId !== 'string') throw new Error('predictionId is required')
    const params = new URLSearchParams({ tenant_id: tenantId })
    return engineFetch('/api/predictions/' + encodeURIComponent(predictionId) + '/trace?' + params.toString())
  },

  /**
   * Locate the prediction for a ticker in Alpha Engine's latest accepted, independently
   * validated research publication (`mode: 'historical_replay'` + `session` selects a
   * labelled replay publication instead). Decisions must still be made on the verified
   * stored trace (getPredictionTrace), never on this locator.
   * Returns null when there is no publication or no signal. Network errors propagate.
   */
  async locateResearchPrediction(ticker, tenantId = 'default', { mode = 'live', session = null, includeUnavailable = false } = {}) {
    const symbol = symbolCandidates(ticker)[0]
    if (!symbol) return null
    const key = `${tenantId}|${mode}|${session ?? ''}|${symbol}`
    const now = Date.now()
    let entry = researchIndexCache.get(key)
    // A clock that stepped backwards (NTP correction) must not extend a cached answer.
    if (!entry || now >= entry.expiresAt || now < entry.fetchedAt) {
      const params = new URLSearchParams({ ticker: symbol, tenant_id: tenantId, mode })
      if (session) params.set('session', session)
      const data = await engineFetch('/api/research/latest?' + params.toString())
      entry = { data, fetchedAt: now, expiresAt: now + RESEARCH_INDEX_TTL_MS }
      researchIndexCache.set(key, entry, RESEARCH_INDEX_TTL_MS)
    }
    const data = entry.data ?? {}
    if (!data.found || typeof data.predictionId !== 'string') return includeUnavailable
      ? { found: false, reason: data.reason || 'no_accepted_publication', marketDate: data.marketDate ?? null, publicationId: data.publicationId ?? null, researchQuality: data.researchQuality ?? null }
      : null
    return {
      predictionId: data.predictionId,
      ticker: String(data.ticker ?? symbol).toUpperCase(),
      publicationId: data.publicationId ?? null,
      mode: data.mode ?? mode,
      marketDate: data.marketDate ?? null,
      rankedAt: data.publishedAt ?? null,
      run: {
        intelligenceConfidenceTier: data.run?.intelligenceConfidenceTier ?? null,
        rankedUnderDegradedRun: data.run?.rankedUnderDegradedRun ?? null,
        runStatus: data.run?.runStatus ?? null
      },
      quality: data.quality ?? null,
      // Operational health (runStatus) is not predictive quality; see Alpha Engine research_quality.
      researchQuality: data.researchQuality ?? null
    }
  },

  /** Clean daily session bars [date, o, h, l, c, v] over [start, end] (backtests). */
  async getDailyBars(ticker, start, end) {
    const params = new URLSearchParams({ ticker: String(ticker).toUpperCase(), start, end })
    return engineFetch('/api/market/daily-bars?' + params.toString())
  },

  /** Dated analytical context, calculated by Alpha Engine's existing price-context service. */
  async getMarketResearchContext(ticker, session) {
    const params = new URLSearchParams({ ticker: String(ticker).toUpperCase(), session })
    return engineFetch('/api/market/research-context?' + params.toString())
  },

  /** Portfolio risk (alpha-engine-portfolio-risk/v1) for long positions [{ ticker, shares }]. Read-only. */
  async getPortfolioRisk(positions, session = null) {
    return engineFetch('/api/portfolio/risk', {
      method: 'POST',
      body: JSON.stringify({ positions, ...(session ? { session } : {}) })
    })
  },

  /** Independent, stateless grading of expectation checks (alpha-engine-check-grades/v1). Read-only on AE's side. */
  async gradeResearchChecks(checks) {
    return engineFetch('/api/research/grade-checks', { method: 'POST', body: JSON.stringify({ checks }) })
  },

  /** Canonical Research Knowledge Registry (alpha-engine-research-knowledge/v1). Read-only. */
  async getResearchKnowledge(params = {}) {
    const search = new URLSearchParams()
    for (const [key, value] of Object.entries(params)) {
      if (value !== undefined && value !== null && value !== '') search.set(key, String(value))
    }
    const query = search.toString()
    return engineFetch(`/api/research/knowledge${query ? `?${query}` : ''}`)
  },

  /** Empirical pre-holdout discovery scan (alpha-engine-research-discoveries/v1). Read-only. */
  async getResearchDiscoveries(params = {}) {
    const search = new URLSearchParams()
    for (const [key, value] of Object.entries(params)) {
      if (value !== undefined && value !== null && value !== '') search.set(key, String(value))
    }
    const query = search.toString()
    return engineFetch(`/api/research/discoveries${query ? `?${query}` : ''}`)
  },

  /** Point-in-time historical analogs (alpha-engine-historical-analogs/v1). Read-only. */
  async getResearchAnalogs(params = {}) {
    const search = new URLSearchParams()
    for (const [key, value] of Object.entries(params)) {
      if (value !== undefined && value !== null && value !== '') search.set(key, String(value))
    }
    const query = search.toString()
    return engineFetch(`/api/research/analogs${query ? `?${query}` : ''}`)
  },

  /** Multi-horizon variance scaling & calibration (alpha-engine-multi-horizon-science/v1). Read-only. */
  async getResearchHorizons(params = {}) {
    const search = new URLSearchParams()
    for (const [key, value] of Object.entries(params)) {
      if (value !== undefined && value !== null && value !== '') search.set(key, String(value))
    }
    const query = search.toString()
    return engineFetch(`/api/research/horizons${query ? `?${query}` : ''}`)
  },

  /** SEC EDGAR XBRL fundamentals & post-filing studies (alpha-engine-fundamental-intelligence/v1). Read-only. */
  async getResearchFundamentals(params = {}) {
    const search = new URLSearchParams()
    for (const [key, value] of Object.entries(params)) {
      if (value !== undefined && value !== null && value !== '') search.set(key, String(value))
    }
    const query = search.toString()
    return engineFetch(`/api/research/fundamentals${query ? `?${query}` : ''}`)
  },

  /** Comparative company and sector research from SEC filings (alpha-engine-industry-research/v1). Read-only. */
  async getResearchIndustries(params = {}) {
    const search = new URLSearchParams()
    for (const [key, value] of Object.entries(params)) {
      if (value !== undefined && value !== null && value !== '') search.set(key, String(value))
    }
    const query = search.toString()
    return engineFetch(`/api/research/industries${query ? `?${query}` : ''}`)
  },

  /** ALFRED macroeconomic regimes & cross-asset sensitivities (alpha-engine-macro-intelligence/v1). Read-only. */
  async getResearchMacro(params = {}) {
    const search = new URLSearchParams()
    for (const [key, value] of Object.entries(params)) {
      if (value !== undefined && value !== null && value !== '') search.set(key, String(value))
    }
    const query = search.toString()
    return engineFetch(`/api/research/macro${query ? `?${query}` : ''}`)
  },

  /** Scientific Knowledge Graph (alpha-engine-scientific-knowledge-graph/v1). Read-only. */
  async getResearchGraph(params = {}) {
    const search = new URLSearchParams()
    for (const [key, value] of Object.entries(params)) {
      if (value !== undefined && value !== null && value !== '') search.set(key, String(value))
    }
    const query = search.toString()
    return engineFetch(`/api/research/graph${query ? `?${query}` : ''}`)
  },

  /** List pre-registered commissioned experiment requests. Read-only. */
  async getResearchExperiments(params = {}) {
    const search = new URLSearchParams()
    for (const [key, value] of Object.entries(params)) {
      if (value !== undefined && value !== null && value !== '') search.set(key, String(value))
    }
    const query = search.toString()
    return engineFetch(`/api/research/experiments/requests${query ? `?${query}` : ''}`)
  },

  /** Unified searchable Research Library (alpha-engine-research-library/v1). Read-only. */
  async getResearchLibrary(params = {}) {
    const search = new URLSearchParams()
    for (const [key, value] of Object.entries(params)) {
      if (value !== undefined && value !== null && value !== '') search.set(key, String(value))
    }
    const query = search.toString()
    return engineFetch(`/api/research/library${query ? `?${query}` : ''}`)
  },

  /** Single research record dossier & 1-hop graph neighbors (alpha-engine-research-record/v1). Read-only. */
  async getResearchRecord(recordId) {
    return engineFetch(`/api/research/records/${encodeURIComponent(String(recordId))}`)
  },

  /** Independent calibration & benchmark evaluation summary (alpha-engine-research-evaluation/v1). Read-only. */
  async getResearchEvaluation() {
    return engineFetch('/api/research/evaluation')
  },

  /** Empirical contradictions & regime divergences (alpha-engine-contradictions/v1). Read-only. */
  async getResearchContradictions(params = {}) {
    const search = new URLSearchParams()
    for (const [key, value] of Object.entries(params)) {
      if (value !== undefined && value !== null && value !== '') search.set(key, String(value))
    }
    const query = search.toString()
    return engineFetch(`/api/research/contradictions${query ? `?${query}` : ''}`)
  },

  /** Plain-language Research Synthesis Publications (alpha-engine-research-syntheses/v1). Read-only. */
  async getResearchSyntheses() {
    return engineFetch('/api/research/syntheses')
  },

  /** Single Research Synthesis Publication by ID or slug. Read-only. */
  async getResearchSynthesis(synthesisId) {
    return engineFetch(`/api/research/syntheses/${encodeURIComponent(String(synthesisId))}`)
  },

  /** Searchable directory of covered equities (alpha-engine-stock-directory/v1). Read-only. */
  async getResearchStocks() {
    return engineFetch('/api/research/stocks')
  },

  /** Comprehensive single-stock evidence dossier (alpha-engine-stock-dossier/v1). Read-only. */
  async getResearchStockDossier(ticker, params = {}) {
    const search = new URLSearchParams()
    for (const [key, value] of Object.entries(params)) {
      if (value !== undefined && value !== null && value !== '') search.set(key, String(value))
    }
    const query = search.toString()
    return engineFetch(`/api/research/stocks/${encodeURIComponent(String(ticker).toUpperCase())}/dossier${query ? `?${query}` : ''}`)
  },

  /** Incremental research refresh status & watermarks (alpha-engine-refresh-status/v1). Read-only. */
  async getResearchRefreshStatus() {
    return engineFetch('/api/research/refresh-status')
  },

  /** Commissioned laboratory (alpha-engine-experiment-request/v1): pre-register and enqueue. */
  async submitExperimentRequest(payload) {
    return engineFetch('/api/research/experiments/requests', { method: 'POST', body: JSON.stringify(payload) })
  },

  /** One commissioned experiment and its signed result, if published. Read-only. */
  async getExperimentRequest(requestId) {
    return engineFetch(`/api/research/experiments/requests/${encodeURIComponent(requestId)}`)
  },

  /** Paginated research-data/v1 table rows. Read-only. */
  async getResearchDataTable(table, params = {}) {
    const search = new URLSearchParams()
    for (const [key, value] of Object.entries(params)) {
      if (value !== undefined && value !== null && value !== '') search.set(key, String(value))
    }
    const query = search.toString()
    return engineFetch(`/api/research-data/tables/${encodeURIComponent(String(table))}${query ? `?${query}` : ''}`)
  },

  /** Alpha Engine operational health check. */
  async getHealth(options = {}) {
    return engineFetch('/health', options)
  },

  /** Retrieve a verified research publication record by ID directly from Alpha Engine. */
  async getResearchPublication(publicationId) {
    if (!publicationId) return null
    return engineFetch(`/api/research/publications/${encodeURIComponent(publicationId)}`)
  },

  /** Point-in-time regime per session over [start, end] (backtests). */
  async getRegimeHistory(ticker, start, end) {
    const params = new URLSearchParams({ start, end })
    return engineFetch(`/api/regime/${encodeURIComponent(String(ticker).toUpperCase())}/history?` + params.toString())
  },

  /** Daily close of one session (latest on/before `session`) from Alpha Engine's own bars. */
  async getSessionClose(ticker, session = null) {
    const params = new URLSearchParams({ ticker: String(ticker).toUpperCase() })
    if (session) params.set('session', session)
    return engineFetch('/api/market/session-close?' + params.toString())
  },

  /** Exact immutable daily execution evidence; never falls back to close quotes. */
  async getSimulationObservation(ticker, session) {
    const params = new URLSearchParams({ ticker: String(ticker).toUpperCase(), session })
    return engineFetch('/api/market/simulation-observation?' + params.toString())
  },

  // Regime endpoint — returns null when alpha-engine reports insufficient_history (422)
  async getRegime(symbol) {
    try {
      const { data, requested, resolved } = await engineFetchWithSymbolFallback(
        (s) => `/api/regime/${encodeURIComponent(s)}?tenant_id=default`,
        symbol
      )
      if (data && typeof data === 'object') {
        if ('symbol' in data) data.symbol = requested
        if ('ticker' in data) data.ticker = requested
        if (resolved !== requested && !('_engineSymbol' in data)) data._engineSymbol = resolved
      }
      return data
    } catch (err) {
      if (err.statusCode === 422) return null
      throw err
    }
  },

  // Ticker-specific endpoints
  async getTickerPerformance(symbol, window = '30d') {
    const { data, requested, resolved } = await engineFetchWithSymbolFallback(
      (s) => `/ticker/${encodeURIComponent(s)}/performance?window=${window}`,
      symbol
    )
    if (data && typeof data === 'object') {
      if ('symbol' in data) data.symbol = requested
      if ('ticker' in data) data.ticker = requested
      if (resolved !== requested && !('_engineSymbol' in data)) data._engineSymbol = resolved
    }
    return data
  },

  // Market data endpoints for Orders.jsx
  async getMarketDataCore() {
    return engineFetch('/api/market-data/core', { signal: AbortSignal.timeout(20_000) })
  },
  async syncMarketDataCoverage(symbols, { intradaySymbols } = {}) {
    const body = intradaySymbols ? { symbols, intraday_symbols: intradaySymbols } : { symbols }
    return engineFetch('/api/market-data/coverage', { method: 'PUT', body: JSON.stringify(body), signal: AbortSignal.timeout(20_000) })
  },
  async getMarketDataObservations(symbols) {
    return engineFetch(`/api/market-data/observations?symbols=${encodeURIComponent(symbols.join(','))}`, { signal: AbortSignal.timeout(20_000) })
  },

  async getTickers(search = '') {
    const query = search ? `?q=${encodeURIComponent(search)}&tenant_id=default` : '?tenant_id=default'
    return engineFetch(`/api/tickers${query}`)
  },

  async getQuote(symbol) {
    const { data, requested, resolved } = await engineFetchWithSymbolFallback(
      (s) => `/api/quote/${encodeURIComponent(s)}?tenant_id=default`,
      symbol
    )
    if (data && typeof data === 'object') {
      if ('symbol' in data) data.symbol = requested
      if ('ticker' in data) data.ticker = requested
      if (resolved !== requested && !('_engineSymbol' in data)) data._engineSymbol = resolved
    }
    return data
  },

  async getHistory(symbol, range = '1Y', interval = '1D') {
    const { data, requested, resolved } = await engineFetchWithSymbolFallback(
      (s) => `/api/history/${encodeURIComponent(s)}?range=${range}&interval=${interval}&tenant_id=default`,
      symbol
    )
    if (data && typeof data === 'object' && resolved !== requested && !('_engineSymbol' in data)) data._engineSymbol = resolved
    return data
  },

  async getCandles(symbol, range = '1Y', interval = '1D') {
    const { data, requested, resolved } = await engineFetchWithSymbolFallback(
      (s) => `/api/candles/${encodeURIComponent(s)}?range=${range}&interval=${interval}&tenant_id=default`,
      symbol
    )
    if (data && typeof data === 'object' && resolved !== requested && !('_engineSymbol' in data)) data._engineSymbol = resolved
    return data
  },

  async getStats(symbol) {
    const { data, requested, resolved } = await engineFetchWithSymbolFallback(
      (s) => `/api/stats/${encodeURIComponent(s)}?tenant_id=default`,
      symbol
    )
    if (data && typeof data === 'object') {
      if ('symbol' in data) data.symbol = requested
      if ('ticker' in data) data.ticker = requested
      if (resolved !== requested && !('_engineSymbol' in data)) data._engineSymbol = resolved
    }
    return data
  },

  async getCompany(symbol) {
    const { data, requested, resolved } = await engineFetchWithSymbolFallback(
      (s) => `/api/company/${encodeURIComponent(s)}?tenant_id=default`,
      symbol
    )
    if (data && typeof data === 'object') {
      if ('symbol' in data) data.symbol = requested
      if ('ticker' in data) data.ticker = requested
      if (resolved !== requested && !('_engineSymbol' in data)) data._engineSymbol = resolved
    }
    return data
  },

  // Research endpoints (direct proxy to engine)
  async getTickerAccuracy(symbol) {
    const { data, requested, resolved } = await engineFetchWithSymbolFallback(
      (s) => `/api/ticker/${encodeURIComponent(s)}/accuracy?tenant_id=default`,
      symbol
    )
    if (data && typeof data === 'object') {
      if ('symbol' in data) data.symbol = requested
      if ('ticker' in data) data.ticker = requested
      if (resolved !== requested && !('_engineSymbol' in data)) data._engineSymbol = resolved
    }
    return data
  },

  async getTickerAttribution(symbol) {
    const { data, requested, resolved } = await engineFetchWithSymbolFallback(
      (s) => `/api/ticker/${encodeURIComponent(s)}/attribution?tenant_id=default`,
      symbol
    )
    if (data && typeof data === 'object') {
      if ('symbol' in data) data.symbol = requested
      if ('ticker' in data) data.ticker = requested
      if (resolved !== requested && !('_engineSymbol' in data)) data._engineSymbol = resolved
    }
    return data
  },

  async getPredictionContext(predictionId) {
    const id = String(predictionId ?? '').trim()
    if (!id) {
      const err = new Error('prediction_id is required')
      err.statusCode = 400
      throw err
    }
    return engineFetch(`/api/predictions/${encodeURIComponent(id)}/context?tenant_id=default`)
  },

  // Stock page bootstrap (/api/engine/ticker/:symbol/dashboard). It does not request a
  // recommendation: the page never rendered one, and Alpha Engine's recommendations are a retired,
  // suppressed surface (AE_TP_UTILIZATION_AUDIT_2026-12-07 §5.4).
  async getBootstrapData(symbol, range = '1Y', interval = '1D') {
    try {
      const [quote, stats, company, history, regime] = await Promise.all([
        this.getQuote(symbol).catch(() => null),
        this.getStats(symbol).catch(() => null),
        this.getCompany(symbol).catch(() => null),
        this.getHistory(symbol, range, interval).catch(() => null),
        this.getRegime(symbol).catch(() => null)
      ])

      return {
        quote,
        stats,
        company,
        history,
        regime,
        alpha: null
      }
    } catch (error) {
      console.error(`Failed to load bootstrap data for ${symbol}:`, error)
      return null
    }
  },

  // Recommendations endpoints
  async getRecommendationsLatest(limit = 10, mode = 'balanced', preference = 'absolute') {
    const query = `?limit=${limit}&mode=${mode}&preference=${preference}&tenant_id=default`
    const data = await engineFetch(`/api/recommendations/latest${query}`)
    return normalizeRecommendationsPayload(data)
  },

}

// P4: count the reads actually made (observed consumption; see engineReadMeter.js). Results are unchanged.
meterClient(engineClient)

// Best-effort boot warm-up: the API can start before the engine. Retry only
// unfinished entries, with bounded backoff; never report swallowed quote failures
// as a successfully primed cache.
export async function warmCache({
  attempts = 10,
  retryDelayMs = 2000,
  sleep = ms => new Promise(resolve => {
    const timer = setTimeout(resolve, ms)
    timer.unref?.()
  }),
} = {}) {
  const majors = ['SPY', 'QQQ', 'IWM', 'AAPL', 'MSFT', 'GOOGL', 'AMZN', 'TSLA', 'NVDA', 'META']
  const pending = new Map([
    ...majors.map(ticker => [ticker, () => engineClient.getQuote(ticker)]),
  ])
  for (let attempt = 1; attempt <= attempts; attempt++) {
    try {
      const health = await engineClient.getHealth({ signal: AbortSignal.timeout(5000) })
      if (health?.status !== 'ok') throw new Error('Alpha Engine is not ready')
      await Promise.all([...pending].map(async ([key, prime]) => {
        try {
          await prime()
          pending.delete(key)
        } catch {
          // Keep this entry pending; successful entries are not fetched again.
        }
      }))
      if (!pending.size) {
        console.log('[cache_warm] Complete')
        return true
      }
      console.warn(`[cache_warm] Attempt ${attempt}/${attempts}: pending ${[...pending.keys()].join(', ')}`)
    } catch {
      console.warn(`[cache_warm] Attempt ${attempt}/${attempts}: waiting for Alpha Engine readiness`)
    }
    if (attempt < attempts) await sleep(Math.min(retryDelayMs * 2 ** (attempt - 1), 30000))
  }
  console.warn('[cache_warm] Retry budget exhausted; request-time cache loading remains available')
  return false
}

// Get cache metrics for monitoring
export function getCacheMetrics() {
  return { ...cacheMetrics }
}

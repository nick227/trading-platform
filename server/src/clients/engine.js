import { engineAvailability } from '../services/alphaEngineSessions.js'
import { meterClient } from './engineReadMeter.js'
import prisma from '../loaders/prisma.js'
import { BoundedCache } from '../utils/boundedCache.js'

const ENGINE_URL = process.env.ENGINE_URL ?? 'http://localhost:8090'
const INTERNAL_READ_KEY = process.env.INTERNAL_READ_KEY
const ENGINE_FETCH_TIMEOUT_MS = Number(process.env.ENGINE_FETCH_TIMEOUT_MS ?? 15_000)
const MIN_PRICE_CAP_RECOMMENDATIONS = 10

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

// Shared rankings cache to prevent duplicate upstream calls
// Strategy: Always fetch limit=50 from upstream (cost is same as limit=5)
// Cache the full result and slice for smaller requests
const rankingsCache = new BoundedCache({ maxSize: 100, defaultTtlMs: 300_000 })
const RANKINGS_CACHE_TTL_MS = 30_000
const RANKINGS_STALE_TTL_MS = 60_000 // Allow stale data for 60s while revalidating
const RANKINGS_EMERGENCY_STALE_MS = 300_000 // 5 min emergency fallback
const RANKINGS_CACHE_FETCH_LIMIT = 50

// Ticker → ranked predictionId index for bot research decisions (whole target universe).
const researchIndexCache = new BoundedCache({ maxSize: 1000, defaultTtlMs: Number(process.env.RESEARCH_INDEX_TTL_MS ?? 30_000) })
const RESEARCH_INDEX_TTL_MS = Number(process.env.RESEARCH_INDEX_TTL_MS ?? 30_000)

// Separate cache for movers with different TTL
const moversCache = new Map()
const MOVERS_CACHE_TTL_MS = 30_000
const MOVERS_STALE_TTL_MS = 60_000

// Separate cache for quotes with shorter TTL (more time-sensitive)
const quotesCache = new Map()
const QUOTES_CACHE_TTL_MS = 5_000
const QUOTES_STALE_TTL_MS = 15_000

// Add jitter to TTL to prevent synchronized expiry
function addJitter(baseTtlMs, jitterPct = 0.16) {
  const jitterMs = baseTtlMs * jitterPct
  const randomJitter = (Math.random() - 0.5) * 2 * jitterMs
  return baseTtlMs + randomJitter
}

// In-flight promise deduplication to prevent cache stampede
const inFlightRankings = new Map()

// Cache metrics tracking
const cacheMetrics = {
  rankings: { hit: 0, stale: 0, emergency: 0, miss: 0, dedupe: 0, error: 0 },
  movers: { hit: 0, stale: 0, miss: 0, error: 0 },
  quotes: { hit: 0, stale: 0, miss: 0, error: 0 }
}

function getRankingsCacheKey(maxFragility) {
  return `rankings:${maxFragility ?? 'null'}`
}

function getCachedRankings(maxFragility, allowStale = false, allowEmergency = false) {
  const key = getRankingsCacheKey(maxFragility)
  const entry = rankingsCache.get(key)
  if (!entry) return null

  const now = Date.now()
  const isFresh = now < entry.expiresAt
  const isStale = now < entry.expiresAt + RANKINGS_STALE_TTL_MS
  const isEmergency = now < entry.expiresAt + RANKINGS_EMERGENCY_STALE_MS

  if (isFresh) {
    return { data: entry.data, isStale: false, isEmergency: false }
  }

  if (isStale && allowStale) {
    return { data: entry.data, isStale: true, isEmergency: false }
  }

  if (isEmergency && allowEmergency) {
    return { data: entry.data, isStale: true, isEmergency: true }
  }

  // Expired beyond emergency window
  rankingsCache.delete(key)
  return null
}

function setCachedRankings(maxFragility, data) {
  const key = getRankingsCacheKey(maxFragility)
  rankingsCache.set(key, {
    data,
    expiresAt: Date.now() + addJitter(RANKINGS_CACHE_TTL_MS)
  })
  if (rankingsCache.size > 10) {
    const keys = Array.from(rankingsCache.keys())
    keys.slice(0, 3).forEach(k => rankingsCache.delete(k))
  }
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

function toNumber(value) {
  const num = typeof value === 'number' ? value : Number(value)
  return Number.isFinite(num) ? num : null
}

function recommendationSymbol(rec) {
  return String(rec?.ticker ?? rec?.symbol ?? '').toUpperCase()
}

function extractTickerValue(row) {
  return String(row?.ticker ?? row?.symbol ?? row?.tkr ?? '').toUpperCase()
}

async function getDiscoveryFallbackRows({ capNum, mode, targetCount, seen }) {
  if (!Number.isFinite(capNum) || targetCount <= 0) return []

  let rows = []
  try {
    rows = await prisma.$queryRaw`
      SELECT
        ds.symbol,
        ds.name,
        ds.marketCap,
        ds.avgVolume,
        ds.isTradable,
        ds.untradableReason,
        lq.last AS livePrice,
        lq.changePct AS liveChangePct,
        lq.updatedAt AS quoteUpdatedAt
      FROM DiscoverySymbol ds
      INNER JOIN LiveQuote lq ON lq.ticker COLLATE utf8mb4_unicode_ci = ds.symbol COLLATE utf8mb4_unicode_ci
      WHERE lq.last IS NOT NULL
        AND lq.last <= ${capNum}
      ORDER BY ds.isTradable DESC, ds.avgVolume DESC, ds.marketCap DESC, lq.updatedAt DESC
      LIMIT ${targetCount * 4}
    `
  } catch {
    return []
  }

  const fallbackRows = []
  for (const row of rows) {
    if (fallbackRows.length >= targetCount) break
    const ticker = String(row.symbol ?? '').toUpperCase()
    if (!ticker || seen.has(ticker)) continue
    const price = toNumber(row.livePrice)
    if (price === null || price > capNum) continue

    fallbackRows.push({
      ticker,
      symbol: ticker,
      action: 'WATCH',
      confidence: null,
      score: null,
      entryZone: null,
      referencePrice: price,
      actionable: false,
      successProbability: null,
      confidenceMethodology: { status: 'unavailable', method: 'not_calibrated' },
      suppressionReasons: ['RESEARCH_FALLBACK'],
      priceCap: capNum,
      mode,
      asOf: row.quoteUpdatedAt ? new Date(row.quoteUpdatedAt).toISOString() : new Date().toISOString(),
      source: 'discovery_universe',
      isTradable: Boolean(row.isTradable),
      untradableReason: row.untradableReason ?? null,
      name: row.name ?? null,
      marketCap: row.marketCap ?? null,
      avgVolume: row.avgVolume ?? null,
      dailyChangePct: toNumber(row.liveChangePct)
    })
    seen.add(ticker)
  }

  return fallbackRows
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

  /** Declared research-data/v1 table catalog. Read-only. */
  async getResearchDataCatalog() {
    return engineFetch('/api/research-data/catalog')
  },

  /** Research input freshness report. Read-only. */
  async getResearchDataFreshness() {
    return engineFetch('/api/research-data/freshness')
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

  /** Prediction scoreboard summary. Read-only. */
  async getPredictionsScoreboard(params = {}) {
    const search = new URLSearchParams()
    for (const [key, value] of Object.entries(params)) {
      if (value !== undefined && value !== null && value !== '') search.set(key, String(value))
    }
    const query = search.toString()
    return engineFetch(`/api/predictions/scoreboard${query ? `?${query}` : ''}`)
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

  async getTopRankings(limit = 20, maxFragility = null) {
    // Use base cache key (null) for all requests - filter locally
    const baseCacheKey = getRankingsCacheKey(null)

    // Check for stale cache first (stale-while-revalidate)
    const cached = getCachedRankings(null, true)
    if (cached) {
      let rankings = Array.isArray(cached.data.rankings) ? cached.data.rankings : []

      // Apply fragility filter locally if specified
      if (maxFragility !== null && maxFragility !== undefined && Number.isFinite(Number(maxFragility))) {
        const fragilityThreshold = Number(maxFragility)
        rankings = rankings.filter(r => {
          const fragility = Number(r?.fragility ?? r?.fragility_score ?? 0)
          return fragility <= fragilityThreshold
        })
        console.log(`[getTopRankings] LOCAL FILTER limit=${limit} maxFragility=${maxFragility} filtered=${rankings.length}/${cached.data.rankings?.length}`)
      }

      // Slice to requested limit
      const sliced = {
        ...cached.data,
        rankings: rankings.slice(0, limit)
      }
      console.log(`[getTopRankings] CACHE ${cached.isStale ? 'STALE' : 'HIT'} limit=${limit} maxFragility=${maxFragility}`)

      // Track metrics
      if (cached.isEmergency) {
        cacheMetrics.rankings.emergency++
      } else if (cached.isStale) {
        cacheMetrics.rankings.stale++
      } else {
        cacheMetrics.rankings.hit++
      }

      // If stale, trigger background refresh without waiting
      if (cached.isStale && !inFlightRankings.has(baseCacheKey)) {
        const refreshPromise = (async () => {
          try {
            const t0 = Date.now()
            // Always fetch base rankings (no fragility filter)
            const result = await engineFetch(`/ranking/top?limit=${RANKINGS_CACHE_FETCH_LIMIT}`)
            const t1 = Date.now()
            console.log(`[getTopRankings] BACKGROUND REFRESH total=${t1 - t0}ms`)
            setCachedRankings(null, result)
          } catch (error) {
            cacheMetrics.rankings.error++
            console.error('[getTopRankings] Background refresh failed:', error.message)
          } finally {
            inFlightRankings.delete(baseCacheKey)
          }
        })()

        inFlightRankings.set(baseCacheKey, refreshPromise)
      }

      return sliced
    }

    // Check if there's already an in-flight request for base cache
    if (inFlightRankings.has(baseCacheKey)) {
      console.log(`[getTopRankings] IN-FLIGHT DEDUPE limit=${limit} maxFragility=${maxFragility}`)
      cacheMetrics.rankings.dedupe++
      const result = await inFlightRankings.get(baseCacheKey)

      // Apply fragility filter locally if specified
      let rankings = Array.isArray(result.rankings) ? result.rankings : []
      if (maxFragility !== null && maxFragility !== undefined && Number.isFinite(Number(maxFragility))) {
        const fragilityThreshold = Number(maxFragility)
        rankings = rankings.filter(r => {
          const fragility = Number(r?.fragility ?? r?.fragility_score ?? 0)
          return fragility <= fragilityThreshold
        })
        console.log(`[getTopRankings] LOCAL FILTER limit=${limit} maxFragility=${maxFragility} filtered=${rankings.length}/${result.rankings?.length}`)
      }

      return {
        ...result,
        rankings: rankings.slice(0, limit)
      }
    }

    // Not cached and no in-flight request - fetch base rankings (no fragility filter)
    const t0 = Date.now()
    const fetchPromise = (async () => {
      try {
        // Always fetch base rankings without fragility filter
        const result = await engineFetch(`/ranking/top?limit=${RANKINGS_CACHE_FETCH_LIMIT}`)
        const t1 = Date.now()
        console.log(`[getTopRankings] CACHE MISS total=${t1 - t0}ms`)
        cacheMetrics.rankings.miss++

        // Cache the base result
        setCachedRankings(null, result)

        // Apply fragility filter locally if specified
        let rankings = Array.isArray(result.rankings) ? result.rankings : []
        if (maxFragility !== null && maxFragility !== undefined && Number.isFinite(Number(maxFragility))) {
          const fragilityThreshold = Number(maxFragility)
          rankings = rankings.filter(r => {
            const fragility = Number(r?.fragility ?? r?.fragility_score ?? 0)
            return fragility <= fragilityThreshold
          })
          console.log(`[getTopRankings] LOCAL FILTER limit=${limit} maxFragility=${maxFragility} filtered=${rankings.length}/${result.rankings?.length}`)
        }

        // Slice to requested limit
        const sliced = {
          ...result,
          rankings: rankings.slice(0, limit)
        }
        return sliced
      } catch (error) {
        cacheMetrics.rankings.error++
        console.error('[getTopRankings] Fetch failed:', error.message)
        throw error
      } finally {
        // Clean up in-flight promise when done
        inFlightRankings.delete(baseCacheKey)
      }
    })()

    inFlightRankings.set(baseCacheKey, fetchPromise)
    return fetchPromise
  },

  async getRankingMovers(limit = 50) {
    return engineFetch(`/ranking/movers?limit=${limit}`)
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

  // Admission monitoring
  async getAdmissionChanges(hours = 24) {
    return engineFetch(`/admission/changes?hours=${hours}`)
  },

  // Market data endpoints for Orders.jsx
  async getMarketDataCore() {
    return engineFetch('/api/market-data/core', { signal: AbortSignal.timeout(20_000) })
  },
  async syncMarketDataCoverage(symbols) {
    return engineFetch('/api/market-data/coverage', { method: 'PUT', body: JSON.stringify({ symbols }), signal: AbortSignal.timeout(20_000) })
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

  async getConsensusSignals(symbol) {
    const { data, requested, resolved } = await engineFetchWithSymbolFallback(
      (s) => `/api/consensus/signals?ticker=${encodeURIComponent(s)}&tenant_id=default`,
      symbol
    )
    if (data && typeof data === 'object' && resolved !== requested && !('_engineSymbol' in data)) data._engineSymbol = resolved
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

  // Combined dashboard data
  async getDashboardData() {
    const [health, topRankings, movers, admission] = await Promise.all([
      this.checkHealth(),
      this.getTopRankings(10),
      this.getRankingMovers(20),
      this.getAdmissionChanges(12)
    ])

    return {
      health,
      topRankings,
      movers,
      admission,
      lastUpdated: new Date().toISOString()
    }
  },

  // Recommendations endpoints
  async getRecommendationsLatest(limit = 10, mode = 'balanced', preference = 'absolute') {
    const query = `?limit=${limit}&mode=${mode}&preference=${preference}&tenant_id=default`
    const data = await engineFetch(`/api/recommendations/latest${query}`)
    return normalizeRecommendationsPayload(data)
  },

  async getBestRecommendation(mode = 'balanced', preference = 'absolute') {
    const query = `?mode=${mode}&preference=${preference}&tenant_id=default`
    const data = await engineFetch(`/api/recommendations/best${query}`)
    return normalizeRecommendationsPayload(data)
  },

  async getTickerRecommendation(symbol, mode = 'balanced') {
    return engineFetch(`/api/recommendations/${encodeURIComponent(symbol)}?mode=${mode}&tenant_id=default`)
  },

  async getBatchRecommendations(tickers, mode = 'balanced') {
    if (!tickers || tickers.length === 0) return {}
    
    const tickerList = Array.isArray(tickers) ? tickers.join(',') : tickers
    return engineFetch(`/api/recommendations/batch?tickers=${encodeURIComponent(tickerList)}&mode=${mode}&tenant_id=default`)
  },

  // Price-capped recommendations (derived from canonical rankings cache)
  async getRecommendationsUnder(priceCap, mode = 'balanced', limit = 25, preference = null) {
    const capNum = toNumber(priceCap)
    const targetCount = Math.min(limit, MIN_PRICE_CAP_RECOMMENDATIONS)

    if (!Number.isFinite(capNum)) {
      return { recommendations: [], meta: { targetCount, returnedCount: 0, complete: false, reason: 'invalid_price_cap' } }
    }

    // Try upstream first for engine-native recommendations
    const params = new URLSearchParams()
    params.set('mode', mode)
    params.set('limit', String(limit))
    if (preference) params.set('preference', preference)
    params.set('tenant_id', 'default')

    let normalized = { recommendations: [] }
    try {
      const data = await engineFetch(`/api/recommendations/under/${encodeURIComponent(String(priceCap))}?${params.toString()}`)
      normalized = normalizeRecommendationsPayload(data)
    } catch {
      // Engine unavailable - fall back to deriving from cached rankings
    }

    const existing = Array.isArray(normalized.recommendations) ? normalized.recommendations : []

    // If upstream returned enough results, return them
    if (existing.length >= targetCount) {
      return {
        ...normalized,
        recommendations: existing.slice(0, limit),
        meta: {
          targetCount,
          returnedCount: existing.length,
          liveOnly: normalized.qualityStatus?.status === 'healthy',
          complete: true,
          source: 'engine_native'
        }
      }
    }

    // Derive from canonical rankings cache (in-flight dedup + stale-while-revalidate)
    const seen = new Set(existing.map(recommendationSymbol).filter(Boolean))
    let rankingRows = []
    try {
      // Fetch from canonical cache - this triggers in-flight dedup if multiple calls happen
      const rankingsPayload = await this.getTopRankings(RANKINGS_CACHE_FETCH_LIMIT)
      rankingRows = Array.isArray(rankingsPayload?.rankings) ? rankingsPayload.rankings : []
    } catch {
      rankingRows = []
    }

    const derivedRows = []
    for (const row of rankingRows) {
      if (derivedRows.length + existing.length >= targetCount) break

      const ticker = String(row?.ticker ?? row?.symbol ?? '').toUpperCase()
      if (!ticker || seen.has(ticker)) continue

      const price = toNumber(row?.price ?? row?.last ?? row?.entry)
      if (price === null || price > capNum) continue

      derivedRows.push({
        ticker,
        symbol: ticker,
        action: 'WATCH',
        confidence: null,
        score: row?.score ?? null,
        entryZone: null,
        referencePrice: price,
        referencePriceAsOf: row?.asOf ?? row?.timestamp ?? null,
        actionable: false,
        successProbability: null,
        confidenceMethodology: { status: 'unavailable', method: 'not_calibrated' },
        qualityStatus: { status: 'suppressed', actionable: false, suppressionReasons: ['RESEARCH_FALLBACK'] },
        suppressionReasons: ['RESEARCH_FALLBACK'],
        priceCap: capNum,
        mode,
        asOf: row?.asOf ?? row?.timestamp ?? null,
        source: 'canonical_rankings'
      })
      seen.add(ticker)
    }

    const merged = [...existing, ...derivedRows].slice(0, limit)
    const returnedCount = merged.length
    const shortfall = Math.max(0, targetCount - returnedCount)

    return {
      ...normalized,
      recommendations: merged,
      meta: {
        targetCount,
        returnedCount,
        liveOnly: false,
        complete: shortfall === 0,
        reason: shortfall > 0 ? 'insufficient_under_cap' : null,
        source: existing.length > 0 ? 'hybrid' : 'canonical_rankings'
      }
    }
  },

  // Active signals for trading derived strictly from verified recommendations.
  // Priority 1 requirement: Never interpret relative_priority rankings or movers as buy/sell instructions.
  // Fails closed on degraded, suppressed, or stale intelligence.
  async getActiveSignals() {
    let recommendationsPayload
    try {
      recommendationsPayload = await this.getRecommendationsLatest(10)
    } catch (err) {
      return []
    }

    if (!recommendationsPayload || typeof recommendationsPayload !== 'object') {
      return []
    }

    // Check intelligence confidence and pipeline gates
    const tier = recommendationsPayload.intelligenceConfidenceTier
    const pipelineSignals = recommendationsPayload.pipelineSignals
    const quality = recommendationsPayload.qualityStatus
    const evaluatedAt = Date.parse(quality?.evaluatedAt)
    const qualityAge = Date.now() - evaluatedAt
    const isHealthy = tier === 'full' && quality?.status === 'healthy' && quality?.actionable === true
      && quality?.suppressionReasons?.length === 0
      && pipelineSignals?.predictionPipelineActive === true
      && pipelineSignals?.serviceMode === 'normal'
      && pipelineSignals?.rankingsSuppressed !== true
      && Number.isFinite(qualityAge) && qualityAge >= 0 && qualityAge <= 60_000
    if (!isHealthy) {
      return []
    }

    const recs = Array.isArray(recommendationsPayload.recommendations)
      ? recommendationsPayload.recommendations
      : []

    return recs
      .map(rec => {
        // Consumer adapter boundary only: uncalibrated research is never an order signal.
        const probability = rec.successProbability
        const rowAge = Date.now() - Date.parse(rec.qualityStatus?.evaluatedAt)
        if (rec.actionable !== true || rec.qualityStatus?.status !== 'healthy'
          || rec.qualityStatus?.actionable !== true || rec.suppressionReasons?.length !== 0
          || rec.qualityStatus?.suppressionReasons?.length !== 0
          || !Number.isFinite(rowAge) || rowAge < 0 || rowAge > 60_000
          || rec.confidenceMethodology?.status !== 'available'
          || rec.confidenceMethodology?.method !== 'empirically_calibrated'
          || typeof probability !== 'number' || !Number.isFinite(probability)
          || probability < 0 || probability > 1) return null
        const rawAction = String(rec.action ?? '').toUpperCase().trim()
        // Never default an absent or ambiguous direction to 'buy'
        if (rawAction !== 'BUY' && rawAction !== 'SELL') {
          return null
        }

        const isBuy = rawAction === 'BUY'
        return {
          type: isBuy ? 'ENTRY' : 'EXIT',
          direction: isBuy ? 'buy' : 'sell',
          symbol: rec.ticker,
          confidence: probability,
          score: Number.isFinite(Number(rec.score)) ? Number(rec.score) : 0,
          reasons: Array.isArray(rec.thesis) ? rec.thesis : [],
          source: 'house_recommendation',
          entryZone: Array.isArray(rec.entryZone) ? rec.entryZone : null,
          horizon: rec.horizon ?? null,
          mode: rec.mode ?? 'balanced'
        }
      })
      .filter(Boolean)
      .sort((a, b) => b.confidence - a.confidence)
  },

  // Calendar events with distribution support
  async getCalendarEvents(month = null, limit = 50, distribution = 'uniform', minDays = 12) {
    const params = new URLSearchParams()
    if (month) params.set('month', month)
    params.set('limit', String(limit))
    params.set('distribution', distribution)
    params.set('min_days', String(minDays))
    params.set('tenant_id', 'default')

    return engineFetch(`/api/engine/calendar?${params.toString()}`)
  }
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
    ['rankings', () => engineClient.getTopRankings(50)],
    ['movers', () => engineClient.getRankingMovers(50)],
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

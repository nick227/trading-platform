/**
 * Bounded, versioned Evidence Gateway between TradeLoom agents/UI and Alpha Engine.
 *
 * Consumes Alpha Engine's published statistical outputs, Research Knowledge Registry,
 * historical base rates, market regimes, and portfolio risk — never recomputing math
 * or violating point-in-time cutoff boundaries.
 */
import { createHash } from 'node:crypto'
import { SUPPORTED_MARKET_RESEARCH_CONTRACTS } from '../agentAnalyticalContext.js'

export const ALPHA_EVIDENCE_GATEWAY_CONTRACT = 'tradeloom-alpha-evidence-gateway/v1'
export const ENGINE_LEDGER_PROVENANCE_CONTRACT = 'engine-ledger-provenance/v1'
export const SUPPORTED_KNOWLEDGE_CONTRACT = 'alpha-engine-research-knowledge/v1'

const SUPPORTED_CONTEXT_SET = new Set(SUPPORTED_MARKET_RESEARCH_CONTRACTS)
const SESSION = /^\d{4}-\d{2}-\d{2}$/
const SYMBOL = /^[A-Z][A-Z0-9.]{0,9}$/
const MAX_FINDINGS = 25
const MAX_POSITIONS = 40
const MAX_GATEWAY_BYTES = 14_000

const KNOWLEDGE_CATEGORIES = new Set([
  'directional_hypothesis',
  'price_range',
  'base_rates',
  'forward_strategy',
  'lab_experiment',
  'closed_path'
])
const KNOWLEDGE_STATUSES = new Set([
  'supported',
  'unsupported',
  'experimental',
  'closed',
  'calibration'
])

function validSession(value) {
  return typeof value === 'string' && SESSION.test(value) && !Number.isNaN(Date.parse(`${value}T00:00:00Z`))
}

function stable(value) {
  if (Array.isArray(value)) return value.map(stable)
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.keys(value).sort().map(k => [k, stable(value[k])]))
  }
  return value
}

function hashPayload(value) {
  return createHash('sha256').update(JSON.stringify(stable(value))).digest('hex')
}

function shiftSession(session, days) {
  const d = new Date(`${session}T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() - days)
  return d.toISOString().slice(0, 10)
}

function buildConsoleFallbackKnowledge(summary, { asOfSession = null, category = null, status = null } = {}) {
  const cutoff = asOfSession ? `${asOfSession}T23:59:59.999Z` : null
  const findings = []
  const lab = summary?.research_lab
  const labLast = lab?.panel?.last
  if (lab && (!asOfSession || !labLast || String(labLast) <= asOfSession)) {
    for (const h of lab.hypotheses || []) {
      const supported = Boolean(h.supported)
      findings.push({
        id: `pit:${h.id}`,
        category: 'directional_hypothesis',
        title: `${h.id}: ${h.name}`,
        status: supported ? 'supported' : 'unsupported',
        evidence_kind: h.evidence || 'historical_simulation',
        horizon_sessions: h.horizon_sessions ?? null,
        sample: { dates: h.dates ?? null, nonoverlapping_dates: h.nonoverlapping_dates ?? null },
        metrics: {
          rank_ic: h.rank_ic ?? null,
          ic_t_nw: h.ic_t_nw ?? null,
          p_holm: h.p_holm ?? null,
          min_detectable_ic_80pct_power: h.min_detectable_ic_80pct_power ?? null
        },
        limitations: ['Survivorship-free historical panel simulation, not live trading.'],
        source_ref: `alpha-engine:pit-findings:${h.id}`
      })
    }
  }
  const ranges = summary?.price_range_forecasts || {}
  for (const evKind of ['historical_simulation', 'forward']) {
    for (const row of ranges[evKind] || []) {
      if (cutoff && row.computed_at && String(row.computed_at) > cutoff) continue
      const h = row.horizon_sessions
      findings.push({
        id: `range:prod_${evKind}_${h}s`,
        category: 'price_range',
        title: `Production ${h}-session price range (${evKind})`,
        status: 'calibration',
        evidence_kind: evKind,
        horizon_sessions: h,
        sample: { forecasts: row.forecasts ?? null, dates: row.test_dates ?? row.forecast_dates ?? null },
        metrics: {
          coverage80: row.coverage80 ?? null,
          coverage80_ci95: row.coverage80_ci95 ?? null,
          coverage50: row.coverage50 ?? null,
          mean_width80_pct: row.mean_width80_pct ?? null,
          calibration_status: row.status ?? null
        },
        limitations: ['Pooled across the forecast universe; not ticker-specific.'],
        source_ref: `alpha-engine:price-range:prod:${evKind}:${h}s`
      })
    }
  }
  for (const row of summary?.strategy_effectiveness?.forward || []) {
    if (cutoff && row.computed_at && String(row.computed_at) > cutoff) continue
    const validated = Boolean(row.verified)
    findings.push({
      id: `forward:${row.strategy}:${row.horizon}`,
      category: 'forward_strategy',
      title: `${row.strategy} (${row.horizon})`,
      status: validated ? 'supported' : 'experimental',
      evidence_kind: 'forward',
      horizon_sessions: null,
      sample: { n: row.n ?? null, window: row.window ?? null },
      metrics: {
        hit_rate: row.hit_rate ?? null,
        baseline_hit_rate: row.baseline_always_up ?? null,
        mean_excess_return: row.mean_excess_vs_spy ?? null,
        reason: row.validation ?? null
      },
      limitations: validated ? [] : ['Unvalidated forward evaluation.'],
      source_ref: `alpha-engine:forward-strategy:${row.strategy}:${row.horizon}`
    })
  }
  const filtered = findings.filter(
    f => (!category || f.category === category) && (!status || f.status === status)
  )
  const directional = findings.filter(f => f.category === 'directional_hypothesis')
  return {
    contract: SUPPORTED_KNOWLEDGE_CONTRACT,
    fallback: 'console_summary',
    as_of_session: asOfSession,
    summary: {
      total_findings: filtered.length,
      directional_hypotheses_tested: directional.length,
      directional_hypotheses_supported: directional.filter(f => f.status === 'supported').length,
      forward_strategies_validated: (summary?.headline?.items || []).length
    },
    findings: filtered,
    calibrated_ranges: { production_calibration: ranges },
    base_rates: null,
    experiments: { holdout_governance: null, family_trials: [], closed_paths: [], recent_runs: [] },
    data_quality: lab?.data_quality || null,
    limitations: ['Fallback projection from /api/console/summary; lab ledger snapshot unavailable.']
  }
}

function compactFinding(item) {
  return {
    id: item.id,
    category: item.category,
    title: item.title,
    status: item.status,
    evidence_kind: item.evidence_kind,
    horizon_sessions: item.horizon_sessions ?? null,
    sample: item.sample ?? null,
    metrics: item.metrics ?? null,
    limitations: Array.isArray(item.limitations) ? item.limitations.slice(0, 3) : [],
    source_ref: item.source_ref
  }
}

function fitKnowledgeBudget(core, findingsList) {
  let slice = findingsList
  while (slice.length > 0) {
    const candidate = { ...core, findings: slice, truncated: slice.length < findingsList.length }
    if (Buffer.byteLength(JSON.stringify(candidate), 'utf8') <= MAX_GATEWAY_BYTES) return candidate
    slice = slice.slice(0, Math.max(0, slice.length - 3))
  }
  return { ...core, findings: [], truncated: findingsList.length > 0 }
}

/**
 * Read Alpha Engine's Canonical Research Knowledge Registry with bounded payload size.
 */
export async function readResearchKnowledge(engine, {
  asOfSession = null,
  category = null,
  status = null,
  limit = MAX_FINDINGS
} = {}) {
  if (asOfSession !== null && !validSession(asOfSession)) {
    throw new Error('Invalid asOfSession for research knowledge lookup')
  }
  if (category !== null && !KNOWLEDGE_CATEGORIES.has(category)) {
    throw new Error('Invalid knowledge category filter')
  }
  if (status !== null && !KNOWLEDGE_STATUSES.has(status)) {
    throw new Error('Invalid knowledge status filter')
  }
  const boundedLimit = Math.max(1, Math.min(MAX_FINDINGS, Number.isInteger(limit) ? limit : MAX_FINDINGS))

  let raw = null
  let fallback = null
  if (engine?.getResearchKnowledge) {
    try {
      raw = await engine.getResearchKnowledge({
        ...(asOfSession ? { as_of: asOfSession } : {}),
        ...(category ? { category } : {}),
        ...(status ? { status } : {})
      })
    } catch (error) {
      if (![404, 501].includes(error?.statusCode) || !engine?.getResearchConsole) throw error
    }
  }
  if (!raw) {
    if (!engine?.getResearchConsole) {
      return {
        gatewayContract: ALPHA_EVIDENCE_GATEWAY_CONTRACT,
        recordType: 'research_knowledge',
        status: 'unavailable',
        reason: 'research_knowledge_unavailable'
      }
    }
    const summary = await engine.getResearchConsole('summary')
    raw = buildConsoleFallbackKnowledge(summary, { asOfSession, category, status })
    fallback = 'console_summary'
  }
  if (raw?.contract !== SUPPORTED_KNOWLEDGE_CONTRACT) {
    return {
      gatewayContract: ALPHA_EVIDENCE_GATEWAY_CONTRACT,
      recordType: 'research_knowledge',
      status: 'unavailable',
      reason: 'unsupported_knowledge_contract'
    }
  }

  const allFindings = Array.isArray(raw.findings) ? raw.findings.map(compactFinding) : []
  const core = {
    gatewayContract: ALPHA_EVIDENCE_GATEWAY_CONTRACT,
    recordType: 'research_knowledge',
    status: 'available',
    sourceContract: raw.contract,
    ...(fallback ? { fallback } : {}),
    asOfSession: asOfSession ?? raw.as_of_session ?? null,
    summary: raw.summary || null,
    totalAvailableFindings: allFindings.length,
    holdoutGovernance: raw.experiments?.holdout_governance || null,
    closedPaths: (raw.experiments?.closed_paths || []).slice(0, 10),
    limitations: Array.isArray(raw.limitations) ? raw.limitations.slice(0, 6) : []
  }
  const fitted = fitKnowledgeBudget(core, allFindings.slice(0, boundedLimit))
  const contentHash = hashPayload(fitted)
  return {
    ...fitted,
    contentHash,
    provenance: {
      sourceKind: 'engine',
      sourceRef: `alpha-engine:knowledge:${asOfSession || 'latest'}:${category || 'all'}:${status || 'all'}`,
      evidenceKind: 'historical_simulation',
      observedAt: raw.generated_at || null
    }
  }
}

/**
 * Read dated historical base rates + calibrated price ranges for a symbol from research-context v1.2.
 */
export async function readHistoricalBaseRates(engine, symbol, { asOfSession } = {}) {
  const ticker = String(symbol || '').trim().toUpperCase()
  if (!SYMBOL.test(ticker) || !validSession(asOfSession)) {
    throw new Error('Valid symbol and asOfSession required for historical base rates')
  }
  if (!engine?.getMarketResearchContext) {
    return { gatewayContract: ALPHA_EVIDENCE_GATEWAY_CONTRACT, recordType: 'base_rates', symbol: ticker, asOfSession, status: 'unavailable', reason: 'engine_unavailable' }
  }
  const ctx = await engine.getMarketResearchContext(ticker, asOfSession)
  if (!SUPPORTED_CONTEXT_SET.has(ctx?.contract) || ctx.symbol !== ticker || ctx.asOfSession !== asOfSession || ctx.status !== 'available') {
    return { gatewayContract: ALPHA_EVIDENCE_GATEWAY_CONTRACT, recordType: 'base_rates', symbol: ticker, asOfSession, status: 'unavailable', reason: 'dated_market_context_unavailable' }
  }
  if (!ctx.baseRates) {
    return {
      gatewayContract: ALPHA_EVIDENCE_GATEWAY_CONTRACT,
      recordType: 'base_rates',
      symbol: ticker,
      asOfSession,
      sourceContract: ctx.contract,
      status: 'unavailable',
      reason: 'base_rates_unavailable',
      limitations: Array.isArray(ctx.limitations) ? ctx.limitations : []
    }
  }

  const body = {
    gatewayContract: ALPHA_EVIDENCE_GATEWAY_CONTRACT,
    recordType: 'base_rates',
    symbol: ticker,
    asOfSession,
    sourceContract: ctx.contract,
    status: 'available',
    baseRates: ctx.baseRates,
    ...(ctx.priceRange ? { priceRange: ctx.priceRange } : {}),
    ...(ctx.rangeReliability ? { rangeReliability: ctx.rangeReliability } : {}),
    ...(ctx.marketState ? { marketState: ctx.marketState } : {}),
    ...(ctx.directionalSignal ? { directionalSignal: ctx.directionalSignal } : {}),
    ...(ctx.summary ? { summary: ctx.summary } : {}),
    limitations: Array.isArray(ctx.limitations) ? ctx.limitations : []
  }
  return {
    ...body,
    contentHash: hashPayload(body),
    provenance: {
      sourceKind: 'engine',
      sourceRef: `alpha-engine:base-rates:${ticker}:${asOfSession}`,
      evidenceKind: 'historical_simulation',
      observedAt: ctx.baseRates?.builtAt || null
    }
  }
}

/**
 * Read dated ticker regime and macro volatility context with strict as-of cutoff enforcement.
 */
export async function readMarketRegime(engine, symbol, { asOfSession, lookbackDays = 20 } = {}) {
  const ticker = String(symbol || '').trim().toUpperCase()
  const days = Number(lookbackDays)
  if (!SYMBOL.test(ticker) || !validSession(asOfSession) || !Number.isInteger(days) || days < 1 || days > 90) {
    throw new Error('Valid symbol, asOfSession, and lookbackDays (1..90) required')
  }
  if (!engine?.getMarketResearchContext) {
    return { gatewayContract: ALPHA_EVIDENCE_GATEWAY_CONTRACT, recordType: 'market_regime', symbol: ticker, asOfSession, status: 'unavailable', reason: 'engine_unavailable' }
  }
  const ctx = await engine.getMarketResearchContext(ticker, asOfSession)
  if (!SUPPORTED_CONTEXT_SET.has(ctx?.contract) || ctx.symbol !== ticker || ctx.asOfSession !== asOfSession || ctx.status !== 'available') {
    return { gatewayContract: ALPHA_EVIDENCE_GATEWAY_CONTRACT, recordType: 'market_regime', symbol: ticker, asOfSession, status: 'unavailable', reason: 'dated_market_context_unavailable' }
  }

  let recentHistory = []
  if (engine.getRegimeHistory) {
    try {
      const start = shiftSession(asOfSession, days)
      const hist = await engine.getRegimeHistory(ticker, start, asOfSession)
      const rows = Array.isArray(hist?.history) ? hist.history : Array.isArray(hist?.series) ? hist.series : []
      if (rows.some(r => String(r?.asOf || r?.date || '') > asOfSession)) {
        throw new Error('Future regime row rejected by cutoff guard')
      }
      recentHistory = rows.slice(-Math.min(days, 30))
    } catch (error) {
      if (error.message === 'Future regime row rejected by cutoff guard') throw error
      recentHistory = []
    }
  }

  const body = {
    gatewayContract: ALPHA_EVIDENCE_GATEWAY_CONTRACT,
    recordType: 'market_regime',
    symbol: ticker,
    asOfSession,
    sourceContract: ctx.contract,
    status: ctx.regime || ctx.marketState ? 'available' : 'unavailable',
    regime: ctx.regime || null,
    marketState: ctx.marketState || null,
    recentHistory,
    limitations: Array.isArray(ctx.limitations) ? ctx.limitations : []
  }
  return {
    ...body,
    contentHash: hashPayload(body),
    provenance: {
      sourceKind: 'engine',
      sourceRef: `alpha-engine:regime:${ticker}:${asOfSession}`,
      evidenceKind: 'market',
      observedAt: null
    }
  }
}

/**
 * Read calibrated portfolio range & concentration risk from POST /api/portfolio/risk.
 */
export async function readPortfolioRisk(engine, positions, { asOfSession = null } = {}) {
  if (asOfSession !== null && !validSession(asOfSession)) {
    throw new Error('Invalid asOfSession for portfolio risk')
  }
  if (!Array.isArray(positions) || positions.length === 0 || positions.length > MAX_POSITIONS) {
    throw new Error(`positions must contain 1..${MAX_POSITIONS} holdings`)
  }
  const seen = new Set()
  const normalized = positions.map(p => {
    const ticker = String(p?.ticker ?? p?.symbol ?? '').trim().toUpperCase()
    const shares = Number(p?.shares ?? p?.quantity)
    if (!SYMBOL.test(ticker) || !Number.isFinite(shares) || shares <= 0 || seen.has(ticker)) {
      throw new Error('Invalid portfolio position for risk calculation')
    }
    seen.add(ticker)
    return { ticker, shares }
  })
  if (!engine?.getPortfolioRisk) {
    return { gatewayContract: ALPHA_EVIDENCE_GATEWAY_CONTRACT, recordType: 'portfolio_risk', asOfSession, status: 'unavailable', reason: 'engine_unavailable' }
  }
  const res = await engine.getPortfolioRisk(normalized, asOfSession)
  const body = {
    gatewayContract: ALPHA_EVIDENCE_GATEWAY_CONTRACT,
    recordType: 'portfolio_risk',
    asOfSession: res?.asOfSession || asOfSession || null,
    sourceContract: res?.contract || 'alpha-engine-portfolio-risk/v1',
    status: res?.status || 'available',
    portfolioRange: res?.portfolioRange || res?.range || null,
    concentration: res?.concentration || null,
    positionsSummary: Array.isArray(res?.details?.positions)
      ? res.details.positions.slice(0, MAX_POSITIONS).map(p => ({
          ticker: p.ticker,
          weight: p.weight ?? null,
          unusualMove: p.unusualMove ?? null
        }))
      : [],
    limitations: Array.isArray(res?.limitations) ? res.limitations : []
  }
  return {
    ...body,
    contentHash: hashPayload(body),
    provenance: {
      sourceKind: 'engine',
      sourceRef: `alpha-engine:portfolio-risk:${body.asOfSession || 'latest'}:${normalized.map(p => p.ticker).sort().join(',')}`.slice(0, 300),
      evidenceKind: 'evaluation',
      observedAt: null
    }
  }
}

/**
 * Format any gateway record into the exact engine-ledger-provenance/v1 shape
 * ready for Claude's researchLedger.recordEvidence({ ownerKind, ownerId, ... }).
 */
export function formatEngineEvidenceForLedger(record, { session = null } = {}) {
  if (!record || typeof record !== 'object') {
    throw new Error('Gateway record is required for ledger provenance formatting')
  }
  const effectiveSession = session || record.asOfSession || new Date().toISOString().slice(0, 10)
  if (!validSession(effectiveSession)) {
    throw new Error('Valid YYYY-MM-DD session required for ledger evidence provenance')
  }
  const sourceRef = String(
    record.provenance?.sourceRef ||
    record.source_ref ||
    `alpha-engine:${record.recordType || 'evidence'}:${record.symbol || 'global'}:${effectiveSession}`
  ).trim().slice(0, 300)

  let title = record.title
  if (!title) {
    if (record.recordType === 'base_rates') title = `Alpha Engine base rates & range context for ${record.symbol} (${effectiveSession})`
    else if (record.recordType === 'market_regime') title = `Alpha Engine market regime for ${record.symbol} (${effectiveSession})`
    else if (record.recordType === 'portfolio_risk') title = `Alpha Engine portfolio risk range (${effectiveSession})`
    else title = `Alpha Engine research knowledge snapshot (${effectiveSession})`
  }
  title = String(title).trim().slice(0, 300)

  const textSummary = typeof record.summary === 'string' ? record.summary : null
  const metaSummary = record.summary && typeof record.summary === 'object' ? record.summary : null
  const summary = String(
    textSummary ||
    (record.recordType === 'research_knowledge'
      ? `${metaSummary?.directional_hypotheses_supported ?? 0}/${metaSummary?.directional_hypotheses_tested ?? 0} directional hypotheses supported; ${metaSummary?.base_rate_std_dispersion_differences ?? 0} base-rate dispersion cells.`
      : record.recordType === 'market_regime'
        ? `Regime: ${record.regime?.regime || 'unknown'}; VIX: ${record.marketState?.vixClose ?? 'n/a'}.`
        : record.recordType === 'portfolio_risk'
          ? `Calibrated portfolio risk across ${record.positionsSummary?.length || 0} holdings.`
          : `Alpha Engine structured evidence (${record.sourceContract || record.gatewayContract}).`)
  ).trim().slice(0, 1200)

  return {
    provenanceContract: ENGINE_LEDGER_PROVENANCE_CONTRACT,
    sourceKind: 'engine',
    sourceRef,
    session: effectiveSession,
    title,
    summary,
    url: null,
    observedAt: record.provenance?.observedAt || null,
    contentHash: record.contentHash || hashPayload(record),
    evidenceKind: record.provenance?.evidenceKind || record.evidence_kind || 'historical_simulation',
    limitations: Array.isArray(record.limitations) ? record.limitations.slice(0, 6) : []
  }
}

// ── Commissioned laboratory (Antigravity, alpha-engine-experiment-request/v1) ─────────────────────
export const EXPERIMENT_REQUEST_CONTRACT = 'alpha-engine-experiment-request/v1'
export const LAB_RESULT_CONTRACT = 'alpha-engine-lab-result/v1'

/**
 * Pre-register and enqueue a bounded experiment. Alpha Engine validates the spec, forbids holdout,
 * deduplicates identical specs and enforces quotas. Returns { status: queued | deduplicated |
 * rejected | quota | unavailable, request?, reason? }.
 */
export async function commissionExperiment(engine, spec) {
  if (typeof engine?.submitExperimentRequest !== 'function') return { status: 'unavailable', reason: 'engine client has no laboratory' }
  try {
    const out = await engine.submitExperimentRequest({ ...spec, contract: EXPERIMENT_REQUEST_CONTRACT, stage: 'screen' })
    if (out?.deduplicated) return { status: 'deduplicated', request: out.request ?? null }
    return { status: 'queued', request: out?.request ?? out ?? null }
  } catch (error) {
    const reason = String(error.message ?? error).replace(/^Alpha Engine \d+: /, '').slice(0, 300)
    if (error.statusCode === 422) return { status: 'rejected', reason }
    if (error.statusCode === 429) return { status: 'quota', reason }
    return { status: 'unavailable', reason }
  }
}

/** Read a commissioned experiment; `result` is the signed summary once published. */
export async function readCommissionedExperiment(engine, requestId) {
  if (typeof engine?.getExperimentRequest !== 'function') return { status: 'unavailable' }
  try {
    const request = await engine.getExperimentRequest(requestId)
    return { status: 'available', request }
  } catch (error) {
    return { status: error.statusCode === 404 ? 'missing' : 'unavailable', reason: String(error.message ?? error).slice(0, 300) }
  }
}

// ── Read-only Laboratory Intelligence Helpers (for Claude research workflows) ───────────────────

async function boundedLabCall(fn, args, fallbackName) {
  if (typeof fn !== 'function') {
    return { gatewayContract: ALPHA_EVIDENCE_GATEWAY_CONTRACT, status: 'unavailable', reason: `${fallbackName} not configured`, holdoutUsed: false }
  }
  try {
    const raw = await fn(args)
    return {
      gatewayContract: ALPHA_EVIDENCE_GATEWAY_CONTRACT,
      sourceContract: raw?.contract ?? null,
      status: 'available',
      holdoutUsed: false,
      contentHash: hashPayload(raw),
      data: raw
    }
  } catch (error) {
    return {
      gatewayContract: ALPHA_EVIDENCE_GATEWAY_CONTRACT,
      status: error?.statusCode === 404 ? 'missing' : 'unavailable',
      reason: String(error?.message ?? error).slice(0, 300),
      holdoutUsed: false
    }
  }
}

export async function fetchResearchDiscoveries(engine, { category = null, verdict = null, lane = null, limit = 50 } = {}) {
  return boundedLabCall(engine?.getResearchDiscoveries, { category, verdict, lane, limit }, 'getResearchDiscoveries')
}

export async function fetchHistoricalAnalogs(engine, { mode = 'macro', symbol = 'SPY', asOfSession = null, horizon = 21, topK = 15 } = {}) {
  if (asOfSession && !validSession(asOfSession)) throw new Error(`Invalid asOfSession "${asOfSession}"`)
  return boundedLabCall(
    engine?.getResearchAnalogs,
    { mode, ticker: String(symbol || 'SPY').toUpperCase(), ...(asOfSession ? { as_of: asOfSession } : {}), horizon, top_k: topK },
    'getResearchAnalogs'
  )
}

export async function fetchFundamentalIntelligence(engine, { symbol = null, asOfSession = null } = {}) {
  if (asOfSession && !validSession(asOfSession)) throw new Error(`Invalid asOfSession "${asOfSession}"`)
  return boundedLabCall(
    engine?.getResearchFundamentals,
    { ...(symbol ? { ticker: String(symbol).toUpperCase() } : {}), ...(asOfSession ? { as_of: asOfSession } : {}), include_history: Boolean(symbol) },
    'getResearchFundamentals'
  )
}

export async function fetchIndustryResearch(engine, { sector = null, tickers = null } = {}) {
  return boundedLabCall(engine?.getResearchIndustries, { sector, tickers: Array.isArray(tickers) ? tickers.join(',') : tickers }, 'getResearchIndustries')
}

export async function fetchHorizonStatistics(engine, { entity = null, horizon = null } = {}) {
  return boundedLabCall(engine?.getResearchHorizons, { entity: entity ? String(entity).toUpperCase() : null, horizon }, 'getResearchHorizons')
}

export async function fetchMacroIntelligence(engine, { regimeType = null, asset = null, horizon = null } = {}) {
  return boundedLabCall(engine?.getResearchMacro, { regime_type: regimeType, asset, horizon }, 'getResearchMacro')
}

export async function fetchScientificGraph(engine, { nodeType = null, focusNode = null, family = null, status = null, depth = 1 } = {}) {
  return boundedLabCall(engine?.getResearchGraph, { node_type: nodeType, focus_node: focusNode, family, status, depth }, 'getResearchGraph')
}

export async function fetchResearchRecord(engine, recordId) {
  return boundedLabCall(engine?.getResearchRecord, recordId, 'getResearchRecord')
}

export async function fetchContradictions(engine, { kind = null, status = null, q = null } = {}) {
  return boundedLabCall(engine?.getResearchContradictions, { kind, status, q }, 'getResearchContradictions')
}

export async function fetchSyntheses(engine) {
  return boundedLabCall(engine?.getResearchSyntheses, undefined, 'getResearchSyntheses')
}

export async function fetchSynthesis(engine, synthesisId) {
  return boundedLabCall(engine?.getResearchSynthesis, synthesisId, 'getResearchSynthesis')
}

export async function fetchStockDirectory(engine) {
  return boundedLabCall(engine?.getResearchStocks, undefined, 'getResearchStocks')
}

export async function fetchStockDossier(engine, symbol, { asOfSession = null } = {}) {
  if (asOfSession && !validSession(asOfSession)) throw new Error(`Invalid asOfSession "${asOfSession}"`)
  return boundedLabCall(
    (args) => engine?.getResearchStockDossier?.(args.symbol, args.params),
    { symbol: String(symbol || 'SPY').toUpperCase(), params: asOfSession ? { as_of: asOfSession } : {} },
    'getResearchStockDossier'
  )
}

export async function fetchRefreshStatus(engine) {
  return boundedLabCall(engine?.getResearchRefreshStatus, undefined, 'getResearchRefreshStatus')
}

// ── Independent grading of expectation checks ───────────────────────────────────────────────────

export const CHECK_GRADES_CONTRACT = 'alpha-engine-check-grades/v1'
/** Alpha Engine grades horizons up to this many sessions and rejects a batch containing a longer one. */
export const MAX_GRADED_HORIZON = 252
export const MAX_GRADE_BATCH = 100
const num = v => (typeof v === 'number' && Number.isFinite(v) ? v : null)

/**
 * Send structured checks to Alpha Engine's stateless grader. Returns { status: available, grades }
 * with each grade reduced to what the ledger stores, or { status: unavailable | rejected, reason }.
 * Checks AE cannot grade (horizon over 252 sessions) are never sent.
 */
export async function gradeExpectationChecks(engine, checks) {
  if (typeof engine?.gradeResearchChecks !== 'function') return { status: 'unavailable', reason: 'engine client cannot grade checks' }
  const batch = (checks ?? []).filter(c => Number.isInteger(c?.horizonSessions) && c.horizonSessions <= MAX_GRADED_HORIZON).slice(0, MAX_GRADE_BATCH)
  if (!batch.length) return { status: 'available', grades: [] }
  let raw
  try {
    raw = await engine.gradeResearchChecks(batch)
  } catch (error) {
    const reason = String(error?.message ?? error).replace(/^Alpha Engine \d+: /, '').slice(0, 300)
    return { status: error?.statusCode === 422 ? 'rejected' : 'unavailable', reason }
  }
  if (raw?.contract !== CHECK_GRADES_CONTRACT || !Array.isArray(raw.grades)) {
    return { status: 'unavailable', reason: `unexpected grading contract ${raw?.contract ?? 'none'}` }
  }
  if (raw.governance?.holdoutUsed === true) return { status: 'rejected', reason: 'grading used holdout data' }
  const sent = new Set(batch.map(c => c.id))
  const grades = raw.grades.filter(g => sent.has(g?.id) && ['graded', 'pending', 'void'].includes(g.status)).map(g => {
    const ev = g.intervalEvaluation
    const bl = g.baselineComparison
    return {
      id: g.id,
      status: g.status,
      result: g.status === 'void' ? 'void' : (g.result === 'pass' || g.result === 'fail' ? g.result : null),
      observedClose: num(g.observedValue) ?? num(g.observedClose),
      observedSession: typeof g.observedSession === 'string' ? g.observedSession.slice(0, 10) : null,
      anchorClose: num(g.anchorClose),
      observedState: typeof g.observedState === 'string' ? g.observedState : null,
      sourceRef: typeof g.source_ref === 'string' ? g.source_ref.slice(0, 300) : null,
      reason: g.reason == null ? null : String(g.reason).slice(0, 300),
      evaluation: ev ? { covered: ev.covered === true, missDirection: ev.missDirection ?? null, missDistancePct: num(ev.missDistancePct),
        positionInRange: num(ev.relativePositionInRange), intervalScore: num(ev.intervalScore) } : null,
      baseline: bl?.baselineAvailable ? { available: true, method: bl.baselineMethod ?? null, lower: num(bl.lower80), upper: num(bl.upper80),
        covered: typeof bl.covered === 'boolean' ? bl.covered : null, intervalScoreDiff: num(bl.intervalScoreDiff) ?? num(bl.brierScoreDiff) } : null
    }
  })
  return { status: 'available', latestMarketSession: raw.latestMarketSession ?? null, grades }
}

// ── Price history for research context ───────────────────────────────────────────────────────────

/** Daily closes for one symbol over [start, end], from Alpha Engine's canonical session bars. */
export async function readDailyCloses(engine, symbol, { start, end } = {}) {
  const sym = String(symbol ?? '').toUpperCase()
  if (!SYMBOL.test(sym) || !validSession(start) || !validSession(end)) throw new Error('readDailyCloses needs a symbol and YYYY-MM-DD start and end')
  if (typeof engine?.getDailyBars !== 'function') return { status: 'unavailable', closes: [] }
  try {
    const r = await engine.getDailyBars(sym, start, end)
    const closes = (Array.isArray(r?.bars) ? r.bars : [])
      .filter(b => Array.isArray(b) && SESSION.test(String(b[0])) && Number.isFinite(Number(b[4])) && Number(b[4]) > 0)
      .map(b => ({ session: String(b[0]), close: Math.round(Number(b[4]) * 10000) / 10000 }))
    return { status: closes.length ? 'available' : 'missing', symbol: sym, closes, sourceRef: r?.sha256 ? `alpha-engine:bars:${sym}:${r.sha256.slice(0, 16)}` : null }
  } catch (error) {
    return { status: error?.statusCode === 404 ? 'missing' : 'unavailable', closes: [] }
  }
}

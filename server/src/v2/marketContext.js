// Earnings (Alpha Engine, via FMP) and news (Alpaca) for the desk brief. Read-only, cached, and honest about
// failure: a lookup that fails returns null ("couldn't check"), never an empty list ("nothing found").
import { UNIVERSE } from './feedState.js'
import { previousSession } from './chart.js'

const HOUR = 3_600_000
let earningsCache = { at: 0, value: null }

export async function universeEarnings({ now = new Date(), fetchEarnings = null, ttlMs = HOUR, log = console } = {}) {
  if (earningsCache.value && now.getTime() - earningsCache.at < ttlMs) return earningsCache.value
  const fetcher = fetchEarnings ?? (process.env.ENGINE_URL ? (await import('../clients/engine.js')).fetchEarnings : null)
  if (!fetcher) return null
  try {
    const res = await fetcher(UNIVERSE)
    if (res?.contract !== 'alpha-engine-earnings/v1') throw new Error(`Unsupported earnings contract: ${res?.contract ?? 'none'}`)
    const value = { fetchedAt: res.fetched_at, source: res.source, items: res.items.map((i) => ({ symbol: i.symbol, date: i.date })) }
    earningsCache = { at: now.getTime(), value }
    return value
  } catch (err) {
    log.warn?.({ err: String(err?.message ?? err) }, 'v2_earnings_unavailable')
    return null
  }
}
export function resetEarningsCache() { earningsCache = { at: 0, value: null } }

const NEWS_URL = 'https://data.alpaca.markets/v1beta1/news'
const newsCache = new Map()

export class NewsError extends Error {
  constructor(message, code, statusCode) { super(message); this.code = code; this.statusCode = statusCode }
}

/** Headlines for one stock — or every stock on the desk with symbol 'ALL' — over the last `hours`, newest first. */
export async function newsFor(symbol, { now = new Date(), hours = 48, limit = 8, fetchImpl = fetch, credentials = null, ttlMs = 5 * 60_000, desk = UNIVERSE } = {}) {
  const all = symbol === 'ALL'
  if (!all && !desk.includes(symbol)) throw new NewsError('Unknown stock', 'UNKNOWN_SYMBOL', 400)
  if (all) limit = 50 // Alpaca's page size; one call covers the whole desk
  const key = `${symbol}:${hours}:${limit}:${all ? [...desk].sort().join(',') : ''}`
  const hit = newsCache.get(key)
  if (hit && now.getTime() - hit.at < ttlMs) return hit.value
  const creds = credentials ?? (await import('../../../worker/src/market/marketCredentials.js')).getMarketDataCredentials()
  if (!creds) throw new NewsError('News isn’t connected', 'NO_CREDENTIALS', 503)
  const start = new Date(now.getTime() - hours * HOUR).toISOString()
  const url = `${NEWS_URL}?${new URLSearchParams({ symbols: all ? desk.join(',') : symbol, start, limit: String(limit), sort: 'desc' })}`
  let res
  try {
    res = await fetchImpl(url, { headers: { 'APCA-API-KEY-ID': creds.apiKey, 'APCA-API-SECRET-KEY': creds.apiSecret }, signal: AbortSignal.timeout(8000) })
  } catch {
    throw new NewsError('News couldn’t be reached', 'UPSTREAM', 502)
  }
  if (!res.ok) throw new NewsError(`News returned ${res.status}`, 'UPSTREAM', 502)
  const body = await res.json()
  const value = {
    symbol, source: 'alpaca', fetchedAt: now.toISOString(), window: { from: start, to: now.toISOString() },
    items: (body.news ?? []).map((x) => ({
      id: String(x.id), headline: x.headline, summary: (x.summary ?? '').slice(0, 280) || null,
      source: x.source || null, url: x.url || null, publishedAt: x.created_at,
      // Only the desk's own tickers: a headline tagged with twenty symbols shouldn't read as being about all of them.
      symbols: (x.symbols ?? []).filter((s) => desk.includes(s)),
    })),
  }
  newsCache.set(key, { at: now.getTime(), value })
  return value
}

// ── Alpha Engine multi-session backdrop (price_range, base_rate_table, market_regime) ──────────────────────
const AE_CONTEXT_TTL_MS = 15 * 60_000
const AE_CONTEXT_TIMEOUT_MS = 4_000
const aeContextCache = new Map()

export function resetAeContextCache() { aeContextCache.clear() }

const r2 = (v) => (v == null || !Number.isFinite(Number(v)) ? null : Math.round(Number(v) * 100) / 100)
const pct1 = (v) => (v == null || !Number.isFinite(Number(v)) ? null : Math.round(Number(v) * 1000) / 10)

function withTimeout(promise, ms) {
  let timer
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => {
      reject(Object.assign(new Error('Alpha Engine context timed out'), { code: 'TIMEOUT' }))
    }, ms)
    timer.unref?.()
  })
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer))
}

function projectPriceRange(ctx) {
  const h5 = ctx?.priceRange?.horizons?.['5']
  if (!h5) return null
  const hist5 = (ctx?.rangeReliability?.historicalSimulation ?? []).find((x) => x.horizonSessions === 5)
  return {
    horizonSessions: 5,
    featureSession: ctx.priceRange.featureSession ?? null,
    close: r2(ctx.priceRange.close),
    lower80: r2(h5.lower80),
    upper80: r2(h5.upper80),
    lower50: r2(h5.lower50),
    upper50: r2(h5.upper50),
    width80Pct: pct1(h5.width80Pct),
    coverage80Pct: hist5?.coverage80 != null && Number.isFinite(Number(hist5.coverage80))
      ? Math.round(Number(hist5.coverage80) * 100)
      : null,
  }
}

function projectBaseRate(ctx) {
  const br = ctx?.baseRates
  if (!br || br.status !== 'available') return null
  const views = [...(br.views ?? [])].sort((a, b) => (b.dimensions?.length ?? 0) - (a.dimensions?.length ?? 0))
  const minEp = br.minEpisodes ?? 30
  for (const v of views) {
    const h5 = v?.horizons?.['5']
    if (h5 && Number.isFinite(h5.episodes) && h5.episodes >= minEp) {
      return {
        horizonSessions: 5,
        view: v.view,
        episodes: h5.episodes,
        insufficient: false,
        pctUp: h5.pct_up != null && Number.isFinite(Number(h5.pct_up)) ? Math.round(Number(h5.pct_up) * 100) : null,
        medianPct: h5.median != null ? pct1(h5.median) : null,
        label: h5.label ?? null,
        spreadRatio: h5.std_spread_ratio != null ? r2(h5.std_spread_ratio) : null,
        spreadLabel: h5.std_spread_label ?? null,
        summary: br.summary ?? null,
        tableAsOf: br.tableAsOf ?? null,
      }
    }
  }
  const counts = views.map((v) => v?.horizons?.['5']?.episodes).filter((n) => Number.isFinite(n))
  if (counts.length) {
    return {
      horizonSessions: 5,
      view: null,
      episodes: Math.max(...counts),
      insufficient: true,
      pctUp: null,
      medianPct: null,
      label: null,
      spreadRatio: null,
      spreadLabel: null,
      summary: br.summary ?? null,
      tableAsOf: br.tableAsOf ?? null,
    }
  }
  return null
}

/**
 * Multi-session Alpha Engine backdrop for the /live ContextStrip (price_range, base_rate_table, market_regime).
 * Core 10 only; expanded tickers return covered: false without contacting AE. Errors and timeouts resolve cleanly
 * to status: 'unavailable' and are never cached.
 */
export async function aeContextFor(rawSymbol, { session, now = new Date(), fetchContext = null, timeoutMs = AE_CONTEXT_TIMEOUT_MS, ttlMs = AE_CONTEXT_TTL_MS, log = console } = {}) {
  const symbol = String(rawSymbol ?? '').trim().toUpperCase()
  if (!UNIVERSE.includes(symbol)) {
    return { symbol, session, asOfSession: null, covered: false, status: 'not_covered', reason: 'core_10_only', priceRange: null, baseRate: null, regime: null, marketState: null }
  }
  const key = `${symbol}:${session}`
  const hit = aeContextCache.get(key)
  if (hit && now.getTime() - hit.at < ttlMs) return hit.value
  const fetcher = fetchContext ?? (process.env.ENGINE_URL
    ? async (sym, sess) => (await import('../clients/engine.js')).engineClient.getMarketResearchContext(sym, sess)
    : null)
  if (!fetcher) {
    return { symbol, session, asOfSession: null, covered: true, status: 'unavailable', reason: 'engine_not_configured', priceRange: null, baseRate: null, regime: null, marketState: null }
  }
  try {
    const res = await withTimeout(fetcher(symbol, session), timeoutMs)
    let ctx = res
    if (res?.status !== 'available' && (!res?.baseRates || res.baseRates.status !== 'available')) {
      const prev = previousSession(session)
      if (prev) {
        try {
          const prevRes = await withTimeout(fetcher(symbol, prev), timeoutMs)
          if (prevRes?.status === 'available') {
            ctx = {
              ...prevRes,
              ...(prevRes.priceRange ? {} : res?.priceRange ? { priceRange: res.priceRange } : {}),
              ...(prevRes.rangeReliability ? {} : res?.rangeReliability ? { rangeReliability: res.rangeReliability } : {}),
            }
          }
        } catch {
          // Keep the primary response if the previous-session fallback fails.
        }
      }
    }
    const priceRange = projectPriceRange(ctx)
    const baseRate = projectBaseRate(ctx)
    const regime = ctx?.regime ? { label: ctx.regime.regime ?? null, close: r2(ctx.regime.close) } : null
    const marketState = ctx?.marketState ? {
      vixClose: r2(ctx.marketState.vixClose),
      volatilityState: ctx.marketState.interpretations?.volatilityLevel?.state ?? null,
    } : null
    const hasAny = Boolean(priceRange || baseRate || regime)
    const value = {
      symbol,
      session,
      asOfSession: ctx?.asOfSession ?? null,
      covered: true,
      status: hasAny ? 'available' : 'unavailable',
      reason: hasAny ? null : 'no_data',
      priceRange,
      baseRate,
      regime,
      marketState,
    }
    if (hasAny) aeContextCache.set(key, { at: now.getTime(), value })
    return value
  } catch (err) {
    log.warn?.({ symbol, session, err: String(err?.message ?? err) }, 'v2_ae_context_unavailable')
    return {
      symbol,
      session,
      asOfSession: null,
      covered: true,
      status: 'unavailable',
      reason: err?.code === 'TIMEOUT' ? 'timeout' : 'upstream_error',
      priceRange: null,
      baseRate: null,
      regime: null,
      marketState: null,
    }
  }
}

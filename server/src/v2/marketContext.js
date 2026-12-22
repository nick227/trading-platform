// Earnings (Alpha Engine, via FMP) and news (Alpaca) for the desk brief. Read-only, cached, and honest about
// failure: a lookup that fails returns null ("couldn't check"), never an empty list ("nothing found").
import { UNIVERSE } from './feedState.js'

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

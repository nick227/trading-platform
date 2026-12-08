/**
 * Dynamic SEC CIK resolution aligned with Claude's P2 canonical security directory.
 *
 * Avoids relying on a static hardcoded company list:
 *  - Normalizes ticker aliases (e.g. BRK-B <-> BRK.B)
 *  - Prefers a P2 canonical directory lookup when provided
 *  - Otherwise fetches and caches SEC's official https://www.sec.gov/files/company_tickers.json
 */
import { COMMON_CIKS } from '../ai/evidence/secFilingsEvidenceFetcher.js'
import { allowDirectExternalAcquisition, assertSafeSourceUrl } from './sourceSecurity.js'

const SEC_TICKERS_URL = 'https://www.sec.gov/files/company_tickers.json'
const DEFAULT_TTL_MS = 24 * 60 * 60 * 1000

const memoryCache = {
  bySymbol: null,
  loadedAtMs: 0
}

export function normalizeTickerAliases(symbol) {
  const clean = String(symbol ?? '').trim().toUpperCase()
  if (!clean) return []
  const candidates = new Set([clean])
  if (clean.includes('-')) candidates.add(clean.replace(/-/g, '.'))
  if (clean.includes('.')) candidates.add(clean.replace(/\./g, '-'))
  return [...candidates]
}

export function clearCikDirectoryCache() {
  memoryCache.bySymbol = null
  memoryCache.loadedAtMs = 0
}

function buildMapFromSecPayload(payload) {
  const map = new Map()
  const rows = Array.isArray(payload) ? payload : Object.values(payload ?? {})
  for (const row of rows) {
    const ticker = String(row?.ticker ?? '').trim().toUpperCase()
    const cikRaw = row?.cik_str ?? row?.cik
    if (!ticker || cikRaw == null) continue
    const padded = String(cikRaw).replace(/\D/g, '').padStart(10, '0')
    if (padded.length !== 10 || /^0+$/.test(padded)) continue
    for (const alias of normalizeTickerAliases(ticker)) {
      if (!map.has(alias)) {
        map.set(alias, {
          cik: padded,
          issuerName: row?.title ? String(row.title).trim() : null,
          source: 'sec_company_tickers'
        })
      }
    }
  }
  return map
}

export async function loadSecCikDirectory({
  fetchImpl = globalThis.fetch,
  env = process.env,
  nowMs = () => Date.now(),
  ttlMs = DEFAULT_TTL_MS
} = {}) {
  const now = nowMs()
  if (memoryCache.bySymbol && now - memoryCache.loadedAtMs < ttlMs) {
    return memoryCache.bySymbol
  }

  if (!allowDirectExternalAcquisition(env)) {
    return memoryCache.bySymbol ?? new Map()
  }

  const safeUrl = assertSafeSourceUrl(SEC_TICKERS_URL)
  const userAgent = env.SEC_EDGAR_USER_AGENT || 'TradeLoom-Research/2.0 (research@tradeloom.com)'
  try {
    const res = await fetchImpl(safeUrl, {
      method: 'GET',
      headers: { 'User-Agent': userAgent, Accept: 'application/json' },
      signal: AbortSignal.timeout(8000)
    })
    if (res.ok) {
      const payload = await res.json()
      const map = buildMapFromSecPayload(payload)
      if (map.size > 0) {
        memoryCache.bySymbol = map
        memoryCache.loadedAtMs = now
        return map
      }
    }
  } catch {
    // Fall back to cached or static map below without throwing
  }
  return memoryCache.bySymbol ?? new Map()
}

/**
 * Resolves a symbol's 10-digit SEC CIK using:
 *  1. P2 canonical security directory lookup (if provided)
 *  2. Dynamic SEC company_tickers.json directory (cached)
 *  3. Offline fallback to COMMON_CIKS only if network/test lookup is unavailable
 */
export async function resolveSymbolCik(symbol, {
  p2DirectoryLookup = null,
  fetchImpl = globalThis.fetch,
  env = process.env,
  nowMs = () => Date.now(),
  allowStaticFallback = true
} = {}) {
  const aliases = normalizeTickerAliases(symbol)
  if (!aliases.length) return null

  if (typeof p2DirectoryLookup === 'function') {
    for (const alias of aliases) {
      const hit = await p2DirectoryLookup(alias).catch(() => null)
      if (hit?.cik) {
        return {
          symbol: aliases[0],
          cik: String(hit.cik).replace(/\D/g, '').padStart(10, '0'),
          issuerName: hit.name ?? hit.issuerName ?? null,
          source: 'p2_canonical_directory'
        }
      }
    }
  }

  const secMap = await loadSecCikDirectory({ fetchImpl, env, nowMs })
  for (const alias of aliases) {
    const hit = secMap.get(alias)
    if (hit) {
      return { symbol: aliases[0], ...hit }
    }
  }

  if (allowStaticFallback) {
    for (const alias of aliases) {
      if (COMMON_CIKS[alias]) {
        return {
          symbol: aliases[0],
          cik: COMMON_CIKS[alias],
          issuerName: null,
          source: 'static_fallback'
        }
      }
    }
  }

  return null
}

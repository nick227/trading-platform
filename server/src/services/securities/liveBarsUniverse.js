/**
 * Which symbols Alpha Engine serves daily session bars for (its live-bars universe), from the P2 security
 * registry (`monitoring.live_bars`). Alpha Engine answers 404 "ticker not in live universe" for any other symbol
 * on /api/market/daily-bars, so callers that already fall back for those symbols can skip the request.
 *
 * Returns null when the registry is unavailable: callers then keep their previous behaviour (ask, and fall back on
 * the 404). Cached for 15 minutes per process; membership changes only when Alpha Engine's coverage changes.
 */
import { engineClient } from '../../clients/engine.js'

const TTL_MS = 15 * 60_000
let cached = null // { symbols: Set, at }
let inflight = null

export async function liveBarsUniverse({ engine = engineClient, now = Date.now } = {}) {
  if (cached && now() - cached.at < TTL_MS) return cached.symbols
  if (inflight) return inflight
  inflight = (async () => {
    try {
      const res = await engine.getSecurities({ scope: 'registry', monitored: true, limit: 1000 })
      const rows = Array.isArray(res?.securities) ? res.securities : null
      if (!rows) return null
      const symbols = new Set(rows.filter(r => r?.monitoring?.live_bars === true).map(r => String(r.symbol).toUpperCase()))
      // An empty live set means the registry answered without coverage data: do not skip anything on that basis.
      if (!symbols.size) return null
      cached = { symbols, at: now() }
      return symbols
    } catch {
      return null
    } finally {
      inflight = null
    }
  })()
  return inflight
}

export function resetLiveBarsUniverse() { cached = null; inflight = null }

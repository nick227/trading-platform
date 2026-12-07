/**
 * Trading Platform's side of security identity (alpha-engine-securities/v1).
 *
 * Alpha Engine owns identity (canonical symbol, aliases, kind, name) and research coverage.
 * Trading Platform owns two flags of its own, reported here and never merged with Alpha Engine's:
 *   - simulationEligible: the simulation may trade it (simulationConfig().tradableSymbols);
 *   - stocksDirectory:    it is in Trading Platform's Stocks directory (CoreSecurity).
 * Alpha Engine's directory listing and monitoring are separate again. None implies another.
 */
import { DEFAULT_TRADABLE_SYMBOLS, simulationConfig } from '../simulationService.js'
import { normalizeSecurity } from '../activeSecurityUniverse.js'

export function tradableSymbols(config = simulationConfig()) {
  return (config?.tradableSymbols ?? DEFAULT_TRADABLE_SYMBOLS).map(normalizeSecurity).filter(Boolean)
}

export function securityFlags({ tradable = [], directory = [] } = {}) {
  const t = new Set(tradable.map(normalizeSecurity).filter(Boolean))
  const d = new Set(directory.map(normalizeSecurity).filter(Boolean))
  return {
    for(symbol) {
      const s = normalizeSecurity(String(symbol ?? '')) ?? String(symbol ?? '').toUpperCase()
      return { simulationEligible: t.has(s), stocksDirectory: d.has(s) }
    },
    summary: { simulationEligible: [...t].sort(), stocksDirectory: [...d].sort() }
  }
}

export async function tradingPlatformSecurityFlags(prisma, config = simulationConfig()) {
  let directory = []
  try {
    directory = (await prisma.coreSecurity.findMany({ select: { symbol: true } })).map((r) => r.symbol)
  } catch {
    directory = []
  }
  return securityFlags({ tradable: tradableSymbols(config), directory })
}

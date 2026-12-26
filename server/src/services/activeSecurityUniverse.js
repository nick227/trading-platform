// Policy only: no provider calls and no user-specific copies of market observations.
// Spellings of one security that resolve to its canonical symbol. Mirrors Alpha Engine's identity
// (alpha-engine config/securities.yaml, alpha-engine-securities/v1); a test keeps them equal.
export const SECURITY_ALIASES = Object.freeze({
  'BRK-B': ['BRK.B', 'BRK/B', 'BRKB'],
  'BF-B': ['BF.B', 'BF/B', 'BFB']
})
const ALIAS_TO = new Map(Object.entries(SECURITY_ALIASES).flatMap(([canonical, aliases]) => aliases.map(a => [a, canonical])))

export function normalizeSecurity(value) {
  if (typeof value !== 'string') return null
  const raw = value.trim().toUpperCase()
  const symbol = ALIAS_TO.get(raw) ?? raw.replaceAll('.', '-').replaceAll('/', '-')
  const canonical = ALIAS_TO.get(symbol) ?? symbol
  return /^[A-Z][A-Z0-9-]{0,14}$/.test(canonical) ? canonical : null
}
export function mergeCoverage({ core = [], holdings = [], programs = [], watchlists = [] }) {
  const rows = new Map()
  for (const [reason, symbols] of Object.entries({ core, holdings, programs, watchlists })) {
    for (const value of symbols) {
      const ticker = normalizeSecurity(value)
      if (!ticker) continue
      const row = rows.get(ticker) ?? { ticker, active: true, core: false, holdings: false, programs: false, watchlists: false }
      row[reason] = true
      row.historyRequired = row.core || row.holdings || row.programs
      row.researchRequired = row.core
      rows.set(ticker, row)
    }
  }
  return [...rows.values()].sort((a, b) => a.ticker.localeCompare(b.ticker))
}
export async function resolveActiveUniverse(db, core) {
  const portfolios = await db.portfolio.findMany({ where: { environment: { in: ['internal_sim', 'alpaca_paper'] }, status: { not: 'archived' } }, select: { id: true } })
  const ids = portfolios.map(p => p.id)
  const [lots, bots, watchlists, activations, managedCore, deskStocks] = await Promise.all([
    db.positionLot.findMany({ where: { portfolioId: { in: ids }, status: 'open', remainingQtyMicros: { gt: 0n } }, select: { symbol: true } }),
    db.bot.findMany({ where: { portfolioId: { in: ids }, enabled: true, deletedAt: null }, select: { config: true } }),
    db.securityWatchlist.findMany({ select: { ticker: true }, distinct: ['ticker'] }),
    db.researchPaperActivation.findMany({ where: { status: 'active' }, select: { version: true, strategy: { select: { versions: { select: { version: true, definition: true } } } } } }),
    db.coreSecurity.findMany({ select: { symbol: true } }),
    // CadenceDesk users' own stocks (one shared row per symbol upstream, never a per-user copy).
    db.userWatchlistItem?.findMany ? db.userWatchlistItem.findMany({ select: { symbol: true }, distinct: ['symbol'] }) : [],
  ])
  return mergeCoverage({ core: managedCore.map(row => row.symbol), holdings: lots.map(l => l.symbol), watchlists: [...watchlists.map(w => w.ticker), ...deskStocks.map(w => w.symbol)],
    programs: [...activations.flatMap(a => a.strategy.versions.find(v => v.version === a.version)?.definition?.universe?.symbols ?? []), ...bots.flatMap(b => [...(Array.isArray(b.config?.tickers) ? b.config.tickers : []), ...(Array.isArray(b.config?.universe?.symbols) ? b.config.universe.symbols : [])])] })
}

/**
 * Stocks CadenceDesk users added beyond the core desk, for Alpha Engine's one-minute research coverage: one shared
 * list (no user identities), most-requested first, capped by V2_RESEARCH_COVERAGE_MAX (default 50).
 */
export function researchCoverageMax(env = process.env) {
  const n = Number.parseInt(env.V2_RESEARCH_COVERAGE_MAX ?? '', 10)
  return Number.isInteger(n) && n >= 0 && n <= 500 ? n : 50
}

export async function intradayResearchSymbols(db, { core = [], max = researchCoverageMax() } = {}) {
  if (!db.userWatchlistItem?.findMany || max === 0) return []
  const skip = new Set(core.map(normalizeSecurity))
  const counts = new Map()
  for (const row of await db.userWatchlistItem.findMany({ select: { symbol: true, userId: true } })) {
    const t = normalizeSecurity(row.symbol)
    if (!t || skip.has(t)) continue
    const users = counts.get(t) ?? new Set()
    users.add(row.userId)
    counts.set(t, users)
  }
  return [...counts].sort((a, b) => b[1].size - a[1].size || a[0].localeCompare(b[0])).slice(0, max).map(([t]) => t)
}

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
  const [lots, bots, watchlists, activations, managedCore] = await Promise.all([
    db.positionLot.findMany({ where: { portfolioId: { in: ids }, status: 'open', remainingQtyMicros: { gt: 0n } }, select: { symbol: true } }),
    db.bot.findMany({ where: { portfolioId: { in: ids }, enabled: true, deletedAt: null }, select: { config: true } }),
    db.securityWatchlist.findMany({ select: { ticker: true }, distinct: ['ticker'] }),
    db.researchPaperActivation.findMany({ where: { status: 'active' }, select: { version: true, strategy: { select: { versions: { select: { version: true, definition: true } } } } } }),
    db.coreSecurity.findMany({ select: { symbol: true } }),
  ])
  return mergeCoverage({ core: managedCore.map(row => row.symbol), holdings: lots.map(l => l.symbol), watchlists: watchlists.map(w => w.ticker),
    programs: [...activations.flatMap(a => a.strategy.versions.find(v => v.version === a.version)?.definition?.universe?.symbols ?? []), ...bots.flatMap(b => [...(Array.isArray(b.config?.tickers) ? b.config.tickers : []), ...(Array.isArray(b.config?.universe?.symbols) ? b.config.universe.symbols : [])])] })
}

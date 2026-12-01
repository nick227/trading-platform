import { COMPANY_DIRECTORY, ETF_AND_BENCHMARK_SYMBOLS, describeUniverseSymbol } from '../ai/stockUniverseCatalog.js'

const ETF_NAMES = {
  SPY: 'SPDR S&P 500 ETF',
  QQQ: 'Invesco QQQ Trust',
  DIA: 'SPDR Dow Jones ETF',
  IWM: 'iShares Russell 2000 ETF',
  GLD: 'SPDR Gold Shares',
  TLT: 'iShares 20+ Year Treasury Bond ETF',
  HYG: 'iShares High Yield Corporate Bond ETF',
  LQD: 'iShares Investment Grade Corporate Bond ETF',
  UVXY: 'ProShares Ultra VIX Short-Term Futures ETF',
  VIXY: 'ProShares VIX Short-Term Futures ETF',
  VNQ: 'Vanguard Real Estate ETF',
  VXUS: 'Vanguard Total International Stock ETF',
  EWL: 'iShares MSCI Switzerland ETF',
  XLE: 'Energy Select Sector SPDR',
  XLF: 'Financial Select Sector SPDR',
  XLI: 'Industrial Select Sector SPDR',
  XLK: 'Technology Select Sector SPDR',
  XLV: 'Health Care Select Sector SPDR',
  XLY: 'Consumer Discretionary Select Sector SPDR'
}

let cachedEntries = null

export function catalogEntries() {
  if (cachedEntries) return cachedEntries
  const etfs = ETF_AND_BENCHMARK_SYMBOLS.map(symbol => ({
    symbol,
    name: ETF_NAMES[symbol] || describeUniverseSymbol(symbol).name,
    kind: 'etf'
  }))
  const stocks = Object.entries(COMPANY_DIRECTORY).map(([symbol, entry]) => ({
    symbol,
    name: entry.name,
    kind: 'stock'
  }))
  cachedEntries = [...etfs, ...stocks]
  return cachedEntries
}

export function catalogBySymbol() {
  return new Map(catalogEntries().map(entry => [entry.symbol, entry]))
}

export function findCatalogEntry(symbol) {
  return catalogBySymbol().get(String(symbol ?? '').trim().toUpperCase()) ?? null
}

export function searchCatalog(query) {
  const q = String(query ?? '').trim().toLowerCase()
  if (!q) return []
  return catalogEntries().filter(entry =>
    entry.symbol.toLowerCase().includes(q) || entry.name.toLowerCase().includes(q)
  )
}

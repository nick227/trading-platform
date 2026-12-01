import { presentQuote } from '../quotePresentation.js'
import { normalizeSecurity } from '../activeSecurityUniverse.js'
import { DEFAULT_TRADABLE_SYMBOLS } from '../simulationService.js'
import { describeUniverseSymbol } from '../ai/stockUniverseCatalog.js'
import { calculateFifoAccounting } from '../botAccountingService.js'
import { loadPortfolioFills } from '../portfolioValuationService.js'
import prisma from '../../loaders/prisma.js'
import { catalogBySymbol, findCatalogEntry, searchCatalog } from './securityCatalog.js'

const SORTS = new Set(['priority', 'symbol', 'name', 'sector', 'price', 'change', 'bid', 'ask', 'volume'])
const GROUPS = new Set(['etf', 'stock', 'watchlist', 'holdings'])
const PAPER = new Set(DEFAULT_TRADABLE_SYMBOLS)

export function parseDirectoryQuery(query = {}) {
  const group = GROUPS.has(query.group) ? query.group : 'etf'
  const pageSize = Math.min(50, Math.max(1, Number(query.pageSize) || 20))
  const page = Math.max(1, Number(query.page) || 1)
  const sort = SORTS.has(query.sort) ? query.sort : 'priority'
  const direction = query.dir === 'desc' ? 'desc' : 'asc'
  const q = String(query.q ?? '').trim()
  const watchlist = String(query.symbols ?? '')
    .split(',')
    .map(symbol => symbol.trim().toUpperCase())
    .filter(symbol => /^[A-Z][A-Z0-9.]{0,9}$/.test(symbol))
  return { group, page, pageSize, sort, direction, q, watchlist: [...new Set(watchlist)].slice(0, 50) }
}

function valueFor(row, quote, sort) {
  if (sort === 'price') return quote?.last ?? null
  if (sort === 'change') return quote ? quote.changePct : null
  if (sort === 'bid') return quote?.bid ?? null
  if (sort === 'ask') return quote?.ask ?? null
  if (sort === 'volume') return quote ? quote.volume : null
  if (sort === 'sector') return row.sector ?? null
  if (sort === 'priority') return row.priority ?? null
  if (sort === 'name') return row.name
  return row.symbol
}

export function orderRows(rows, quotes, sort, direction) {
  const sign = direction === 'desc' ? -1 : 1
  return rows.slice().sort((a, b) => {
    const av = valueFor(a, quotes.get(a.symbol), sort)
    const bv = valueFor(b, quotes.get(b.symbol), sort)
    if (av === null && bv === null) return a.symbol.localeCompare(b.symbol)
    if (av === null) return 1
    if (bv === null) return -1
    if (typeof av === 'number' && typeof bv === 'number') return sign * (av - bv)
    return sign * String(av).localeCompare(String(bv))
  })
}

export function pageRows(rows, page, pageSize) {
  const start = (page - 1) * pageSize
  return { items: rows.slice(start, start + pageSize), total: rows.length, page, pageSize }
}

function withSector(row) {
  return { ...row, sector: describeUniverseSymbol(row.symbol).sector }
}

function identified(symbol) {
  const known = catalogBySymbol().get(symbol)
  return withSector(known ?? { symbol, name: symbol, kind: 'stock', priority: null })
}

export async function holdingSymbols(userId, db = prisma) {
  if (!userId) return []
  const fills = await loadPortfolioFills(userId, { prismaClient: db })
  const accounting = calculateFifoAccounting(fills, { currentPrices: {} })
  return Object.keys(accounting.openPositions)
}

export async function listCore(db = prisma) {
  return db.coreSecurity.findMany({ orderBy: [{ priority: 'asc' }, { symbol: 'asc' }] })
}

export async function scheduledCoreSymbols(db = prisma) {
  try {
    const rows = await listCore(db)
    if (rows.length) return rows.map(row => row.symbol)
  } catch {
    // The core table is optional until its migration is applied.
  }
  return [...DEFAULT_TRADABLE_SYMBOLS]
}

async function sourceRows({ group, q, watchlist, userId, db }) {
  if (q) return searchCatalog(q).map(withSector)
  if (group === 'watchlist') return watchlist.map(identified)
  if (group === 'holdings') return (await holdingSymbols(userId, db)).map(identified)
  const core = await listCore(db)
  return core.filter(row => row.kind === group).map(withSector)
}

export async function listDirectory(query, { userId = null, db = prisma } = {}) {
  const parsed = parseDirectoryQuery(query)
  const rows = await sourceRows({ ...parsed, userId, db })
  const symbols = rows.map(row => normalizeSecurity(row.symbol))
  const [quoteRows, researchRows] = symbols.length
    ? await Promise.all([
      db.liveQuote.findMany({ where: { ticker: { in: symbols } } }),
      db.prediction.findMany({
        where: { ticker: { in: symbols } },
        orderBy: { createdAt: 'desc' },
        select: { ticker: true, direction: true, confidence: true, createdAt: true }
      })
    ])
    : [[], []]
  const quotes = new Map(quoteRows.map(row => [row.ticker, row]))
  const research = {}
  for (const row of researchRows) {
    if (!research[row.ticker]) research[row.ticker] = { direction: row.direction, confidence: row.confidence, at: row.createdAt }
  }
  const ordered = orderRows(rows, quotes, parsed.sort, parsed.direction)
  const page = pageRows(ordered, parsed.page, parsed.pageSize)
  return {
    ...page,
    group: parsed.q ? 'search' : parsed.group,
    items: page.items.map(row => {
      const quote = quotes.get(normalizeSecurity(row.symbol))
      const observation = quote ? presentQuote(quote) : null
      return {
        symbol: row.symbol,
        name: row.name,
        kind: row.kind,
        sector: row.sector ?? null,
        priority: row.priority ?? null,
        price: quote?.last ?? null,
        changePct: quote ? quote.changePct : null,
        bid: quote?.bid ?? null,
        ask: quote?.ask ?? null,
        volume: quote?.volume ?? null,
        quoteAsOf: observation?.observedAt ?? null,
        observedAt: observation?.observedAt ?? null,
        freshness: observation?.freshness ?? 'missing',
        source: observation?.source ?? null,
        ageMs: observation?.ageMs ?? null,
        research: research[row.symbol] ?? null
      }
    })
  }
}

export async function addCoreSecurity(rawSymbol, db = prisma) {
  const entry = findCatalogEntry(rawSymbol)
  if (!entry) {
    const error = new Error('Security is not in the catalog')
    error.statusCode = 400
    throw error
  }
  const existing = await db.coreSecurity.findUnique({ where: { symbol: entry.symbol } })
  if (existing) return existing
  const last = await db.coreSecurity.findFirst({ orderBy: { priority: 'desc' } })
  return db.coreSecurity.create({
    data: { symbol: entry.symbol, name: entry.name, kind: entry.kind, priority: (last?.priority ?? 0) + 1 }
  })
}

export async function removeCoreSecurity(rawSymbol, db = prisma) {
  const symbol = String(rawSymbol ?? '').trim().toUpperCase()
  try {
    await db.coreSecurity.delete({ where: { symbol } })
  } catch (err) {
    if (err?.code !== 'P2025') throw err
    const error = new Error('Security is not in the core universe')
    error.statusCode = 404
    throw error
  }
  return { symbol }
}

export async function reorderCoreSecurities(symbols, db = prisma) {
  const current = await listCore(db)
  const next = symbols.map(symbol => String(symbol).trim().toUpperCase())
  const same = current.length === next.length && current.every(row => next.includes(row.symbol)) && new Set(next).size === next.length
  if (!same) {
    const error = new Error('Priority list must contain each core security once')
    error.statusCode = 400
    throw error
  }
  await db.$transaction(next.map((symbol, index) => db.coreSecurity.update({
    where: { symbol },
    data: { priority: index + 1 }
  })))
  return listCore(db)
}

export function paperTradable(symbol) {
  return PAPER.has(symbol)
}

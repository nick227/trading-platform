/**
 * Portfolio valuation — the single authoritative model behind every portfolio figure
 * (account summary, holdings, value history, bot P/L).
 *
 *   openingCash = Portfolio.cashBalance for an internal book, including zero
 *   startingCash = opening cash + external cash entries (not fills, not ledger copies of them)
 *   cash        = starting cash − Σ(signed fill notional) − fees − commission
 *   holdings    = FIFO lots from that portfolio's fills (botAccountingService)
 *   prices      = Alpha Engine daily close, latest known session ("marks")
 *   equity      = cash + Σ quantity × mark          (null when any holding is unpriced)
 *   total P/L   = equity − starting cash             (null when equity is null)
 *
 * Portfolio.environment chooses the book. An Alpaca paper book uses that connection's
 * reported cash and equity. A missing connection stays unavailable, never a simulated balance.
 */
import prisma from '../loaders/prisma.js'
import { calculateFifoAccounting, isBrokerFill } from './botAccountingService.js'
import { currentSimSession, parseSimOrderId, simulationConfig, isSimulatedOrderId } from './simulationService.js'
import { engineClient } from '../clients/engine.js'
import {
  defaultPaperPortfolioIdForUser,
  ensureDefaultPaperPortfolio,
  findDefaultPaperPortfolio
} from './defaultPaperPortfolioService.js'
import { internalBookCash, persistedInternalCash } from './internalPortfolioCash.js'
import { AlpacaPaperProvider } from '../execution/providers/AlpacaPaperProvider.js'
import {
  AccountDomainError,
  normalizePortfolioEnvironment,
  PORTFOLIO_ENVIRONMENTS,
  resolvePortfolioBrokerCredentials,
} from './accountDomainService.js'
import {
  divMicros,
  microsTo4Decimals,
  microsToDollars,
  mulMicros,
  toMicros
} from '../domain/money.js'

const round2 = (n) => Number(n.toFixed(2))

async function reservedBuyCash(db, portfolioId) {
  if (typeof db?.execution?.findMany !== 'function') return 0
  try {
    const pending = await db.execution.findMany({
      where: { portfolioId, direction: 'buy', status: { in: ['queued', 'processing', 'submitted', 'partially_filled'] } }
    })
    const reserved = pending.reduce((sum, row) => {
      const openQty = Math.max(0, Number(row.quantity) - Number(row.filledQuantity ?? 0))
      return sum + openQty * Number(row.price || 0)
    }, 0)
    return round2(reserved)
  } catch {
    return 0
  }
}

/** Market session a fill belongs to: the simulator session for simulator fills, else the fill date (UTC). */
export function fillSession(exec) {
  const sim = parseSimOrderId(exec?.brokerOrderId)
  if (sim) return sim.session
  const at = new Date(exec?.filledAt ?? exec?.createdAt ?? NaN)
  return Number.isNaN(at.getTime()) ? null : at.toISOString().slice(0, 10)
}

function signedQty(exec) {
  const qty = Number(exec.filledQuantity)
  return String(exec.direction).toLowerCase() === 'sell' ? -qty : qty
}

function onInternalBook(execution, portfolioId) {
  if (portfolioId && execution.portfolioId === portfolioId) return true
  if (!isSimulatedOrderId(execution.brokerOrderId)) return false
  return execution.portfolioId == null || execution.portfolioId === portfolioId
}

function sortFills(fills) {
  return [...fills].sort((a, b) => {
    const sa = fillSession(a) ?? ''
    const sb = fillSession(b) ?? ''
    if (sa !== sb) return sa < sb ? -1 : 1
    const ta = new Date(a.filledAt ?? a.createdAt ?? 0).getTime()
    const tb = new Date(b.filledAt ?? b.createdAt ?? 0).getTime()
    if (ta !== tb) return ta - tb
    return String(a.id ?? '').localeCompare(String(b.id ?? ''))
  })
}

/** The fills that belong to a user's portfolio in the current mode. */
export async function loadPortfolioFills(userId, { prismaClient = prisma, config = simulationConfig(), modeOverride = null, paperPortfolioId = null } = {}) {
  const rows = await prismaClient.execution.findMany({
    where: { userId, filledQuantity: { gt: 0 }, filledPrice: { gt: 0 } },
    orderBy: [{ filledAt: 'asc' }, { createdAt: 'asc' }, { id: 'asc' }],
  })
  const fills = rows.filter(isBrokerFill)
  const expectedPaperPortfolioId = paperPortfolioId || (userId ? defaultPaperPortfolioIdForUser(userId) : null)

  if (modeOverride === 'simulated_paper') {
    return sortFills(fills.filter((e) => onInternalBook(e, expectedPaperPortfolioId)))
  }
  if (modeOverride === 'broker') {
    return sortFills(fills.filter((e) => {
      if (isSimulatedOrderId(e.brokerOrderId)) return false
      return paperPortfolioId ? e.portfolioId === paperPortfolioId : e.portfolioId !== expectedPaperPortfolioId
    }))
  }
  if (config.enabled) {
    return sortFills(fills.filter((e) => {
      if (!isSimulatedOrderId(e.brokerOrderId)) return false
      if (!paperPortfolioId) return true
      return e.portfolioId == null || e.portfolioId === paperPortfolioId
    }))
  }
  // External brokerage mode strictly excludes simulated paper fills and the default paper portfolio
  return sortFills(
    fills.filter((e) => !isSimulatedOrderId(e.brokerOrderId) && e.portfolioId !== expectedPaperPortfolioId)
  )
}

/** Latest known daily close per ticker. Missing prices are omitted (→ unvalued), never guessed. */
export async function loadPriceMarks(tickers, { engine = engineClient } = {}) {
  const unique = [...new Set((tickers ?? []).map((t) => String(t).toUpperCase()))]
  const prices = {}
  const sessions = {}
  await Promise.all(unique.map(async (ticker) => {
    try {
      const sc = await engine.getSessionClose(ticker)
      const close = Number(sc?.close)
      if (Number.isFinite(close) && close > 0) {
        prices[ticker] = close
        sessions[ticker] = sc.session ?? null
      }
    } catch { /* unvalued */ }
  }))
  return { prices, sessions }
}

/** Open quantity per bot per ticker (FIFO), for "which bots hold this". */
export function openQuantityByBot(fills) {
  const byBot = new Map()
  for (const f of fills) {
    if (!f.botId) continue
    if (!byBot.has(f.botId)) byBot.set(f.botId, [])
    byBot.get(f.botId).push(f)
  }
  const out = {} // ticker -> [{ botId, quantity }]
  for (const [botId, botFills] of byBot) {
    const { openPositions } = calculateFifoAccounting(botFills)
    for (const [ticker, pos] of Object.entries(openPositions)) {
      ;(out[ticker] ??= []).push({ botId, quantity: pos.quantity })
    }
  }
  return out
}

/**
 * Pure valuation from fills + marks. `startingCash` null (broker mode) means cash and
 * equity come from the broker instead (`brokerCash`, `brokerEquity`).
 */
export function buildValuation({ fills, externalUnmanagedLots = [], marks = { prices: {}, sessions: {} }, startingCash = null, brokerCash = null, source, session = null }) {
  const syntheticExternalBuys = (externalUnmanagedLots ?? [])
    .filter((l) => BigInt(l.remainingQtyMicros ?? 0) > 0n)
    .map((l) => ({
      id: `extlot_${l.id}`,
      ticker: l.symbol,
      direction: 'buy',
      filledQuantity: microsTo4Decimals(l.remainingQtyMicros),
      filledPrice: microsTo4Decimals(l.unitCostMicros),
      fees: 0,
      commission: 0,
      origin: 'external',
      filledAt: l.openedAt
    }))

  const combinedFills = syntheticExternalBuys.length ? [...syntheticExternalBuys, ...fills] : fills
  const accounting = calculateFifoAccounting(combinedFills, { currentPrices: marks.prices })
  const botHoldings = openQuantityByBot(fills)

  let cash = null
  if (startingCash !== null) {
    let cashMicros = toMicros(startingCash)
    for (const f of fills) {
      const qtyMicros = toMicros(f.filledQuantity)
      const pxMicros = toMicros(f.filledPrice)
      const feeMicros = toMicros(f.fees ?? 0) + toMicros(f.commission ?? 0)
      const grossMicros = mulMicros(qtyMicros, pxMicros)
      cashMicros -= (String(f.direction).toLowerCase() === 'sell' ? -grossMicros : grossMicros) + feeMicros
    }
    cash = microsToDollars(cashMicros)
  } else if (brokerCash !== null && Number.isFinite(Number(brokerCash))) {
    cash = microsToDollars(toMicros(brokerCash))
  }

  const lastFillSession = {}
  for (const f of fills) lastFillSession[String(f.ticker).toUpperCase()] = fillSession(f)

  let allPriced = true
  let marketValue = 0
  const positions = Object.values(accounting.openPositions).map((p) => {
    const price = p.currentPrice ?? null
    const value = price !== null ? round2(p.quantity * price) : null
    if (value === null) allPriced = false
    else marketValue += value
    return {
      symbol: p.ticker,
      quantity: p.quantity,
      avgPrice: p.avgPrice,
      costBasis: p.costBasis,
      price,
      priceSession: marks.sessions?.[p.ticker] ?? null,
      marketValue: value,
      unrealizedPnl: p.unrealizedPnl ?? null,
      unrealizedPct: p.unrealizedPnl !== null && p.unrealizedPnl !== undefined && p.costBasis > 0 ? Number(((p.unrealizedPnl / p.costBasis) * 100).toFixed(2)) : null,
      firstFilledAt: p.lots?.[0]?.filledAt ?? null,
      lastFillSession: lastFillSession[p.ticker] ?? null,
      bots: botHoldings[p.ticker] ?? [],
    }
  })

  const mv = allPriced ? round2(marketValue) : null
  const equity = cash !== null && mv !== null ? round2(cash + mv) : null
  for (const p of positions) {
    p.weight = equity && p.marketValue !== null ? Number(((p.marketValue / equity) * 100).toFixed(2)) : null
  }
  positions.sort((a, b) => (b.marketValue ?? b.costBasis) - (a.marketValue ?? a.costBasis))

  const sessions = Object.values(marks.sessions ?? {}).filter(Boolean).sort()
  const perf = accounting.performance
  return {
    source,
    simulated: source === 'simulator' || source === 'simulated_paper',
    session,
    startingCash,
    cash,
    marketValue: mv,
    costBasis: round2(positions.reduce((s, p) => s + p.costBasis, 0)),
    equity,
    totalPnl: equity !== null && startingCash !== null ? round2(equity - startingCash) : null,
    totalPnlPct: equity !== null && startingCash ? Number((((equity - startingCash) / startingCash) * 100).toFixed(2)) : null,
    realizedPnl: perf ? perf.realizedPnl : 0,
    unrealizedPnl: perf ? perf.unrealizedPnl : 0,
    fees: perf ? perf.fees : 0,
    fillCount: accounting.fillCount,
    valuationComplete: allPriced,
    unpricedSymbols: positions.filter((p) => p.price === null).map((p) => p.symbol),
    pricesAsOf: sessions.length ? sessions[sessions.length - 1] : null,
    priceSource: 'Alpha Engine daily close (latest known session)',
    positions,
  }
}

async function selectPortfolio(userId, prismaClient, portfolioId) {
  if (portfolioId) {
    if (typeof prismaClient?.portfolio?.findUnique !== 'function') return null
    const portfolio = await prismaClient.portfolio.findUnique({ where: { id: String(portfolioId) } })
    if (!portfolio || String(portfolio.userId) !== String(userId)) return null
    return portfolio
  }
  if (typeof prismaClient?.portfolio?.upsert === 'function') {
    return ensureDefaultPaperPortfolio(userId, { prismaClient }).catch(() => null)
  }
  return findDefaultPaperPortfolio(userId, { prismaClient })
}

async function resolveInternalPortfolio(userId, prismaClient, portfolioId) {
  const portfolio = await selectPortfolio(userId, prismaClient, portfolioId)
  if (!portfolio || normalizePortfolioEnvironment(portfolio) !== PORTFOLIO_ENVIRONMENTS.INTERNAL_SIM) return null
  return portfolio
}

function unavailableAccount(portfolio, reason) {
  return {
    ...buildValuation({ fills: [], source: 'unavailable' }),
    simulated: false,
    environment: normalizePortfolioEnvironment(portfolio),
    portfolioId: portfolio.id,
    portfolioName: portfolio.name ?? null,
    openingCash: null,
    startingCash: null,
    cash: null,
    equity: null,
    marketValue: null,
    totalPnl: null,
    totalPnlPct: null,
    valuationComplete: false,
    reason,
  }
}

function positionsFromAlpaca(rows) {
  return (rows ?? []).map((row) => {
    const quantity = Number(row.qty ?? row.quantity)
    const price = Number(row.current_price ?? row.currentPrice)
    const avgPrice = Number(row.avg_entry_price ?? row.avgPrice)
    const marketValue = Number(row.market_value ?? row.marketValue)
    const unrealizedPnl = Number(row.unrealized_pl ?? row.unrealizedPnl)
    return {
      symbol: String(row.symbol ?? '').toUpperCase(),
      quantity: Number.isFinite(quantity) ? quantity : null,
      avgPrice: Number.isFinite(avgPrice) ? avgPrice : null,
      costBasis: Number.isFinite(quantity) && Number.isFinite(avgPrice) ? round2(quantity * avgPrice) : null,
      price: Number.isFinite(price) ? price : null,
      priceSession: null,
      marketValue: Number.isFinite(marketValue) ? round2(marketValue) : null,
      unrealizedPnl: Number.isFinite(unrealizedPnl) ? round2(unrealizedPnl) : null,
      unrealizedPct: null,
      bots: [],
    }
  }).filter((row) => row.symbol && row.quantity)
}

async function observeExternalPaper(portfolio, { prismaClient, fetchBrokerAccount, alpacaClientFactory }) {
  if (typeof fetchBrokerAccount === 'function') return fetchBrokerAccount(portfolio)
  if (!portfolio.brokerConnectionId) return null
  try {
    const creds = await resolvePortfolioBrokerCredentials(portfolio, { prismaClient })
    if (!creds?.apiKey || creds.paper !== true || creds.brokerConnectionId !== portfolio.brokerConnectionId) return null
    const provider = new AlpacaPaperProvider({
      apiKey: creds.apiKey,
      apiSecret: creds.apiSecret,
      brokerConnectionId: creds.brokerConnectionId,
      externalAccountId: creds.externalAccountId,
      clientFactory: alpacaClientFactory,
    })
    const [account, positions] = await Promise.all([
      provider.getAccount(),
      provider.getPositions().catch(() => []),
    ])
    return { ...account, positions }
  } catch (err) {
    if (err instanceof AccountDomainError || err instanceof Error) return null
    throw err
  }
}

async function valueInternalBook(userId, portfolio, { prismaClient, config, engine }) {
  const openingCash = persistedInternalCash(portfolio)
  const startingCash = await internalBookCash(portfolio, prismaClient)
  const replay = config.enabled === true
  const fills = await loadPortfolioFills(userId, {
    prismaClient,
    config,
    modeOverride: replay ? null : 'simulated_paper',
    paperPortfolioId: portfolio.id,
  })
  const tickers = [...new Set(fills.map((f) => String(f.ticker).toUpperCase()))]
  const marks = await loadPriceMarks(tickers, { engine })
  const session = replay
    ? (config.mode === 'paper_daily' ? await currentSimSession({ config, engine }).catch(() => null) : config.session)
    : null
  const valuation = buildValuation({
    fills,
    marks,
    startingCash,
    source: replay ? 'simulator' : 'simulated_paper',
    session,
  })
  const reservedCash = await reservedBuyCash(prismaClient, portfolio.id)
  return {
    ...valuation,
    environment: PORTFOLIO_ENVIRONMENTS.INTERNAL_SIM,
    portfolioId: portfolio.id,
    portfolioName: portfolio.name ?? null,
    openingCash,
    startingCash,
    simMode: replay ? config.mode : 'paper_daily',
    reservedCash,
    availableCash: valuation.cash == null ? null : round2(Math.max(0, valuation.cash - reservedCash)),
    defaultPaperPortfolioId: portfolio.id,
  }
}

async function valueExternalPaper(userId, portfolio, { prismaClient, config, engine, fetchBrokerAccount, alpacaClientFactory }) {
  const observed = await observeExternalPaper(portfolio, { prismaClient, fetchBrokerAccount, alpacaClientFactory })
  const reportedCash = Number(observed?.cash)
  const reportedEquity = Number(observed?.equity)
  if (!observed || (!Number.isFinite(reportedCash) && !Number.isFinite(reportedEquity))) {
    return unavailableAccount(portfolio, portfolio.brokerConnectionId ? 'broker_unavailable' : 'broker_connection_required')
  }
  const fills = await loadPortfolioFills(userId, {
    prismaClient,
    config,
    modeOverride: 'broker',
    paperPortfolioId: portfolio.id,
  })
  const externalLots = typeof prismaClient?.positionLot?.findMany === 'function'
    ? await prismaClient.positionLot.findMany({
        where: { portfolioId: portfolio.id, ownerType: 'external_unmanaged', status: 'open' },
      }).catch(() => [])
    : []
  const tickers = [...new Set([
    ...fills.map((f) => String(f.ticker).toUpperCase()),
    ...externalLots.map((lot) => String(lot.symbol).toUpperCase()),
  ])]
  const marks = await loadPriceMarks(tickers, { engine })
  const valuation = buildValuation({
    fills,
    externalUnmanagedLots: externalLots,
    marks,
    brokerCash: Number.isFinite(reportedCash) ? reportedCash : null,
    source: 'alpaca_paper',
  })
  const positions = !fills.length && !externalLots.length
    ? positionsFromAlpaca(observed.positions)
    : valuation.positions
  const buyingPower = Number(observed.buying_power ?? observed.buyingPower)
  return {
    ...valuation,
    simulated: false,
    environment: PORTFOLIO_ENVIRONMENTS.ALPACA_PAPER,
    portfolioId: portfolio.id,
    portfolioName: portfolio.name ?? null,
    openingCash: null,
    startingCash: null,
    positions,
    equity: Number.isFinite(reportedEquity) ? round2(reportedEquity) : valuation.equity,
    buyingPower: Number.isFinite(buyingPower) ? round2(buyingPower) : null,
    totalPnl: null,
    totalPnlPct: null,
  }
}

export async function valuePortfolio(userId, { prismaClient = prisma, config = simulationConfig(), engine = engineClient, fetchBrokerAccount = null, alpacaClientFactory = null, portfolioId = null } = {}) {
  const portfolio = await selectPortfolio(userId, prismaClient, portfolioId)
  if (!portfolio) return { ...buildValuation({ fills: [], source: 'none' }), simMode: config.mode }
  const environment = normalizePortfolioEnvironment(portfolio)
  if (environment === PORTFOLIO_ENVIRONMENTS.ALPACA_LIVE) return unavailableAccount(portfolio, 'live_disabled')
  if (environment === PORTFOLIO_ENVIRONMENTS.ALPACA_PAPER) {
    return valueExternalPaper(userId, portfolio, { prismaClient, config, engine, fetchBrokerAccount, alpacaClientFactory })
  }
  return valueInternalBook(userId, portfolio, { prismaClient, config, engine })
}

/**
 * Daily portfolio value series from fills × daily closes — the same model as
 * valuePortfolio, so the last point equals the current equity when closes agree.
 * Starts at the first fill session; earlier sessions are not invented.
 */
export function buildValueSeries({ fills, closesByTicker, startingCash }) {
  if (startingCash === null || !fills.length) return []
  const firstSession = fillSession(fills[0])
  const dates = new Set()
  for (const pts of Object.values(closesByTicker)) for (const p of pts) if (p.t >= firstSession) dates.add(p.t)
  dates.add(firstSession)
  const sorted = [...dates].sort()

  const closeOn = {} // ticker -> sorted points
  for (const [t, pts] of Object.entries(closesByTicker)) closeOn[t] = [...pts].sort((a, b) => (a.t < b.t ? -1 : 1))
  const priceAt = (ticker, date) => {
    const pts = closeOn[ticker] ?? []
    let v = null
    for (const p of pts) { if (p.t <= date) v = p.c; else break }
    return v
  }

  const out = []
  let i = 0
  let cash = startingCash
  const qty = {}
  for (const date of sorted) {
    let fillsToday = 0
    while (i < fills.length && fillSession(fills[i]) <= date) {
      const f = fills[i]
      const t = String(f.ticker).toUpperCase()
      cash -= signedQty(f) * Number(f.filledPrice) + (Number(f.fees) || 0) + (Number(f.commission) || 0)
      qty[t] = (qty[t] ?? 0) + signedQty(f)
      fillsToday += 1
      i += 1
    }
    let value = cash
    let complete = true
    for (const [t, q] of Object.entries(qty)) {
      if (Math.abs(q) < 1e-9) continue
      const px = priceAt(t, date)
      if (px === null) { complete = false; break }
      value += q * px
    }
    out.push({ date, value: complete ? round2(value) : null, cash: round2(cash), fills: fillsToday })
  }
  return out
}

async function loadCloses(tickers, range, engine) {
  const closesByTicker = {}
  await Promise.all(tickers.map(async (t) => {
    try {
      const h = await engine.getHistory(t, range, '1D')
      const pts = Array.isArray(h?.points) ? h.points : Array.isArray(h?.data?.points) ? h.data.points : []
      closesByTicker[t] = pts.filter((p) => p && p.t && Number(p.c) > 0).map((p) => ({ t: String(p.t).slice(0, 10), c: Number(p.c) }))
    } catch { closesByTicker[t] = [] }
  }))
  return closesByTicker
}

async function externalValueHistory(userId, portfolio, prismaClient) {
  if (typeof prismaClient?.portfolioDailySnapshot?.findMany === 'function') {
    const snaps = await prismaClient.portfolioDailySnapshot.findMany({
      where: { userId: String(userId), portfolioId: portfolio.id },
      orderBy: { sessionDate: 'asc' },
    }).catch(() => [])
    if (snaps.length > 0) {
      return {
        source: 'portfolio_snapshots',
        environment: normalizePortfolioEnvironment(portfolio),
        portfolioId: portfolio.id,
        priceSource: 'Authoritative PortfolioDailySnapshot ledger',
        points: snaps.map((s) => ({
          date: s.sessionDate,
          value: Number(s.equityDecimal),
          cash: Number(s.cashDecimal),
          netCashFlow: Number(s.netExternalCashFlowDecimal ?? 0),
          fills: 0,
        })),
      }
    }
  }
  return {
    source: 'unavailable',
    environment: normalizePortfolioEnvironment(portfolio),
    portfolioId: portfolio.id,
    reason: 'external_history_unavailable',
    points: [],
  }
}

export async function valueHistory(userId, { prismaClient = prisma, config = simulationConfig(), engine = engineClient, range = '3M', portfolioId = null } = {}) {
  if (portfolioId) {
    const selected = await selectPortfolio(userId, prismaClient, portfolioId)
    if (!selected) return { source: 'unavailable', reason: 'portfolio_not_found', points: [] }
    if (normalizePortfolioEnvironment(selected) !== PORTFOLIO_ENVIRONMENTS.INTERNAL_SIM) {
      return externalValueHistory(userId, selected, prismaClient)
    }
  }
  if (!config.enabled) {
    // Serve authoritative persisted PortfolioDailySnapshot rows when recorded for this user/portfolio
    if (typeof prismaClient?.portfolioDailySnapshot?.findMany === 'function') {
      const snaps = await prismaClient.portfolioDailySnapshot.findMany({
        where: {
          userId: String(userId),
          ...(portfolioId ? { portfolioId: String(portfolioId) } : {})
        },
        orderBy: { sessionDate: 'asc' }
      }).catch(() => [])
      if (snaps.length > 0) {
        return {
          source: 'portfolio_snapshots',
          priceSource: 'Authoritative PortfolioDailySnapshot ledger',
          points: snaps.map((s) => ({
            date: s.sessionDate,
            value: Number(s.equityDecimal),
            cash: Number(s.cashDecimal),
            netCashFlow: Number(s.netExternalCashFlowDecimal ?? 0),
            fills: 0
          }))
        }
      }
    }

    const paperPortfolio = portfolioId
      ? await selectPortfolio(userId, prismaClient, portfolioId)
      : await findDefaultPaperPortfolio(userId, { prismaClient })
    if (!paperPortfolio) {
      return { source: 'unavailable', reason: 'Value history is derived from simulator fills; no broker history is stored.', points: [] }
    }
    const startingCash = await internalBookCash(paperPortfolio, prismaClient)
    const paperFills = await loadPortfolioFills(userId, {
      prismaClient,
      config,
      modeOverride: 'simulated_paper',
      paperPortfolioId: paperPortfolio.id
    })
    if (!paperFills.length) return { source: 'simulated_paper', startingCash, points: [] }
    const closesByTicker = await loadCloses([...new Set(paperFills.map((f) => String(f.ticker).toUpperCase()))], range, engine)
    return {
      source: 'simulated_paper',
      startingCash,
      priceSource: 'Alpha Engine daily close',
      points: buildValueSeries({ fills: paperFills, closesByTicker, startingCash }),
    }
  }
  const paperPortfolio = await resolveInternalPortfolio(userId, prismaClient, portfolioId)
  if (!paperPortfolio) return { source: 'simulator', startingCash: null, points: [] }
  const startingCash = await internalBookCash(paperPortfolio, prismaClient)
  const fills = await loadPortfolioFills(userId, { prismaClient, config, paperPortfolioId: paperPortfolio.id })
  if (!fills.length) return { source: 'simulator', startingCash, points: [] }
  const closesByTicker = await loadCloses([...new Set(fills.map((f) => String(f.ticker).toUpperCase()))], range, engine)
  return {
    source: 'simulator',
    startingCash,
    priceSource: 'Alpha Engine daily close',
    points: buildValueSeries({ fills, closesByTicker, startingCash }),
  }
}

/**
 * Max peak-to-trough decline of an equity curve: { amount, pct, peakDate, troughDate } or null.
 * pct is relative to the peak equity.
 */
export function maxDrawdown(points) {
  let peak = null
  let worst = null
  for (const p of points) {
    if (p.equity === null || p.equity === undefined) continue
    if (!peak || p.equity > peak.equity) peak = p
    const amount = peak.equity - p.equity
    if (amount > 0 && (!worst || amount > worst.amount)) {
      worst = { amount: round2(amount), pct: peak.equity > 0 ? Number(((amount / peak.equity) * 100).toFixed(2)) : null, peakDate: peak.date, troughDate: p.date }
    }
  }
  return worst
}

/**
 * One bot's P&L at each daily close since its first fill — the same series model as the
 * portfolio (buildValueSeries) over the bot's own fills with zero starting cash, so every
 * point is cash flows + holdings at that close, i.e. realized + unrealized P&L. No separate
 * P&L calculation: the last point equals the bot's FIFO total P&L when closes agree.
 * Equity = allocation + P&L (when the bot has an allocation) for drawdown and return.
 */
export async function botValueHistory(bot, { prismaClient = prisma, config = simulationConfig(), engine = engineClient, range = '1Y', loadFills = null } = {}) {
  const rows = loadFills ? await loadFills(bot.id) : await prismaClient.execution.findMany({
    where: { botId: bot.id, filledQuantity: { gt: 0 }, filledPrice: { gt: 0 } },
    orderBy: [{ filledAt: 'asc' }, { createdAt: 'asc' }, { id: 'asc' }],
  })
  const all = rows.filter(isBrokerFill)
  const fills = sortFills(config.enabled ? all.filter((e) => isSimulatedOrderId(e.brokerOrderId)) : all.filter((e) => !isSimulatedOrderId(e.brokerOrderId)))
  const allocation = Number(bot.config?.allocatedAmount) > 0 ? Number(bot.config.allocatedAmount) : null
  if (!fills.length) return { source: config.enabled ? 'simulator' : 'broker', allocation, points: [], maxDrawdown: null }
  const closesByTicker = await loadCloses([...new Set(fills.map((f) => String(f.ticker).toUpperCase()))], range, engine)
  const points = buildValueSeries({ fills, closesByTicker, startingCash: 0 }).map((p) => ({
    date: p.date,
    pnl: p.value,
    equity: allocation !== null && p.value !== null ? round2(allocation + p.value) : null,
    fills: p.fills,
  }))
  const last = [...points].reverse().find((p) => p.pnl !== null) ?? null
  return {
    source: config.enabled ? 'simulator' : 'broker',
    priceSource: 'Alpha Engine daily close',
    allocation,
    points,
    returnPct: allocation && last ? Number(((last.pnl / allocation) * 100).toFixed(2)) : null,
    maxDrawdown: allocation ? maxDrawdown(points) : null,
  }
}

export default { valuePortfolio, valueHistory, botValueHistory, buildValuation, buildValueSeries, loadPriceMarks, fillSession }

import prisma from '../loaders/prisma.js'
import { generateId, ID_PREFIXES } from '../utils/idGenerator.js'
import { decrypt } from '../utils/encryption.js'
import { isSimulatedOrderId, simulationConfig } from './simulationService.js'
import {
  computeNetPositionMapFromExecutions,
  syncExternalUnmanagedPositions
} from './portfolioAccountingService.js'
import { normalizePortfolioEnvironment, PORTFOLIO_ENVIRONMENTS, PORTFOLIO_STATUSES } from './accountDomainService.js'

const OVERLAP_MS = 5 * 60 * 1000
const LOOKBACK_MS = 30 * 24 * 60 * 60 * 1000
const POSITION_DRIFT_TOLERANCE = 0.000001

function toDateSafe(value) {
  if (!value) return null
  const parsed = new Date(value)
  return Number.isNaN(parsed.getTime()) ? null : parsed
}

function mapBrokerStatusToExecutionStatus(status) {
  if (status === 'filled') return 'filled'
  if (status === 'partially_filled') return 'partially_filled'
  if (status === 'canceled' || status === 'cancelled' || status === 'rejected' || status === 'expired') return 'cancelled'
  return 'submitted'
}

async function fetchAlpacaOrders({ baseUrl, apiKey, apiSecret, after }) {
  const url = new URL(`${baseUrl}/v2/orders`)
  url.searchParams.set('status', 'all')
  url.searchParams.set('direction', 'desc')
  url.searchParams.set('limit', '500')
  if (after) url.searchParams.set('after', after.toISOString())

  const res = await fetch(url.toString(), {
    headers: {
      'APCA-API-KEY-ID': apiKey,
      'APCA-API-SECRET-KEY': apiSecret
    }
  })

  if (!res.ok) {
    const text = await res.text()
    throw new Error(`Alpaca ${res.status}: ${text}`)
  }
  const payload = await res.json()
  return Array.isArray(payload) ? payload : []
}

async function fetchAlpacaPositions({ baseUrl, apiKey, apiSecret }) {
  const res = await fetch(`${baseUrl}/v2/positions`, {
    headers: {
      'APCA-API-KEY-ID': apiKey,
      'APCA-API-SECRET-KEY': apiSecret
    }
  })

  if (!res.ok) {
    const text = await res.text()
    throw new Error(`Alpaca ${res.status}: ${text}`)
  }
  const payload = await res.json()
  return Array.isArray(payload) ? payload : []
}

function executionsForConnection(rows, portfolioId, connectionId) {
  const onPortfolio = (rows ?? []).filter((row) => row.portfolioId === portfolioId && !isSimulatedOrderId(row.brokerOrderId))
  const replaced = onPortfolio.some((row) => row.brokerConnectionId && row.brokerConnectionId !== connectionId)
  return onPortfolio.filter((row) => {
    if (row.brokerConnectionId && row.brokerConnectionId !== connectionId) return false
    if (!row.brokerConnectionId && replaced) return false
    return true
  })
}

async function upsertOrderAsExecution({ userId, portfolioId, connectionId, order, db }) {
  const brokerOrderId = order?.id ? String(order.id) : null
  const clientOrderId = order?.client_order_id ? String(order.client_order_id) : null
  if (!brokerOrderId && !clientOrderId) return null

  const symbol = String(order?.symbol ?? '').toUpperCase()
  const side = String(order?.side ?? '').toLowerCase() === 'sell' ? 'sell' : 'buy'
  const qty = Number(order?.qty ?? order?.filled_qty ?? 0)
  const fallbackPrice = Number(order?.limit_price ?? order?.stop_price ?? order?.filled_avg_price ?? 0)
  const filledAvgPrice = Number(order?.filled_avg_price)
  const submittedAt = toDateSafe(order?.submitted_at)
  const filledAt = toDateSafe(order?.filled_at)
  const status = String(order?.status ?? 'new')

  const existing = await db.execution.findFirst({
    where: {
      OR: [
        ...(brokerOrderId ? [{ brokerOrderId }] : []),
        ...(clientOrderId ? [{ clientOrderId }] : [])
      ]
    }
  })

  const patch = {
    brokerOrderId: brokerOrderId ?? undefined,
    clientOrderId: clientOrderId ?? undefined,
    brokerStatus: status,
    status: mapBrokerStatusToExecutionStatus(status),
    submittedAt: submittedAt ?? undefined,
    lastBrokerSyncAt: new Date(),
    filledAt: filledAt ?? undefined,
    filledPrice: Number.isFinite(filledAvgPrice) ? filledAvgPrice : undefined,
    filledQuantity: Number.isFinite(Number(order?.filled_qty)) ? Number(order.filled_qty) : undefined
  }

  if (existing) {
    if (existing.portfolioId !== portfolioId) return null
    if (isSimulatedOrderId(existing.brokerOrderId)) return null
    if (existing.brokerConnectionId && existing.brokerConnectionId !== connectionId) return null
    return db.execution.update({
      where: { id: existing.id },
      data: patch
    })
  }

  if (!symbol || !Number.isFinite(qty) || qty <= 0) return null

  return db.execution.create({
    data: {
      id: generateId(ID_PREFIXES.EXECUTION),
      userId,
      portfolioId,
      ticker: symbol,
      direction: side,
      quantity: qty,
      price: Number.isFinite(fallbackPrice) && fallbackPrice > 0 ? fallbackPrice : 0.01,
      commission: 0,
      fees: 0,
      origin: 'external',
      sourceType: 'UNKNOWN',
      brokerConnectionId: connectionId,
      ...patch
    }
  })
}

function buildLocalPositionMap(executions) {
  return computeNetPositionMapFromExecutions(
    (executions ?? []).map((e) => ({
      ...e,
      filledQuantity: e.filledQuantity ?? e.quantity,
      filledPrice: e.filledPrice ?? e.price ?? 1
    }))
  )
}

function buildBrokerPositionMap(positions) {
  const map = new Map()
  for (const position of positions) {
    const ticker = String(position?.symbol ?? '').toUpperCase()
    if (!ticker) continue
    const qty = Number(position?.qty ?? 0)
    const avgPrice = Number(position?.avg_entry_price ?? 0)
    if (!Number.isFinite(qty)) continue
    map.set(ticker, {
      qty,
      avgPrice: Number.isFinite(avgPrice) ? avgPrice : 0
    })
  }
  return map
}

async function detectPositionDrift(portfolio, connectionId, brokerPositions, db) {
  const executions = await db.execution.findMany({ where: { portfolioId: portfolio.id } })
  const scoped = executionsForConnection(executions, portfolio.id, connectionId)
  const localMap = buildLocalPositionMap(scoped)
  const brokerMap = buildBrokerPositionMap(brokerPositions)

  const symbols = new Set([...localMap.keys(), ...brokerMap.keys()])
  const mismatches = []
  for (const symbol of symbols) {
    const localQty = Number(localMap.get(symbol) ?? 0)
    const brokerEntry = brokerMap.get(symbol)
    if (!brokerEntry && Math.abs(localQty) > POSITION_DRIFT_TOLERANCE) {
      mismatches.push({
        symbol,
        localQty,
        brokerQty: 0,
        brokerAvgPrice: 0
      })
      continue
    }

    const brokerQty = Number(brokerEntry?.qty ?? 0)
    const brokerAvgPrice = Number(brokerEntry?.avgPrice ?? 0)

    if (Math.abs(localQty - brokerQty) <= POSITION_DRIFT_TOLERANCE) continue
    mismatches.push({
      symbol,
      localQty,
      brokerQty,
      brokerAvgPrice
    })
  }

  return {
    inSync: mismatches.length === 0,
    mismatchCount: mismatches.length,
    mismatchDetails: mismatches,
    positionSource: mismatches.length > 0 ? 'broker' : 'db'
  }
}

function notApplicable(reason, portfolio = null) {
  return {
    applicable: false,
    reason,
    synced: false,
    lastSyncStatus: reason === 'no_external_portfolio' ? 'not_applicable' : 'unavailable',
    lastSyncedAt: null,
    lastSyncError: null,
    inSync: null,
    mismatchCount: 0,
    mismatchDetails: [],
    mismatchSymbols: [],
    positionSource: 'unavailable',
    portfolioId: portfolio?.id ?? null,
    brokerConnectionId: portfolio?.brokerConnectionId ?? null,
    imported: 0,
    scannedOrders: 0,
    sourceOfTruth: {
      executionHistory: 'db',
      positionsEquity: 'unavailable',
      stats: 'unavailable'
    }
  }
}

async function externalPortfolios(userId, portfolioId, db) {
  if (portfolioId) {
    const portfolio = typeof db.portfolio?.findUnique === 'function'
      ? await db.portfolio.findUnique({ where: { id: String(portfolioId) } })
      : null
    if (!portfolio || String(portfolio.userId) !== String(userId)) return { error: 'not_found' }
    return { portfolios: [portfolio] }
  }
  const rows = typeof db.portfolio?.findMany === 'function'
    ? await db.portfolio.findMany({ where: { userId: String(userId), environment: PORTFOLIO_ENVIRONMENTS.ALPACA_PAPER } }).catch(() => [])
    : []
  return { portfolios: rows }
}

async function paperCredentials(connection) {
  if (!connection || connection.status !== 'active' || connection.environment !== PORTFOLIO_ENVIRONMENTS.ALPACA_PAPER) return null
  if (!connection.encryptedApiKey || !connection.encryptedApiSecret) return null
  try {
    const apiKey = decrypt(connection.encryptedApiKey)
    const apiSecret = decrypt(connection.encryptedApiSecret)
    if (!apiKey || !apiSecret) return null
    return {
      apiKey,
      apiSecret,
      brokerConnectionId: connection.id,
      baseUrl: 'https://paper-api.alpaca.markets'
    }
  } catch {
    return null
  }
}

async function checkpointFor(db, portfolioId, brokerConnectionId) {
  if (typeof db.brokerSyncCheckpoint?.findFirst !== 'function') return null
  return db.brokerSyncCheckpoint.findFirst({ where: { portfolioId, brokerConnectionId } })
}

async function writeCheckpoint(db, { userId, portfolioId, brokerConnectionId, update, create }) {
  const existing = await checkpointFor(db, portfolioId, brokerConnectionId)
  if (existing) return db.brokerSyncCheckpoint.update({ where: { id: existing.id }, data: update })
  return db.brokerSyncCheckpoint.create({
    data: { userId, portfolioId, brokerConnectionId, ...create }
  })
}

function statusFromCheckpoint(checkpoint, portfolio) {
  const details = Array.isArray(checkpoint?.mismatchDetails) ? checkpoint.mismatchDetails : []
  return {
    applicable: true,
    synced: Boolean(checkpoint?.lastSyncedAt),
    lastSyncStatus: checkpoint?.lastSyncStatus ?? 'never',
    lastSyncedAt: checkpoint?.lastSyncedAt ?? null,
    lastSyncError: checkpoint?.lastSyncError ?? null,
    inSync: checkpoint ? checkpoint.inSync : null,
    mismatchCount: checkpoint?.mismatchCount ?? 0,
    mismatchDetails: details,
    mismatchSymbols: details.map((item) => String(item?.symbol ?? '')).filter(Boolean),
    positionSource: checkpoint?.positionSource ?? 'unavailable',
    portfolioId: portfolio.id,
    brokerConnectionId: portfolio.brokerConnectionId ?? null,
    sourceOfTruth: {
      executionHistory: 'db',
      positionsEquity: checkpoint?.positionSource === 'broker' || checkpoint?.positionSource === 'db' ? 'alpaca_paper' : 'unavailable',
      stats: 'hybrid'
    }
  }
}

export async function getReconcileStatus(userId, { portfolioId = null, prismaClient = prisma } = {}) {
  const selected = await externalPortfolios(userId, portfolioId, prismaClient)
  if (selected.error) return notApplicable('portfolio_not_found')
  const targets = []
  for (const portfolio of selected.portfolios) {
    const environment = normalizePortfolioEnvironment(portfolio)
    if (environment !== PORTFOLIO_ENVIRONMENTS.ALPACA_PAPER) {
      targets.push(notApplicable('internal_sim', portfolio))
      continue
    }
    const checkpoint = await checkpointFor(prismaClient, portfolio.id, portfolio.brokerConnectionId)
    targets.push(statusFromCheckpoint(checkpoint, portfolio))
  }
  if (!targets.length) return notApplicable('no_external_portfolio')
  if (targets.length === 1) return targets[0]
  return {
    applicable: targets.some((row) => row.applicable !== false),
    portfolios: targets,
    inSync: targets.some((row) => row.inSync === false) ? false : targets.every((row) => row.inSync === true) ? true : null,
    mismatchCount: targets.reduce((sum, row) => sum + (row.mismatchCount || 0), 0),
    positionSource: 'alpaca_paper',
    lastSyncStatus: targets.some((row) => row.lastSyncStatus === 'unavailable') ? 'unavailable' : 'ok'
  }
}

async function reconcilePortfolio(userId, portfolio, { prismaClient, fetchOrders, fetchPositions }) {
  const environment = normalizePortfolioEnvironment(portfolio)
  if (environment === PORTFOLIO_ENVIRONMENTS.INTERNAL_SIM) return notApplicable('internal_sim', portfolio)
  if (environment === PORTFOLIO_ENVIRONMENTS.ALPACA_LIVE) return notApplicable('live_disabled', portfolio)
  if (!portfolio.brokerConnectionId) return notApplicable('broker_connection_required', portfolio)

  const connection = typeof prismaClient.brokerConnection?.findUnique === 'function'
    ? await prismaClient.brokerConnection.findUnique({ where: { id: portfolio.brokerConnectionId } })
    : null
  if (!connection || connection.userId !== portfolio.userId) return notApplicable('broker_unavailable', portfolio)
  const creds = await paperCredentials(connection)
  if (!creds) return notApplicable(connection.status === 'active' ? 'broker_unavailable' : 'broker_disconnected', portfolio)

  const checkpoint = await checkpointFor(prismaClient, portfolio.id, connection.id)
  const now = Date.now()
  const baseline = checkpoint?.lastSyncedAt
    ? new Date(checkpoint.lastSyncedAt.getTime() - OVERLAP_MS)
    : new Date(now - LOOKBACK_MS)

  try {
    const orders = await fetchOrders({ ...creds, after: baseline })
    let imported = 0
    let newestOrderAt = checkpoint?.lastSyncOrderAt ?? null
    const boundedOrders = orders.slice(0, 500)
    for (const order of boundedOrders) {
      const updated = await upsertOrderAsExecution({
        userId,
        portfolioId: portfolio.id,
        connectionId: connection.id,
        order,
        db: prismaClient
      })
      if (updated) imported += 1
      const candidate = toDateSafe(order?.updated_at) ?? toDateSafe(order?.submitted_at)
      if (candidate && (!newestOrderAt || candidate > newestOrderAt)) newestOrderAt = candidate
    }

    const brokerPositions = await fetchPositions(creds)
    const drift = await detectPositionDrift(portfolio, connection.id, brokerPositions, prismaClient)
    if (typeof prismaClient.positionLot?.upsert === 'function') {
      const localExecs = executionsForConnection(
        await prismaClient.execution.findMany({ where: { portfolioId: portfolio.id } }).catch(() => []),
        portfolio.id,
        connection.id
      )
      await syncExternalUnmanagedPositions({
        portfolioId: portfolio.id,
        userId,
        brokerPositions,
        localExecutions: localExecs,
        prismaClient
      }).catch(() => {})
    }

    if (typeof prismaClient.portfolio?.updateMany === 'function') {
      if (!drift.inSync && drift.mismatchCount > 0) {
        await prismaClient.portfolio.updateMany({
          where: { id: portfolio.id, userId, status: PORTFOLIO_STATUSES.ACTIVE },
          data: { status: PORTFOLIO_STATUSES.QUARANTINED_DRIFT }
        }).catch(() => {})
      } else if (drift.inSync) {
        await prismaClient.portfolio.updateMany({
          where: { id: portfolio.id, userId, status: PORTFOLIO_STATUSES.QUARANTINED_DRIFT },
          data: { status: PORTFOLIO_STATUSES.ACTIVE }
        }).catch(() => {})
      }
    }

    const saved = await writeCheckpoint(prismaClient, {
      userId,
      portfolioId: portfolio.id,
      brokerConnectionId: connection.id,
      update: {
        lastSyncedAt: new Date(),
        lastSyncStatus: 'ok',
        lastSyncError: null,
        lastSyncOrderAt: newestOrderAt,
        inSync: drift.inSync,
        mismatchCount: drift.mismatchCount,
        mismatchDetails: drift.mismatchDetails,
        positionSource: drift.positionSource
      },
      create: {
        lastSyncedAt: new Date(),
        lastSyncStatus: 'ok',
        lastSyncError: null,
        lastSyncOrderAt: newestOrderAt,
        inSync: drift.inSync,
        mismatchCount: drift.mismatchCount,
        mismatchDetails: drift.mismatchDetails,
        positionSource: drift.positionSource
      }
    })
    return {
      applicable: true,
      imported,
      scannedOrders: boundedOrders.length,
      hasMoreOrders: orders.length > boundedOrders.length,
      lastSyncedAt: saved.lastSyncedAt,
      lastSyncStatus: saved.lastSyncStatus,
      inSync: saved.inSync,
      mismatchCount: saved.mismatchCount,
      positionSource: saved.positionSource,
      portfolioId: portfolio.id,
      brokerConnectionId: connection.id
    }
  } catch (error) {
    await writeCheckpoint(prismaClient, {
      userId,
      portfolioId: portfolio.id,
      brokerConnectionId: connection.id,
      update: { lastSyncStatus: 'error', lastSyncError: error.message, positionSource: 'unavailable' },
      create: {
        lastSyncedAt: new Date(),
        lastSyncStatus: 'error',
        lastSyncError: error.message,
        inSync: false,
        mismatchCount: 0,
        mismatchDetails: [],
        positionSource: 'unavailable'
      }
    }).catch(() => {})
    throw error
  }
}

export async function reconcileBrokerActivity(userId, { portfolioId = null, prismaClient = prisma, fetchOrders = fetchAlpacaOrders, fetchPositions = fetchAlpacaPositions } = {}) {
  const selected = await externalPortfolios(userId, portfolioId, prismaClient)
  if (selected.error) return notApplicable('portfolio_not_found')
  if (!selected.portfolios.length) return notApplicable('no_external_portfolio')
  const results = []
  for (const portfolio of selected.portfolios) {
    results.push(await reconcilePortfolio(userId, portfolio, { prismaClient, fetchOrders, fetchPositions }))
  }
  if (results.length === 1) return results[0]
  return {
    applicable: results.some((row) => row.applicable !== false),
    portfolios: results,
    imported: results.reduce((sum, row) => sum + (row.imported || 0), 0),
    scannedOrders: results.reduce((sum, row) => sum + (row.scannedOrders || 0), 0),
    inSync: results.some((row) => row.inSync === false) ? false : results.every((row) => row.inSync === true) ? true : null,
    mismatchCount: results.reduce((sum, row) => sum + (row.mismatchCount || 0), 0)
  }
}

/**
 * Platform-wide broker fleet status and drift radar for administrator inspection.
 */
export async function getBrokerFleetStatus({ prismaClient = prisma } = {}) {
  const [connections, checkpoints, users] = await Promise.all([
    prismaClient.brokerConnection.findMany().catch(() => []),
    prismaClient.brokerSyncCheckpoint.findMany().catch(() => []),
    prismaClient.user.findMany({ select: { id: true, email: true, name: true } }).catch(() => [])
  ])

  const userMap = new Map(users.map((u) => [u.id, u]))
  const checkpointMap = new Map(checkpoints.filter((row) => row.brokerConnectionId).map((row) => [row.brokerConnectionId, row]))
  const paperCount = connections.filter((row) => row.environment !== PORTFOLIO_ENVIRONMENTS.ALPACA_LIVE).length
  const liveCount = connections.filter((row) => row.environment === PORTFOLIO_ENVIRONMENTS.ALPACA_LIVE).length
  let inSyncCount = 0
  let driftedCount = 0
  const driftedAccounts = []

  for (const connection of connections) {
    if (connection.status !== 'active') continue
    const cp = checkpointMap.get(connection.id)
    const user = userMap.get(connection.userId)
    const live = connection.environment === PORTFOLIO_ENVIRONMENTS.ALPACA_LIVE
    const unavailable = !cp || cp.positionSource === 'unavailable' || cp.lastSyncStatus === 'unavailable'
    const inSync = unavailable ? null : cp.inSync
    const mismatchCount = unavailable ? 0 : cp.mismatchCount
    if (inSync === false || mismatchCount > 0) {
      driftedCount += 1
      driftedAccounts.push({
        userId: connection.userId,
        userEmail: user?.email ?? 'unknown',
        portfolioId: cp?.portfolioId ?? null,
        brokerConnectionId: connection.id,
        paper: !live,
        lastSyncedAt: cp?.lastSyncedAt ?? null,
        lastSyncStatus: cp?.lastSyncStatus ?? 'pending',
        mismatchCount,
        mismatchDetails: Array.isArray(cp?.mismatchDetails) ? cp.mismatchDetails : [],
        positionSource: cp?.positionSource ?? 'unknown'
      })
    } else if (inSync === true) {
      inSyncCount += 1
    }
  }

  return {
    timestamp: new Date().toISOString(),
    simulatedMode: simulationConfig().enabled,
    fleet: {
      totalAccounts: connections.length,
      paperAccounts: paperCount,
      liveAccounts: liveCount,
      inSyncAccounts: inSyncCount,
      driftedAccountsCount: driftedCount
    },
    driftedAccounts
  }
}

/**
 * Triggers an on-demand reconciliation sweep across active external paper portfolios.
 */
export async function reconcileBrokerFleet({ prismaClient = prisma } = {}) {
  const portfolios = typeof prismaClient.portfolio?.findMany === 'function'
    ? await prismaClient.portfolio.findMany({ where: { environment: PORTFOLIO_ENVIRONMENTS.ALPACA_PAPER, status: PORTFOLIO_STATUSES.ACTIVE } }).catch(() => [])
    : []
  const targets = portfolios.filter((portfolio) => portfolio.brokerConnectionId)
  const results = { total: targets.length, succeeded: 0, failed: 0, errors: [] }
  for (const portfolio of targets) {
    try {
      const result = await reconcileBrokerActivity(portfolio.userId, { portfolioId: portfolio.id, prismaClient })
      if (result.applicable === false) continue
      results.succeeded += 1
    } catch (err) {
      results.failed += 1
      results.errors.push({ userId: portfolio.userId, portfolioId: portfolio.id, error: err.message })
    }
  }
  return results
}

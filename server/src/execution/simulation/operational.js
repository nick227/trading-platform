import { randomUUID } from 'node:crypto'
import prisma from '../../loaders/prisma.js'
import { dailyOpeningObservation, readDailyOpeningObservation } from './observations.js'
import { evaluateDailySimulation } from './eligibility.js'
import { simulationClock } from './clock.js'
import { readSimulationInstructions } from './contract.js'
import { computePortfolioAvailableResourcesTx, finalizeReservationForExecution } from '../../policy/centralPolicyEngine.js'
import { normalizePortfolioEnvironment } from '../../services/accountDomainService.js'
import { readEmergencyStop } from '../../services/emergencyStopService.js'
import { resolveExecutionLotOwner, recordPortfolioCashFlow } from '../../services/portfolioAccountingService.js'
import { calculateFifoAccounting } from '../../services/botAccountingService.js'
import { toMicros, mulMicros } from '../../domain/money.js'

// READ COMMITTED avoids a pre-lock snapshot hiding receipts/cancellations committed
// while we waited. No network calls or externally visible claim precede commit.
const TX = { isolationLevel: 'ReadCommitted', maxWait: 10000, timeout: 30000 }
export async function databaseSimulationTime(tx) {
  const [row] = await tx.$queryRaw`SELECT UTC_TIMESTAMP(3) AS at`
  return new Date(row.at)
}
async function lockSymbol(tx, symbol) {
  await tx.simulationSymbol.createMany({ data: [{ symbol }], skipDuplicates: true })
  await tx.$queryRaw`SELECT symbol FROM SimulationSymbol WHERE symbol = ${symbol} FOR UPDATE`
}
async function lockPortfolio(tx, portfolioId) {
  await tx.$queryRaw`SELECT id FROM Portfolio WHERE id = ${portfolioId} FOR UPDATE`
  return tx.portfolio.findUnique({ where: { id: portfolioId } })
}
function internalPortfolio(portfolio) {
  if (!portfolio || normalizePortfolioEnvironment(portfolio) !== 'internal_sim' || portfolio.brokerConnectionId) {
    throw new Error('operational_simulation_requires_internal_portfolio')
  }
}
function operationalOrder(order) {
  const contract = readSimulationInstructions(order)
  if (!contract || contract.simulationClockMode !== 'exchange' || order.brokerConnectionId || order.sourceType === 'AI_REPLAY') {
    throw new Error('operational_simulation_requires_exchange_contract')
  }
  return contract
}
async function audit(tx, order, eventType, detail, metadata, at) {
  await tx.executionAudit.create({ data: {
    id: `aud_${randomUUID()}`, executionId: order.id, userId: order.userId,
    workerId: 'simulation_v1', eventType, detail, metadata, createdAt: at
  } })
}

/** Trusted ingestion boundary; callers cannot supply operational receipt time. */
export async function retainSimulationObservation(bar, { db = prisma, now = databaseSimulationTime } = {}) {
  if (bar.clockMode && bar.clockMode !== 'exchange') throw new Error('replay_receipt_forbidden')
  if ('availableAt' in bar) throw new Error('operational_receipt_time_is_database_owned')
  return db.$transaction(async tx => {
    // Validate before using any source fields as a locking key.
    dailyOpeningObservation({ ...bar, clockMode: 'exchange', availableAt: bar.observedAt })
    await lockSymbol(tx, bar.symbol)
    const existing = await tx.simulationObservation.findUnique({ where: {
      symbol_session_modelVersion: { symbol: bar.symbol, session: bar.session, modelVersion: 'daily_session_v1' }
    } })
    if (existing) return readDailyOpeningObservation(existing.evidence)
    const evidence = dailyOpeningObservation({ ...bar, clockMode: 'exchange', availableAt: await now(tx) })
    await tx.simulationObservation.create({ data: {
      id: evidence.id, symbol: evidence.symbol, session: evidence.session,
      modelVersion: evidence.modelVersion, availableAt: new Date(evidence.availableAt), evidence
    } })
    return evidence
  }, TX)
}

/** Persist intent only; the processor decides whether earlier received evidence wins. */
export async function requestSimulationCancellation({ executionId, userId, reason = 'user_requested' }, { db = prisma, now = databaseSimulationTime } = {}) {
  const ref = await db.execution.findUnique({ where: { id: executionId } })
  if (!ref || ref.userId !== userId) throw new Error('simulation_order_not_found')
  return db.$transaction(async tx => {
    const portfolio = await lockPortfolio(tx, ref.portfolioId)
    internalPortfolio(portfolio)
    await lockSymbol(tx, ref.ticker)
    await tx.$queryRaw`SELECT id FROM Execution WHERE id = ${executionId} FOR UPDATE`
    const order = await tx.execution.findUnique({ where: { id: executionId } })
    operationalOrder(order)
    if (order.userId !== userId || portfolio.userId !== userId) throw new Error('simulation_order_not_found')
    if (order.status !== 'queued' || order.cancelRequestedAt) return order
    const at = await now(tx)
    if (at < order.simulationAcceptedAt) throw new Error('simulation_clock_precedes_acceptance')
    const updated = await tx.execution.update({ where: { id: executionId }, data: {
      cancelRequestedAt: at, cancelRequestedBy: userId, cancelRequestReason: reason,
      version: { increment: 1 }
    } })
    await audit(tx, order, 'cancel_requested', 'Simulation cancellation requested', { reason }, at)
    return updated
  }, TX)
}

async function settle(tx, portfolio, order, result, at) {
  const claimed = await tx.execution.updateMany({ where: { id: order.id, status: 'queued', version: order.version },
    data: { status: 'processing', lockedAt: at, lockedBy: 'simulation_v1' } })
  if (claimed.count !== 1) throw new Error('simulation_execution_ownership_lost')
  const common = { simulationLastEvaluatedAt: at, lockedAt: null, lockedBy: null, version: { increment: 1 } }
  if (result.kind === 'pending') {
    await tx.execution.update({ where: { id: order.id }, data: { ...common, status: 'queued', simulationPendingReason: result.reason } })
    return { id: order.id, status: 'queued', reason: result.reason }
  }
  let status = result.kind === 'fill_candidate' ? 'filled' : result.kind
  let reason = null
  let pnl = 0
  const qty = toMicros(order.quantity)
  const fees = toMicros(order.fees) + toMicros(order.commission)
  const owner = resolveExecutionLotOwner(order)
  if (status === 'filled') {
    if (qty <= 0n || toMicros(order.fees) < 0n || toMicros(order.commission) < 0n || order.filledQuantity > 0 || order.brokerOrderId || order.submitAttemptedAt) throw new Error('invalid_unfilled_simulation_order')
    if (toMicros(Number(result.price)) !== toMicros(result.price)) throw new Error('simulation_fill_price_not_representable')
    if (await tx.portfolioCashEntry.findUnique({ where: { externalActivityId: `exec_fill:${order.id}` } })) throw new Error('unexpected_existing_simulation_cash_entry')
    const user = await tx.user.findUnique({ where: { id: order.userId } })
    if (!user || portfolio.userId !== order.userId) throw new Error('simulation_owner_mismatch')
    const reservation = await tx.portfolioCapitalReservation.findUnique({ where: { executionId: order.id } })
    if (!reservation || reservation.status !== 'active' || reservation.portfolioId !== portfolio.id ||
        reservation.userId !== order.userId || reservation.side !== order.direction || reservation.symbol !== order.ticker ||
        reservation.ownerType !== owner.ownerType || reservation.ownerId !== owner.ownerId) throw new Error('simulation_reservation_missing_or_mismatched')
    if (portfolio.status !== 'active') reason = 'portfolio_not_active'
    else if (readEmergencyStop(user.riskSettings).active) reason = 'emergency_stop_active'
    const resources = await computePortfolioAvailableResourcesTx(tx, portfolio, { excludeExecutionId: order.id, strict: true })
    const gross = mulMicros(qty, toMicros(result.price))
    if (order.direction === 'buy') {
      if (resources.availableCashMicros === null) throw new Error('simulation_cash_unavailable')
      if (gross + fees > resources.availableCashMicros) reason ??= 'insufficient_funds_at_execution'
    } else {
      const key = `${owner.ownerType}:${owner.ownerId}`
      const owned = resources.ownedQtyMicrosByOwnerSymbol.get(`${key}:${order.ticker}`) ?? 0n
      const reserved = resources.reservedSellByOwnerSymbol.get(`${key}:${order.ticker}`) ?? 0n
      if (qty > owned - reserved) reason ??= 'insufficient_owned_shares_at_execution'
      if (resources.availableCashMicros + gross < fees) reason ??= 'insufficient_funds_for_fees'
    }
    if (reason) status = 'refused'
    else {
      // FIFO uses the existing owner partition. Cash and fill are committed together;
      // readers derive positions from Execution, never by replaying a new fill model.
      const fills = await tx.execution.findMany({ where: { portfolioId: portfolio.id, filledQuantity: { gt: 0 } } })
      const ownedFills = fills.filter(f => {
        const other = resolveExecutionLotOwner(f)
        return other.ownerType === owner.ownerType && other.ownerId === owner.ownerId
      })
      const candidate = { ...order, filledQuantity: order.quantity, filledPrice: Number(result.price), filledAt: at }
      pnl = calculateFifoAccounting([...ownedFills, candidate]).perExecutionPnl.get(order.id) ?? 0
      await recordPortfolioCashFlow({ portfolioId: portfolio.id, userId: order.userId,
        entryType: order.direction === 'buy' ? 'fill_debit' : 'fill_credit',
        amount: order.direction === 'buy' ? -(gross + fees) : gross - fees,
        externalActivityId: `exec_fill:${order.id}`, executionId: order.id, effectiveAt: at,
        metadata: { modelVersion: order.simulationModelVersion, observationId: result.observation.id }, prismaClient: tx })
    }
  }
  const data = { ...common, status, simulationProcessedAt: at, simulationPendingReason: null,
    lockedAt: null, lockedBy: null, activeIntentKey: null, attempts: { increment: 1 } }
  if (result.kind === 'fill_candidate') Object.assign(data, {
    simulationEventAt: new Date(result.eventAt), simulationObservedAt: new Date(result.observedAt),
    simulationAvailableAt: new Date(result.availableAt), simulationObservationId: result.observation.id,
    simulationObservation: result.observation, simulationTriggeredAt: result.triggeredAt ? new Date(result.triggeredAt) : null
  })
  if (status === 'filled') Object.assign(data, { filledPrice: Number(result.price), filledQuantity: order.quantity,
    filledAt: at, pnl, brokerStatus: 'filled' })
  if (status === 'refused') data.refusalReason = reason
  const updated = await tx.execution.updateMany({ where: { id: order.id, status: 'processing', version: order.version }, data })
  if (updated.count !== 1) throw new Error('simulation_execution_ownership_lost')
  await finalizeReservationForExecution(tx, { executionId: order.id, status, reason: reason ?? `simulation_${status}` })
  await audit(tx, order, status === 'filled' ? 'filled' : status === 'cancelled' ? 'cancelled' : status === 'refused' ? 'risk_blocked' : 'reconciled',
    `Daily simulation ${status}`, { status, reason, modelVersion: order.simulationModelVersion,
      observationId: result.observation?.id ?? null, effectiveAt: result.effectiveAt ?? result.eventAt ?? null }, at)
  return { id: order.id, status, reason }
}

/** One durable unit is a portfolio transaction. Crash/timeout rolls the whole unit back. */
export async function processSimulationPortfolio(portfolioId, { db = prisma, now = databaseSimulationTime } = {}) {
  return db.$transaction(async tx => {
    const portfolio = await lockPortfolio(tx, portfolioId)
    internalPortfolio(portfolio)
    const orders = await tx.execution.findMany({ where: { portfolioId, simulationContractVersion: 1, status: 'queued' },
      orderBy: [{ simulationAcceptedAt: 'asc' }, { id: 'asc' }] })
    for (const symbol of [...new Set(orders.map(o => o.ticker))].sort()) await lockSymbol(tx, symbol)
    // Lock cancellations even from an older application before evaluating.
    await tx.$queryRaw`SELECT id FROM Execution WHERE portfolioId = ${portfolioId} AND simulationContractVersion = 1 AND status = 'queued' FOR UPDATE`
    const at = await now(tx)
    const clock = simulationClock({ mode: 'exchange', at })
    const proposals = []
    for (const ref of orders) {
      const order = await tx.execution.findUnique({ where: { id: ref.id } })
      if (order.status !== 'queued') continue
      operationalOrder(order)
      if (order.userId !== portfolio.userId || order.origin === 'external') throw new Error('simulation_owner_mismatch')
      if (at < order.simulationAcceptedAt || (order.simulationLastEvaluatedAt && at < order.simulationLastEvaluatedAt)) throw new Error('simulation_clock_moved_backwards')
      const rows = await tx.simulationObservation.findMany({ where: { symbol: order.ticker, session: { gte: order.simulationEligibleSession }, availableAt: { lte: at } } })
      const result = evaluateDailySimulation({ execution: order, clock, observations: rows.map(r => r.evidence) })
      proposals.push({ order, result })
    }
    // Confirmation evidence/cancellation/expiry time first, then acceptance/id. Competing workers cannot
    // choose a different winner merely by claiming a different order first.
    proposals.sort((a, b) => String(a.result.availableAt ?? a.result.finalizedAt ?? a.result.effectiveAt ?? '9999').localeCompare(String(b.result.availableAt ?? b.result.finalizedAt ?? b.result.effectiveAt ?? '9999')) ||
      +a.order.simulationAcceptedAt - +b.order.simulationAcceptedAt || a.order.id.localeCompare(b.order.id))
    const results = []
    for (const { order, result } of proposals) results.push(await settle(tx, portfolio, order, result, at))
    return results
  }, TX)
}

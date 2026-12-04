import { randomUUID } from 'node:crypto'
import prisma from '../../loaders/prisma.js'
import { toMicros, mulMicros } from '../../domain/money.js'
import { dailySimulationInstructions } from './clock.js'
import { databaseSimulationTime } from './operational.js'
import { evaluateAndReserveTradeIntentTx, buildAuthorizationEnvelope, buildMarketObservation, AUTHORIZATION_MODES } from '../../policy/centralPolicyEngine.js'

function fail(code, message) { return Object.assign(new Error(message), { code, statusCode: 409 }) }
const ATTRIBUTION = ['id', 'userId', 'portfolioId', 'strategyId', 'predictionId', 'botId', 'botRunId', 'ticker', 'direction', 'quantity', 'price', 'origin', 'sourceType', 'sourceId', 'clientOrderId', 'activeIntentKey', 'signalScore', 'isManual']

/** All operational producers enter here inside their existing atomic transaction. */
export async function admitSimulationOrderTx(tx, { data, authorization, marketObservation, instructions = {}, preReserved = false, signalSession = null, auditMetadata = {}, now = databaseSimulationTime }) {
  if (data.sourceType === 'AI_REPLAY') throw fail('RESEARCH_ISOLATION_REQUIRED', 'Replay orders cannot write operational portfolios')
  await tx.$queryRaw`SELECT id FROM Portfolio WHERE id = ${data.portfolioId} FOR UPDATE`
  const portfolio = await tx.portfolio.findUnique({ where: { id: data.portfolioId } })
  if (!portfolio || portfolio.userId !== data.userId || portfolio.environment !== 'internal_sim' || portfolio.brokerConnectionId) {
    throw fail('PAPER_ONLY', 'An owned internal simulation portfolio is required')
  }
  if (portfolio.status !== 'active') throw fail('ORDER_REFUSED', 'Portfolio is not active')
  if (data.botId) {
    const bot = await tx.bot.findUnique({ where: { id: data.botId } })
    if (!bot || !bot.enabled || bot.deletedAt || bot.userId !== data.userId || bot.portfolioId !== data.portfolioId) throw fail('ORDER_REFUSED', 'Program mandate is inactive')
  }
  const at = await now(tx)
  const contract = dailySimulationInstructions({ clock: { mode: 'exchange', at }, decisionAt: at,
    orderType: instructions.orderType ?? 'market', timeInForce: instructions.timeInForce ?? 'day',
    limitPrice: instructions.limitPrice, stopPrice: instructions.stopPrice })
  const existing = await tx.execution.findFirst({ where: { OR: [
    { id: data.id }, ...(data.clientOrderId ? [{ clientOrderId: data.clientOrderId }] : [])
  ] } })
  if (existing) {
    const same = ['userId', 'portfolioId', 'ticker', 'direction'].every(k => existing[k] === data[k]) && Number(existing.quantity) === Number(data.quantity) &&
      existing.simulationOrderType === contract.simulationOrderType && existing.simulationTimeInForce === contract.simulationTimeInForce &&
      toMicros(existing.simulationLimitPrice) === toMicros(contract.simulationLimitPrice) &&
      toMicros(existing.simulationStopPrice) === toMicros(contract.simulationStopPrice)
    if (!same) throw fail('REQUEST_ID_CONFLICT', 'Request ID already belongs to a different order')
    return existing
  }
  if (preReserved) {
    const reservation = await tx.portfolioCapitalReservation.findUnique({ where: { executionId: data.id } })
    if (!reservation || reservation.status !== 'active' || reservation.portfolioId !== data.portfolioId || reservation.userId !== data.userId ||
        reservation.symbol !== data.ticker || reservation.side !== data.direction || reservation.ownerId !== String(data.botId ?? data.userId) ||
        reservation.ownerType !== (data.botId ? 'bot' : 'manual_platform') ||
        (data.direction === 'buy' ? BigInt(reservation.reservedCashMicros ?? 0) < mulMicros(toMicros(data.quantity), toMicros(data.price)) : BigInt(reservation.reservedQtyMicros ?? 0) < toMicros(data.quantity))) {
      throw fail('RESERVATION_REQUIRED', 'An active matching policy reservation is required')
    }
  } else {
    const decision = await evaluateAndReserveTradeIntentTx(tx, { executionId: data.id, userId: data.userId, portfolioId: data.portfolioId,
      botId: data.botId ?? null, symbol: data.ticker, side: data.direction, quantity: data.quantity, referencePrice: data.price,
      executionTiming: 'next_open', authorization, marketObservation, now: at })
    if (!decision.allowed) throw fail('ORDER_REFUSED', decision.reason)
  }
  const clean = Object.fromEntries(ATTRIBUTION.filter(key => data[key] !== undefined).map(key => [key, data[key]]))
  const execution = await tx.execution.create({ data: { ...clean, ...contract, status: 'queued',
    commission: 0, fees: 0, pnl: 0, simSession: signalSession ?? contract.simulationEligibleSession, scheduledFor: contract.simulationEligibleAt,
    simulationPendingReason: 'awaiting_session', createdAt: at } })
  await tx.executionAudit.create({ data: { id: `aud_${randomUUID()}`, executionId: execution.id, userId: execution.userId,
    eventType: 'execution_created', detail: `Daily simulation order accepted for ${execution.ticker}`,
    metadata: { ...auditMetadata, modelVersion: contract.simulationModelVersion, orderType: contract.simulationOrderType,
      timeInForce: contract.simulationTimeInForce, eligibleSession: contract.simulationEligibleSession, targetSession: contract.simulationEligibleSession }, createdAt: at } })
  return execution
}
export async function admitSimulationOrder(input, { db = prisma } = {}) {
  return db.$transaction(tx => admitSimulationOrderTx(tx, input), { isolationLevel: 'ReadCommitted', timeout: 30000 })
}

/** Existing saved paper mandates may propose orders, never fill prices. */
export async function admitPaperMandateOrder(db, { data, auditMetadata = {} }) {
  return admitSimulationOrder({ data, auditMetadata,
    authorization: buildAuthorizationEnvelope({ authorizationMode: AUTHORIZATION_MODES.PAPER_VETO_SIM_ONLY,
      actorUserId: data.userId, botId: data.botId, mandatePayload: { sourceId: data.sourceId, sourceType: data.sourceType } }),
    marketObservation: buildMarketObservation({ symbol: data.ticker, price: data.price,
      asOfSession: new Date().toISOString().slice(0, 10), source: 'program_reservation_estimate' })
  }, { db })
}

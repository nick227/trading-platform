import { createHash } from 'node:crypto'
import { engineClient } from '../clients/engine.js'
import { isExplicitInternalSimPortfolio } from '../execution/providerRegistry.js'
import prisma from '../loaders/prisma.js'
import { generateId, ID_PREFIXES } from '../utils/idGenerator.js'
import { simOrderId } from './simulationService.js'
import { paperSyncCeiling } from './community/personalitySync.js'
import {
  AUTHORIZATION_MODES,
  buildAuthorizationEnvelope,
  buildMarketObservation,
  evaluateAndReserveTradeIntentTx,
  finalizeReservationForExecution
} from '../policy/centralPolicyEngine.js'

export const PAPER_INSTRUCTIONS = ['immediate', 'target', 'conditional']

function fail(code, message, statusCode = 409) {
  return Object.assign(new Error(message), { code, statusCode })
}

export function paperOrderId({ userId, portfolioId, requestId }) {
  return `exec_manual_${createHash('sha256').update(JSON.stringify([userId, portfolioId, requestId])).digest('hex').slice(0, 40)}`
}

/** Target fills at a better price. Conditional fills when price crosses through the trigger. */
export function paperConditionMet({ instruction, direction, trigger, close }) {
  const price = Number(close)
  const level = Number(trigger)
  if (!Number.isFinite(price) || !Number.isFinite(level)) return false
  const buy = String(direction).toLowerCase() === 'buy'
  if (instruction === 'target') return buy ? price <= level : price >= level
  if (instruction === 'conditional') return buy ? price >= level : price <= level
  return false
}

export function waitingSourceId(instruction) {
  return `paper-wait:${instruction}`
}

export function isWaitingPaperOrder(execution) {
  return String(execution?.sourceId ?? '').startsWith('paper-wait:')
}

function instructionOf(execution) {
  return String(execution?.sourceId ?? '').slice('paper-wait:'.length)
}

function readClose(observation) {
  const price = Number(observation?.close)
  const session = observation?.session
  if (!Number.isFinite(price) || price <= 0 || !/^\d{4}-\d{2}-\d{2}$/.test(session ?? '')) {
    throw fail('SIMULATION_PRICE_UNAVAILABLE', 'A session close is required for simulated execution')
  }
  const age = Date.now() - Date.parse(`${session}T00:00:00Z`)
  if (!Number.isFinite(age) || age < 0 || age > 5 * 86400000) {
    throw fail('SIMULATION_PRICE_STALE', 'Simulation close is stale; refresh market data')
  }
  return { price, session, source: observation.source ?? 'alpha-engine' }
}

function assertPaperPortfolio(portfolio, userId) {
  if (!portfolio || portfolio.userId !== userId || portfolio.environment === 'alpaca_live' || !isExplicitInternalSimPortfolio(portfolio)) {
    throw fail('PAPER_ONLY', 'An owned internal simulated portfolio is required', 403)
  }
}

async function writeFill(tx, execution, close, now, finalize) {
  const filled = await tx.execution.update({
    where: { id: execution.id },
    data: {
      status: 'filled',
      filledQuantity: execution.quantity,
      filledPrice: close.price,
      filledAt: now,
      simSession: close.session,
      brokerOrderId: simOrderId({ mode: 'paper_daily' }, close.session, execution.clientOrderId),
      activeIntentKey: null
    }
  })
  await finalize(tx, { executionId: execution.id, status: 'filled', reason: 'paper_fill' })
  await tx.executionAudit.create({
    data: {
      id: generateId(ID_PREFIXES.AUDIT),
      executionId: execution.id,
      userId: execution.userId,
      eventType: 'filled',
      detail: `Paper ${execution.direction} filled for ${execution.ticker}`,
      metadata: { origin: 'manual', executionModel: 'daily_close', fillPrice: close.price, session: close.session }
    }
  })
  return filled
}

export async function createPaperOrder(data, deps = {}) {
  const instruction = data.instruction
  if (!PAPER_INSTRUCTIONS.includes(instruction)) throw fail('INVALID_INSTRUCTION', 'Choose an immediate, target, or conditional paper order', 400)
  if (!data.requestId) throw fail('REQUEST_ID_REQUIRED', 'A stable request ID is required', 400)
  const db = deps.db ?? prisma
  const sessionClose = deps.sessionClose ?? ((ticker) => engineClient.getSessionClose(ticker))
  const reserve = deps.reserve ?? evaluateAndReserveTradeIntentTx
  const finalize = deps.finalize ?? finalizeReservationForExecution
  const now = deps.now ? deps.now() : new Date()
  const id = paperOrderId(data)
  const existing = await db.execution.findUnique({ where: { id } })
  if (existing) {
    const same = existing.ticker === data.ticker && existing.direction === data.direction && Number(existing.quantity) === Number(data.quantity)
    if (!same) throw fail('REQUEST_ID_CONFLICT', 'Request ID already belongs to another order')
    return existing
  }
  const observation = await sessionClose(data.ticker)
  const close = readClose(observation)
  const trigger = Number(data.price)
  if (!Number.isFinite(trigger) || trigger <= 0) throw fail('INVALID_INSTRUCTION', 'A price is required', 400)
  const reference = instruction === 'immediate' ? close.price : trigger
  return db.$transaction(async (tx) => {
    if (typeof tx.$queryRaw === 'function') {
      await tx.$queryRaw`SELECT id FROM Portfolio WHERE id = ${data.portfolioId} FOR UPDATE`
    }
    const duplicate = await tx.execution.findUnique({ where: { id } })
    if (duplicate) return duplicate
    const portfolio = await tx.portfolio.findUnique({ where: { id: data.portfolioId } })
    assertPaperPortfolio(portfolio, data.userId)
    const accountValue = Number(portfolio.totalValue) > 0 ? Number(portfolio.totalValue) : Number(portfolio.cashBalance)
    const ceiling = await paperSyncCeiling(tx, data.userId, String(data.ticker).toUpperCase(), accountValue)
    let quantity = Number(data.quantity)
    if (ceiling != null && reference * quantity > ceiling) {
      quantity = Math.floor(ceiling / reference)
      if (!(quantity >= 1)) throw fail('ORDER_REFUSED', 'Synced paper risk budget is below one share')
    }
    const marketObservation = buildMarketObservation({
      symbol: data.ticker, price: close.price, asOfSession: close.session, source: close.source
    })
    const decision = await reserve(tx, {
      executionId: id,
      userId: data.userId,
      portfolioId: data.portfolioId,
      symbol: data.ticker,
      side: data.direction,
      quantity,
      referencePrice: reference,
      authorization: buildAuthorizationEnvelope({ authorizationMode: AUTHORIZATION_MODES.USER_MANUAL, actorUserId: data.userId }),
      marketObservation
    })
    if (!decision.allowed) throw fail('ORDER_REFUSED', decision.reason)
    const waiting = instruction !== 'immediate'
    const clientOrderId = `tp_${id}`
    const execution = await tx.execution.create({
      data: {
        id,
        userId: data.userId,
        portfolioId: data.portfolioId,
        ticker: data.ticker,
        direction: data.direction,
        quantity,
        price: reference,
        commission: 0,
        fees: 0,
        status: waiting ? 'queued' : 'filled',
        origin: 'manual',
        sourceType: 'MANUAL',
        sourceId: waiting ? waitingSourceId(instruction) : 'paper-now',
        clientOrderId,
        simSession: close.session,
        activeIntentKey: null,
        ...(waiting ? {} : {
          filledQuantity: quantity,
          filledPrice: close.price,
          filledAt: now,
          brokerOrderId: simOrderId({ mode: 'paper_daily' }, close.session, clientOrderId)
        })
      }
    })
    await tx.executionAudit.create({
      data: {
        id: generateId(ID_PREFIXES.AUDIT),
        executionId: id,
        userId: data.userId,
        eventType: waiting ? 'execution_created' : 'filled',
        detail: waiting
          ? `Paper ${instruction} order waiting for ${data.ticker}`
          : `Paper buy or sell filled for ${data.ticker}`,
        metadata: { origin: 'manual', instruction, trigger, close: close.price, session: close.session }
      }
    })
    if (!waiting) await finalize(tx, { executionId: id, status: 'filled', reason: 'paper_fill' })
    return execution
  })
}

export async function settleDuePaperOrders(userId, deps = {}) {
  const db = deps.db ?? prisma
  if (typeof db.execution?.findMany !== 'function') return []
  const sessionClose = deps.sessionClose ?? ((ticker, session) => engineClient.getSessionClose(ticker, session))
  const finalize = deps.finalize ?? finalizeReservationForExecution
  const now = deps.now ? deps.now() : new Date()
  const waiting = await db.execution.findMany({
    where: { userId, status: 'queued', sourceId: { in: ['paper-wait:target', 'paper-wait:conditional'] } }
  })
  const settled = []
  for (const execution of waiting) {
    let close
    try {
      close = readClose(await sessionClose(execution.ticker))
    } catch {
      continue
    }
    if (!paperConditionMet({
      instruction: instructionOf(execution),
      direction: execution.direction,
      trigger: execution.price,
      close: close.price
    })) continue
    const filled = await db.$transaction(async (tx) => {
      const current = await tx.execution.findUnique({ where: { id: execution.id } })
      if (!current || current.status !== 'queued') return current
      return writeFill(tx, current, close, now, finalize)
    })
    if (filled) settled.push(filled)
  }
  return settled
}

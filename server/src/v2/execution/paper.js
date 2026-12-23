/**
 * Alpaca Paper one-click bracket execution runner (zero schema changes, strictly paper-only).
 *
 * Requires ALL three env vars to arm:
 *   V2_EXECUTION_ENABLED=true
 *   V2_EXECUTION_MODE=paper
 *   V2_PAPER_EXECUTION_ENABLED=true
 *
 * Live execution is permanently disabled. Never calls a broker inside a DB transaction:
 *   1. Serialize under per-user lock + ReadCommitted UserExecutionState row lock.
 *   2. Re-run evaluateGates(ctx) and daily loss budget reservation.
 *   3. Persist BrokerOrder in SUBMITTING (with submitAttemptedAt) and commit.
 *   4. Call Alpaca Paper submitBracket OUTSIDE the transaction.
 *   5. Persist ACCEPTED / REJECTED (releasing reservation) / UNKNOWN (holding reservation for reconcile).
 */
import { evaluateGates } from './gates.js'
import { bracketClientOrderIds, assertSameIdentity } from './clientOrderId.js'
import { ORDER_STATUS, assertTransition } from './orderStatus.js'
import {
  BrokerNetworkError,
  BrokerRejectionError,
  LiveExecutionDisabledError,
  executionMode,
} from './ExecutionAdapter.js'
import { createAlpacaPaperAdapter } from './alpacaPaperAdapter.js'
import { withUserLock, loadGateContext, executionConnection, openTradeRiskCents, ExecutionRefusal } from './shadow.js'
import { decrypt } from '../../utils/encryption.js'
import { RISK_DEFAULTS } from '../risk.js'
import { rebuildDay } from '../ledger.js'

const num = (v) => (v == null ? null : Number(v))
const inTx = (prisma, fn) => (typeof prisma.$transaction === 'function'
  ? prisma.$transaction((tx) => fn(tx), { timeout: 10_000, isolationLevel: 'ReadCommitted' })
  : fn(prisma))

const ALPACA_STATUS_MAP = {
  new: ORDER_STATUS.ACCEPTED,
  accepted: ORDER_STATUS.ACCEPTED,
  pending_new: ORDER_STATUS.ACCEPTED,
  accepted_for_bidding: ORDER_STATUS.ACCEPTED,
  held: ORDER_STATUS.WORKING,
  working: ORDER_STATUS.WORKING,
  pending_replace: ORDER_STATUS.WORKING,
  calculated: ORDER_STATUS.WORKING,
  partially_filled: ORDER_STATUS.PARTIALLY_FILLED,
  filled: ORDER_STATUS.FILLED,
  canceled: ORDER_STATUS.CANCELLED,
  cancelled: ORDER_STATUS.CANCELLED,
  expired: ORDER_STATUS.EXPIRED,
  rejected: ORDER_STATUS.REJECTED,
}

const RELEASE_STATUSES = new Set([ORDER_STATUS.CANCELLED, ORDER_STATUS.REJECTED, ORDER_STATUS.EXPIRED])

export function paperOrderView(row) {
  if (!row) return null
  return {
    id: row.id,
    planId: row.planId,
    planVersion: Number(row.planVersion),
    symbol: row.symbol,
    status: row.status,
    mode: row.mode,
    qty: row.qty,
    filledQty: row.filledQty ?? 0,
    limitPrice: num(row.limitPrice),
    stopPrice: num(row.stopPrice),
    targetPrice: num(row.targetPrice),
    brokerOrderId: row.brokerOrderId ?? null,
    clientOrderId: row.clientOrderId,
    rejectReason: row.rejectReason ?? null,
    createdAt: row.createdAt,
  }
}

export function paperAdapterFor(connection, { fetchImpl = globalThis.fetch } = {}) {
  if (!connection || connection.provider !== 'alpaca' || connection.status !== 'active') {
    throw new ExecutionRefusal('NOT_CONNECTED')
  }
  if (connection.environment !== 'alpaca_paper') {
    throw new LiveExecutionDisabledError()
  }
  let apiKey
  let apiSecret
  try {
    apiKey = decrypt(connection.encryptedApiKey)
    apiSecret = decrypt(connection.encryptedApiSecret)
  } catch {
    throw new ExecutionRefusal('CREDENTIALS_UNREADABLE')
  }
  return createAlpacaPaperAdapter({ apiKey, apiSecret, environment: 'alpaca_paper', fetchImpl })
}

export async function runPaperOneClick(prisma, {
  userId,
  eventId,
  planVersion,
  now = new Date(),
  env = process.env,
  fetchImpl = globalThis.fetch,
  makeAdapter = paperAdapterFor,
  log = console,
}) {
  return withUserLock(userId, async () => {
    let ctx
    try {
      ctx = await loadGateContext(prisma, { userId, eventId, intent: 'one_click', now, env })
    } catch (err) {
      if (err instanceof ExecutionRefusal) return { ok: false, reason: err.reason, detail: err.detail }
      throw err
    }
    if (ctx.mode !== 'paper') {
      return { ok: false, reason: ctx.modeReason ?? 'EXECUTION_OFF' }
    }
    const ver = Number(ctx.event.current?.version)
    if (planVersion != null && ver !== Number(planVersion)) {
      throw new ExecutionRefusal('PLAN_CHANGED')
    }
    const gate = evaluateGates(ctx)
    if (!gate.ok) return { ok: false, reason: gate.reason, detail: gate }

    const ids = bracketClientOrderIds({ userId, planId: ctx.event.id, planVersion: ver })
    let reserved
    try {
      reserved = await inTx(prisma, async (tx) => {
        await tx.userExecutionState.upsert({
          where: { userId },
          create: { userId, lockVersion: 1 },
          update: { lockVersion: { increment: 1 } },
        })
        const existing = await tx.brokerOrder.findUnique({ where: { clientOrderId: ids.entry } })
        if (existing) {
          assertSameIdentity(existing, { userId, planId: ctx.event.id, planVersion: ver, leg: 'entry' })
          return { duplicate: true, entry: existing }
        }
        const session = ctx.event.session
        const profile = { ...RISK_DEFAULTS, ...(ctx.profile ?? {}) }
        const day = await rebuildDay(tx, userId, session)
        if (day?.lockedAt) throw new ExecutionRefusal('DAY_LOCKED', { lockReason: day.lockReason ?? null })
        const realizedLossCents = Math.max(0, -(day?.realizedPnlCents ?? 0))
        const remaining = Math.max(0, profile.dailyLossLimitCents - realizedLossCents)
        const held = await tx.brokerOrder.findMany({ where: { userId, session, leg: 'entry', reservationReleasedAt: null } })
        const reservedCents = held.reduce((a, r) => a + (r.reservedRiskCents ?? 0), 0)
        const openCents = await openTradeRiskCents(tx, { userId, session, profile, day })
        if (reservedCents + openCents + gate.riskCents > remaining) {
          throw new ExecutionRefusal('BUDGET_RESERVATION_EXCEEDED', { reservedCents, openCents, intentCents: gate.riskCents, remainingCents: remaining })
        }

        const request = {
          userId,
          brokerConnectionId: ctx.connection.id,
          planId: ctx.event.id,
          planVersion: ver,
          symbol: ctx.event.symbol,
          qty: gate.qty,
          limitPrice: gate.limitPrice,
          stopPrice: gate.stopPrice,
          targetPrice: gate.targetPrice,
          timeInForce: 'day',
          clientOrderIds: ids,
          quote: gate.quote,
          mode: 'paper',
        }
        const entry = await tx.brokerOrder.create({
          data: {
            userId,
            brokerConnectionId: ctx.connection.id,
            planId: ctx.event.id,
            planVersion: ver,
            session,
            symbol: ctx.event.symbol,
            leg: 'entry',
            intent: 'one_click',
            parentClientOrderId: null,
            clientOrderId: ids.entry,
            status: ORDER_STATUS.SUBMITTING,
            mode: 'paper',
            qty: gate.qty,
            limitPrice: gate.limitPrice,
            stopPrice: gate.stopPrice,
            targetPrice: gate.targetPrice,
            quoteBid: gate.quote.bid,
            quoteAsk: gate.quote.ask,
            quoteLast: gate.quote.last,
            quoteAgeMs: gate.quote.ageMs,
            quoteObservedAt: new Date(gate.quote.observedAt),
            reservedRiskCents: gate.riskCents,
            submitAttemptedAt: now,
            request,
          },
        })
        return { duplicate: false, entry }
      })
    } catch (err) {
      if (err instanceof ExecutionRefusal) return { ok: false, reason: err.reason, detail: err.detail }
      throw err
    }

    if (reserved.duplicate) {
      return { ok: true, idempotent: true, order: paperOrderView(reserved.entry) }
    }

    const adapter = makeAdapter(ctx.connection, { fetchImpl })
    try {
      const submitted = await adapter.submitBracket({
        symbol: ctx.event.symbol,
        qty: gate.qty,
        limitPrice: gate.limitPrice,
        stopPrice: Number(ctx.event.current.stopPrice),
        targetPrice: Number(ctx.event.current.goalPrice),
        clientOrderId: ids.entry,
      })
      const nextStatus = assertTransition(ORDER_STATUS.SUBMITTING, ORDER_STATUS.ACCEPTED, 'paper')
      const updated = await prisma.brokerOrder.update({
        where: { id: reserved.entry.id },
        data: {
          status: nextStatus,
          brokerOrderId: submitted?.brokerOrderId ?? null,
          lastBrokerSyncAt: now,
        },
      })
      log.info?.({ userId, planId: ctx.event.id, brokerOrderId: updated.brokerOrderId, symbol: updated.symbol }, 'v2_paper_order_submitted')
      return { ok: true, idempotent: false, order: paperOrderView(updated) }
    } catch (err) {
      if (err instanceof BrokerRejectionError) {
        const nextStatus = assertTransition(ORDER_STATUS.SUBMITTING, ORDER_STATUS.REJECTED, 'paper')
        const updated = await prisma.brokerOrder.update({
          where: { id: reserved.entry.id },
          data: {
            status: nextStatus,
            rejectReason: String(err.message ?? 'broker_rejected').slice(0, 64),
            reservationReleasedAt: now,
            releaseReason: 'rejected',
            lastBrokerSyncAt: now,
          },
        })
        return { ok: false, reason: 'BROKER_REJECTED', detail: { message: err.message }, order: paperOrderView(updated) }
      }
      if (err instanceof BrokerNetworkError) {
        const nextStatus = assertTransition(ORDER_STATUS.SUBMITTING, ORDER_STATUS.UNKNOWN, 'paper')
        const updated = await prisma.brokerOrder.update({
          where: { id: reserved.entry.id },
          data: {
            status: nextStatus,
            rejectReason: String(err.message ?? 'broker_network').slice(0, 64),
            lastBrokerSyncAt: now,
          },
        })
        return { ok: false, reason: 'BROKER_UNKNOWN', detail: { clientOrderId: ids.entry, message: err.message }, order: paperOrderView(updated) }
      }
      throw err
    }
  })
}

export async function cancelPaperOrder(prisma, {
  userId,
  brokerOrderId,
  now = new Date(),
  env = process.env,
  fetchImpl = globalThis.fetch,
  makeAdapter = paperAdapterFor,
}) {
  const m = executionMode(env)
  if (m.mode !== 'paper') throw new ExecutionRefusal(m.reason ?? 'EXECUTION_OFF')
  const row = await prisma.brokerOrder.findUnique({ where: { brokerOrderId } })
  if (!row || row.userId !== userId || row.mode !== 'paper') throw new ExecutionRefusal('ORDER_NOT_FOUND')
  const conn = await executionConnection(prisma, userId)
  const adapter = makeAdapter(conn, { fetchImpl })
  await adapter.cancelOrder({ brokerOrderId })
  const updated = await prisma.brokerOrder.update({
    where: { id: row.id },
    data: {
      status: ORDER_STATUS.CANCELLED,
      reservationReleasedAt: row.reservationReleasedAt ?? now,
      releaseReason: row.releaseReason ?? 'cancelled',
      lastBrokerSyncAt: now,
    },
  })
  return { ok: true, order: paperOrderView(updated) }
}

export async function reconcilePaperOrder(prisma, {
  userId,
  clientOrderId,
  now = new Date(),
  env = process.env,
  fetchImpl = globalThis.fetch,
  makeAdapter = paperAdapterFor,
}) {
  const m = executionMode(env)
  if (m.mode !== 'paper') throw new ExecutionRefusal(m.reason ?? 'EXECUTION_OFF')
  const row = await prisma.brokerOrder.findUnique({ where: { clientOrderId } })
  if (!row || row.userId !== userId || row.mode !== 'paper') throw new ExecutionRefusal('ORDER_NOT_FOUND')
  const conn = await executionConnection(prisma, userId)
  const adapter = makeAdapter(conn, { fetchImpl })
  const remote = await adapter.reconcileByClientOrderId({ clientOrderId })
  const mappedStatus = remote == null
    ? ORDER_STATUS.CANCELLED
    : (ALPACA_STATUS_MAP[String(remote.status ?? '').toLowerCase()] ?? row.status)
  const shouldRelease = RELEASE_STATUSES.has(mappedStatus)
  const updated = await prisma.brokerOrder.update({
    where: { id: row.id },
    data: {
      status: mappedStatus,
      brokerOrderId: remote?.brokerOrderId ?? row.brokerOrderId ?? null,
      filledQty: remote?.filledQty ?? row.filledQty ?? 0,
      ...(shouldRelease
        ? {
            reservationReleasedAt: row.reservationReleasedAt ?? now,
            releaseReason: row.releaseReason ?? mappedStatus.toLowerCase(),
          }
        : {}),
      lastBrokerSyncAt: now,
    },
  })
  return { ok: true, order: paperOrderView(updated) }
}

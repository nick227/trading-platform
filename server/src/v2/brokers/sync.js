/**
 * Read-only broker sync and reconciliation (CadenceDesk Slice 1). One function syncs one connection; the worker
 * loop (worker/src/v2/brokerSyncLoop.js) and "Refresh now" both call it, and a lease on the connection row stops
 * them from running it at once.
 *
 * Truth model: the broker wins. Each broker fill is imported once (unique on connection + fill id), attached to a
 * block by match.js, and supersedes the manual fills of that block and side (kept with supersededById, never
 * deleted; risk, Review and the process dots skip them). RiskDayState is rebuilt for every touched session and any
 * lock change is logged. Then every broker position is checked for a protective stop (guard.js).
 */
import { simulationSessionDateAt } from '../../execution/simulation/calendar.js'
import { logAdminAction } from '../../services/adminService.js'
import { BrokerReadError } from './adapter.js'
import { adapterForConnection, isKeySyncConnection, isSchwabSyncConnection } from './connect.js'
import { isSchwabConfigured } from './schwabOAuth.js'
import { matchFill, openShortQty } from './match.js'
import { protectionOf, guardStep, GUARD_KINDS } from './guard.js'
import { sessionStart } from './cadence.js'
import { rebuildDay, stateFromFills } from '../fills.js'
import { UNTRACKED_MATCH } from '../position.js'
import { EventError } from '../events.js'
import { rollupSessions } from '../tradeMetricRollup.js'
import { groupBy } from '../group.js'

export const LEASE_MS = 60_000
export const CURSOR_OVERLAP_MS = 60_000 // re-read the last minute; the unique key drops what was already imported
export const SYNTHETIC_WINDOW_MS = 5 * 60_000
export { GUARD_KINDS }

const n = (v) => (v == null ? null : Number(v))
const fillSide = (side) => (side === 'sell_short' ? 'sell' : side)
const errCode = (err) => (err instanceof BrokerReadError ? err.code : 'sync_failed')

/** Marks the block's manual fills on one side as replaced by a broker fill. */
export async function supersedeManual(prisma, { eventId, side, brokerFillId }) {
  const manual = await prisma.tradeFill.findMany({ where: { eventId, side, supersededById: null } })
  const ids = manual.filter((f) => f.source !== 'broker').map((f) => f.id)
  if (ids.length) await prisma.tradeFill.updateMany({ where: { id: { in: ids } }, data: { supersededById: brokerFillId } })
  return ids
}

/** The block's state after its fills change. Untracked shorts / exits never hold a desk position. */
async function settleEventState(prisma, eventId) {
  const event = await prisma.calendarEvent.findUnique({ where: { id: eventId } })
  if (!event || ['cancelled', 'archived'].includes(event.state)) return event?.state ?? null
  const fills = await prisma.tradeFill.findMany({ where: { eventId, supersededById: null } })
  let state
  if (!fills.length) state = event.origin === 'unplanned_broker' ? 'cancelled' : (event.state === 'in_trade' || event.state === 'done' ? 'planned' : event.state)
  else if (fills.every((f) => UNTRACKED_MATCH.includes(f.matchStatus))) state = 'done'
  else {
    state = stateFromFills(fills)
    if (state === 'planned') state = event.state
  }
  if (state !== event.state) await prisma.calendarEvent.update({ where: { id: eventId }, data: { state } })
  return state
}

async function createSyntheticEvent(prisma, { userId, session, fill, matchStatus }) {
  const short = matchStatus === 'short_untracked'
  const title = matchStatus === 'untracked_exit' ? `Earlier ${fill.symbol} shares` : short ? `${fill.symbol} short` : `Unplanned ${fill.symbol}`
  const event = await prisma.calendarEvent.create({
    data: {
      userId, session, symbol: fill.symbol, kind: 'trade', state: 'in_trade', origin: 'unplanned_broker', title, lastTouchedSession: session,
      versions: { create: [{
        version: 1, author: 'system', mode: 'watching', side: short ? 'short' : 'long', triggerMode: 'cross',
        entryPrice: fill.price, stopPrice: null, goalPrice: null,
        windowStartAt: fill.filledAt, windowEndAt: new Date(fill.filledAt.getTime() + SYNTHETIC_WINDOW_MS),
        sizedQty: Math.max(1, Math.round(fill.qty)), sizingInputs: { origin: 'unplanned_broker', matchStatus },
      }] },
    },
    include: { versions: true },
  })
  const v = event.versions[0]
  await prisma.calendarEvent.update({ where: { id: event.id }, data: { currentVersionId: v.id } })
  return event
}

/** Imports one normalized broker fill. Returns null if it was already imported. */
export async function importFill(prisma, { connection, fill, brokerShortSymbols = new Set() }) {
  const { userId } = connection
  const dup = await prisma.tradeFill.findFirst({ where: { brokerConnectionId: connection.id, externalFillId: fill.externalFillId } })
  if (dup) return null
  const session = simulationSessionDateAt(fill.filledAt)
  const events = await prisma.calendarEvent.findMany({
    where: { userId, session, symbol: fill.symbol, kind: 'trade', state: { notIn: ['cancelled', 'archived'] } },
    include: { versions: { orderBy: { version: 'desc' }, take: 1 } },
  })
  const ids = events.map((e) => e.id)
  const fills = ids.length ? await prisma.tradeFill.findMany({ where: { eventId: { in: ids } } }) : []
  const fillsByEvent = groupBy(fills, 'eventId')
  const shaped = events.map((e) => ({ ...e, current: e.versions?.[0] ?? null, fills: fillsByEvent.get(e.id) ?? [] }))
  const m = matchFill(fill, shaped, { brokerShortSymbols })
  const eventId = m.eventId ?? (await createSyntheticEvent(prisma, { userId, session, fill, matchStatus: m.matchStatus })).id
  const side = fillSide(fill.side)
  let row
  try {
    row = await prisma.tradeFill.create({
      data: { userId, eventId, session, side, price: fill.price, qty: fill.qty, filledAt: fill.filledAt, source: 'broker',
        brokerConnectionId: connection.id, externalFillId: fill.externalFillId, externalOrderId: fill.externalOrderId, matchStatus: m.matchStatus },
    })
  } catch (err) {
    if (err?.code === 'P2002') return null // imported by a concurrent sync
    throw err
  }
  const superseded = UNTRACKED_MATCH.includes(m.matchStatus) ? [] : await supersedeManual(prisma, { eventId, side, brokerFillId: row.id })
  const state = await settleEventState(prisma, eventId)
  return { fill: row, eventId, session, matchStatus: m.matchStatus, candidates: m.candidates, synthetic: m.synthetic, superseded, state }
}

/** The desk block a broker position belongs to (today's session), with its current version. */
async function blockForPosition(prisma, { userId, symbol, short, session }) {
  const events = await prisma.calendarEvent.findMany({
    where: { userId, session, symbol, kind: 'trade', state: { notIn: ['cancelled', 'archived'] } },
    include: { versions: { orderBy: { version: 'desc' }, take: 1 } }, orderBy: { createdAt: 'desc' },
  })
  if (!events.length) return null
  if (short) {
    const fills = await prisma.tradeFill.findMany({ where: { eventId: { in: events.map((e) => e.id) }, supersededById: null } })
    return events.find((e) => openShortQty(fills.filter((f) => f.eventId === e.id)) > 0) ?? null
  }
  return events.find((e) => e.state === 'in_trade') ?? null
}

/** Checks every broker position for a protective stop; writes guard state and AlertFire rows. */
export async function runGuard(prisma, { connection, positions, openOrders, now = new Date(), onFire = null }) {
  const session = simulationSessionDateAt(now)
  const existing = await prisma.brokerPosition.findMany({ where: { brokerConnectionId: connection.id } })
  const alerts = []
  for (const p of positions) {
    const short = p.qty < 0
    const event = await blockForPosition(prisma, { userId: connection.userId, symbol: p.symbol, short, session })
    const current = event?.versions?.[0] ?? null
    const planStop = !short && current?.stopPrice != null ? Number(current.stopPrice) : null
    const prot = protectionOf(p, openOrders, { planStop })
    let prev = existing.find((r) => r.symbol === p.symbol) ?? null
    if (prev && Math.sign(Number(prev.qty)) !== Math.sign(p.qty)) prev = null // flipped: a new position
    const step = guardStep(prev, { protection: prot.protection, now })
    const data = {
      userId: connection.userId, brokerConnectionId: connection.id, symbol: p.symbol, qty: p.qty, avgEntryPrice: p.avgEntryPrice,
      eventId: event?.id ?? null, protection: prot.protection, stopPrice: prot.stopPrice, coveredQty: prot.coveredQty,
      hadStop: step.state.hadStop, unprotectedSince: step.state.unprotectedSince, alertedAt: step.state.alertedAt,
      remindedAt: step.state.remindedAt, mentalStopAt: step.state.mentalStopAt,
    }
    if (prev) await prisma.brokerPosition.update({ where: { id: prev.id }, data })
    else await prisma.brokerPosition.create({ data })
    if (step.alert && event && current) {
      const fire = await prisma.alertFire.create({ data: { eventId: event.id, versionId: current.id, kind: step.alert, price: prot.stopPrice, feed: 'broker', firedAt: now } })
      alerts.push(fire)
      try { onFire?.(fire) } catch { /* the dispatcher never throws into sync */ }
    }
  }
  const held = positions.map((p) => p.symbol)
  await prisma.brokerPosition.deleteMany({ where: { brokerConnectionId: connection.id, symbol: { notIn: held } } })
  return alerts
}

/**
 * Syncs one connection. Returns { ok, skipped?, imported, sessions, alerts, error? }. Never throws for broker or
 * credential failures: they land on the row as a short code (syncStatus 'error', lastError).
 */
export async function syncBrokerConnection(prisma, connectionId, { now = new Date(), log = console, onFire = null, env = process.env, fetchImpl = globalThis.fetch, makeAdapter = null } = {}) {
  const claimed = await prisma.brokerConnection.updateMany({
    where: {
      id: connectionId,
      status: 'active',
      syncStatus: { not: 'legacy' },
      OR: [
        { provider: 'alpaca', authMode: 'api_key' },
        { provider: 'schwab', authMode: 'oauth2' },
      ],
      AND: [{ OR: [{ syncLeaseUntil: null }, { syncLeaseUntil: { lt: now } }] }],
    },
    data: { syncLeaseUntil: new Date(now.getTime() + LEASE_MS), syncStatus: 'syncing' },
  })
  if (!claimed.count) return { ok: false, skipped: 'busy_or_inactive', imported: 0 }
  const connection = await prisma.brokerConnection.findUnique({ where: { id: connectionId } })
  try {
    const adapter = makeAdapter ? makeAdapter(connection) : await adapterForConnection(prisma, connection, { env, fetchImpl, now })
    const account = await adapter.getAccount()
    const after = connection.lastCursor
      ? new Date(new Date(connection.lastCursor).getTime() - CURSOR_OVERLAP_MS)
      : sessionStart(simulationSessionDateAt(now))
    const [fills, positions, openOrders] = [await adapter.listFills({ after }), await adapter.listPositions(), await adapter.listOpenOrders()]
    const brokerShortSymbols = new Set(positions.filter((p) => p.qty < 0).map((p) => p.symbol))
    const imported = []
    for (const fill of fills) {
      const r = await importFill(prisma, { connection, fill, brokerShortSymbols })
      if (r) imported.push(r)
    }
    const sessions = [...new Set(imported.map((r) => r.session))]
    for (const session of sessions) {
      await rebuildDay(prisma, connection.userId, session, {
        onLockChange: (was, next) => log.info?.({ userId: connection.userId, session, was, now: next, connectionId }, 'v2_broker_lock_changed'),
      })
    }
    // Post-import: refresh the per-trade metric facts of the sessions that took fills (never fails the sync).
    if (sessions.length) await rollupSessions(prisma, { userId: connection.userId, sessions, now, log })
    const alerts = await runGuard(prisma, { connection, positions, openOrders, now, onFire })
    const newest = fills.reduce((m, f) => (f.filledAt > m ? f.filledAt : m), connection.lastCursor ? new Date(connection.lastCursor) : new Date(0))
    await prisma.brokerConnection.update({
      where: { id: connectionId },
      data: {
        lastSyncedAt: now, syncStatus: 'ok', lastError: null, syncLeaseUntil: null,
        lastCursor: newest.getTime() > 0 ? newest.toISOString() : connection.lastCursor ?? null,
        accountSnapshot: { equity: account.equity, buyingPower: account.buyingPower, cash: account.cash, currency: account.currency, status: account.status, at: now.toISOString() },
      },
    })
    if (imported.length) log.info?.({ connectionId, imported: imported.length, sessions }, 'v2_broker_fills_imported')
    return { ok: true, imported: imported.length, results: imported, sessions, alerts: alerts.length, positions: positions.length }
  } catch (err) {
    const code = errCode(err)
    if (!(err instanceof BrokerReadError)) log.error?.({ connectionId, err: String(err?.message ?? err).slice(0, 200) }, 'v2_broker_sync_failed')
    await prisma.brokerConnection.update({ where: { id: connectionId }, data: { syncStatus: 'error', lastError: code.slice(0, 64), syncLeaseUntil: null } })
    return { ok: false, imported: 0, error: code, credential: Boolean(err?.credential) }
  }
}

/** POST /api/v2/broker/refresh and /api/connections/:id/sync: syncs the user's active sync connections now. */
export async function refreshUserConnections(prisma, userId, opts = {}) {
  const rows = await prisma.brokerConnection.findMany({
    where: { userId, status: 'active', syncStatus: { not: 'legacy' } },
    select: { id: true, provider: true, authMode: true, status: true, syncStatus: true },
  })
  const env = opts.env ?? process.env
  const eligible = rows.filter((r) => isKeySyncConnection(r) || (isSchwabSyncConnection(r) && (isSchwabConfigured(env) || Boolean(opts.makeAdapter))))
  const out = []
  for (const r of eligible) out.push({ id: r.id, ...(await syncBrokerConnection(prisma, r.id, opts)) })
  return out
}

/**
 * "Check this match": moves a broker fill to another block of the same symbol and session. The manual fills it
 * had replaced come back; the target's manual fills on that side are replaced instead. Writes an audit row.
 */
export async function reassignBrokerFill(prisma, { userId, fillId, eventId, ipAddress = null }) {
  const fill = await prisma.tradeFill.findUnique({ where: { id: String(fillId) } })
  if (!fill || fill.userId !== userId || fill.source !== 'broker') throw new EventError('Broker fill not found', 'NOT_FOUND', 404)
  if (fill.eventId === eventId) throw new EventError('That fill is already on this block', 'NO_CHANGE', 409)
  const [from, to] = await Promise.all([
    prisma.calendarEvent.findUnique({ where: { id: fill.eventId } }),
    prisma.calendarEvent.findUnique({ where: { id: String(eventId) } }),
  ])
  if (!to || to.userId !== userId) throw new EventError('Block not found', 'NOT_FOUND', 404)
  if (to.kind !== 'trade' || ['cancelled', 'archived'].includes(to.state)) throw new EventError('Pick a trade block that is still on the desk', 'BAD_TARGET', 409)
  if (to.session !== fill.session || (from && to.symbol !== from.symbol)) throw new EventError(`Pick a ${from?.symbol ?? ''} block from the same day`.replace('  ', ' '), 'BAD_TARGET', 409)
  const matchStatus = UNTRACKED_MATCH.includes(fill.matchStatus) ? fill.matchStatus : 'reassigned'
  await prisma.tradeFill.updateMany({ where: { supersededById: fill.id }, data: { supersededById: null } })
  await prisma.tradeFill.update({ where: { id: fill.id }, data: { eventId: to.id, matchStatus } })
  if (!UNTRACKED_MATCH.includes(matchStatus)) await supersedeManual(prisma, { eventId: to.id, side: fill.side, brokerFillId: fill.id })
  // The block it left: another broker fill on that side (if any) is again the record over its manual fills.
  if (from) {
    const other = await prisma.tradeFill.findFirst({ where: { eventId: from.id, side: fill.side, source: 'broker', supersededById: null } })
    if (other && !UNTRACKED_MATCH.includes(other.matchStatus)) await supersedeManual(prisma, { eventId: from.id, side: fill.side, brokerFillId: other.id })
  }
  const [fromState, toState] = [from ? await settleEventState(prisma, from.id) : null, await settleEventState(prisma, to.id)]
  const day = await rebuildDay(prisma, userId, fill.session)
  await rollupSessions(prisma, { userId, sessions: [fill.session] })
  await logAdminAction({
    adminId: userId, action: 'user_reassign_broker_fill', targetType: 'trade_fill', targetId: fill.id,
    payload: { fromEventId: from?.id ?? null, toEventId: to.id, session: fill.session, externalFillId: fill.externalFillId }, ipAddress, prismaClient: prisma,
  })
  return { fillId: fill.id, fromEventId: from?.id ?? null, toEventId: to.id, fromState, toState, day }
}

/** "I use a mental stop": silences the guard's push for this position and records a process break on its block. */
export async function markMentalStop(prisma, { userId, positionId, now = new Date() }) {
  const pos = await prisma.brokerPosition.findUnique({ where: { id: String(positionId) } })
  if (!pos || pos.userId !== userId) throw new EventError('Position not found', 'NOT_FOUND', 404)
  if (pos.mentalStopAt) return { position: pos, recorded: false }
  const position = await prisma.brokerPosition.update({ where: { id: pos.id }, data: { mentalStopAt: now } })
  let recorded = false
  if (pos.eventId) {
    const version = await prisma.calendarEventVersion.findFirst({ where: { eventId: pos.eventId }, orderBy: { version: 'desc' } })
    if (version) {
      await prisma.alertFire.create({ data: { eventId: pos.eventId, versionId: version.id, kind: 'mental_stop', price: n(pos.stopPrice), feed: 'user', firedAt: now } })
      recorded = true
    }
  }
  return { position, recorded }
}

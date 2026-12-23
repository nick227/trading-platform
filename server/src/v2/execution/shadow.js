// SHADOW execution (V2_EXECUTION_ADAPTER_SPEC §6): the full gate list, the serialized budget reservation and the
// exact bracket that would have been sent, with the live bid/ask, written to BrokerOrder as mode=shadow. Nothing
// here calls a broker. There is no submitting adapter in this slice; `shadowGuardAdapter` is the only adapter in
// reach, and its broker methods throw.
import { evaluateGates } from './gates.js'
import { bracketClientOrderIds, assertSameIdentity, ClientOrderIdError } from './clientOrderId.js'
import { ORDER_STATUS, assertTransition } from './orderStatus.js'
import { executionMode, shadowGuardAdapter } from './ExecutionAdapter.js'
import { computeRiskBudget, RISK_DEFAULTS } from '../risk.js'
import { rebuildDay } from '../ledger.js'
import { loadRiskProfile } from '../settings.js'
import { simulationSession, simulationSessionDateAt } from '../../execution/simulation/calendar.js'
import { groupBy } from '../group.js'

export class ExecutionRefusal extends Error {
  constructor(reason, detail = {}) { super(reason); this.code = reason; this.reason = reason; this.detail = detail }
}

// ── per-user serialization ───────────────────────────────────────────────────────────────────────────────────
// Two triggers for one user can race (§5.4). In-process they queue on this chain; across processes the
// reservation transaction's UPDATE of the user's UserExecutionState row holds an InnoDB row lock until commit,
// so a second transaction for the same user waits, then reads (READ COMMITTED) what the first one wrote. The row
// exists before any intent: the opt-in gate creates it.
const chains = new Map()
export function withUserLock(userId, fn) {
  const prev = chains.get(userId) ?? Promise.resolve()
  const run = prev.catch(() => {}).then(fn)
  const tail = run.catch(() => {})
  chains.set(userId, tail)
  tail.then(() => { if (chains.get(userId) === tail) chains.delete(userId) })
  return run
}

// READ COMMITTED, not MySQL's default REPEATABLE READ: under RR the snapshot is fixed by the first plain read
// (Prisma's upsert reads before it updates), so after waiting on the row lock this transaction would still not
// see the reservation the other one just committed. Under RC every read after the lock sees committed rows.
const inTx = (prisma, fn) => (typeof prisma.$transaction === 'function'
  ? prisma.$transaction((tx) => fn(tx), { timeout: 10_000, isolationLevel: 'ReadCommitted' })
  : fn(prisma))

const num = (v) => (v == null ? null : Number(v))
const sessionOf = (now) => simulationSessionDateAt(now)

async function latestVersion(prisma, eventId) {
  const e = await prisma.calendarEvent.findUnique({ where: { id: eventId }, include: { versions: { orderBy: { version: 'desc' }, take: 1 } } })
  return e ? { ...e, current: e.versions?.[0] ?? null } : null
}

/** The active Paper connection execution would use: the newest active, non-legacy Alpaca connection. */
export async function executionConnection(prisma, userId) {
  return prisma.brokerConnection.findFirst({
    where: { userId, status: 'active', provider: 'alpaca', syncStatus: { not: 'legacy' } },
    orderBy: { createdAt: 'desc' },
  })
}

/** Loads everything the gates read. Throws ExecutionRefusal('NOT_A_TRADE') for a block that isn't the user's. */
export async function loadGateContext(prisma, { userId, eventId, intent, now = new Date(), env = process.env }) {
  const event = await latestVersion(prisma, eventId)
  if (!event || event.userId !== userId) throw new ExecutionRefusal('NOT_A_TRADE')
  const today = sessionOf(now)
  const [user, connection, state, profile, day, activeCount, feed, prediction] = await Promise.all([
    prisma.user.findUnique({ where: { id: userId }, select: { id: true, emailVerifiedAt: true } }),
    executionConnection(prisma, userId),
    prisma.userExecutionState.findUnique({ where: { userId } }),
    loadRiskProfile(prisma, userId, now),
    prisma.riskDayState.findUnique({ where: { userId_session: { userId, session: today } } }),
    prisma.calendarEvent.count({ where: { userId, session: today, kind: 'trade', state: 'in_trade' } }),
    event.symbol ? prisma.marketFeedState.findUnique({ where: { symbol: event.symbol } }) : null,
    event.predictionId ? prisma.setupPrediction.findUnique({ where: { id: event.predictionId } }) : null,
  ])
  const m = executionMode(env)
  const adapter = shadowGuardAdapter()
  const bp = num(connection?.accountSnapshot?.buyingPower)
  return {
    mode: m.mode, modeReason: m.reason, user, connection, state, intent, event,
    setupId: prediction?.setupId ?? event.current?.sizingInputs?.setupId ?? null,
    // A block on another day is never inside today's session.
    session: event.session === today ? simulationSession(today) : null,
    profile, day, activeCount, feed, capabilities: adapter.capabilities(), buyingPowerCents: bp == null ? null : Math.round(bp * 100), now,
  }
}

export async function openTradeRiskCents(tx, { userId, session, profile, day }) {
  const events = await tx.calendarEvent.findMany({ where: { userId, session, kind: 'trade', state: 'in_trade' }, include: { versions: { orderBy: { version: 'desc' }, take: 1 } } })
  if (!events.length) return 0
  const fills = await tx.tradeFill.findMany({ where: { eventId: { in: events.map((e) => e.id) }, supersededById: null }, orderBy: { filledAt: 'asc' } })
  const fillsByEvent = groupBy(fills, 'eventId')
  const shaped = events.map((e) => ({ ...e, current: e.versions?.[0] ?? null, fills: (fillsByEvent.get(e.id) ?? []).map((f) => ({ ...f, price: Number(f.price), qty: Number(f.qty) })) }))
  return computeRiskBudget({ profile, day, events: shaped }).openTradeRiskCents
}

/**
 * §5.4 under the per-user lock: rebuild the day, refuse if locked, check reserved + open risk + this intent against
 * the remaining loss budget, then insert the bracket legs as INTENT_CREATED and (SHADOW) move them to SHADOW_LOGGED.
 * Idempotent: the same intent (same plan version) returns the rows already recorded.
 */
export async function reserveShadowIntent(prisma, { userId, ctx, gate, now = new Date(), processLock = true }) {
  // processLock=false only in the real-database test, to prove the row lock alone serializes two processes.
  const serialize = processLock ? withUserLock : (_u, fn) => fn()
  return serialize(userId, () => inTx(prisma, async (tx) => {
    await tx.userExecutionState.upsert({ where: { userId }, create: { userId, lockVersion: 1 }, update: { lockVersion: { increment: 1 } } })
    const e = ctx.event
    const planVersion = Number(e.current.version)
    const ids = bracketClientOrderIds({ userId, planId: e.id, planVersion })
    const legs = [['entry', ids.entry], ['stop', ids.stop], ['target', ids.target]]
    const existing = await Promise.all(legs.map(([, cid]) => tx.brokerOrder.findUnique({ where: { clientOrderId: cid } })))
    legs.forEach(([leg], i) => assertSameIdentity(existing[i], { userId, planId: e.id, planVersion, leg }))
    if (existing[0]) return { duplicate: true, entry: existing[0] }

    // A newer plan version is a new intent: an older version's shadow reservation is released first (§3).
    await tx.brokerOrder.updateMany({
      where: { userId, planId: e.id, leg: 'entry', mode: 'shadow', reservationReleasedAt: null, planVersion: { lt: planVersion } },
      data: { reservationReleasedAt: now, releaseReason: 'superseded' },
    })

    const session = e.session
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
      userId, brokerConnectionId: ctx.connection.id, planId: e.id, planVersion, symbol: e.symbol, qty: gate.qty,
      limitPrice: gate.limitPrice, stopPrice: gate.stopPrice, targetPrice: gate.targetPrice, timeInForce: 'day',
      clientOrderIds: ids, quote: gate.quote, mode: 'shadow',
    }
    const base = {
      userId, brokerConnectionId: ctx.connection.id, planId: e.id, planVersion, session, symbol: e.symbol, intent: ctx.intent,
      status: ORDER_STATUS.INTENT_CREATED, mode: 'shadow', qty: gate.qty,
      quoteBid: gate.quote.bid, quoteAsk: gate.quote.ask, quoteLast: gate.quote.last, quoteAgeMs: gate.quote.ageMs, quoteObservedAt: new Date(gate.quote.observedAt),
    }
    const rows = []
    rows.push(await tx.brokerOrder.create({ data: { ...base, leg: 'entry', clientOrderId: ids.entry, parentClientOrderId: null,
      limitPrice: gate.limitPrice, stopPrice: gate.stopPrice, targetPrice: gate.targetPrice, reservedRiskCents: gate.riskCents, request } }))
    rows.push(await tx.brokerOrder.create({ data: { ...base, leg: 'stop', clientOrderId: ids.stop, parentClientOrderId: ids.entry, stopPrice: gate.stopPrice } }))
    rows.push(await tx.brokerOrder.create({ data: { ...base, leg: 'target', clientOrderId: ids.target, parentClientOrderId: ids.entry, limitPrice: gate.targetPrice } }))
    // SHADOW never sets submitAttemptedAt: nothing was attempted.
    const logged = assertTransition(ORDER_STATUS.INTENT_CREATED, ORDER_STATUS.SHADOW_LOGGED, 'shadow')
    await tx.brokerOrder.updateMany({ where: { parentClientOrderId: ids.entry }, data: { status: logged } })
    const entry = await tx.brokerOrder.update({ where: { id: rows[0].id }, data: { status: logged } })
    return { duplicate: false, entry, request, reservedCents, openCents, remainingCents: remaining }
  }))
}

/**
 * One SHADOW intent, end to end. Never throws for a gate refusal: returns { ok: false, reason, detail }.
 * `intent` is 'one_click' (user confirmed the ticket) or 'auto' (an auto_buy block's trigger fired).
 */
export async function runShadowIntent(prisma, { userId, eventId, intent = 'one_click', now = new Date(), env = process.env, log = console }) {
  try {
    const ctx = await loadGateContext(prisma, { userId, eventId, intent, now, env })
    if (ctx.mode !== 'shadow') {
      const reason = ctx.modeReason === 'LIVE_DISABLED' ? 'LIVE_DISABLED' : 'EXECUTION_OFF'
      return { ok: false, reason, detail: { requested: env.V2_EXECUTION_MODE ?? null } }
    }
    const gate = evaluateGates(ctx)
    if (!gate.ok) {
      const { ok: _ok, reason, ...detail } = gate
      log.info?.({ userId, eventId, intent, reason, detail }, 'v2_execution_gate_refused')
      return { ok: false, reason, detail }
    }
    const r = await reserveShadowIntent(prisma, { userId, ctx, gate, now })
    if (!r.duplicate) {
      log.info?.({ userId, eventId, intent, clientOrderId: r.entry.clientOrderId, symbol: ctx.event.symbol, qty: gate.qty,
        limit: gate.limitPrice, bid: gate.quote.bid, ask: gate.quote.ask, ageMs: gate.quote.ageMs }, 'v2_execution_shadow_logged')
    }
    return { ok: true, duplicate: r.duplicate, order: shadowView(r.entry), request: r.request ?? r.entry.request ?? null }
  } catch (err) {
    if (err instanceof ExecutionRefusal || err instanceof ClientOrderIdError) {
      log.info?.({ userId, eventId, intent, reason: err.code, detail: err.detail ?? null }, 'v2_execution_gate_refused')
      return { ok: false, reason: err.code, detail: err.detail ?? {} }
    }
    throw err
  }
}

/** A SHADOW row as the desk shows it ("Shadow · not sent"). */
export function shadowView(r) {
  if (!r) return null
  return {
    id: r.id, label: 'Shadow · not sent', planId: r.planId, planVersion: r.planVersion, symbol: r.symbol, intent: r.intent,
    status: r.status, qty: r.qty, limitPrice: num(r.limitPrice), stopPrice: num(r.stopPrice), targetPrice: num(r.targetPrice),
    quote: { bid: num(r.quoteBid), ask: num(r.quoteAsk), last: num(r.quoteLast), ageMs: r.quoteAgeMs ?? null },
    clientOrderId: r.clientOrderId, reservedRiskCents: r.reservedRiskCents ?? 0,
    reservationReleasedAt: r.reservationReleasedAt ?? null, releaseReason: r.releaseReason ?? null, createdAt: r.createdAt,
  }
}

/**
 * Releases SHADOW reservations whose reason to exist is gone (§6.5): the window ended, the block stopped watching
 * (disarmed, skipped, done, or in a trade whose risk now counts as open risk), a newer plan version exists, or the
 * session closed. Returns the number released.
 */
export async function releaseShadowReservations(prisma, { now = new Date(), log = console } = {}) {
  const held = await prisma.brokerOrder.findMany({ where: { mode: 'shadow', leg: 'entry', reservationReleasedAt: null } })
  let released = 0
  const today = sessionOf(now)
  for (const r of held) {
    let reason = null
    const s = r.session === today ? simulationSession(today) : null
    if (!s || now >= new Date(s.closeAt)) reason = 'session_close'
    else {
      const e = await latestVersion(prisma, r.planId)
      const v = e?.current
      if (!e || e.state !== 'watching') reason = 'disarmed'
      else if (v && Number(v.version) !== Number(r.planVersion)) reason = 'superseded'
      else if (v?.windowEndAt && now > new Date(v.windowEndAt)) reason = 'window_end'
    }
    if (!reason) continue
    const n = await prisma.brokerOrder.updateMany({ where: { id: r.id, reservationReleasedAt: null }, data: { reservationReleasedAt: now, releaseReason: reason } })
    released += n.count
  }
  if (released) log.info?.({ released }, 'v2_execution_shadow_released')
  return released
}

// ── user switches (§5.1 step 3, §7.1, §7.3) ────────────────────────────────────────────────────────────────────

export async function setExecutionOptIn(prisma, { userId, on, now = new Date() }) {
  const data = { optedInAt: on ? now : null }
  return prisma.userExecutionState.upsert({ where: { userId }, create: { userId, ...data }, update: data })
}

/** Kill switch step 1. New intents refuse PAUSED (One-Click too). Shadow rows hold no broker orders to cancel. */
export async function pauseExecution(prisma, { userId, now = new Date() }) {
  return prisma.userExecutionState.upsert({ where: { userId }, create: { userId, pausedAt: now }, update: { pausedAt: now } })
}

/** Explicit user action only; missed triggers are not re-fired. The 3 s feed gate still applies to every intent. */
export async function resumeExecution(prisma, { userId }) {
  return prisma.userExecutionState.upsert({ where: { userId }, create: { userId }, update: { pausedAt: null } })
}

/** GET /api/v2/execution/status. */
export async function executionStatus(prisma, { userId, now = new Date(), env = process.env }) {
  const m = executionMode(env)
  const [state, connection, recent] = await Promise.all([
    prisma.userExecutionState.findUnique({ where: { userId } }),
    executionConnection(prisma, userId),
    prisma.brokerOrder.findMany({ where: { userId, session: sessionOf(now), leg: 'entry' }, orderBy: { createdAt: 'desc' }, take: 20 }),
  ])
  return {
    mode: m.mode, modeReason: m.reason, liveTrading: false,
    optedIn: Boolean(state?.optedInAt), paused: Boolean(state?.pausedAt), pausedAt: state?.pausedAt ?? null,
    capabilities: shadowGuardAdapter().capabilities(),
    connection: connection ? { id: connection.id, environment: connection.environment } : null,
    shadowOrders: recent.map(shadowView),
  }
}

/**
 * Arm or disarm Auto on a trade block (§1.5, §9 arm-auto): a new plan version with mode auto_buy / watching, so
 * the change is on the record and any intent for the old version stops matching. Arming needs a planned block
 * (like any edit, not while watching or in a trade); disarming is always allowed — it only removes permission.
 */
export async function armAuto(prisma, { userId, eventId, on, author = 'user' }) {
  const e = await latestVersion(prisma, eventId)
  if (!e || e.userId !== userId) throw new ExecutionRefusal('NOT_A_TRADE')
  const v = e.current
  if (e.kind !== 'trade' || !v) throw new ExecutionRefusal('NOT_A_TRADE')
  const mode = on ? 'auto_buy' : 'watching'
  if (v.mode === mode) return { event: e, current: v, changed: false }
  if (on && e.state !== 'planned') throw new ExecutionRefusal('NOT_ARMED', { state: e.state, hint: 'Arm Auto before you start watching' })
  if (on && v.sizingInputs?.practiceOnly) throw new ExecutionRefusal('PRACTICE_ONLY')
  const { id: _id, createdAt: _c, eventId: _e, version, ...copy } = v
  const next = await prisma.calendarEventVersion.create({ data: { ...copy, eventId, version: Number(version) + 1, author, mode } })
  await prisma.calendarEvent.update({ where: { id: eventId }, data: { currentVersionId: next.id } })
  return { event: e, current: next, changed: true }
}

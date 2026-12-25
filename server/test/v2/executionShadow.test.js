import { afterEach, describe, expect, it, vi } from 'vitest'
import { memoryPrisma } from './support/memoryPrisma.js'
import { clientOrderId, bracketClientOrderIds, assertSameIdentity, CLIENT_ORDER_ID_LENGTH } from '../../src/v2/execution/clientOrderId.js'
import { canTransition, assertTransition, ORDER_STATUS as S, isTerminal } from '../../src/v2/execution/orderStatus.js'
import { executionMode, shadowGuardAdapter, assertExecutionAdapter, ALPACA_PAPER_CAPABILITIES } from '../../src/v2/execution/ExecutionAdapter.js'
import { evaluateGates, bufferedLimit, maxSpread, FEED_MAX_AGE_MS } from '../../src/v2/execution/gates.js'
import { runShadowIntent, releaseShadowReservations, setExecutionOptIn, pauseExecution, resumeExecution, armAuto, executionStatus } from '../../src/v2/execution/shadow.js'
import { createExecutionLoop, isShadowEnabled } from '../../../worker/src/v2/executionLoop.js'

const U = 'usr_1'
const S_DAY = '2026-12-21' // Monday: open 14:30Z, close 21:00Z, close-out 20:55Z
const at = (hhmm, sec = 0) => new Date(`${S_DAY}T${hhmm}:${String(sec).padStart(2, '0')}Z`)
const NOW = at('15:30')
const SHADOW = { V2_EXECUTION_ENABLED: 'true', V2_EXECUTION_MODE: 'shadow' }
const quiet = { info() {}, warn() {}, error() {} }

afterEach(() => vi.unstubAllGlobals())

async function setup({ dailyLossLimitCents = 25_000, optIn = true, ageMs = 1_000, bid = 140.0, ask = 140.02 } = {}) {
  const db = memoryPrisma({ profiles: [{ userId: U, riskPerTradeCents: 10_000, dailyLossLimitCents, maxTradesPerDay: 3, maxConsecutiveLosses: 2, maxConcurrentPositions: 3, closeOutMinutesBeforeClose: 5, cooldownMinutes: 10 }] })
  await db.user.create({ data: { id: U, emailVerifiedAt: at('01:00') } })
  await db.brokerConnection.create({ data: { id: 'bcn_1', userId: U, environment: 'alpaca_paper', accountSnapshot: { buyingPower: 100_000 } } })
  if (optIn) await setExecutionOptIn(db, { userId: U, on: true, now: at('13:00') })
  await db.marketFeedState.create({ data: { symbol: 'NVDA', feed: 'iex', lastPrice: 140.01, bid, ask, lastObservedAt: new Date(NOW.getTime() - ageMs), quoteObservedAt: new Date(NOW.getTime() - 800), streamConnected: true, disconnectedAt: null } })
  return db
}

async function block(db, { state = 'watching', mode = 'watching', entry = 140, stop = 139, goal = 143, end = '16:00', practiceOnly = false, symbol = 'NVDA' } = {}) {
  const e = await db.calendarEvent.create({
    data: { userId: U, session: S_DAY, symbol, kind: 'trade', state, predictionId: null, versions: { create: [{ version: 1, author: 'user', mode, entryPrice: entry, stopPrice: stop, goalPrice: goal,
      windowStartAt: at('14:35'), windowEndAt: at(end), sizedQty: 93, sizingInputs: { riskCents: 10_000, ...(practiceOnly ? { practiceOnly: true } : {}) } }] } },
    include: { versions: true },
  })
  await db.calendarEvent.update({ where: { id: e.id }, data: { currentVersionId: e.versions[0].id } })
  return e
}

const shadowRun = (db, eventId, opts = {}) => runShadowIntent(db, { userId: U, eventId, intent: 'one_click', now: NOW, env: SHADOW, log: quiet, ...opts })

describe('client_order_id', () => {
  it('is deterministic, 48 chars, and distinct per leg and plan version', () => {
    const a = clientOrderId({ userId: U, planId: 'evt_1', planVersion: 3, leg: 'entry' })
    expect(a).toBe(clientOrderId({ userId: U, planId: 'evt_1', planVersion: 3, leg: 'entry' }))
    expect(a).toHaveLength(CLIENT_ORDER_ID_LENGTH)
    expect(a).toMatch(/^v2[0-9a-f]{46}$/)
    const ids = bracketClientOrderIds({ userId: U, planId: 'evt_1', planVersion: 3 })
    expect(new Set(Object.values(ids)).size).toBe(3)
    expect(clientOrderId({ userId: U, planId: 'evt_1', planVersion: 4, leg: 'entry' })).not.toBe(a)
    expect(() => clientOrderId({ userId: U, planId: 'evt_1', planVersion: 1.5, leg: 'entry' })).toThrow()
    expect(() => clientOrderId({ userId: U, planId: 'evt_1', planVersion: 1, leg: 'short' })).toThrow()
  })
  it('a stored row with the same id but different inputs aborts as a collision', () => {
    const row = { userId: U, planId: 'evt_1', planVersion: 3, leg: 'entry' }
    expect(assertSameIdentity(row, row)).toBe(true)
    expect(() => assertSameIdentity(row, { ...row, planId: 'evt_2' })).toThrow(expect.objectContaining({ code: 'CLIENT_ORDER_ID_COLLISION' }))
  })
})

describe('broker_orders state machine', () => {
  it('refuses illegal moves; SHADOW rows only ever go INTENT_CREATED → SHADOW_LOGGED', () => {
    expect(canTransition(S.SUBMITTING, S.UNKNOWN)).toBe(true)
    expect(canTransition(S.UNKNOWN, S.FILLED)).toBe(true)
    expect(() => assertTransition(S.FILLED, S.WORKING)).toThrow(expect.objectContaining({ code: 'ILLEGAL_ORDER_TRANSITION' }))
    expect(() => assertTransition(S.UNKNOWN, S.SUBMITTING)).toThrow()
    expect(canTransition(S.INTENT_CREATED, S.SHADOW_LOGGED, 'shadow')).toBe(true)
    expect(canTransition(S.INTENT_CREATED, S.SUBMITTING, 'shadow')).toBe(false)
    expect(canTransition(S.INTENT_CREATED, S.SHADOW_LOGGED, 'paper')).toBe(false)
    expect(isTerminal(S.UNKNOWN)).toBe(false)
    expect(isTerminal(S.SHADOW_LOGGED)).toBe(true)
  })
})

describe('execution mode and adapters', () => {
  it('fails closed: off unless armed; paper is not available in this slice; live never', () => {
    expect(executionMode({})).toMatchObject({ mode: 'off', reason: 'EXECUTION_OFF' })
    expect(executionMode({ V2_EXECUTION_MODE: 'shadow' }).mode).toBe('off')
    expect(executionMode(SHADOW).mode).toBe('shadow')
    expect(executionMode({ V2_EXECUTION_ENABLED: 'true', V2_EXECUTION_MODE: 'paper' })).toMatchObject({ mode: 'off', reason: 'PAPER_NOT_AVAILABLE' })
    expect(executionMode({ V2_EXECUTION_ENABLED: 'true', V2_EXECUTION_MODE: 'live' })).toMatchObject({ mode: 'off', reason: 'LIVE_DISABLED' })
    expect(isShadowEnabled({})).toBe(false)
    expect(isShadowEnabled(SHADOW)).toBe(true)
  })
  it('the SHADOW guard adapter refuses every broker call; a live adapter is refused outright', async () => {
    const g = shadowGuardAdapter()
    expect(assertExecutionAdapter(g)).toBe(g)
    expect(g.capabilities()).toEqual(ALPACA_PAPER_CAPABILITIES)
    await expect(g.submitBracket({})).rejects.toMatchObject({ code: 'SHADOW_BROKER_CALL' })
    await expect(g.flattenAll({})).rejects.toMatchObject({ code: 'SHADOW_BROKER_CALL' })
    expect(g.calls).toEqual(['submitBracket', 'flattenAll'])
    expect(() => assertExecutionAdapter({ ...g, environment: 'alpaca_live' })).toThrow(expect.objectContaining({ code: 'LIVE_EXECUTION_DISABLED' }))
  })
})

describe('hard gates (pure)', () => {
  const base = () => ({
    mode: 'shadow', user: { emailVerifiedAt: at('01:00') }, connection: { id: 'bcn_1', status: 'active', environment: 'alpaca_paper' },
    state: { optedInAt: at('13:00'), pausedAt: null }, intent: 'one_click',
    event: { id: 'e1', kind: 'trade', state: 'watching', symbol: 'NVDA', current: { version: 1, mode: 'watching', side: 'long', entryPrice: 140, stopPrice: 139, goalPrice: 143, windowEndAt: at('16:00'), sizingInputs: {} } },
    setupId: null, session: { openAt: at('14:30').toISOString(), closeAt: at('21:00').toISOString() },
    profile: { riskPerTradeCents: 10_000 }, day: null, activeCount: 0, capabilities: ALPACA_PAPER_CAPABILITIES,
    feed: { symbol: 'NVDA', feed: 'iex', streamConnected: true, lastObservedAt: new Date(NOW.getTime() - 1_000), quoteObservedAt: new Date(NOW.getTime() - 400), bid: 140.0, ask: 140.02, lastPrice: 140.01 },
    now: NOW,
  })
  const withFeed = (over) => { const c = base(); c.feed = { ...c.feed, ...over }; return c }
  const reason = (ctx) => evaluateGates(ctx).reason

  it('passes a clean intent: buffered limit, sized inside the per-trade cap, quote recorded', () => {
    const g = evaluateGates(base())
    expect(g).toMatchObject({ ok: true, limitPrice: 140.07, stopPrice: 139, targetPrice: 143, qty: 93, quote: { bid: 140, ask: 140.02, ageMs: 1_000, feed: 'iex' } })
    expect(g.riskCents).toBeLessThanOrEqual(10_000)
    expect(bufferedLimit(140)).toBe(140.07)
    expect(maxSpread(140, 140.02)).toBe(0.14)
  })
  it('feed age: 2999 ms passes, 3000 ms fails; polled and disconnected feeds never execute', () => {
    expect(evaluateGates(withFeed({ lastObservedAt: new Date(NOW.getTime() - (FEED_MAX_AGE_MS - 1)) })).ok).toBe(true)
    expect(reason(withFeed({ lastObservedAt: new Date(NOW.getTime() - FEED_MAX_AGE_MS) }))).toBe('FEED_AGE')
    expect(reason(withFeed({ feed: 'poll' }))).toBe('FEED_NOT_LIVE')
    expect(reason(withFeed({ streamConnected: false, disconnectedAt: NOW }))).toBe('FEED_NOT_LIVE')
  })
  it('quote: missing bid, quote older than 3 s (however fresh the trade), wide spread, ask above the limit, bid through the stop', () => {
    expect(reason(withFeed({ bid: null }))).toBe('QUOTE_INCOMPLETE')
    expect(reason(withFeed({ quoteObservedAt: null }))).toBe('QUOTE_STALE')
    expect(reason(withFeed({ quoteObservedAt: new Date(NOW.getTime() - FEED_MAX_AGE_MS) }))).toBe('QUOTE_STALE')
    expect(evaluateGates(withFeed({ quoteObservedAt: new Date(NOW.getTime() - (FEED_MAX_AGE_MS - 1)) })).ok).toBe(true)
    expect(reason(withFeed({ bid: 139.8, ask: 140.02 }))).toBe('SPREAD_TOO_WIDE')
    expect(reason(withFeed({ bid: 140.0, ask: 139.9 }))).toBe('SPREAD_TOO_WIDE') // crossed
    expect(reason(withFeed({ bid: 140.05, ask: 140.1 }))).toBe('ASK_ABOVE_LIMIT')
    const c = base(); c.event.current.stopPrice = 139.99; c.event.current.entryPrice = 140.0
    expect(reason(withFeed({}))).not.toBe('STOP_ALREADY_HIT')
    c.feed = { ...c.feed, bid: 139.99, ask: 140.01 }
    expect(reason(c)).toBe('STOP_ALREADY_HIT')
  })
  it('session, switches and block checks, in order', () => {
    const c1 = base(); c1.mode = 'off'; expect(reason(c1)).toBe('EXECUTION_OFF')
    const c2 = base(); c2.connection.environment = 'alpaca_live'; expect(reason(c2)).toBe('NOT_PAPER')
    const c3 = base(); c3.state.optedInAt = null; expect(reason(c3)).toBe('NOT_OPTED_IN')
    const c4 = base(); c4.state.pausedAt = NOW; expect(reason(c4)).toBe('PAUSED')
    const c5 = base(); c5.now = at('20:55'); c5.feed.lastObservedAt = new Date(at('20:55').getTime() - 1000); expect(reason(c5)).toBe('PAST_CLOSE_OUT')
    const c6 = base(); c6.now = at('14:00'); expect(reason(c6)).toBe('MARKET_CLOSED')
    const c7 = base(); c7.event.current.sizingInputs = { practiceOnly: true }; expect(reason(c7)).toBe('PRACTICE_ONLY')
    const c8 = base(); c8.setupId = 'vwap_reclaim'; expect(reason(c8)).toBe('MOVING_LEVEL')
    const c9 = base(); c9.intent = 'auto'; expect(reason(c9)).toBe('NOT_ARMED') // not auto_buy
    // One-click (the user's own order) ignores daily limits; automatic buying still respects them.
    const c10 = base(); c10.day = { lockedAt: at('15:00'), lockReason: 'daily_loss' }; expect(reason(c10)).not.toBe('DAY_LOCKED')
    const c10a = base(); c10a.intent = 'auto'; c10a.event.current.mode = 'auto_buy'; c10a.day = { lockedAt: at('15:00'), lockReason: 'daily_loss' }; expect(reason(c10a)).toBe('DAY_LOCKED')
    const c11 = base(); c11.intent = 'auto'; c11.event.current.mode = 'auto_buy'; c11.day = { cooldownUntil: at('15:35') }; expect(reason(c11)).toBe('COOLDOWN')
    const c12 = base(); c12.capabilities = { supportsNativeBracket: false }; expect(reason(c12)).toBe('NO_NATIVE_BRACKET')
    const c13 = base(); c13.profile = { riskPerTradeCents: 50 }; expect(reason(c13)).toBe('BUFFERED_RISK_EXCEEDS_CAP')
    const c14 = base(); c14.user = { emailVerifiedAt: null }; expect(reason(c14)).toBe('NOT_VERIFIED')
  })
})

describe('SHADOW intents end to end', () => {
  it('records the would-have-sent bracket with live bid/ask, and never calls out', async () => {
    const fetchSpy = vi.fn(); vi.stubGlobal('fetch', fetchSpy)
    const db = await setup()
    const e = await block(db)
    const r = await shadowRun(db, e.id)
    expect(r).toMatchObject({ ok: true, duplicate: false, order: { label: 'Shadow · not sent', status: 'SHADOW_LOGGED', qty: 93, limitPrice: 140.07 } })
    const rows = db.brokerOrder.rows
    expect(rows.map((x) => [x.leg, x.status, x.mode])).toEqual([['entry', 'SHADOW_LOGGED', 'shadow'], ['stop', 'SHADOW_LOGGED', 'shadow'], ['target', 'SHADOW_LOGGED', 'shadow']])
    const entry = rows[0]
    expect(entry).toMatchObject({ quoteBid: 140, quoteAsk: 140.02, quoteAgeMs: 1_000, submitAttemptedAt: null, brokerOrderId: null, planVersion: 1, intent: 'one_click' })
    expect(entry.quoteAgeMs).toBeLessThan(3_000)
    expect(entry.clientOrderId).toBe(clientOrderId({ userId: U, planId: e.id, planVersion: 1, leg: 'entry' }))
    expect(rows[1].parentClientOrderId).toBe(entry.clientOrderId)
    expect(entry.request).toMatchObject({ symbol: 'NVDA', qty: 93, limitPrice: 140.07, stopPrice: 139, targetPrice: 143, timeInForce: 'day', mode: 'shadow', quote: { bid: 140, ask: 140.02 } })
    expect(fetchSpy).not.toHaveBeenCalled()
    // The same intent again is the same rows, not a second order.
    expect((await shadowRun(db, e.id)).duplicate).toBe(true)
    expect(db.brokerOrder.rows).toHaveLength(3)
  })

  it('does nothing while execution is off, and refuses a stale quote without writing a row', async () => {
    const db = await setup({ ageMs: 4_000 })
    const e = await block(db)
    expect(await shadowRun(db, e.id, { env: {} })).toMatchObject({ ok: false, reason: 'EXECUTION_OFF' })
    expect(await shadowRun(db, e.id)).toMatchObject({ ok: false, reason: 'FEED_AGE' })
    expect(db.brokerOrder.rows).toHaveLength(0)
  })

  it('two concurrent intents against one budget: exactly one reservation wins', async () => {
    const db = await setup({ dailyLossLimitCents: 15_000 })
    const a = await block(db)
    const b = await block(db, { goal: 144 })
    const [r1, r2] = await Promise.all([shadowRun(db, a.id), shadowRun(db, b.id)])
    expect([r1.ok, r2.ok].sort()).toEqual([false, true])
    expect([r1, r2].find((r) => !r.ok)).toMatchObject({ reason: 'BUDGET_RESERVATION_EXCEEDED', detail: { reservedCents: 9951, remainingCents: 15_000 } })
    expect(db.brokerOrder.rows.filter((x) => x.leg === 'entry')).toHaveLength(1)
    expect(db.userExecutionState.rows[0].lockVersion).toBe(2) // both took the per-user lock
  })

  it('releases a reservation when the window ends or the block stops watching, freeing the budget', async () => {
    const db = await setup({ dailyLossLimitCents: 15_000 })
    const a = await block(db, { end: '15:45' })
    const b = await block(db, { goal: 144 })
    expect((await shadowRun(db, a.id)).ok).toBe(true)
    expect((await shadowRun(db, b.id)).reason).toBe('BUDGET_RESERVATION_EXCEEDED')
    expect(await releaseShadowReservations(db, { now: at('15:40'), log: quiet })).toBe(0)
    expect(await releaseShadowReservations(db, { now: at('15:46'), log: quiet })).toBe(1)
    expect(db.brokerOrder.rows[0]).toMatchObject({ releaseReason: 'window_end' })
    const later = new Date(at('15:47').getTime())
    await db.marketFeedState.update({ where: { symbol: 'NVDA' }, data: { lastObservedAt: new Date(later.getTime() - 500), quoteObservedAt: new Date(later.getTime() - 300) } })
    expect((await shadowRun(db, b.id, { now: later })).ok).toBe(true)
    await db.calendarEvent.update({ where: { id: b.id }, data: { state: 'skipped' } })
    await releaseShadowReservations(db, { now: at('15:48'), log: quiet })
    expect(db.brokerOrder.rows.find((x) => x.planId === b.id && x.leg === 'entry').releaseReason).toBe('disarmed')
    await block(db)
    await releaseShadowReservations(db, { now: at('21:01'), log: quiet })
  })

  it('a locked day refuses inside the reservation even if the gate snapshot was stale', async () => {
    const db = await setup()
    const e = await block(db)
    // Two losing round trips today: the rebuild inside the lock sees consecutive losses and locks the day.
    for (const [i, t] of [['1', '14:40'], ['2', '14:50']]) {
      await db.tradeFill.create({ data: { userId: U, eventId: `old${i}`, session: S_DAY, side: 'buy', price: 140, qty: 100, filledAt: at(t) } })
      await db.tradeFill.create({ data: { userId: U, eventId: `old${i}`, session: S_DAY, side: 'sell', price: 139, qty: 100, filledAt: at(t, 30) } })
    }
    expect(await shadowRun(db, e.id)).toMatchObject({ ok: false, reason: 'DAY_LOCKED' })
    expect(db.brokerOrder.rows).toHaveLength(0)
  })

  it('Pause Auto stops new intents (One-Click too) until the user resumes', async () => {
    const db = await setup()
    const e = await block(db)
    await pauseExecution(db, { userId: U, now: NOW })
    expect(await shadowRun(db, e.id)).toMatchObject({ ok: false, reason: 'PAUSED' })
    await resumeExecution(db, { userId: U })
    expect((await shadowRun(db, e.id)).ok).toBe(true)
    const status = await executionStatus(db, { userId: U, now: NOW, env: SHADOW })
    expect(status).toMatchObject({ mode: 'shadow', optedIn: true, paused: false, liveTrading: false, shadowOrders: [{ label: 'Shadow · not sent', symbol: 'NVDA' }] })
  })

  it('practice-only blocks never produce an intent', async () => {
    const db = await setup()
    const e = await block(db, { practiceOnly: true })
    expect(await shadowRun(db, e.id)).toMatchObject({ ok: false, reason: 'PRACTICE_ONLY' })
  })

  it('a new plan version is a new intent and releases the old version’s reservation', async () => {
    const db = await setup()
    const e = await block(db)
    expect((await shadowRun(db, e.id)).ok).toBe(true)
    const v1 = db.calendarEventVersion.rows.find((v) => v.eventId === e.id)
    await db.calendarEventVersion.create({ data: { ...v1, id: undefined, version: 2, goalPrice: 144 } })
    const r = await shadowRun(db, e.id)
    expect(r).toMatchObject({ ok: true, duplicate: false, order: { planVersion: 2 } })
    expect(db.brokerOrder.rows.find((x) => x.leg === 'entry' && x.planVersion === 1).releaseReason).toBe('superseded')
  })
})

describe('Auto in SHADOW: arming and the worker loop', () => {
  it('arming needs a planned block and writes a new version; disarming is always allowed', async () => {
    const db = await setup()
    const watching = await block(db)
    await expect(armAuto(db, { userId: U, eventId: watching.id, on: true })).rejects.toMatchObject({ code: 'NOT_ARMED' })
    const planned = await block(db, { state: 'planned' })
    const r = await armAuto(db, { userId: U, eventId: planned.id, on: true })
    expect(r).toMatchObject({ changed: true, current: { version: 2, mode: 'auto_buy', entryPrice: 140 } })
    expect(db.calendarEvent.rows.find((x) => x.id === planned.id).currentVersionId).toBe(r.current.id)
    await db.calendarEvent.update({ where: { id: planned.id }, data: { state: 'watching' } })
    expect((await armAuto(db, { userId: U, eventId: planned.id, on: false })).current).toMatchObject({ version: 3, mode: 'watching' })
    await expect(armAuto(db, { userId: 'someone_else', eventId: planned.id, on: true })).rejects.toMatchObject({ code: 'NOT_A_TRADE' })
  })

  it('a trigger on an auto_buy block becomes a SHADOW intent; triggers on alert-only blocks and before boot are ignored', async () => {
    const db = await setup()
    const auto = await block(db, { state: 'planned' })
    const armed = await armAuto(db, { userId: U, eventId: auto.id, on: true })
    await db.calendarEvent.update({ where: { id: auto.id }, data: { state: 'watching' } })
    const alertOnly = await block(db)
    await db.alertFire.create({ data: { eventId: auto.id, versionId: armed.current.id, kind: 'trigger', feed: 'iex', firedAt: at('15:29', 50) } }) // before boot
    let t = NOW
    const loop = createExecutionLoop({ prisma: db, log: quiet, env: SHADOW, now: () => t })
    await loop._tick()
    expect(db.brokerOrder.rows).toHaveLength(0)
    await db.alertFire.create({ data: { eventId: alertOnly.id, versionId: alertOnly.versions[0].id, kind: 'trigger', feed: 'iex', firedAt: at('15:30', 1) } })
    await db.alertFire.create({ data: { eventId: auto.id, versionId: armed.current.id, kind: 'trigger', feed: 'iex', firedAt: at('15:30', 1) } })
    t = at('15:30', 2)
    await db.marketFeedState.update({ where: { symbol: 'NVDA' }, data: { lastObservedAt: at('15:30', 1), quoteObservedAt: at('15:30', 1) } })
    await loop._tick()
    expect(db.brokerOrder.rows.filter((x) => x.leg === 'entry').map((x) => [x.planId, x.intent])).toEqual([[auto.id, 'auto']])
    expect(loop.health()).toMatchObject({ intents: 1, logged: 1, refused: 0 })
  })
})

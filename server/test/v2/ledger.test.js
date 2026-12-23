// The trade ledger's one promise: after any fill change, the block's state, the session's RiskDayState and its
// TradeMetricFacts agree with the fills. Every path that changes fills (manual and broker) is checked against it.
import { describe, it, expect } from 'vitest'
import { memoryPrisma } from './support/memoryPrisma.js'
import { planFromIdea } from '../../src/v2/events.js'
import { recordFill, undoLastFill, checkIn, moveStop } from '../../src/v2/fills.js'
import { settle, riskDayFromFills, salesFromFills } from '../../src/v2/ledger.js'
import { tradeMetricOf } from '../../src/v2/tradeMetricRollup.js'
import { positionOf } from '../../src/v2/position.js'
import { syncBrokerConnection, reassignBrokerFill } from '../../src/v2/brokers/sync.js'
import { normalizeFill } from '../../src/v2/brokers/adapter.js'

const S = '2026-12-21' // Monday: open 14:30Z, close 21:00Z
const U = 'u1'
const at = (hhmm) => new Date(`${S}T${hhmm}:00Z`)
const quiet = { info() {}, warn() {}, error() {} }
const FROZEN = ['cancelled', 'archived']

const latestVersion = (db, eventId) => db.calendarEventVersion.rows.filter((v) => v.eventId === eventId).sort((a, b) => b.version - a.version)[0] ?? null
const dayFields = (d) => ({
  realizedPnlCents: d?.realizedPnlCents ?? 0, tradesTaken: d?.tradesTaken ?? 0, consecutiveLosses: d?.consecutiveLosses ?? 0,
  lockReason: d?.lockReason ?? null, lockedAt: d?.lockedAt ? new Date(d.lockedAt).getTime() : null,
  cooldownUntil: d?.cooldownUntil ? new Date(d.cooldownUntil).getTime() : null,
})
const factFields = ({ id, createdAt, updatedAt, rolledUpAt, ...rest }) => rest
const bySource = (a, b) => (a.sourceId > b.sourceId ? 1 : -1)

/** The invariant, computed independently of the code under test from the rows themselves. */
async function expectAgreement(db, userId = U, session = S) {
  const fills = db.tradeFill.rows.filter((f) => f.userId === userId && f.session === session && !f.supersededById)
  const events = db.calendarEvent.rows.filter((e) => e.userId === userId && e.session === session && e.kind === 'trade')
  for (const e of events) {
    const mine = fills.filter((f) => f.eventId === e.id)
    if (FROZEN.includes(e.state)) continue
    const pos = positionOf(mine)
    if (pos?.openQty > 0) expect(e.state, `${e.symbol} holds shares`).toBe('in_trade')
    else if (pos?.closed) expect(e.state, `${e.symbol} sold every share`).toBe('done')
    else if (!mine.length) {
      expect(e.state, `${e.symbol} has no fills`).not.toBe('in_trade')
      expect(e.origin, `${e.symbol}: an empty unplanned broker block is cancelled`).not.toBe('unplanned_broker')
    }
  }
  for (const e of events.filter((x) => x.origin === 'unplanned_broker' && !fills.some((f) => f.eventId === x.id))) {
    expect(e.state).toBe('cancelled')
  }
  const profile = await db.riskProfile.findUnique({ where: { userId } })
  const day = db.riskDayState.rows.find((r) => r.userId === userId && r.session === session) ?? null
  if (fills.length || day) expect(dayFields(day)).toEqual(dayFields(riskDayFromFills(fills, profile, day)))
  const date = new Date(`${session}T00:00:00.000Z`).getTime()
  const facts = db.tradeMetricFact.rows.filter((f) => f.userId === userId && new Date(f.date).getTime() === date)
  const expected = events
    .map((e) => tradeMetricOf({ ...e, current: latestVersion(db, e.id) }, fills.filter((f) => f.eventId === e.id)))
    .filter(Boolean)
  expect(facts.map(factFields).sort(bySource)).toEqual(expected.map(factFields).sort(bySource))
}

// ── Manual fills ────────────────────────────────────────────────────────────────────────────────────────────
const idea = (id, symbol, entry, stop, goal) => ({ id, session: S, symbol, setupId: 'orb', windowStartAt: at('14:35'),
  windowEndAt: at('19:30'), rules: { entry, stop, goal } })

async function manualSetup() {
  const db = memoryPrisma({ predictions: [idea('p1', 'NVDA', 138.4, 136.9, 141.4), idea('p2', 'AMD', 160, 159, 162)] })
  const ids = []
  for (const p of ['p1', 'p2']) ids.push((await planFromIdea(db, { userId: U, predictionId: p, now: at('14:00') })).event.id)
  return { db, ids }
}

describe('trade ledger: manual fill paths keep block, day and facts agreeing', () => {
  it('record, move stop, partial sale, final sale, check in and undo', async () => {
    const { db, ids: [nvda, amd] } = await manualSetup()

    const buy = await recordFill(db, { userId: U, eventId: nvda, side: 'buy', price: 138.55, now: at('14:41') })
    expect(buy).toMatchObject({ state: 'in_trade', day: { tradesTaken: 1 } })
    await expectAgreement(db)

    await moveStop(db, { userId: U, eventId: nvda, stopPrice: 137.5 })
    await expectAgreement(db)

    const part = await recordFill(db, { userId: U, eventId: nvda, side: 'sell', price: 140, qty: 30, now: at('14:50') })
    expect(part.state).toBe('in_trade')
    await expectAgreement(db)

    const rest = await recordFill(db, { userId: U, eventId: nvda, side: 'sell', price: 141, now: at('15:00') })
    expect(rest.state).toBe('done')
    await expectAgreement(db)

    await checkIn(db, { userId: U, eventId: nvda, answer: 'followed', now: at('15:01') })
    await expectAgreement(db)
    expect(db.tradeMetricFact.rows.find((f) => f.sourceId === nvda).adherence).not.toBeNull()

    const undone = await undoLastFill(db, { userId: U, eventId: nvda })
    expect(undone).toMatchObject({ state: 'in_trade' })
    expect(db.calendarEvent.rows.find((e) => e.id === nvda).checkIn).toBeNull()
    await expectAgreement(db)

    await recordFill(db, { userId: U, eventId: amd, side: 'buy', price: 160, now: at('15:10') })
    await recordFill(db, { userId: U, eventId: amd, side: 'sell', price: 159, now: at('15:20') })
    await expectAgreement(db)
    await undoLastFill(db, { userId: U, eventId: amd })
    await undoLastFill(db, { userId: U, eventId: amd })
    expect(db.calendarEvent.rows.find((e) => e.id === amd).state).toBe('planned')
    await expectAgreement(db)
  })
})

// ── Broker fills ────────────────────────────────────────────────────────────────────────────────────────────
const bfill = (id, side, price, qty, time, symbol = 'NVDA') =>
  normalizeFill({ externalFillId: id, externalOrderId: `ord_${id}`, symbol, side, qty, price, filledAt: at(time) })

const fakeAdapter = (state) => () => ({
  getAccount: async () => ({ equity: 25_000, buyingPower: 50_000, cash: 25_000, currency: 'USD', status: 'ACTIVE' }),
  listFills: async ({ after }) => (state.fills ?? []).filter((f) => !after || f.filledAt > after),
  listPositions: async () => state.positions ?? [],
  listOpenOrders: async () => [],
})

async function brokerBlock(db, { symbol = 'NVDA', state = 'watching', entry = 140, stop = 139, goal = 143, start = '14:35', end = '15:35' } = {}) {
  const e = await db.calendarEvent.create({
    data: { userId: U, session: S, symbol, kind: 'trade', state, versions: { create: [{ version: 1, author: 'user', entryPrice: entry, stopPrice: stop, goalPrice: goal,
      windowStartAt: at(start), windowEndAt: at(end), sizedQty: 100, sizingInputs: { riskCents: 10_000, riskStop: stop }, createdAt: at('13:00') }] } },
    include: { versions: true },
  })
  await db.calendarEvent.update({ where: { id: e.id }, data: { currentVersionId: e.versions[0].id } })
  return e
}

describe('trade ledger: broker import and reassign keep block, day and facts agreeing', () => {
  it('imports a round trip, an unplanned buy, then reassigns it onto a planned block', async () => {
    const db = memoryPrisma()
    await db.brokerConnection.create({ data: { id: 'bcn_1', userId: U, externalAccountId: 'PA1', encryptedApiKey: 'x', encryptedApiSecret: 'y' } })
    const broker = { fills: [] }
    const sync = (now) => syncBrokerConnection(db, 'bcn_1', { now, log: quiet, makeAdapter: fakeAdapter(broker) })
    const a = await brokerBlock(db)

    broker.fills.push(bfill('f1', 'buy', 140.1, 100, '15:00'))
    await sync(at('15:05'))
    expect(db.calendarEvent.rows.find((e) => e.id === a.id).state).toBe('in_trade')
    await expectAgreement(db)

    broker.fills.push(bfill('f2', 'sell', 141, 100, '15:10'))
    await sync(at('15:15'))
    expect(db.calendarEvent.rows.find((e) => e.id === a.id).state).toBe('done')
    await expectAgreement(db)

    broker.fills.push(bfill('f3', 'buy', 400, 10, '15:20', 'TSLA'))
    await sync(at('15:25'))
    const synthetic = db.calendarEvent.rows.find((e) => e.symbol === 'TSLA')
    expect(synthetic).toMatchObject({ origin: 'unplanned_broker', state: 'in_trade' })
    await expectAgreement(db)

    const c = await brokerBlock(db, { symbol: 'TSLA', state: 'planned', entry: 400, stop: 398, goal: 404, start: '15:15', end: '16:00' })
    const f3 = db.tradeFill.rows.find((f) => f.externalFillId === 'f3')
    const r = await reassignBrokerFill(db, { userId: U, fillId: f3.id, eventId: c.id })
    expect(r).toMatchObject({ fromState: 'cancelled', toState: 'in_trade' })
    await expectAgreement(db)
  })
})

// ── settle itself ───────────────────────────────────────────────────────────────────────────────────────────
describe('settle(prisma, { userId, session, eventIds })', () => {
  async function drifted() {
    const db = memoryPrisma()
    const e = await brokerBlock(db, { state: 'planned' })
    await db.tradeFill.create({ data: { userId: U, eventId: e.id, session: S, side: 'buy', price: 140, qty: 100, filledAt: at('15:00') } })
    await db.tradeFill.create({ data: { userId: U, eventId: e.id, session: S, side: 'sell', price: 138, qty: 40, filledAt: at('15:10') } })
    return { db, e }
  }

  it('repairs drift: block state, day and facts all follow the fills', async () => {
    const { db, e } = await drifted()
    const r = await settle(db, { userId: U, session: S, eventIds: [e.id], now: at('15:11'), log: quiet })
    expect(r.states).toEqual({ [e.id]: 'in_trade' })
    expect(r.day).toMatchObject({ realizedPnlCents: -8000, tradesTaken: 1 })
    expect(r.metrics).toMatchObject({ session: S, upserted: 1 })
    await expectAgreement(db)
  })

  it('leaves cancelled and archived blocks alone and never touches another user’s block', async () => {
    const db = memoryPrisma()
    const cancelled = await brokerBlock(db, { state: 'cancelled' })
    const archived = await brokerBlock(db, { state: 'archived' })
    const theirs = await db.calendarEvent.create({ data: { userId: 'u2', session: S, symbol: 'NVDA', kind: 'trade', state: 'planned' } })
    await db.tradeFill.create({ data: { userId: 'u2', eventId: theirs.id, session: S, side: 'buy', price: 140, qty: 1, filledAt: at('15:00') } })
    const r = await settle(db, { userId: U, session: S, eventIds: [cancelled.id, archived.id, theirs.id], log: quiet })
    expect(r.states).toEqual({ [cancelled.id]: 'cancelled', [archived.id]: 'archived' })
    expect(theirs.state).toBe('planned')
  })

  it('a failed metric rollup never fails the fill change', async () => {
    const { db, e } = await drifted()
    db.tradeMetricFact.upsert = async () => { throw new Error('db down') }
    const errors = []
    const r = await settle(db, { userId: U, session: S, eventIds: [e.id], log: { ...quiet, error: (o) => errors.push(o) } })
    expect(r.states[e.id]).toBe('in_trade')
    expect(r.metrics).toMatchObject({ session: S, error: true })
    expect(errors).toHaveLength(1)
  })

  it('reports a lock change through onLockChange', async () => {
    const { db, e } = await drifted()
    await db.riskProfile.create({ data: { userId: U, dailyLossLimitCents: 5000 } })
    const changes = []
    await settle(db, { userId: U, session: S, eventIds: [e.id], log: quiet, onLockChange: (was, now) => changes.push({ was, now }) })
    expect(changes).toEqual([{ was: { locked: false, lockReason: null }, now: { locked: true, lockReason: 'daily_loss' } }])
  })
})

describe('salesFromFills reuses positionOf’s average cost', () => {
  it('realizes each sale against its own block’s average cost, in time order across blocks', () => {
    const f = (eventId, side, price, qty, hhmm, id) => ({ id, eventId, side, price, qty, filledAt: at(hhmm), supersededById: null, matchStatus: null })
    const sales = salesFromFills([
      f('a', 'buy', 10, 100, '14:40', 'f1'), f('a', 'buy', 12, 100, '14:41', 'f2'), f('b', 'buy', 20, 50, '14:42', 'f3'),
      f('a', 'sell', 13, 100, '14:43', 'f4'), f('b', 'sell', 19, 50, '14:44', 'f5'), f('a', 'sell', 10, 100, '14:45', 'f6'),
    ])
    expect(sales.map(({ eventId, realizedCents, closes, tradePnlCents }) => ({ eventId, realizedCents, closes, tradePnlCents }))).toEqual([
      { eventId: 'a', realizedCents: 20_000, closes: false, tradePnlCents: null },
      { eventId: 'b', realizedCents: -5_000, closes: true, tradePnlCents: -5_000 },
      { eventId: 'a', realizedCents: -10_000, closes: true, tradePnlCents: 10_000 },
    ])
    expect(sales.map((s) => s.at)).toEqual([at('14:43'), at('14:44'), at('14:45')])
  })

  it('a block bought again after going flat starts a new trade result', () => {
    const f = (side, price, hhmm) => ({ eventId: 'c', side, price, qty: 10, filledAt: at(hhmm), supersededById: null, matchStatus: null })
    const sales = salesFromFills([f('buy', 10, '14:40'), f('sell', 11, '14:41'), f('buy', 10, '14:42'), f('sell', 9, '14:43')])
    expect(sales.map((s) => s.tradePnlCents)).toEqual([1_000, -1_000])
  })
})

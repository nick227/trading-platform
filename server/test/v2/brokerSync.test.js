import { describe, expect, it, vi } from 'vitest'
import { memoryPrisma } from './support/memoryPrisma.js'
import { normalizeFill, BrokerReadError } from '../../src/v2/brokers/adapter.js'
import { createAlpacaReadAdapter, PAGE_SIZE } from '../../src/v2/brokers/alpacaRead.js'
import { matchFill } from '../../src/v2/brokers/match.js'
import { protectionOf, guardStep, guardBanner, GUARD } from '../../src/v2/brokers/guard.js'
import { syncDue } from '../../src/v2/brokers/cadence.js'
import { syncBrokerConnection, reassignBrokerFill, markMentalStop } from '../../src/v2/brokers/sync.js'
import { connectAlpacaKeys, BrokerConnectError } from '../../src/v2/brokers/connect.js'
import { alpacaKeyAdapter } from '../../src/v2/brokers/registry.js'
import { recordFill, undoLastFill } from '../../src/v2/fills.js'
import { loadDay } from '../../src/v2/dayView.js'
import { processMonth } from '../../src/v2/processMonth.js'
import { reviewOf } from '../../src/v2/review.js'
import { decrypt } from '../../src/utils/encryption.js'
import { syncConnection } from '../../src/services/shell/connections.js'
import { createAlertDispatcher } from '../../src/v2/alertDispatcher.js'
import { loadFeed } from '../../src/v2/deskFeed.js'
import { createBrokerSyncLoop } from '../../../worker/src/v2/brokerSyncLoop.js'

const U = 'usr_1'
const S = '2026-12-21' // Monday: open 14:30Z, close 21:00Z
const at = (hhmm) => new Date(`${S}T${hhmm}:00Z`)
const NOW = at('15:30')
const quiet = { info() {}, warn() {}, error() {} }

const fill = (id, side, price, qty, time, orderId = `ord_${id}`, symbol = 'NVDA') =>
  normalizeFill({ externalFillId: id, externalOrderId: orderId, symbol, side, qty, price, filledAt: at(time) })

function fakeAdapter(state) {
  return () => ({
    getAccount: async () => ({ equity: 25_000, buyingPower: 50_000, cash: 25_000, currency: 'USD', status: 'ACTIVE', accountNumber: 'PA123' }),
    listFills: async ({ after }) => (state.fills ?? []).filter((f) => !after || f.filledAt > after),
    listPositions: async () => state.positions ?? [],
    listOpenOrders: async () => state.orders ?? [],
  })
}

async function setup() {
  const db = memoryPrisma()
  await db.brokerConnection.create({ data: { id: 'bcn_1', userId: U, externalAccountId: 'PA123', encryptedApiKey: 'x', encryptedApiSecret: 'y' } })
  return db
}

async function block(db, { symbol = 'NVDA', state = 'watching', entry = 140, stop = 139, goal = 143, start = '14:35', end = '15:35', sizedQty = 100 } = {}) {
  const e = await db.calendarEvent.create({
    data: { userId: U, session: S, symbol, kind: 'trade', state, versions: { create: [{ version: 1, author: 'user', entryPrice: entry, stopPrice: stop, goalPrice: goal,
      windowStartAt: at(start), windowEndAt: at(end), sizedQty, sizingInputs: { riskCents: 10_000, riskStop: stop }, createdAt: at('13:00') }] } },
    include: { versions: true },
  })
  await db.calendarEvent.update({ where: { id: e.id }, data: { currentVersionId: e.versions[0].id } })
  return e
}

const sync = (db, state, now = NOW, opts = {}) => syncBrokerConnection(db, 'bcn_1', { now, log: quiet, makeAdapter: fakeAdapter(state), ...opts })
const fillsOf = (db, eventId) => db.tradeFill.rows.filter((f) => f.eventId === eventId)

describe('Alpaca read adapter', () => {
  const ok = (body) => ({ ok: true, status: 200, json: async () => body })
  it('pages FILL activities oldest first, keeps sell_short, signs short positions and flattens bracket legs', async () => {
    const page1 = Array.from({ length: PAGE_SIZE }, (_, i) => ({ id: `a${i}`, order_id: 'o1', symbol: 'nvda', side: 'buy', qty: '1', price: '140', transaction_time: `${S}T15:00:${String(i % 60).padStart(2, '0')}Z` }))
    const page2 = [{ id: 'b1', order_id: 'o2', symbol: 'TSLA', side: 'sell_short', qty: '2.5', price: '400', transaction_time: `${S}T15:10:00Z` }, { id: 'bad', symbol: 'X', side: 'buy', qty: '0', price: '1' }]
    const calls = []
    const fetchImpl = vi.fn(async (url) => {
      const u = new URL(url); calls.push(u)
      if (u.pathname === '/v2/account/activities/FILL') return ok(u.searchParams.get('page_token') ? page2 : page1)
      if (u.pathname === '/v2/positions') return ok([{ symbol: 'TSLA', qty: '-2.5', side: 'short', avg_entry_price: '400' }, { symbol: 'NVDA', qty: '100', side: 'long', avg_entry_price: '140' }])
      if (u.pathname === '/v2/orders') return ok([{ id: 'p1', symbol: 'NVDA', side: 'buy', type: 'limit', qty: '100', status: 'filled', legs: [{ id: 'l1', symbol: 'NVDA', side: 'sell', type: 'stop', qty: '100', stop_price: '139', status: 'new' }] }])
      return ok({})
    })
    const a = createAlpacaReadAdapter({ apiKey: 'k', apiSecret: 's', fetchImpl })
    const fills = await a.listFills({ after: at('14:00') })
    expect(fills).toHaveLength(PAGE_SIZE + 1)
    expect(fills.at(-1)).toMatchObject({ externalFillId: 'b1', symbol: 'TSLA', side: 'sell_short', qty: 2.5 })
    expect(calls[1].searchParams.get('page_token')).toBe(`a${PAGE_SIZE - 1}`)
    expect(calls[0].origin).toBe('https://paper-api.alpaca.markets')
    expect(await a.listPositions()).toEqual([{ symbol: 'TSLA', qty: -2.5, avgEntryPrice: 400 }, { symbol: 'NVDA', qty: 100, avgEntryPrice: 140 }])
    expect(await a.listOpenOrders()).toEqual([{ id: 'l1', symbol: 'NVDA', side: 'sell', type: 'stop', qty: 100, stopPrice: 139, status: 'new', parentId: 'p1' }])
    expect(fetchImpl.mock.calls.every(([, init]) => init.method === 'GET')).toBe(true)
  })

  it('reports short codes, flags credential failures, and never uses a live URL by default', async () => {
    const a = createAlpacaReadAdapter({ apiKey: 'k', apiSecret: 's', fetchImpl: async () => ({ ok: false, status: 401, json: async () => ({ message: 'secret detail' }) }) })
    const err = await a.getAccount().catch((e) => e)
    expect(err).toBeInstanceOf(BrokerReadError)
    expect(err).toMatchObject({ code: 'HTTP 401', credential: true })
    expect(() => createAlpacaReadAdapter({ apiKey: 'k', apiSecret: 's', environment: 'nope' })).toThrow('unsupported_environment')
  })
})

describe('connecting Alpaca keys', () => {
  const account = { getAccount: async () => ({ accountNumber: 'PA999', equity: 100_000, buyingPower: 200_000, cash: 100_000, currency: 'USD', status: 'ACTIVE' }) }
  it('stores paper keys encrypted after verifying them, and rotates the same account in place', async () => {
    const db = memoryPrisma()
    const r = await connectAlpacaKeys(db, { userId: U, apiKey: 'PKTEST', apiSecret: 'SECRET', makeAdapter: () => account, env: {} })
    const row = db.brokerConnection.rows[0]
    expect(r.rotated).toBe(false)
    expect(row).toMatchObject({ environment: 'alpaca_paper', externalAccountId: 'PA999', authMode: 'api_key', status: 'active' })
    expect(row.encryptedApiKey).not.toContain('PKTEST')
    expect(decrypt(row.encryptedApiKey)).toBe('PKTEST')
    expect((await connectAlpacaKeys(db, { userId: U, apiKey: 'PK2', apiSecret: 'S2', makeAdapter: () => account, env: {} })).rotated).toBe(true)
    expect(db.brokerConnection.rows).toHaveLength(1)
  })

  it('refuses live keys unless the user is on the off-by-default allowlist', async () => {
    const db = memoryPrisma()
    const err = await connectAlpacaKeys(db, { userId: U, apiKey: 'k', apiSecret: 's', environment: 'alpaca_live', makeAdapter: () => account, env: {} }).catch((e) => e)
    expect(err).toBeInstanceOf(BrokerConnectError)
    expect(err).toMatchObject({ code: 'LIVE_READ_NOT_ALLOWED', statusCode: 403 })
    expect(db.brokerConnection.rows).toHaveLength(0)
    await connectAlpacaKeys(db, { userId: U, apiKey: 'k', apiSecret: 's', environment: 'alpaca_live', makeAdapter: () => account, env: { V2_BROKER_LIVE_READ_USER_IDS: `other, ${U}` } })
    expect(db.brokerConnection.rows[0].environment).toBe('alpaca_live')
    // A stored live connection stops working the moment the user leaves the allowlist.
    expect(() => alpacaKeyAdapter(db.brokerConnection.rows[0], { env: {} })).toThrow('live_read_not_allowed')
  })
})

describe('matching rules (pure)', () => {
  const ev = (id, over = {}) => ({ id, symbol: 'NVDA', kind: 'trade', state: 'watching', fills: [], current: { windowStartAt: at('14:35'), windowEndAt: at('15:35'), entryPrice: 140 }, ...over })
  it('buys: window → auto, two windows → ambiguous nearest, none → unplanned', () => {
    expect(matchFill(fill('f', 'buy', 140, 10, '15:00'), [ev('a')])).toMatchObject({ eventId: 'a', matchStatus: 'auto' })
    const late = ev('b', { current: { windowStartAt: at('15:05'), windowEndAt: at('16:00'), entryPrice: 141 } })
    expect(matchFill(fill('f', 'buy', 140, 10, '15:00'), [late, ev('a')])).toMatchObject({ eventId: 'a', matchStatus: 'ambiguous', candidates: ['a', 'b'] })
    expect(matchFill(fill('f', 'buy', 140, 10, '18:00'), [ev('a')])).toMatchObject({ eventId: null, matchStatus: 'unplanned', synthetic: true })
  })
  it('sells go to the block holding the position; a sell with nothing held is short only when the broker says so', () => {
    const holding = ev('h', { state: 'in_trade', fills: [{ side: 'buy', price: 140, qty: 10, filledAt: at('14:40') }] })
    expect(matchFill(fill('s', 'sell', 142, 10, '18:00'), [ev('a'), holding])).toMatchObject({ eventId: 'h', matchStatus: 'auto' })
    expect(matchFill(fill('s', 'sell', 142, 10, '15:00'), [ev('a')])).toMatchObject({ eventId: null, matchStatus: 'untracked_exit' })
    expect(matchFill(fill('s', 'sell', 142, 10, '15:00'), [ev('a')], { brokerShortSymbols: new Set(['NVDA']) })).toMatchObject({ matchStatus: 'short_untracked' })
  })
})

describe('sync: import, supersede, risk', () => {
  it('imports each broker fill once, even when the same fills are read again', async () => {
    const db = await setup()
    const e = await block(db)
    const state = { fills: [fill('f1', 'buy', 140.02, 60, '15:00', 'o1'), fill('f2', 'buy', 140.03, 40, '15:00', 'o1')] }
    expect((await sync(db, state)).imported).toBe(2)
    expect((await sync(db, state, new Date(NOW.getTime() + 20_000))).imported).toBe(0)
    expect(fillsOf(db, e.id)).toHaveLength(2)
    expect(db.calendarEvent.rows.find((x) => x.id === e.id).state).toBe('in_trade')
    const conn = db.brokerConnection.rows[0]
    expect(conn).toMatchObject({ syncStatus: 'ok', lastError: null, syncLeaseUntil: null })
    expect(conn.accountSnapshot).toMatchObject({ equity: 25_000, buyingPower: 50_000 })
  })

  it('a broker fill supersedes the manual entry: risk, Review and the process dot use the broker’s numbers', async () => {
    const db = await setup()
    const e = await block(db)
    await recordFill(db, { userId: U, eventId: e.id, side: 'buy', price: 141.5, qty: 100, at: at('15:00'), now: at('15:01') }) // typo: chased
    await sync(db, { fills: [fill('f1', 'buy', 140.02, 100, '15:00'), fill('f2', 'sell', 142, 100, '15:20')] }, at('15:25'))
    const manual = fillsOf(db, e.id).find((f) => f.source === 'manual')
    const broker = fillsOf(db, e.id).find((f) => f.source === 'broker' && f.side === 'buy')
    expect(manual.supersededById).toBe(broker.id)
    const day = db.riskDayState.rows[0]
    expect(day).toMatchObject({ tradesTaken: 1, realizedPnlCents: Math.round((142 - 140.02) * 100 * 100) })
    const loaded = await loadDay(db, { userId: U, session: S, now: at('15:25'), loadEarnings: async () => ({ items: [] }) })
    const shaped = loaded.events.find((x) => x.id === e.id)
    expect(shaped.fills.map((f) => f.source)).toEqual(['broker', 'broker'])
    expect(reviewOf(shaped).buy).toBe(140.02)
    const dots = await processMonth(db, { userId: U, first: '2026-12-01', last: '2026-12-31', today: '2026-12-31', now: at('22:00') })
    expect(dots[S].processState).toBe('minor_slip') // only the missing check-in; the superseded 141.50 "chase" is gone
    expect(dots[S].processReasons.join(' ')).not.toMatch(/chased/i)
  })

  it('manual entry stops on a side the broker already reported, and broker fills can’t be undone', async () => {
    const db = await setup()
    const e = await block(db)
    await sync(db, { fills: [fill('f1', 'buy', 140, 100, '15:00')] })
    await expect(recordFill(db, { userId: U, eventId: e.id, side: 'buy', price: 140, qty: 1, at: at('15:05'), now: at('15:06') })).rejects.toMatchObject({ code: 'BROKER_SYNCED' })
    await expect(undoLastFill(db, { userId: U, eventId: e.id })).rejects.toMatchObject({ code: 'BROKER_FILL' })
  })

  it('logs a lock change when imported fills cross the daily loss limit', async () => {
    const db = await setup()
    const info = vi.fn()
    await block(db, { entry: 140, stop: 137 })
    await syncBrokerConnection(db, 'bcn_1', { now: NOW, log: { ...quiet, info }, makeAdapter: fakeAdapter({ fills: [fill('f1', 'buy', 140, 100, '15:00'), fill('f2', 'sell', 137, 100, '15:10')] }) })
    expect(db.riskDayState.rows[0]).toMatchObject({ lockReason: 'daily_loss' })
    expect(info).toHaveBeenCalledWith(expect.objectContaining({ was: { locked: false, lockReason: null }, now: { locked: true, lockReason: 'daily_loss' } }), 'v2_broker_lock_changed')
  })
})

describe('sync: matching on the desk', () => {
  it('an unmatched fill makes a synthetic unplanned block, which the process dot calls an unplanned entry', async () => {
    const db = await setup()
    await sync(db, { fills: [fill('f1', 'buy', 250, 10, '17:00', 'o9', 'AMD')] })
    const synth = db.calendarEvent.rows.find((e) => e.symbol === 'AMD')
    expect(synth).toMatchObject({ origin: 'unplanned_broker', kind: 'trade', state: 'in_trade', title: 'Unplanned AMD' })
    expect(db.calendarEventVersion.rows.find((v) => v.eventId === synth.id)).toMatchObject({ author: 'system', stopPrice: null, entryPrice: 250 })
    expect(fillsOf(db, synth.id)[0].matchStatus).toBe('unplanned')
    const dots = await processMonth(db, { userId: U, first: '2026-12-01', last: '2026-12-31', today: '2026-12-31', now: at('22:00') })
    expect(dots[S].processState).toBe('rule_break')
    expect(dots[S].processReasons[0]).toMatch(/Unplanned entry/)
  })

  it('a later sell goes to the block holding the position, even after its window', async () => {
    const db = await setup()
    const e = await block(db)
    await sync(db, { fills: [fill('f1', 'buy', 140, 100, '15:00'), fill('f2', 'sell', 143, 100, '19:00')] }, at('19:05'))
    expect(fillsOf(db, e.id).map((f) => [f.side, f.matchStatus])).toEqual([['buy', 'auto'], ['sell', 'auto']])
    expect(db.calendarEvent.rows.find((x) => x.id === e.id).state).toBe('done')
  })

  it('two blocks whose windows both hold the fill → ambiguous, attached to the nearest', async () => {
    const db = await setup()
    await block(db, { start: '14:35', end: '15:35', entry: 140 })
    const b = await block(db, { start: '14:50', end: '15:20', entry: 140.5 })
    await sync(db, { fills: [fill('f1', 'buy', 140.4, 100, '15:00')] })
    expect(db.tradeFill.rows[0]).toMatchObject({ eventId: b.id, matchStatus: 'ambiguous' }) // tie on window → closer planned price
  })

  it('reassigns a broker fill to another block and writes an audit row', async () => {
    const db = await setup()
    const a = await block(db, { start: '14:35', end: '15:35' })
    const b = await block(db, { start: '14:50', end: '15:20', entry: 140.5 })
    await recordFill(db, { userId: U, eventId: a.id, side: 'buy', price: 140.1, qty: 50, at: at('14:50'), now: at('14:51') })
    await sync(db, { fills: [fill('f1', 'buy', 140.4, 100, '15:00')] })
    const f = db.tradeFill.rows.find((x) => x.source === 'broker')
    expect(f.matchStatus).toBe('auto') // confirmed a's manual buy (within 2% and 15 min)
    const manualA = db.tradeFill.rows.find((x) => x.source === 'manual')
    expect(manualA.supersededById).toBe(f.id)
    const r = await reassignBrokerFill(db, { userId: U, fillId: f.id, eventId: b.id, ipAddress: '127.0.0.1' })
    expect(r).toMatchObject({ fromEventId: a.id, toEventId: b.id, toState: 'in_trade' })
    expect(f).toMatchObject({ eventId: b.id, matchStatus: 'reassigned' })
    expect(manualA.supersededById).toBeNull() // a's own manual buy counts again
    expect(db.adminAuditLog.rows[0]).toMatchObject({ adminId: U, action: 'user_reassign_broker_fill', targetType: 'trade_fill', targetId: f.id })
    expect(db.adminAuditLog.rows[0].payload).toMatchObject({ fromEventId: a.id, toEventId: b.id })
    await expect(reassignBrokerFill(db, { userId: 'someone_else', fillId: f.id, eventId: a.id })).rejects.toMatchObject({ code: 'NOT_FOUND' })
  })

  it('a short sale is "short — not tracked": counted toward trades, invisible to P&L, flagged on the desk', async () => {
    const db = await setup()
    await sync(db, { fills: [fill('s1', 'sell_short', 400, 10, '15:00', 'o1', 'TSLA'), fill('s2', 'buy', 390, 10, '15:20', 'o2', 'TSLA')] }, at('15:25'))
    const short = db.calendarEvent.rows.find((e) => e.symbol === 'TSLA')
    expect(short).toMatchObject({ origin: 'unplanned_broker', state: 'done', title: 'TSLA short' })
    expect(fillsOf(db, short.id).map((f) => f.matchStatus)).toEqual(['short_untracked', 'short_untracked']) // the cover joins it
    expect(db.riskDayState.rows[0]).toMatchObject({ tradesTaken: 1, realizedPnlCents: 0 })
    const loaded = await loadDay(db, { userId: U, session: S, now: at('15:25'), loadEarnings: async () => ({ items: [] }) })
    expect(loaded.events.find((e) => e.id === short.id).shortUntracked).toBe(true)
  })
})

describe('cadence', () => {
  it('15 s hot / 60 s otherwise in market hours, one pre-open and one post-close sweep, nothing overnight', () => {
    expect(syncDue({ lastSyncedAt: new Date(NOW - 16_000), hot: true, now: NOW })).toMatchObject({ due: true, reason: 'market' })
    expect(syncDue({ lastSyncedAt: new Date(NOW - 16_000), hot: false, now: NOW }).due).toBe(false)
    expect(syncDue({ lastSyncedAt: new Date(NOW - 61_000), hot: false, now: NOW }).due).toBe(true)
    const pre = at('14:25')
    expect(syncDue({ lastSyncedAt: at('01:00'), now: pre })).toMatchObject({ due: true, reason: 'pre_open' })
    expect(syncDue({ lastSyncedAt: at('14:22'), now: pre }).due).toBe(false) // already swept this morning
    const post = at('21:20')
    expect(syncDue({ lastSyncedAt: at('20:59'), now: post })).toMatchObject({ due: true, reason: 'post_close' })
    expect(syncDue({ lastSyncedAt: at('21:16'), now: post }).due).toBe(false)
    expect(syncDue({ lastSyncedAt: null, now: at('12:00') }).due).toBe(false) // 7 AM ET
    expect(syncDue({ lastSyncedAt: null, now: new Date('2026-12-26T15:00:00Z') }).due).toBe(false) // Saturday
  })
  it('a pre-market fill and an after-hours fill land on their session', async () => {
    const db = await setup()
    await sync(db, { fills: [fill('p1', 'buy', 100, 5, '12:30', 'op', 'SPY'), fill('p2', 'sell', 101, 5, '22:30', 'oq', 'SPY')] }, at('23:00'))
    expect(db.tradeFill.rows.map((f) => f.session)).toEqual([S, S])
  })
})

describe('missing-stop guard', () => {
  const pos = { symbol: 'NVDA', qty: 100 }
  const stop = (qty, price, side = 'sell', type = 'stop') => ({ symbol: 'NVDA', side, type, qty, stopPrice: price, status: 'new' })
  it('classifies protected / partial / wider / none, and wants a buy stop for a short', () => {
    expect(protectionOf(pos, [stop(100, 139)], { planStop: 139 }).protection).toBe('protected')
    expect(protectionOf(pos, [stop(60, 139)]).protection).toBe('partial')
    expect(protectionOf(pos, [stop(100, 138)], { planStop: 139 })).toMatchObject({ protection: 'wider', stopPrice: 138 })
    expect(protectionOf(pos, [{ ...stop(100, 139), type: 'limit' }]).protection).toBe('none')
    expect(protectionOf({ symbol: 'NVDA', qty: -50 }, [stop(50, 145)]).protection).toBe('none') // a sell stop doesn't protect a short
    expect(protectionOf({ symbol: 'NVDA', qty: -50 }, [stop(50, 145, 'buy', 'stop_limit')]).protection).toBe('protected')
    expect(protectionOf(pos, [stop(100, 139, 'sell', 'trailing_stop')]).protection).toBe('protected')
  })
  it('waits 90 s, alerts once, reminds once at 5 min; a stop that disappears alerts again; a mental stop silences it', () => {
    const t0 = NOW.getTime()
    let s = guardStep(null, { protection: 'none', now: new Date(t0) })
    expect(s).toMatchObject({ alert: null, bannerDue: false })
    s = guardStep(s.state, { protection: 'none', now: new Date(t0 + GUARD.graceMs - 1) })
    expect(s.alert).toBeNull()
    s = guardStep(s.state, { protection: 'none', now: new Date(t0 + GUARD.graceMs) })
    expect(s).toMatchObject({ alert: 'no_stop', bannerDue: true })
    s = guardStep(s.state, { protection: 'none', now: new Date(t0 + GUARD.graceMs + 60_000) })
    expect(s.alert).toBeNull()
    s = guardStep(s.state, { protection: 'none', now: new Date(t0 + GUARD.graceMs + GUARD.reminderMs) })
    expect(s.alert).toBe('no_stop_reminder')
    s = guardStep(s.state, { protection: 'none', now: new Date(t0 + 20 * 60_000) })
    expect(s.alert).toBeNull()
    s = guardStep(s.state, { protection: 'protected', now: new Date(t0 + 21 * 60_000) })
    expect(s.state).toMatchObject({ hadStop: true, alertedAt: null })
    s = guardStep(s.state, { protection: 'none', now: new Date(t0 + 22 * 60_000) })
    s = guardStep(s.state, { protection: 'none', now: new Date(t0 + 22 * 60_000 + GUARD.graceMs) })
    expect(s.alert).toBe('stop_removed')
    const muted = guardStep({ unprotectedSince: new Date(t0), mentalStopAt: new Date(t0) }, { protection: 'none', now: new Date(t0 + 10 * 60_000) })
    expect(muted).toMatchObject({ alert: null, bannerDue: true })
  })

  it('sync writes the guard alert after the grace period and the dispatcher pushes it; the banner shows on the desk', async () => {
    const db = await setup()
    const e = await block(db)
    const fired = []
    const state = { fills: [fill('f1', 'buy', 140, 100, '15:00')], positions: [{ symbol: 'NVDA', qty: 100, avgEntryPrice: 140 }], orders: [] }
    await sync(db, state, at('15:01'), { onFire: (f) => fired.push(f) })
    expect(fired).toHaveLength(0)
    let day = await loadDay(db, { userId: U, session: S, now: at('15:01'), loadEarnings: async () => ({ items: [] }) })
    expect(day.broker.positions[0]).toMatchObject({ symbol: 'NVDA', protection: 'none', bannerDue: false, banner: null, eventId: e.id })
    await sync(db, state, at('15:03'), { onFire: (f) => fired.push(f) })
    expect(fired.map((f) => f.kind)).toEqual(['no_stop'])
    day = await loadDay(db, { userId: U, session: S, now: at('15:03'), loadEarnings: async () => ({ items: [] }) })
    expect(day.broker).toMatchObject({ connected: true, account: { equity: 25_000, buyingPower: 50_000 } })
    expect(day.events.find((x) => x.id === e.id).brokerPosition.banner).toBe('No stop at your broker for 100 NVDA shares.')
    await sync(db, state, at('15:09'), { onFire: (f) => fired.push(f) })
    expect(fired.map((f) => f.kind)).toEqual(['no_stop', 'no_stop_reminder'])

    await db.pushSubscription.create({ data: { userId: U, active: true, endpoint: 'https://push.example/x', p256dh: 'p', auth: 'a' } })
    const sent = []
    const dispatcher = createAlertDispatcher({ prisma: { ...db, alertDelivery: { create: async ({ data }) => ({ id: 'd1', ...data }), update: async () => ({}) } },
      env: { VAPID_PUBLIC_KEY: 'x', VAPID_PRIVATE_KEY: 'y' }, log: quiet, webPush: { sendNotification: async (_s, body) => { sent.push(JSON.parse(body)); return { statusCode: 201 } } } })
    dispatcher.enqueue(fired[0])
    await dispatcher.drain()
    expect(sent[0].title).toBe('NVDA: no full stop order at your broker')
    expect(sent[0].body).toContain('Your open position of 100 shares of NVDA does not have a stop-loss order at your broker yet.')
    expect(sent[0].body).toContain('The desk only reads your account')

    // The Partner feed reads the same guard state and shows the same sentences, with a ticket and an acknowledge button.
    const feed = await loadFeed(db, { userId: U, session: S, now: at('15:09') })
    const card = feed.items.find((i) => i.templateKey === 'stop_guard')
    expect(card.title).toBe('NVDA has no stop at your broker')
    expect(card.open).toBe(true)
    expect(card.preview).toBe(card.actions[0].text)
    expect(sent[0].body).toContain(card.body)
    expect(card.at).toEqual(at('15:03'))
    const planStop = Number(db.calendarEventVersion.rows.find((v) => v.eventId === e.id).stopPrice).toFixed(2)
    expect(card.actions).toEqual([
      expect.objectContaining({ label: 'Copy stop order', handler: 'copy_stop_order', text: `SELL 100 NVDA @ $${planStop} STOP DAY` }),
      expect.objectContaining({ label: 'I’m watching it myself', handler: 'acknowledge_mental_stop', positionId: db.brokerPosition.rows[0].id }),
    ])
    // The reminder doesn't add a second card; acknowledging shrinks the card to one line.
    await markMentalStop(db, { userId: U, positionId: db.brokerPosition.rows[0].id, now: at('15:10') })
    const after = (await loadFeed(db, { userId: U, session: S, now: at('15:11') })).items.filter((i) => i.templateKey === 'stop_guard')
    expect(after).toHaveLength(1)
    expect(after[0]).toMatchObject({ resolved: true, resolvedText: 'You confirmed that you are watching the NVDA stop yourself.', resolvedAt: at('15:10') })
  })

  it('"I use a mental stop" silences the push and records a process break on the day’s dot', async () => {
    const db = await setup()
    await block(db)
    const fired = []
    const state = { fills: [fill('f1', 'buy', 140, 100, '15:00'), fill('f2', 'sell', 141, 100, '15:30')], positions: [{ symbol: 'NVDA', qty: 100 }], orders: [] }
    await sync(db, { ...state, fills: state.fills.slice(0, 1) }, at('15:01'), { onFire: (f) => fired.push(f) })
    const p = db.brokerPosition.rows[0]
    expect((await markMentalStop(db, { userId: U, positionId: p.id, now: at('15:02') })).recorded).toBe(true)
    await sync(db, { ...state, fills: state.fills.slice(0, 1) }, at('15:10'), { onFire: (f) => fired.push(f) })
    expect(fired).toHaveLength(0)
    expect(guardBanner({ symbol: 'NVDA', qty: 100, protection: 'none', mentalStopAt: at('15:02') })).toMatch(/Mental stop noted/)
    await sync(db, { ...state, positions: [] }, at('15:35'))
    expect(db.brokerPosition.rows).toHaveLength(0) // closed at the broker
    const dots = await processMonth(db, { userId: U, first: '2026-12-01', last: '2026-12-31', today: '2026-12-31', now: at('22:00') })
    expect(dots[S].processState).toBe('rule_break')
    expect(dots[S].processReasons[0]).toMatch(/Mental stop/)
  })
})

describe('Refresh now and the worker loop', () => {
  it('Refresh now syncs at once, then throttles to one sync per 5 s', async () => {
    const db = await setup()
    const sync1 = vi.fn(async (d, id, { now }) => { await d.brokerConnection.update({ where: { id }, data: { lastSyncedAt: now, syncStatus: 'ok' } }); return { ok: true, imported: 3 } })
    const r = await syncConnection(db, U, 'bcn_1', { now: NOW, sync: sync1 })
    expect(r).toMatchObject({ ok: true, imported: 3, connection: { kind: 'sync', sync: { status: 'ok' } } })
    expect((await syncConnection(db, U, 'bcn_1', { now: new Date(NOW.getTime() + 2_000), sync: sync1 })).throttled).toBe(true)
    expect(sync1).toHaveBeenCalledTimes(1)
  })

  it('never syncs a connection made before Slice 1 (marked legacy by the migration) until it is connected again', async () => {
    const db = memoryPrisma()
    await db.brokerConnection.create({ data: { id: 'bcn_old', userId: U, syncStatus: 'legacy', encryptedApiKey: 'x', encryptedApiSecret: 'y' } })
    const sync3 = vi.fn(async () => ({ ok: true }))
    await createBrokerSyncLoop({ prisma: db, log: quiet, now: () => NOW, sync: sync3 })._tick()
    expect(sync3).not.toHaveBeenCalled()
    expect(await syncBrokerConnection(db, 'bcn_old', { now: NOW, log: quiet, makeAdapter: fakeAdapter({}) })).toMatchObject({ ok: false, skipped: 'busy_or_inactive' })
    expect((await loadDay(db, { userId: U, session: S, now: NOW, loadEarnings: async () => ({ items: [] }) })).broker.connected).toBe(false)
  })

  it('syncs only due connections and backs off a connection whose keys stopped working', async () => {
    const db = await setup()
    let t = NOW
    const sync2 = vi.fn(async () => ({ ok: false, error: 'HTTP 401', credential: true }))
    const loop = createBrokerSyncLoop({ prisma: db, log: quiet, now: () => t, sync: sync2 })
    await loop._tick()
    expect(sync2).toHaveBeenCalledTimes(1)
    t = new Date(NOW.getTime() + 5 * 60_000)
    await loop._tick()
    expect(sync2).toHaveBeenCalledTimes(1) // 15-minute credential back-off
    expect(loop.health()).toMatchObject({ connections: 1, errors: 1, lastError: 'HTTP 401' })
  })
})

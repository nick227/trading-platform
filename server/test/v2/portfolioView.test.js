import { describe, expect, it } from 'vitest'
import { memoryPrisma } from './support/memoryPrisma.js'
import { loadPortfolio, loadTradeHistory, loadTradeDetail, PortfolioError, STALE_SYNC_MS } from '../../src/v2/portfolioView.js'

const U1 = 'usr_1'
const U2 = 'usr_2'
const S1 = '2026-12-18'
const S2 = '2026-12-21'
const S3 = '2026-12-22'
const at = (hhmm, session = S3) => new Date(`${session}T${hhmm}:00Z`)

async function seedEvent(db, { userId = U1, session = S3, symbol = 'AAPL', state = 'planned', entry = 200, stop = 195, goal = 210, checkIn = null, checkInNote = null, origin = 'planned', predictionId = null, title = null } = {}) {
  const e = await db.calendarEvent.create({
    data: {
      userId, session, symbol, kind: 'trade', state, origin, checkIn, checkInNote, predictionId, title,
      versions: { create: [{ version: 1, author: 'user', entryPrice: entry, stopPrice: stop, goalPrice: goal, sizedQty: 10, sizingInputs: { riskStop: stop } }] },
    },
    include: { versions: true },
  })
  await db.calendarEvent.update({ where: { id: e.id }, data: { currentVersionId: e.versions[0].id } })
  return e
}

const seedFill = (db, eventId, side, price, qty, hhmm, over = {}) => db.tradeFill.create({
  data: { userId: over.userId ?? U1, eventId, session: over.session ?? S3, side, price, qty, filledAt: at(hhmm, over.session ?? S3), ...over },
})

const seedPrice = (db, symbol, lastPrice) => db.marketFeedState.create({
  data: { symbol, feed: 'iex', lastPrice, lastObservedAt: at('15:00') },
})

describe('loadPortfolio', () => {
  it('omits account equity and cash when disconnected and tracks self-logged open positions only (reminders excluded)', async () => {
    const db = memoryPrisma()
    const reminder = await seedEvent(db, { symbol: 'MSFT', state: 'planned' })
    const openManual = await seedEvent(db, { symbol: 'AMD', state: 'in_trade', entry: 185, stop: 180 })
    const closedManual = await seedEvent(db, { symbol: 'TSLA', state: 'done', entry: 400, stop: 390, session: S2 })
    await seedFill(db, openManual.id, 'buy', 185, 10, '14:40')
    await seedFill(db, closedManual.id, 'buy', 400, 5, '14:40', { session: S2 })
    await seedFill(db, closedManual.id, 'sell', 410, 5, '15:00', { session: S2 })
    await seedPrice(db, 'AMD', 178)

    const p = await loadPortfolio(db, { userId: U1, now: at('15:05') })
    expect(p.brokerConnected).toBe(false)
    expect(p.account).toBeNull()
    expect(p.accounts).toEqual([])
    expect(p.accountsByEnvironment).toEqual({ live: null, paper: null })
    expect(p.positions).toHaveLength(1)
    expect(p.positions[0]).toMatchObject({
      symbol: 'AMD',
      qty: 10,
      avgEntryPrice: 185,
      currentPrice: 178,
      unrealizedPnlCents: -7000,
      verification: 'self_logged',
      environment: 'unspecified',
      eventId: openManual.id,
      hasCalendarEvent: true,
    })
    expect(p.positions.find((x) => x.eventId === reminder.id)).toBeUndefined()
    expect(p.summary).toMatchObject({ openPositions: 1, pricedPositions: 1, openPnlCents: -7000, mixedLiveAndPaper: false })
  })

  it('deduplicates broker positions with matching open desk events and keeps multi-broker identical symbols distinct', async () => {
    const db = memoryPrisma()
    await db.brokerConnection.create({
      data: {
        id: 'c_alpaca_live', userId: U1, provider: 'alpaca', authMode: 'api_key',
        externalAccountId: 'AL1', environment: 'alpaca_live',
        encryptedApiKey: 'k', encryptedApiSecret: 's', syncStatus: 'ok', lastSyncedAt: at('15:05'),
        accountSnapshot: { equity: 20000, cash: 8000, buyingPower: 16000, currency: 'USD', accountLabel: 'Alpaca ••1111' },
      },
    })
    await db.brokerConnection.create({
      data: {
        id: 'c_schwab_live', userId: U1, provider: 'schwab', authMode: 'oauth2',
        externalAccountId: 'SW1', environment: 'schwab_live',
        encryptedApiKey: 'k', encryptedApiSecret: 's', syncStatus: 'ok', lastSyncedAt: at('15:05'),
        refreshExpiresAt: new Date('2026-12-29T15:05:00Z'),
        accountSnapshot: { equity: 30000, cash: 12000, buyingPower: 24000, currency: 'USD', accountLabel: 'Margin ••2222' },
      },
    })
    const alpacaEv = await seedEvent(db, { symbol: 'AAPL', state: 'in_trade', entry: 245, stop: 240 })
    const schwabEv = await seedEvent(db, { symbol: 'AAPL', state: 'in_trade', entry: 250, stop: 245 })
    const manualAapl = await seedEvent(db, { symbol: 'AAPL', state: 'in_trade', entry: 240, stop: 235 })
    const staleConfirmed = await seedEvent(db, { symbol: 'META', state: 'in_trade', entry: 600, stop: 590 })

    await seedFill(db, alpacaEv.id, 'buy', 245, 20, '14:40', { source: 'broker', brokerConnectionId: 'c_alpaca_live' })
    await seedFill(db, schwabEv.id, 'buy', 250, 15, '14:41', { source: 'broker', brokerConnectionId: 'c_schwab_live' })
    await seedFill(db, manualAapl.id, 'buy', 240, 5, '14:42', { source: 'manual' })
    await seedFill(db, staleConfirmed.id, 'buy', 600, 5, '14:30', { source: 'broker', brokerConnectionId: 'c_alpaca_live' })

    await db.brokerPosition.create({
      data: { id: 'bp_al', userId: U1, brokerConnectionId: 'c_alpaca_live', symbol: 'AAPL', qty: 20, avgEntryPrice: 245, eventId: alpacaEv.id, protection: 'protected', stopPrice: 240 },
    })
    await db.brokerPosition.create({
      data: { id: 'bp_sw', userId: U1, brokerConnectionId: 'c_schwab_live', symbol: 'AAPL', qty: 15, avgEntryPrice: 250, eventId: null, protection: 'none' },
    })
    await seedPrice(db, 'AAPL', 254)

    const p = await loadPortfolio(db, { userId: U1, now: at('15:06'), env: { V2_SCHWAB_ENABLED: 'true' } })
    expect(p.brokerConnected).toBe(true)
    expect(p.accounts).toHaveLength(2)
    expect(p.account).toMatchObject({ equity: 50000, cash: 20000, connectionCount: 2, environment: 'live' })
    // Alpaca AAPL (20), Schwab AAPL (15), and separate manual AAPL (5) all stay distinct;
    // linked desk events are NOT double-counted; META flat broker snapshot suppresses stale confirmed block.
    expect(p.positions.map((x) => `${x.symbol}:${x.qty}:${x.provider ?? 'manual'}:${x.verification}`)).toEqual([
      'AAPL:20:alpaca:confirmed',
      'AAPL:15:schwab:confirmed',
      'AAPL:5:manual:self_logged',
    ])
    expect(p.countsByVerification).toEqual({ all: 3, confirmed: 2, partially_confirmed: 0, self_logged: 1 })
  })

  it('reports stale/error syncHealth honestly and does not drop confirmed holdings when sync fails', async () => {
    const db = memoryPrisma()
    await db.brokerConnection.create({
      data: {
        id: 'c_err', userId: U1, externalAccountId: 'PA_ERR', environment: 'alpaca_paper',
        encryptedApiKey: 'k', encryptedApiSecret: 's', syncStatus: 'error', lastError: 'HTTP 401',
        lastSyncedAt: new Date(at('15:00').getTime() - STALE_SYNC_MS - 60_000),
        accountSnapshot: { equity: 25000, cash: 10000, buyingPower: 40000, currency: 'USD' },
      },
    })
    const openConfirmed = await seedEvent(db, { symbol: 'NVDA', state: 'in_trade', entry: 150, stop: 145 })
    await seedFill(db, openConfirmed.id, 'buy', 150, 10, '14:00', { source: 'broker', brokerConnectionId: 'c_err' })

    const p = await loadPortfolio(db, { userId: U1, now: at('15:00') })
    expect(p.account).toMatchObject({ syncHealth: 'error', lastError: 'HTTP 401' })
    // Because syncStatus is 'error', the flat broker snapshot must NOT hide the confirmed holding.
    expect(p.positions).toHaveLength(1)
    expect(p.positions[0]).toMatchObject({ symbol: 'NVDA', qty: 10, verification: 'confirmed', environment: 'paper' })

    // Stale (ok status, older than STALE_SYNC_MS)
    await db.brokerConnection.update({ where: { id: 'c_err' }, data: { syncStatus: 'ok', lastError: null } })
    const pStale = await loadPortfolio(db, { userId: U1, now: at('15:00') })
    expect(pStale.account.syncHealth).toBe('stale')
  })

  it('handles broker-imported positions without CalendarEvents and keeps fractional holdings open accurately', async () => {
    const db = memoryPrisma()
    await db.brokerConnection.create({
      data: {
        id: 'c_paper', userId: U1, externalAccountId: 'PA1', environment: 'alpaca_paper',
        // lastSyncedAt precedes the 14:40 orphan fill so the broker flat guard does not suppress SPY yet
        encryptedApiKey: 'k', encryptedApiSecret: 's', syncStatus: 'ok', lastSyncedAt: at('14:35'),
        accountSnapshot: { equity: 15000, cash: 5000, currency: 'USD' },
      },
    })
    // Eventless broker position (eventId: null)
    await db.brokerPosition.create({
      data: { id: 'bp_orphan', userId: U1, brokerConnectionId: 'c_paper', symbol: 'SOFI', qty: 0.0001, avgEntryPrice: 15, eventId: null, protection: 'none' },
    })
    // Orphan broker fill with NO CalendarEvent row at all (fractional partial exit: 1.4 bought, 0.7 sold -> 0.7 open)
    await seedFill(db, 'orphan_evt_1', 'buy', 100, 1.4, '14:30', { source: 'broker', brokerConnectionId: 'c_paper', symbol: 'SPY' })
    await seedFill(db, 'orphan_evt_1', 'sell', 105, 0.7, '14:40', { source: 'broker', brokerConnectionId: 'c_paper', symbol: 'SPY' })
    await seedPrice(db, 'SOFI', 16)
    await seedPrice(db, 'SPY', 106)

    const p = await loadPortfolio(db, { userId: U1, now: at('15:04') })
    expect(p.positions).toHaveLength(2)
    const sofi = p.positions.find((x) => x.symbol === 'SOFI')
    const spy = p.positions.find((x) => x.symbol === 'SPY')
    expect(sofi).toMatchObject({ qty: 0.0001, eventId: null, hasCalendarEvent: false, verification: 'confirmed' })
    expect(spy).toMatchObject({ qty: 0.7, eventId: null, hasCalendarEvent: false, sourceKind: 'orphan_fill', verification: 'confirmed' })
  })

  it('never silently aggregates live and paper holdings or account balances', async () => {
    const db = memoryPrisma()
    await db.brokerConnection.create({
      data: {
        id: 'c_live', userId: U1, externalAccountId: 'LIVE1', environment: 'alpaca_live',
        encryptedApiKey: 'k', encryptedApiSecret: 's', syncStatus: 'ok', lastSyncedAt: at('15:05'),
        accountSnapshot: { equity: 50000, cash: 20000, buyingPower: 40000, currency: 'USD' },
      },
    })
    await db.brokerConnection.create({
      data: {
        id: 'c_paper', userId: U1, externalAccountId: 'PAPER1', environment: 'alpaca_paper',
        encryptedApiKey: 'k', encryptedApiSecret: 's', syncStatus: 'ok', lastSyncedAt: at('15:05'),
        accountSnapshot: { equity: 100000, cash: 80000, buyingPower: 200000, currency: 'USD' },
      },
    })
    await db.brokerPosition.create({ data: { userId: U1, brokerConnectionId: 'c_live', symbol: 'AAPL', qty: 10, avgEntryPrice: 200, protection: 'protected' } })
    await db.brokerPosition.create({ data: { userId: U1, brokerConnectionId: 'c_paper', symbol: 'SPY', qty: 10, avgEntryPrice: 500, protection: 'protected' } })
    await seedPrice(db, 'AAPL', 210)
    await seedPrice(db, 'SPY', 520)

    const all = await loadPortfolio(db, { userId: U1, now: at('15:06') })
    expect(all.account).toBeNull()
    expect(all.summary.mixedLiveAndPaper).toBe(true)
    expect(all.summary.openPnlCents).toBeNull()
    expect(all.summaryByEnvironment.live.openPnlCents).toBe(10000)
    expect(all.summaryByEnvironment.paper.openPnlCents).toBe(20000)

    const live = await loadPortfolio(db, { userId: U1, environment: 'live', now: at('15:06') })
    expect(live.account.equity).toBe(50000)
    expect(live.summary).toMatchObject({ openPositions: 1, openPnlCents: 10000, mixedLiveAndPaper: false })

    const paper = await loadPortfolio(db, { userId: U1, environment: 'paper', now: at('15:06') })
    expect(paper.account.equity).toBe(100000)
    expect(paper.summary).toMatchObject({ openPositions: 1, openPnlCents: 20000, mixedLiveAndPaper: false })
  })
})

describe('loadTradeHistory & loadTradeDetail', () => {
  it('reports plan adherence (followed vs not) with the profit or loss of each group; unrated trades count in neither', async () => {
    const db = memoryPrisma()
    const a = await seedEvent(db, { symbol: 'AAPL', state: 'done', checkIn: 'followed' })
    await seedFill(db, a.id, 'buy', 100, 10, '14:40'); await seedFill(db, a.id, 'sell', 102, 10, '15:00')
    const b = await seedEvent(db, { symbol: 'MSFT', state: 'done', checkIn: 'moved_stop' })
    await seedFill(db, b.id, 'buy', 100, 10, '14:40'); await seedFill(db, b.id, 'sell', 97, 10, '15:00')
    const c = await seedEvent(db, { symbol: 'AMD', state: 'done' })
    await seedFill(db, c.id, 'buy', 100, 10, '14:40'); await seedFill(db, c.id, 'sell', 101, 10, '15:00')
    const h = await loadTradeHistory(db, { userId: U1 })
    expect(h.summary.adherence).toEqual({ rated: 2, followed: 1, followedPnlCents: 2000, brokePnlCents: -3000 })
  })

  it('computes summary metrics over the complete filtered dataset independently of pagination and includes orphan closed trades', async () => {
    const db = memoryPrisma()
    await db.brokerConnection.create({
      data: { id: 'c_paper', userId: U1, externalAccountId: 'PA1', environment: 'alpaca_paper', encryptedApiKey: 'k', encryptedApiSecret: 's' },
    })
    await db.brokerConnection.create({
      data: { id: 'c_live', userId: U1, externalAccountId: 'L1', environment: 'alpaca_live', encryptedApiKey: 'k', encryptedApiSecret: 's' },
    })

    // Reminder (excluded)
    await seedEvent(db, { symbol: 'INTC', state: 'planned', session: S1 })
    // Open partial fill (excluded from history)
    const partial = await seedEvent(db, { symbol: 'GOOG', state: 'in_trade', session: S2 })
    await seedFill(db, partial.id, 'buy', 180, 10, '14:40', { session: S2 })
    await seedFill(db, partial.id, 'sell', 182, 5, '15:00', { session: S2 })
    // Other user's closed trade (isolated)
    const otherUser = await seedEvent(db, { userId: U2, symbol: 'META', state: 'done', session: S3 })
    await seedFill(db, otherUser.id, 'buy', 500, 10, '14:40', { userId: U2, session: S3 })
    await seedFill(db, otherUser.id, 'sell', 520, 10, '15:00', { userId: U2, session: S3 })

    // Closed confirmed (paper) with superseded duplicate manual fill
    const t1 = await seedEvent(db, { symbol: 'AAPL', state: 'done', session: S3, checkIn: 'followed', checkInNote: 'Clean entry' })
    await seedFill(db, t1.id, 'buy', 245, 20, '14:40', { session: S3, source: 'broker', brokerConnectionId: 'c_paper' })
    await seedFill(db, t1.id, 'sell', 257, 20, '15:20', { session: S3, source: 'broker', brokerConnectionId: 'c_paper' })
    await seedFill(db, t1.id, 'buy', 244, 20, '14:39', { session: S3, source: 'manual', supersededById: 'replaced' })

    // Closed self-logged
    const t2 = await seedEvent(db, { symbol: 'TSLA', state: 'done', session: S2 })
    await seedFill(db, t2.id, 'buy', 400, 10, '14:40', { session: S2, source: 'manual' })
    await seedFill(db, t2.id, 'sell', 391.5, 10, '15:10', { session: S2, source: 'manual' })

    // Closed fractional (0.1 + 0.2 - 0.3 = 0) orphan broker trade without CalendarEvent
    await seedFill(db, 'orphan_closed_1', 'buy', 100, 0.1, '14:40', { session: S1, source: 'broker', brokerConnectionId: 'c_paper', symbol: 'AMD' })
    await seedFill(db, 'orphan_closed_1', 'buy', 100, 0.2, '14:41', { session: S1, source: 'broker', brokerConnectionId: 'c_paper', symbol: 'AMD' })
    await seedFill(db, 'orphan_closed_1', 'sell', 110, 0.3, '14:50', { session: S1, source: 'broker', brokerConnectionId: 'c_paper', symbol: 'AMD' })

    // Closed partially confirmed (live + manual)
    const t3 = await seedEvent(db, { symbol: 'NVDA', state: 'done', session: S1 })
    await seedFill(db, t3.id, 'buy', 140, 10, '14:40', { session: S1, source: 'broker', brokerConnectionId: 'c_live' })
    await seedFill(db, t3.id, 'sell', 150, 10, '15:10', { session: S1, source: 'manual' })

    // Paper filter + pagination: summary MUST match across page 1 and page 2!
    const paperP1 = await loadTradeHistory(db, { userId: U1, environment: 'paper', pageSize: 1, page: 1 })
    const paperP2 = await loadTradeHistory(db, { userId: U1, environment: 'paper', pageSize: 1, page: 2 })
    expect(paperP1.pagination).toEqual({ page: 1, pageSize: 1, total: 2, totalPages: 2 })
    expect(paperP1.items.map((x) => x.symbol)).toEqual(['AAPL'])
    expect(paperP2.items.map((x) => x.symbol)).toEqual(['AMD'])
    expect(paperP2.items[0].hasCalendarEvent).toBe(false)
    expect(paperP1.summary).toEqual(paperP2.summary)
    expect(paperP1.summary).toMatchObject({ closedTrades: 2, wins: 2, losses: 0, realizedPnlCents: 24300, winRatePct: 100 })

    // Unfiltered includes both paper & live -> mixedLiveAndPaper guards totals.
    const all = await loadTradeHistory(db, { userId: U1, pageSize: 2, page: 1 })
    expect(all.summary.mixedLiveAndPaper).toBe(true)
    expect(all.summary.realizedPnlCents).toBeNull()
    expect(all.summary.winRatePct).toBeNull()
    expect(all.countsByVerification).toEqual({ all: 4, confirmed: 2, partially_confirmed: 1, self_logged: 1 })

    const selfOnly = await loadTradeHistory(db, { userId: U1, verification: 'self_logged' })
    expect(selfOnly.items.map((x) => x.symbol)).toEqual(['TSLA'])

    await expect(loadTradeHistory(db, { userId: U1, verification: 'bogus' })).rejects.toThrow(PortfolioError)

    // Trade detail works for normal events, orphan trades, and rejects other users.
    const detail = await loadTradeDetail(db, { userId: U1, eventId: t1.id })
    expect(detail.event.symbol).toBe('AAPL')
    expect(detail.event.fills).toHaveLength(2)
    expect(detail.classification).toMatchObject({ lifecycle: 'closed', verification: 'confirmed', environment: 'paper' })

    const orphanDetail = await loadTradeDetail(db, { userId: U1, eventId: 'orphan_closed_1' })
    expect(orphanDetail.hasCalendarEvent).toBe(false)
    expect(orphanDetail.event.fills).toHaveLength(3)
    expect(orphanDetail.classification).toMatchObject({ lifecycle: 'closed', verification: 'confirmed', environment: 'paper' })

    await expect(loadTradeDetail(db, { userId: U1, eventId: otherUser.id })).rejects.toThrow(PortfolioError)
  })
})

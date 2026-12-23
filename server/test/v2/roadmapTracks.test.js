import { describe, it, expect, vi } from 'vitest'
import { listAlerts } from '../../src/v2/alertFeed.js'
import { createAlpacaPaperAdapter, ALPACA_PAPER_BASE } from '../../src/v2/execution/alpacaPaperAdapter.js'
import {
  assertExecutionAdapter,
  BrokerNetworkError,
  BrokerRejectionError,
  LiveExecutionDisabledError,
} from '../../src/v2/execution/ExecutionAdapter.js'
import { createSchwabReadAdapter } from '../../src/v2/brokers/schwabRead.js'
import { assertAdapter, BrokerReadError } from '../../src/v2/brokers/adapter.js'
import { summarizeWeeklyReview } from '../../src/v2/weeklyReview.js'

const okJson = (data, status = 200) => ({ ok: status < 400, status, json: async () => data })

describe('Track 2: listAlerts includes symbol', () => {
  it('returns symbol on every alert object', async () => {
    const prisma = {
      calendarEvent: {
        findMany: vi.fn(async () => [{ id: 'ev1', symbol: 'NVDA' }]),
      },
      alertFire: {
        findMany: vi.fn(async () => [{
          id: 'af1',
          eventId: 'ev1',
          versionId: 'v1',
          kind: 'trigger',
          price: '141.75',
          firedAt: new Date('2026-12-22T15:00:00Z'),
          feed: 'iex',
        }]),
      },
      calendarEventVersion: {
        findMany: vi.fn(async () => [{
          id: 'v1',
          entryPrice: '141.72',
          stopPrice: '139.00',
          goalPrice: '144.45',
          sizingInputs: { riskCents: 10_000 },
          windowStartAt: new Date('2026-12-22T14:35:00Z'),
          windowEndAt: new Date('2026-12-22T16:00:00Z'),
        }]),
      },
    }
    const res = await listAlerts(prisma, { userId: 'u1', since: '2026-12-22T14:00:00Z' })
    expect(res.alerts).toHaveLength(1)
    expect(res.alerts[0].symbol).toBe('NVDA')
    expect(res.alerts[0].sentence).toContain('NVDA')
    expect(res.alerts[0].ticket).toContain('NVDA')
  })
})

describe('Track 3: Alpaca Paper bracket ExecutionAdapter', () => {
  it('passes assertExecutionAdapter and fails closed for live env or non-paper base URL', () => {
    const adapter = createAlpacaPaperAdapter({ apiKey: 'k', apiSecret: 's', fetchImpl: vi.fn() })
    expect(assertExecutionAdapter(adapter)).toBe(adapter)
    expect(() => createAlpacaPaperAdapter({ apiKey: 'k', apiSecret: 's', environment: 'alpaca_live' }))
      .toThrow(LiveExecutionDisabledError)
    expect(() => createAlpacaPaperAdapter({ apiKey: 'k', apiSecret: 's', baseUrl: 'https://api.alpaca.markets' }))
      .toThrow(LiveExecutionDisabledError)
  })

  it('submits native bracket order, replaces stop, cancels, flattens, and reconciles by client_order_id', async () => {
    const calls = []
    const fetchImpl = vi.fn(async (url, init) => {
      calls.push({ url, method: init.method, body: init.body ? JSON.parse(init.body) : null })
      if (init.method === 'POST') {
        return okJson({
          id: 'ord_1',
          client_order_id: 'v2abc',
          symbol: 'NVDA',
          side: 'buy',
          type: 'limit',
          qty: '36',
          status: 'accepted',
          limit_price: '141.72',
          legs: [{ id: 'leg_stop', type: 'stop', side: 'sell', stop_price: '139.00', status: 'held' }],
        })
      }
      if (init.method === 'PATCH') {
        return okJson({ id: 'leg_stop', status: 'pending_replace', stop_price: '140.00' })
      }
      if (init.method === 'DELETE' && url.includes('/v2/orders/')) {
        return { ok: true, status: 204, json: async () => null }
      }
      if (init.method === 'DELETE' && url.includes('/v2/positions')) {
        return okJson([{ symbol: 'NVDA' }])
      }
      if (url.includes('missing')) return okJson({}, 404)
      return okJson({ id: 'ord_1', client_order_id: 'v2abc', status: 'filled', qty: '36', filled_qty: '36', filled_avg_price: '141.70' })
    })

    const adapter = createAlpacaPaperAdapter({ apiKey: 'PK_TEST', apiSecret: 'SK_TEST', fetchImpl })
    const submitted = await adapter.submitBracket({
      symbol: 'nvda',
      qty: 36,
      limitPrice: 141.72,
      stopPrice: 139,
      targetPrice: 144.45,
      clientOrderId: 'v2abc',
    })
    expect(submitted).toMatchObject({ brokerOrderId: 'ord_1', clientOrderId: 'v2abc', symbol: 'NVDA', status: 'accepted' })
    expect(calls[0].url).toBe(`${ALPACA_PAPER_BASE}/v2/orders`)
    expect(calls[0].body).toMatchObject({
      symbol: 'NVDA',
      qty: '36',
      order_class: 'bracket',
      client_order_id: 'v2abc',
      take_profit: { limit_price: '144.45' },
      stop_loss: { stop_price: '139.00' },
    })

    const replaced = await adapter.replaceStop({ brokerOrderId: 'leg_stop', stopPrice: 140 })
    expect(replaced.stopPrice).toBe(140)
    expect(await adapter.cancelOrder({ brokerOrderId: 'ord_1' })).toEqual({ cancelled: true, brokerOrderId: 'ord_1' })
    expect(await adapter.flattenAll()).toEqual({ flattened: true, count: 1 })
    expect(await adapter.reconcileByClientOrderId({ clientOrderId: 'v2abc' })).toMatchObject({ brokerOrderId: 'ord_1', filledQty: 36 })
    expect(await adapter.reconcileByClientOrderId({ clientOrderId: 'missing' })).toBeNull()
  })

  it('maps 500/timeout to BrokerNetworkError and 422 to BrokerRejectionError', async () => {
    const adapter500 = createAlpacaPaperAdapter({
      apiKey: 'k',
      apiSecret: 's',
      fetchImpl: vi.fn(async () => okJson({ message: 'boom' }, 500)),
    })
    await expect(adapter500.cancelOrder({ brokerOrderId: 'o1' })).rejects.toBeInstanceOf(BrokerNetworkError)

    const adapter422 = createAlpacaPaperAdapter({
      apiKey: 'k',
      apiSecret: 's',
      fetchImpl: vi.fn(async () => okJson({ message: 'insufficient buying power' }, 422)),
    })
    await expect(adapter422.cancelOrder({ brokerOrderId: 'o1' })).rejects.toBeInstanceOf(BrokerRejectionError)

    const adapterTimeout = createAlpacaPaperAdapter({
      apiKey: 'k',
      apiSecret: 's',
      fetchImpl: vi.fn(async () => { const e = new Error('aborted'); e.name = 'TimeoutError'; throw e }),
    })
    await expect(adapterTimeout.cancelOrder({ brokerOrderId: 'o1' })).rejects.toBeInstanceOf(BrokerNetworkError)
  })
})

describe('Track 4: Charles Schwab read adapter', () => {
  it('passes assertAdapter and normalizes account, positions, open orders, and fills', async () => {
    const fetchImpl = vi.fn(async (url) => {
      if (url.includes('fields=positions')) {
        return okJson({
          securitiesAccount: {
            positions: [
              { instrument: { symbol: 'AAPL', assetType: 'EQUITY' }, longQuantity: 25, shortQuantity: 0, averagePrice: 228.5 },
              { instrument: { symbol: 'SPY', assetType: 'EQUITY' }, longQuantity: 0, shortQuantity: 10, averagePrice: 600 },
            ],
          },
        })
      }
      if (url.includes('status=WORKING')) {
        return okJson([{
          orderId: 101,
          status: 'WORKING',
          orderType: 'LIMIT',
          quantity: 25,
          orderLegCollection: [{ instruction: 'BUY', quantity: 25, instrument: { symbol: 'AAPL' } }],
          childOrderStrategies: [{
            orderId: 102,
            status: 'AWAITING_PARENT_ORDER',
            orderType: 'STOP',
            quantity: 25,
            stopPrice: 226.5,
            orderLegCollection: [{ instruction: 'SELL', quantity: 25, instrument: { symbol: 'AAPL' } }],
          }],
        }])
      }
      if (url.includes('status=FILLED')) {
        return okJson([{
          orderId: 201,
          orderLegCollection: [{ legId: 1, instruction: 'BUY', instrument: { symbol: 'NVDA' } }],
          orderActivityCollection: [{
            activityType: 'EXECUTION',
            executionLegs: [{ legId: 1, quantity: 10, price: 140.25, time: '2026-12-22T15:00:00Z' }],
          }],
        }])
      }
      return okJson({
        securitiesAccount: {
          accountNumber: '123456',
          currentBalances: { liquidationValue: 50000, buyingPower: 100000, cashBalance: 25000 },
        },
      })
    })

    const adapter = createSchwabReadAdapter({ accessToken: 'tok', accountHash: 'HASH1', fetchImpl })
    expect(assertAdapter(adapter)).toBe(adapter)
    expect(await adapter.getAccount()).toMatchObject({ equity: 50000, buyingPower: 100000, cash: 25000, currency: 'USD' })
    expect(await adapter.listPositions()).toEqual([
      { symbol: 'AAPL', qty: 25, avgEntryPrice: 228.5 },
      { symbol: 'SPY', qty: -10, avgEntryPrice: 600 },
    ])
    const orders = await adapter.listOpenOrders()
    expect(orders).toHaveLength(2)
    expect(orders[1]).toMatchObject({ id: '102', type: 'stop', stopPrice: 226.5, parentId: '101' })
    const fills = await adapter.listFills({ now: new Date('2026-12-22T16:00:00Z') })
    expect(fills).toHaveLength(1)
    expect(fills[0]).toMatchObject({ symbol: 'NVDA', side: 'buy', qty: 10, price: 140.25 })
  })

  it('marks 401 as credential BrokerReadError', async () => {
    const adapter = createSchwabReadAdapter({
      accessToken: 'expired',
      accountHash: 'HASH1',
      fetchImpl: vi.fn(async () => okJson({ error: 'unauthorized' }, 401)),
    })
    await expect(adapter.getAccount()).rejects.toMatchObject({ name: 'BrokerReadError', credential: true, httpStatus: 401 })
  })
})

describe('Weekly Review rollup', () => {
  it('computes adherence %, P&L, average entry slippage, bySymbol, and byWindow', () => {
    const events = [
      {
        id: 'e1',
        kind: 'trade',
        session: '2026-12-21',
        symbol: 'NVDA',
        checkIn: 'followed',
        current: { entryPrice: '140.00', stopPrice: '139.00', windowStartAt: '2026-12-21T14:40:00Z' },
        fills: [
          { side: 'buy', price: 140.05, qty: 100, filledAt: '2026-12-21T14:45:00Z' }, // +5¢/sh slip
          { side: 'sell', price: 142.05, qty: 100, filledAt: '2026-12-21T15:10:00Z' }, // +$200
        ],
      },
      {
        id: 'e2',
        kind: 'trade',
        session: '2026-12-22',
        symbol: 'SPY',
        checkIn: 'entered_late',
        current: { entryPrice: '600.00', stopPrice: '599.00', windowStartAt: '2026-12-22T16:00:00Z' },
        fills: [
          { side: 'buy', price: 600.15, qty: 100, filledAt: '2026-12-22T16:05:00Z' }, // +15¢/sh slip
          { side: 'sell', price: 599.15, qty: 100, filledAt: '2026-12-22T16:30:00Z' }, // −$100
        ],
      },
    ]
    const res = summarizeWeeklyReview(events, { days: 7, now: new Date('2026-12-22T22:00:00Z') })
    expect(res.totalTrades).toBe(2)
    expect(res.closedTrades).toBe(2)
    expect(res.wins).toBe(1)
    expect(res.losses).toBe(1)
    expect(res.realizedPnlCents).toBe(10_000)
    expect(res.adherence).toMatchObject({ followed: 1, broke: 1, pct: 50 })
    expect(res.avgEntrySlippageCents).toBe(10)
    expect(res.bySymbol[0]).toMatchObject({ symbol: 'NVDA', pnlCents: 20_000 })
    expect(res.byWindow.length).toBe(2)
  })

  it('handles empty event list cleanly', () => {
    const res = summarizeWeeklyReview([], { days: 7, now: new Date('2026-12-22T22:00:00Z') })
    expect(res).toMatchObject({ totalTrades: 0, realizedPnlCents: 0, avgEntrySlippageCents: null, bySymbol: [], byWindow: [] })
    expect(res.adherence.pct).toBeNull()
  })
})

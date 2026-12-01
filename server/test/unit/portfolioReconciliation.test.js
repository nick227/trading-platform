import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createMemoryPrisma } from '../support/memoryPrisma.js'
import { encrypt } from '../../src/utils/encryption.js'

const h = vi.hoisted(() => ({ db: null }))
vi.mock('../../src/loaders/prisma.js', () => ({ default: new Proxy({}, { get: (_, key) => h.db[key] }) }))

const { reconcileBrokerActivity } = await import('../../src/services/brokerReconciliationService.js')

function connection(id, userId, status = 'active') {
  return {
    id,
    userId,
    environment: 'alpaca_paper',
    externalAccountId: id,
    encryptedApiKey: encrypt(`key-${id}`),
    encryptedApiSecret: encrypt(`secret-${id}`),
    status
  }
}

describe('portfolio reconciliation isolation', () => {
  beforeEach(() => {
    h.db = createMemoryPrisma()
  })

  it('reconciles each paper connection separately and ignores the internal book', async () => {
    await h.db.user.create({ data: { id: 'user-1', email: 'owner@example.test' } })
    await h.db.brokerConnection.create({ data: connection('conn-a', 'user-1') })
    await h.db.brokerConnection.create({ data: connection('conn-b', 'user-1') })
    await h.db.portfolio.create({ data: { id: 'loom', userId: 'user-1', environment: 'internal_sim', cashBalance: 10000 } })
    await h.db.portfolio.create({ data: { id: 'alpha', userId: 'user-1', environment: 'alpaca_paper', brokerConnectionId: 'conn-a', status: 'active' } })
    await h.db.portfolio.create({ data: { id: 'beta', userId: 'user-1', environment: 'alpaca_paper', brokerConnectionId: 'conn-b', status: 'active' } })
    await h.db.execution.create({
      data: {
        id: 'sim-loom', userId: 'user-1', portfolioId: 'loom', ticker: 'AAPL', direction: 'buy',
        quantity: 8, price: 100, filledQuantity: 8, filledPrice: 100, status: 'filled',
        brokerOrderId: 'simreplay_2026-11-19_tp_loom'
      }
    })
    await h.db.execution.create({
      data: {
        id: 'sim-alpha', userId: 'user-1', portfolioId: 'alpha', ticker: 'AAPL', direction: 'buy',
        quantity: 5, price: 100, filledQuantity: 5, filledPrice: 100, status: 'filled',
        brokerOrderId: 'simdaily_2026-11-19_tp_alpha'
      }
    })
    await h.db.execution.create({
      data: {
        id: 'ext-a', userId: 'user-1', portfolioId: 'alpha', ticker: 'MSFT', direction: 'buy',
        quantity: 2, price: 50, filledQuantity: 2, filledPrice: 50, status: 'filled',
        brokerOrderId: 'order-a', brokerConnectionId: 'conn-a'
      }
    })

    const seen = []
    const result = await reconcileBrokerActivity('user-1', {
      fetchOrders: async (creds) => {
        seen.push(creds.brokerConnectionId)
        if (creds.brokerConnectionId === 'conn-b') {
          return [{ id: 'order-b', symbol: 'IBM', side: 'buy', qty: '1', filled_qty: '1', filled_avg_price: '20', status: 'filled', submitted_at: '2026-11-20T15:00:00Z' }]
        }
        return []
      },
      fetchPositions: async (creds) => {
        if (creds.brokerConnectionId === 'conn-a') return [{ symbol: 'MSFT', qty: '2', avg_entry_price: '50' }]
        if (creds.brokerConnectionId === 'conn-b') return [{ symbol: 'IBM', qty: '1', avg_entry_price: '20' }]
        return [{ symbol: 'AAPL', qty: '100', avg_entry_price: '1' }]
      }
    })

    expect(seen.sort()).toEqual(['conn-a', 'conn-b'])
    expect(result.inSync).toBe(true)
    expect(result.mismatchCount).toBe(0)
    const sim = await h.db.execution.findUnique({ where: { id: 'sim-loom' } })
    expect(sim).toMatchObject({ portfolioId: 'loom', filledQuantity: 8 })
    const imported = await h.db.execution.findFirst({ where: { brokerOrderId: 'order-b' } })
    expect(imported).toMatchObject({ portfolioId: 'beta', brokerConnectionId: 'conn-b', ticker: 'IBM' })
    const checkpoints = await h.db.brokerSyncCheckpoint.findMany()
    expect(checkpoints.map((row) => row.brokerConnectionId).sort()).toEqual(['conn-a', 'conn-b'])
    expect(checkpoints.every((row) => row.portfolioId === 'alpha' || row.portfolioId === 'beta')).toBe(true)
  })

  it('leaves historical records unchanged when a paper connection is disconnected or replaced', async () => {
    await h.db.user.create({ data: { id: 'user-1', email: 'owner@example.test' } })
    await h.db.brokerConnection.create({ data: connection('conn-a', 'user-1', 'disconnected') })
    await h.db.brokerConnection.create({ data: connection('conn-c', 'user-1') })
    await h.db.portfolio.create({ data: { id: 'alpha', userId: 'user-1', environment: 'alpaca_paper', brokerConnectionId: 'conn-a', status: 'active' } })
    await h.db.execution.create({
      data: {
        id: 'hist-a', userId: 'user-1', portfolioId: 'alpha', ticker: 'MSFT', direction: 'buy',
        quantity: 4, price: 30, filledQuantity: 4, filledPrice: 30, status: 'filled',
        brokerOrderId: 'order-old', brokerConnectionId: 'conn-a'
      }
    })
    await h.db.brokerSyncCheckpoint.create({
      data: {
        userId: 'user-1', portfolioId: 'alpha', brokerConnectionId: 'conn-a',
        lastSyncStatus: 'ok', inSync: true, mismatchCount: 0, positionSource: 'db'
      }
    })

    const disconnected = await reconcileBrokerActivity('user-1', {
      portfolioId: 'alpha',
      fetchOrders: async () => { throw new Error('disconnected connection was called') },
      fetchPositions: async () => { throw new Error('disconnected connection was called') }
    })
    expect(disconnected).toMatchObject({ applicable: false, reason: 'broker_disconnected', inSync: null })
    expect(await h.db.execution.findUnique({ where: { id: 'hist-a' } })).toMatchObject({ filledQuantity: 4, portfolioId: 'alpha', brokerConnectionId: 'conn-a' })
    expect(await h.db.brokerSyncCheckpoint.findFirst({ where: { brokerConnectionId: 'conn-a' } })).toMatchObject({ inSync: true, lastSyncStatus: 'ok' })

    await h.db.portfolio.update({ where: { id: 'alpha' }, data: { brokerConnectionId: 'conn-c' } })
    const replaced = await reconcileBrokerActivity('user-1', {
      portfolioId: 'alpha',
      fetchOrders: async () => [{ id: 'order-new', symbol: 'IBM', side: 'buy', qty: '1', filled_qty: '1', filled_avg_price: '20', status: 'filled', submitted_at: '2026-11-21T15:00:00Z' }],
      fetchPositions: async () => [{ symbol: 'IBM', qty: '1', avg_entry_price: '20' }]
    })
    expect(replaced).toMatchObject({ applicable: true, inSync: true, brokerConnectionId: 'conn-c', portfolioId: 'alpha' })
    expect(await h.db.execution.findUnique({ where: { id: 'hist-a' } })).toMatchObject({ filledQuantity: 4, filledPrice: 30, brokerConnectionId: 'conn-a' })
    expect(await h.db.execution.findFirst({ where: { brokerOrderId: 'order-new' } })).toMatchObject({ portfolioId: 'alpha', brokerConnectionId: 'conn-c' })
    expect(await h.db.brokerSyncCheckpoint.findFirst({ where: { brokerConnectionId: 'conn-a' } })).toMatchObject({ inSync: true, lastSyncStatus: 'ok' })
  })

  it('does not fabricate a balance or a clean reconcile when the paper account cannot be observed', async () => {
    await h.db.user.create({ data: { id: 'user-1', email: 'owner@example.test' } })
    await h.db.brokerAccount.create({
      data: { id: 'legacy', userId: 'user-1', apiKey: encrypt('legacy-key'), apiSecret: encrypt('legacy-secret'), paper: true, status: 'active' }
    })
    await h.db.portfolio.create({ data: { id: 'open', userId: 'user-1', environment: 'alpaca_paper', brokerConnectionId: null, status: 'active', cashBalance: 0 } })
    const calls = []
    const missing = await reconcileBrokerActivity('user-1', {
      portfolioId: 'open',
      fetchOrders: async () => { calls.push('orders'); return [] },
      fetchPositions: async () => { calls.push('positions'); return [] }
    })
    expect(missing).toMatchObject({ applicable: false, reason: 'broker_connection_required', inSync: null })
    expect(calls).toEqual([])
    expect(await h.db.brokerSyncCheckpoint.findMany()).toEqual([])

    await h.db.brokerConnection.create({ data: connection('conn-a', 'user-1') })
    await h.db.portfolio.update({ where: { id: 'open' }, data: { brokerConnectionId: 'conn-a' } })
    await expect(reconcileBrokerActivity('user-1', {
      portfolioId: 'open',
      fetchOrders: async () => { throw new Error('paper account unreachable') },
      fetchPositions: async () => []
    })).rejects.toThrow('paper account unreachable')
    const checkpoint = await h.db.brokerSyncCheckpoint.findFirst({ where: { brokerConnectionId: 'conn-a' } })
    expect(checkpoint).toMatchObject({ lastSyncStatus: 'error', positionSource: 'unavailable', portfolioId: 'open' })
    expect(await h.db.portfolio.findUnique({ where: { id: 'open' } })).toMatchObject({ status: 'active', cashBalance: 0 })
    expect(await h.db.execution.findMany()).toEqual([])
  })
})

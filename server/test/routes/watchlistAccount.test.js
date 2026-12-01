import { it, expect, vi } from 'vitest'
import Fastify from 'fastify'
vi.mock('../../src/middleware/authenticate.js', () => ({ authenticate: async request => { request.user = { id: 'alice' } } }))
vi.mock('../../src/loaders/prisma.js', () => ({ default: { securityWatchlist: { findMany: vi.fn(async () => [{ ticker: 'AAPL' }]), deleteMany: vi.fn(), createMany: vi.fn() }, $transaction: vi.fn(async fn => fn(prisma)) } }))
vi.mock('../../src/services/alphaEngineService.js', () => ({ default: {} }))
vi.mock('../../src/services/assetMetadataService.js', () => ({ getAssetMetadata: vi.fn() }))
import prisma from '../../src/loaders/prisma.js'
import routes from '../../src/routes/market.js'
it('scopes persistence to the authenticated account and rejects account-switch races', async () => {
  const app = Fastify(); await app.register(routes)
  try {
    const read = await app.inject('/watchlist')
    expect(read.json().symbols).toEqual(['AAPL'])
    expect(prisma.securityWatchlist.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { userId: 'alice' } }))
    const wrong = await app.inject({ method: 'PUT', url: '/watchlist', payload: { accountId: 'bob', symbols: ['MSFT'] } })
    expect(wrong.statusCode).toBe(409)
    expect(prisma.$transaction).not.toHaveBeenCalled()
    const right = await app.inject({ method: 'PUT', url: '/watchlist', payload: { accountId: 'alice', symbols: ['brk.b', 'BRK-B'] } })
    expect(right.json().symbols).toEqual(['BRK-B'])
    expect(prisma.securityWatchlist.createMany).toHaveBeenCalledWith({ data: [{ ticker: 'BRK-B', userId: 'alice' }] })
  } finally { await app.close() }
})

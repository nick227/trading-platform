import { describe, expect, it, vi } from 'vitest'
import fastify from 'fastify'
import { CommunityForbiddenError, CommunityValidationError } from '../../src/services/community/errors.js'
import { validateBuyList } from '../../src/services/community/buyList.js'
import { reconcileUnbackedPaperBalance } from '../../src/services/community/personalityBuyListInit.js'
import { assertBuyListVersionUntouched, createBuyListService } from '../../src/services/community/buyListService.js'
import prisma from '../../src/loaders/prisma.js'
import publicBuyListRoutes from '../../src/routes/publicBuyLists.js'

const proposal = {
  name: 'Broad market',
  description: 'A proposed mix of broad-market funds.',
  lines: [{ symbol: 'spy', amount: '6000' }, { symbol: 'QQQ', amount: '4000' }]
}

function memoryDb() {
  const lists = new Map()
  const versions = new Map()
  let sequence = 0
  return {
    versions,
    publicProfile: { findUnique: async ({ where }) => where.id === 'prof_julian' ? { id: 'prof_julian', ownerUserId: 'owner', status: 'active' } : null },
    buyList: {
      create: async ({ data }) => {
        const row = { ...data, id: `bl_${++sequence}`, publishedVersionId: null, publishedAt: null, createdAt: new Date(), updatedAt: new Date(), archivedAt: null }
        lists.set(row.id, row)
        return row
      },
      findUnique: async ({ where }) => lists.get(where.id) ?? null,
      updateMany: async ({ where, data }) => {
        const row = lists.get(where.id)
        if (!row || row.revision !== where.revision) return { count: 0 }
        if (where.status?.not && row.status === where.status.not) return { count: 0 }
        const next = { ...row }
        for (const [key, value] of Object.entries(data)) {
          next[key] = value && typeof value === 'object' && 'increment' in value ? row[key] + value.increment : value
        }
        lists.set(row.id, next)
        return { count: 1 }
      }
    },
    buyListVersion: {
      findUnique: async ({ where }) => versions.get(where.id) ?? null,
      create: async ({ data }) => {
        const row = { ...data, createdAt: new Date('2026-11-30T15:00:00Z') }
        versions.set(row.id, row)
        return row
      },
      update: () => { throw new Error('published version is immutable') }
    }
  }
}

describe('Buy List domain', () => {
  it('stores a proposal as dollars of each security and rejects holdings fields', () => {
    const draft = validateBuyList(proposal)
    expect(draft.lines).toEqual([
      { symbol: 'QQQ', side: 'buy', allocationMicros: '4000000000' },
      { symbol: 'SPY', side: 'buy', allocationMicros: '6000000000' }
    ])
    expect(draft.totalValueMicros).toBe('10000000000')
    expect(validateBuyList({ ...proposal, description: '' }).description).toBe('')
    expect(() => validateBuyList({ ...proposal, performance: { returnPct: 12 } })).toThrow(CommunityValidationError)
    expect(() => validateBuyList({ ...proposal, lines: [{ symbol: 'SPY', amount: '10', quantity: 2 }] })).toThrow(/quantity/)
    expect(() => validateBuyList({ ...proposal, sourceKind: 'recorded_snapshot' })).toThrow(/snapshotAt/)
  })

  it('publishes an immutable version and keeps it when the draft changes', async () => {
    const db = memoryDb()
    const service = createBuyListService({ db })
    const created = await service.create('owner', proposal)
    const published = await service.publish('owner', created.id, { expectedRevision: 0 })
    const frozen = structuredClone(db.versions.get(published.publication.id))
    const edited = await service.update('owner', created.id, {
      expectedRevision: published.revision,
      name: 'Broad market',
      description: 'A proposed mix of broad-market funds.',
      lines: [{ symbol: 'SPY', amount: '10000' }]
    })
    expect(edited.unpublishedEdits).toBe(true)
    expect(edited.publication.id).toBe(published.publication.id)
    assertBuyListVersionUntouched(frozen, db.versions.get(published.publication.id))
    const again = await service.publish('owner', created.id, { expectedRevision: edited.revision })
    expect(again.publication.version).toBe(2)
    expect(db.versions.get(published.publication.id).lines).toEqual(frozen.lines)
  })

  it('keeps site lists, personality lists, and member lists on the same record', async () => {
    const db = memoryDb()
    const service = createBuyListService({ db })
    await expect(service.create('owner', { ...proposal, publisherKind: 'site' })).rejects.toBeInstanceOf(CommunityForbiddenError)
    const grabBag = await service.create('admin', { ...proposal, publisherKind: 'site', name: 'Technology' }, { actorIsPlatform: true })
    const personality = await service.create('owner', {
      ...proposal,
      publisherKind: 'personality',
      profileId: 'prof_julian',
      sourceKind: 'recorded_snapshot',
      snapshotAt: '2026-11-25',
      name: "Julian's Buy List"
    })
    expect(grabBag.publisherKind).toBe('site')
    expect(personality.publisherKind).toBe('personality')
    expect(personality.snapshotAt.toISOString()).toBe('2026-11-25T00:00:00.000Z')
    expect(grabBag.profileId).toBeNull()
    expect(validateBuyList(proposal).listKind).toBe('buy')
    expect(validateBuyList(proposal).lines.every(line => line.side === 'buy')).toBe(true)
    expect(() => validateBuyList({ ...proposal, listKind: 'sell', lines: [{ symbol: 'SPY', side: 'buy', amount: '10' }] })).toThrow(/only propose sales/)
    const traded = validateBuyList({
      ...proposal,
      listKind: 'trade',
      lines: [{ symbol: 'SPY', side: 'buy', amount: '2000' }, { symbol: 'QQQ', side: 'sell', amount: '1000' }]
    })
    expect(traded.lines.map(line => line.side)).toEqual(['sell', 'buy'])
    expect(() => validateBuyList({ ...proposal, listKind: 'trade' })).toThrow(/purchase and one sale/)
  })

  it('resets an unbacked cash and total cache and leaves a real ledger alone', async () => {
    const updates = []
    const db = {
      execution: { count: async () => 0 },
      portfolioCashEntry: { count: async () => 0 },
      positionLot: { count: async () => 0 },
      portfolio: { update: async ({ data }) => { updates.push(data) } }
    }
    const result = await reconcileUnbackedPaperBalance({ id: 'port', cashBalance: '9295', totalValue: '9997' }, 10000, db)
    expect(result).toMatchObject({ changed: true, reason: 'unbacked_cache_reset', cash: 10000, total: 10000 })
    expect(updates[0]).toEqual({ cashBalance: 10000, totalValue: 10000 })
    db.execution.count = async () => 1
    const kept = await reconcileUnbackedPaperBalance({ id: 'port', cashBalance: '8000', totalValue: '9000' }, 10000, db)
    expect(kept.reason).toBe('ledger_present')
  })

  it('aggregates recorded BUY_LIST fills in the public buy-lists directory route', async () => {
    const spyList = vi.spyOn(prisma.buyList, 'findMany').mockResolvedValue([
      {
        id: 'bl_pub_1',
        name: 'Broad Market',
        slug: 'broad-market',
        description: 'Broad market ETFs',
        ownerUserId: 'usr_admin',
        profileId: null,
        publisherKind: 'site',
        listKind: 'buy',
        sourceKind: 'proposal',
        snapshotAt: null,
        lines: [{ symbol: 'SPY', side: 'buy', allocationMicros: '5000000000' }],
        totalValueMicros: '5000000000',
        status: 'published',
        revision: 1,
        publishedVersionId: 'blv_1',
        publishedAt: new Date('2026-11-26T12:00:00Z'),
        createdAt: new Date('2026-11-26T12:00:00Z')
      }
    ])
    const spyVer = vi.spyOn(prisma.buyListVersion, 'findMany').mockResolvedValue([
      {
        id: 'blv_1',
        buyListId: 'bl_pub_1',
        version: 1,
        contentHash: 'hash_1',
        name: 'Broad Market',
        description: 'Broad market ETFs',
        listKind: 'buy',
        lines: [{ symbol: 'SPY', side: 'buy', allocationMicros: '5000000000' }],
        totalValueMicros: '5000000000',
        sourceKind: 'proposal',
        snapshotAt: null,
        createdAt: new Date('2026-11-26T12:00:00Z')
      }
    ])
    const spyExec = vi.spyOn(prisma.execution, 'findMany').mockResolvedValue([
      {
        sourceId: 'blv_1',
        filledQuantity: 4,
        filledPrice: 500,
        filledAt: new Date('2026-11-28T15:00:00Z'),
        simSession: '2026-11-28',
        createdAt: new Date('2026-11-28T15:00:00Z')
      }
    ])

    const spyUser = vi.spyOn(prisma.user, 'findMany').mockResolvedValue([])
    const app = fastify()
    await app.register(publicBuyListRoutes, { prefix: '/api/public/buy-lists' })
    const res = await app.inject({ method: 'GET', url: '/api/public/buy-lists' })
    expect(res.statusCode).toBe(200)
    const body = res.json()
    expect(body.data.buyLists).toHaveLength(1)
    expect(body.data.buyLists[0]).toMatchObject({
      id: 'bl_pub_1',
      author: 'TradeLoom',
      total: 5000,
      recordedFillCount: 1,
      recordedNotional: 2000,
      lastFilledSession: '2026-11-28'
    })
    expect(body.data.buyLists[0]).not.toHaveProperty('ownerUserId')
    expect(body.data.buyLists[0]).not.toHaveProperty('revision')
    expect(body.data.buyLists[0]).not.toHaveProperty('unpublishedEdits')
    expect(body.data.buyLists[0]).not.toHaveProperty('totalValueMicros')
    expect(body.data.buyLists[0].publication).not.toHaveProperty('createdBy')

    spyUser.mockRestore()
    spyList.mockRestore()
    spyVer.mockRestore()
    spyExec.mockRestore()
    await app.close()
  })
})

import { describe, expect, it } from 'vitest'
import { createSavedListService } from '../../src/services/community/savedListService.js'

function dbFor(list) {
  const saved = []
  return {
    saved,
    buyList: { findUnique: async () => list },
    savedBuyList: {
      findUnique: async ({ where }) => saved.find(row => row.userId === where.userId_buyListId.userId && row.buyListId === where.userId_buyListId.buyListId) ?? null,
      findMany: async () => saved.map(row => ({ ...row, buyList: list })),
      create: async ({ data }) => { saved.push({ id: 'save_1', ...data }); return saved[0] },
      deleteMany: async ({ where }) => {
        const before = saved.length
        for (let i = saved.length - 1; i >= 0; i -= 1) {
          if (saved[i].userId === where.userId && saved[i].buyListId === where.buyListId) saved.splice(i, 1)
        }
        return { count: before - saved.length }
      }
    }
  }
}

describe('saved lists', () => {
  it('saves a published list once and removes it', async () => {
    const db = dbFor({ id: 'list_1', status: 'published', name: 'Core', listKind: 'buy' })
    const service = createSavedListService({ db })
    expect(await service.save('usr', 'list_1')).toEqual({ buyListId: 'list_1', saved: true })
    expect(await service.save('usr', 'list_1')).toEqual({ buyListId: 'list_1', saved: true })
    expect(db.saved).toHaveLength(1)
    expect((await service.list('usr')).map(row => row.name)).toEqual(['Core'])
    expect(await service.unsave('usr', 'list_1')).toEqual({ buyListId: 'list_1', saved: false })
    expect(db.saved).toHaveLength(0)
  })

  it('refuses a list that is not published', async () => {
    const db = dbFor({ id: 'list_1', status: 'draft', name: 'Core', listKind: 'buy' })
    await expect(createSavedListService({ db }).save('usr', 'list_1')).rejects.toThrow(/not found/i)
  })
})
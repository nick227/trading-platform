/**
 * A saved list is the reader's bookmark of a published version.
 * Saving does not place a paper trade.
 */
import prisma from '../../loaders/prisma.js'
import { CommunityNotFoundError } from './errors.js'

function view(row) {
  return {
    id: row.buyList.id,
    name: row.buyList.name,
    slug: row.buyList.slug,
    listKind: row.buyList.listKind,
    authorHandle: null,
    savedAt: row.createdAt
  }
}

export function createSavedListService({ db = prisma } = {}) {
  return {
    async save(userId, buyListId) {
      const list = await db.buyList.findUnique({ where: { id: buyListId } })
      if (!list || list.status !== 'published') throw new CommunityNotFoundError('Buy List not found')
      const existing = await db.savedBuyList.findUnique({ where: { userId_buyListId: { userId, buyListId } } })
      if (existing) return { buyListId, saved: true }
      await db.savedBuyList.create({ data: { userId, buyListId } })
      return { buyListId, saved: true }
    },

    async unsave(userId, buyListId) {
      await db.savedBuyList.deleteMany({ where: { userId, buyListId } })
      return { buyListId, saved: false }
    },

    async list(userId) {
      const rows = await db.savedBuyList.findMany({
        where: { userId },
        orderBy: { createdAt: 'desc' },
        include: { buyList: true }
      })
      return rows.filter(row => row.buyList?.status === 'published').map(view)
    },

    async has(userId, buyListId) {
      const row = await db.savedBuyList.findUnique({ where: { userId_buyListId: { userId, buyListId } } })
      return Boolean(row)
    }
  }
}

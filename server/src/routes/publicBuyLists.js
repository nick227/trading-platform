import prisma from '../loaders/prisma.js'
import { createBuyListService } from '../services/community/buyListService.js'
import { CommunityNotFoundError } from '../services/community/errors.js'
import { personalityStarter } from '../services/community/personalityRoster.js'
import { PAPER_ORDER_NOTIONAL_CAP } from '../services/community/personalityBuyListInit.js'

const KIND_LABEL = { buy: 'Buy List', sell: 'Sell List', trade: 'Trade List' }

async function withAuthors(rows) {
  const userIds = [...new Set(rows.map(row => row.ownerUserId).filter(Boolean))]
  const profileIds = [...new Set(rows.map(row => row.profileId).filter(Boolean))]
  const [users, profiles] = await Promise.all([
    userIds.length && prisma.user?.findMany ? prisma.user.findMany({ where: { id: { in: userIds } }, select: { id: true, fullName: true } }) : [],
    profileIds.length && prisma.publicProfile?.findMany ? prisma.publicProfile.findMany({ where: { id: { in: profileIds } }, select: { id: true, displayName: true, handle: true } }) : []
  ])
  const userName = new Map(users.map(user => [user.id, user.fullName]))
  const profileName = new Map(profiles.map(profile => [profile.id, profile]))
  return rows.map(row => {
    const profile = row.profileId ? profileName.get(row.profileId) : null
    const starter = personalityStarter(profile?.handle)
    const author = row.publisherKind === 'site' ? 'TradeLoom' : starter?.name || profile?.displayName || userName.get(row.ownerUserId) || 'Member'
    return {
      ...row,
      author,
      authorHandle: profile?.handle ?? null,
      listLabel: row.publisherKind === 'site' ? 'Grab Bag' : (KIND_LABEL[row.listKind] || 'Buy List')
    }
  })
}

function publishedView(row) {
  if (!row.publication) return row
  return {
    ...row,
    name: row.publication.name,
    description: row.publication.description,
    listKind: row.publication.listKind || row.listKind,
    lines: row.publication.lines,
    total: row.publication.total
  }
}

function sendCommunityError(reply, err) {
  const status = Number.isInteger(err?.statusCode) ? err.statusCode : 500
  if (status >= 500) throw err
  return reply.code(status).send({ error: { code: err.code || 'COMMUNITY_ERROR', message: err.message } })
}

export default async function publicBuyListRoutes(app) {
  const buyLists = createBuyListService({ db: prisma })

  app.get('/', async (_request, reply) => {
    const data = await withAuthors((await buyLists.listPublished()).map(publishedView))
    reply.header('Cache-Control', 'public, max-age=60')
    return { data: { buyLists: data } }
  })

  app.get('/:id', async (request, reply) => {
    try {
      const rows = await buyLists.listPublished()
      const key = String(request.params.id)
      const found = rows.find(row => row.id === key || row.slug === key)
      if (!found?.publication) throw new CommunityNotFoundError('Buy List not found')
      const [view] = await withAuthors([publishedView(found)])
      const recorded = await prisma.execution.findMany({
        where: { sourceId: found.publication.id, sourceType: 'BUY_LIST', status: 'filled' },
        select: { ticker: true, direction: true, filledQuantity: true, filledPrice: true, simSession: true }
      })
      reply.header('Cache-Control', 'public, max-age=60')
      return { data: { ...view, orderCap: PAPER_ORDER_NOTIONAL_CAP, recorded } }
    } catch (err) {
      return sendCommunityError(reply, err)
    }
  })
}

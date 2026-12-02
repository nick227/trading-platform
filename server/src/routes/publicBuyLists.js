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
  const pub = row.publication
  const safePub = pub
    ? {
        id: pub.id,
        version: pub.version,
        name: pub.name,
        description: pub.description,
        listKind: pub.listKind || row.listKind,
        lines: pub.lines,
        total: pub.total,
        sourceKind: pub.sourceKind,
        snapshotAt: pub.snapshotAt,
        createdAt: pub.createdAt
      }
    : null
  return {
    id: row.id,
    name: safePub?.name ?? row.name,
    slug: row.slug,
    description: safePub?.description ?? row.description,
    profileId: row.profileId,
    publisherKind: row.publisherKind,
    listKind: safePub?.listKind || row.listKind,
    sourceKind: safePub?.sourceKind ?? row.sourceKind,
    snapshotAt: safePub?.snapshotAt ?? row.snapshotAt,
    lines: safePub?.lines ?? row.lines,
    total: safePub?.total ?? row.total,
    status: row.status,
    createdAt: row.createdAt,
    publishedAt: row.publishedAt,
    author: row.author,
    authorHandle: row.authorHandle,
    listLabel: row.listLabel,
    publication: safePub
  }
}

function sendCommunityError(reply, err) {
  const status = Number.isInteger(err?.statusCode) ? err.statusCode : 500
  if (status >= 500) throw err
  return reply.code(status).send({ error: { code: err.code || 'COMMUNITY_ERROR', message: err.message } })
}

async function withRecordedSummaries(rows, prismaClient = prisma) {
  const publicationIds = [...new Set(rows.map(row => row.publication?.id).filter(Boolean))]
  const fills = publicationIds.length && typeof prismaClient.execution?.findMany === 'function'
    ? await prismaClient.execution.findMany({
        where: { sourceType: 'BUY_LIST', status: 'filled', sourceId: { in: publicationIds } },
        select: { sourceId: true, filledQuantity: true, filledPrice: true, filledAt: true, simSession: true, createdAt: true }
      })
    : []

  const byPublication = new Map()
  for (const fill of fills) {
    const entry = byPublication.get(fill.sourceId) ?? {
      count: 0,
      notional: 0,
      lastFilledAt: null,
      lastFilledSession: null,
      bestMs: -1
    }
    entry.count += 1
    const qty = Number(fill.filledQuantity ?? 0)
    const price = Number(fill.filledPrice ?? 0)
    if (Number.isFinite(qty) && Number.isFinite(price)) {
      entry.notional += qty * price
    }
    const ts = fill.filledAt || fill.createdAt || (fill.simSession ? `${fill.simSession}T21:00:00Z` : null)
    const ms = ts ? new Date(ts).getTime() : -1
    if (Number.isFinite(ms) && ms > entry.bestMs) {
      entry.bestMs = ms
      entry.lastFilledAt = fill.filledAt || fill.createdAt || null
      entry.lastFilledSession = fill.simSession ?? null
    }
    byPublication.set(fill.sourceId, entry)
  }

  return rows.map(row => {
    const stats = row.publication?.id ? byPublication.get(row.publication.id) : null
    return {
      ...row,
      recordedFillCount: stats?.count ?? 0,
      recordedNotional: stats ? Math.round(stats.notional * 100) / 100 : 0,
      lastFilledAt: stats?.lastFilledAt ?? null,
      lastFilledSession: stats?.lastFilledSession ?? null
    }
  })
}

export default async function publicBuyListRoutes(app) {
  const buyLists = createBuyListService({ db: prisma })

  app.get('/', async (_request, reply) => {
    const authored = await withAuthors(await buyLists.listPublished())
    const data = await withRecordedSummaries(authored.map(publishedView))
    reply.header('Cache-Control', 'public, max-age=60')
    return { data: { buyLists: data } }
  })

  app.get('/:id', async (request, reply) => {
    try {
      const rows = await buyLists.listPublished()
      const key = String(request.params.id)
      const found = rows.find(row => row.id === key || row.slug === key)
      if (!found?.publication) throw new CommunityNotFoundError('Buy List not found')
      const [authored] = await withAuthors([found])
      const view = publishedView(authored)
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

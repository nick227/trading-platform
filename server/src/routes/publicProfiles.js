import prisma from '../loaders/prisma.js'
import {
  getProfileCalendar,
  getPublicProfileDetail,
  listCommunityResearchFeed,
  listPublicProfileDirectory
} from '../services/community/index.js'
import { canonicalProfileHandle, listPersonalityRoster } from '../services/community/personalityRoster.js'
import { getPersonalityResearchOutlook, getResearchPulse, researchHistory, PERSONALITY_METHODOLOGIES } from '../services/researchLedger/index.js'
import { researchUsage } from '../services/researchWorkflows/budgets.js'
import { engineInputAvailability } from '../services/researchLedger/engineEvidence.js'

async function resolveOptionalViewerId(request, prismaClient = prisma) {
  try {
    await request.jwtVerify()
    const sub = request.user?.sub
    if (!sub) return null
    const user = await prismaClient.user.findUnique({
      where: { id: sub },
      select: { id: true, status: true }
    })
    return user && user.status !== 'suspended' ? user.id : null
  } catch {
    return null
  }
}

function sendCommunityError(reply, err) {
  const status = Number.isInteger(err?.statusCode) ? err.statusCode : 500
  if (status >= 500) throw err
  return reply.code(status).send({
    error: {
      code: err.code || 'COMMUNITY_ERROR',
      message: err.message,
      ...(err.field ? { field: err.field } : {})
    }
  })
}

/**
 * /api/public/profiles — public directory and unified profile surface for
 * platform personalities, human community members, and showcased AI agents.
 */
export default async function publicProfileRoutes(app) {
  app.get('/', async (request, reply) => {
    try {
      const kind = request.query?.kind ?? null
      const limit = request.query?.limit ?? 50
      const data = await listPublicProfileDirectory({ kind, limit })
      reply.header('Cache-Control', 'public, max-age=60')
      return { data }
    } catch (err) {
      return sendCommunityError(reply, err)
    }
  })

  app.get('/starters', async (_request, reply) => {
    reply.header('Cache-Control', 'public, max-age=60')
    return { data: { personalities: listPersonalityRoster() } }
  })

  app.get('/feed', async (request, reply) => {
    try {
      const viewerUserId = await resolveOptionalViewerId(request)
      const data = await listCommunityResearchFeed(viewerUserId)
      reply.header('Cache-Control', viewerUserId ? 'private, no-store' : 'public, max-age=60')
      return { data }
    } catch (err) {
      return sendCommunityError(reply, err)
    }
  })

  // Research pulse across the platform personalities (homepage + Community).
  app.get('/research-pulse', async (_request, reply) => {
    const data = await getResearchPulse()
    reply.header('Cache-Control', 'public, max-age=120')
    return { data }
  })

  app.get('/:handle/calendar', async (request, reply) => {
    try {
      const data = await getProfileCalendar(String(request.params.handle ?? ''), { month: request.query?.month })
      reply.header('Cache-Control', 'public, max-age=60')
      return { data }
    } catch (err) {
      return sendCommunityError(reply, err)
    }
  })

  // Research Outlook: methodology plus the agent's persistent research state.
  app.get('/:handle/research', async (request, reply) => {
    try {
      const handle = canonicalProfileHandle(request.params.handle)
      const availability = await engineInputAvailability().catch(() => null)
      const data = await getPersonalityResearchOutlook(handle, { inputAvailability: availability })
      if (!data) {
        return reply.code(404).send({ error: { code: 'RESEARCH_OUTLOOK_NOT_FOUND', message: 'This profile has no published research outlook.' } })
      }
      // Transparent research budget: share of this month's cap used and sessions run (no raw costs).
      const usage = await researchUsage([handle]).catch(() => null)
      const mine = usage?.agents?.[handle]
      data.budget = mine ? {
        period: usage.period,
        enabled: usage.enabled,
        usedPct: mine.budgetCents ? Math.min(100, Math.round(100 * (mine.spentCents + mine.reservedCents) / mine.budgetCents)) : null,
        sessions: mine.sessions
      } : null
      reply.header('Cache-Control', 'public, max-age=60')
      return { data }
    } catch (err) {
      return sendCommunityError(reply, err)
    }
  })

  // Research history: how the agent's understanding changed, including what did not hold up.
  app.get('/:handle/research/history', async (request, reply) => {
    try {
      const handle = canonicalProfileHandle(request.params.handle)
      if (!PERSONALITY_METHODOLOGIES[handle]) {
        return reply.code(404).send({ error: { code: 'RESEARCH_HISTORY_NOT_FOUND', message: 'This profile has no research history.' } })
      }
      const data = await researchHistory({ ownerId: handle })
      reply.header('Cache-Control', 'public, max-age=60')
      return { data }
    } catch (err) {
      return sendCommunityError(reply, err)
    }
  })

  app.get('/:handle', async (request, reply) => {
    try {
      const viewerUserId = await resolveOptionalViewerId(request)
      const data = await getPublicProfileDetail(String(request.params.handle ?? ''), { viewerUserId })
      // Viewer-aware responses carry follow/owner state and must never be cached publicly.
      reply.header('Cache-Control', viewerUserId ? 'private, no-store' : 'public, max-age=60')
      return { data }
    } catch (err) {
      return sendCommunityError(reply, err)
    }
  })
}

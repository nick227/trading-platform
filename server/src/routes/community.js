import prisma from '../loaders/prisma.js'
import {
  normalizePortfolioEnvironment,
  PORTFOLIO_ENVIRONMENTS
} from '../services/accountDomainService.js'
import {
  CommunityValidationError,
  createCommunityRepository,
  getOwnerPublishingWorkspace,
  getUserCalendar,
  listFollowedProfiles,
  listOwnedSchedules,
  readOwnerEducationalResearch
} from '../services/community/index.js'
import { createProfileConversationService } from '../services/community/profileConversation.js'
import { createScheduleAdmissionService } from '../services/community/scheduleAdmission.js'
import { createScheduleImportService } from '../services/community/scheduleImport.js'
import { createPersonalitySyncService } from '../services/community/personalitySync.js'
import { createBuyListService } from '../services/community/buyListService.js'
import { createSavedListService } from '../services/community/savedListService.js'

function sendCommunityError(reply, err) {
  const status = Number.isInteger(err?.statusCode) ? err.statusCode : 500
  if (status >= 500) throw err
  return reply.code(status).send({
    error: {
      code: err.code || 'COMMUNITY_ERROR',
      message: err.message,
      ...(err.field ? { field: err.field } : {}),
      ...(err.capability ? { capability: err.capability } : {})
    }
  })
}

async function assertOwnedInternalSimPortfolio(portfolioId, userId, prismaClient = prisma) {
  if (portfolioId === null || portfolioId === undefined || portfolioId === '') return null
  const portfolio = await prismaClient.portfolio.findUnique({ where: { id: String(portfolioId) } })
  if (!portfolio || portfolio.userId !== userId) {
    throw new CommunityValidationError('Featured portfolio must belong to the authenticated user', {
      code: 'INVALID_FEATURED_PORTFOLIO',
      field: 'featuredPortfolioId'
    })
  }
  if (normalizePortfolioEnvironment(portfolio) !== PORTFOLIO_ENVIRONMENTS.INTERNAL_SIM) {
    throw new CommunityValidationError('Only simulated (internal_sim) portfolios can be displayed on a profile', {
      code: 'NON_SIMULATED_PORTFOLIO_FORBIDDEN',
      field: 'featuredPortfolioId'
    })
  }
  return portfolio.id
}

/**
 * /api/community — authenticated profile authoring, orthogonal Follow actions,
 * and owner Research/Schedule publication.
 */
export default async function communityRoutes(app) {
  const repo = createCommunityRepository(prisma)
  const conversations = createProfileConversationService({ db: prisma, repo })
  const admissions = createScheduleAdmissionService()
  const imports = createScheduleImportService({ db: prisma, repo })
  const personalitySyncs = createPersonalitySyncService({ db: prisma })
  const buyLists = createBuyListService({ db: prisma })
  const savedLists = createSavedListService({ db: prisma })
  const platformActor = request => request.user?.role === 'admin' || request.user?.role === 'operator'

  app.get('/workspace', async (request, reply) => {
    try {
      const data = await getOwnerPublishingWorkspace(request.user.id)
      return { data }
    } catch (err) {
      return sendCommunityError(reply, err)
    }
  })

  app.get('/calendar', async (request, reply) => {
    try {
      const data = await getUserCalendar(request.user.id, { month: request.query?.month })
      reply.header('Cache-Control', 'private, no-store')
      return { data }
    } catch (err) {
      return sendCommunityError(reply, err)
    }
  })

  app.post('/profiles', async (request, reply) => {
    try {
      const body = request.body && typeof request.body === 'object' ? { ...request.body } : {}
      if (body.featuredPortfolioId !== undefined) {
        body.featuredPortfolioId = await assertOwnedInternalSimPortfolio(body.featuredPortfolioId, request.user.id)
      }
      const actorIsPlatform = request.user.role === 'admin' && Boolean(body.ownerUserId)
      const targetOwnerId = actorIsPlatform ? String(body.ownerUserId) : request.user.id
      delete body.ownerUserId
      const profile = await repo.createProfile(targetOwnerId, body, { actorIsPlatform })
      return reply.code(201).send({ data: profile })
    } catch (err) {
      return sendCommunityError(reply, err)
    }
  })

  app.patch('/profiles/:profileId', async (request, reply) => {
    try {
      const body = request.body && typeof request.body === 'object' ? { ...request.body } : {}
      const expectedRevision = body.expectedRevision
      delete body.expectedRevision
      if ('featuredPortfolioId' in body) {
        body.featuredPortfolioId = await assertOwnedInternalSimPortfolio(body.featuredPortfolioId, request.user.id)
      }
      const updated = await repo.updateProfile(
        request.user.id,
        String(request.params.profileId ?? ''),
        expectedRevision,
        body
      )
      return { data: updated }
    } catch (err) {
      return sendCommunityError(reply, err)
    }
  })

  app.get('/following', async (request, reply) => {
    try {
      return { data: await listFollowedProfiles(request.user.id) }
    } catch (err) {
      return sendCommunityError(reply, err)
    }
  })

  app.post('/profiles/:handle/sync', async (request, reply) => {
    try {
      const data = await personalitySyncs.sync(request.user.id, String(request.params.handle ?? ''), request.body ?? {})
      return reply.code(201).send({ data })
    } catch (err) {
      return sendCommunityError(reply, err)
    }
  })

  app.delete('/profiles/:handle/sync', async (request, reply) => {
    try {
      const data = await personalitySyncs.unsync(request.user.id, String(request.params.handle ?? ''))
      return { data }
    } catch (err) {
      return sendCommunityError(reply, err)
    }
  })

  app.post('/profiles/:handle/follow', async (request, reply) => {
    try {
      const profile = await repo.getPublicProfileByHandle(String(request.params.handle ?? ''))
      const follow = await repo.followProfile(request.user.id, profile.id)
      const followerCount = await prisma.profileFollow.count({ where: { profileId: profile.id } })
      return { data: { following: true, followId: follow.id, followerCount } }
    } catch (err) {
      return sendCommunityError(reply, err)
    }
  })

  app.delete('/profiles/:handle/follow', async (request, reply) => {
    try {
      const profile = await repo.getPublicProfileByHandle(String(request.params.handle ?? ''))
      await repo.unfollowProfile(request.user.id, profile.id)
      const followerCount = await prisma.profileFollow.count({ where: { profileId: profile.id } })
      return { data: { following: false, followerCount } }
    } catch (err) {
      return sendCommunityError(reply, err)
    }
  })

  app.post('/agent-snapshots', async (request, reply) => {
    try {
      const result = await repo.publishAgentSnapshot(request.user.id, request.body ?? {})
      return reply.code(201).send({ data: result.portableBundle })
    } catch (err) {
      return sendCommunityError(reply, err)
    }
  })

  app.post('/publications', async (request, reply) => {
    try {
      const pub = await repo.publishResearchFinding(request.user.id, request.body ?? {})
      return reply.code(201).send({ data: pub })
    } catch (err) {
      return sendCommunityError(reply, err)
    }
  })

  app.post('/schedules', async (request, reply) => {
    try {
      const created = await repo.createSchedulePackage(request.user.id, request.body ?? {})
      return reply.code(201).send({ data: created })
    } catch (err) {
      return sendCommunityError(reply, err)
    }
  })

  app.get('/profiles/:handle/converse', async (request, reply) => {
    try {
      return { data: await conversations.list(request.user.id, request.params.handle) }
    } catch (err) {
      return sendCommunityError(reply, err)
    }
  })
  app.post('/profiles/:handle/converse', async (request, reply) => {
    try {
      const data = await conversations.start(request.user.id, request.params.handle, request.body?.question)
      return reply.code(201).send({ data })
    } catch (err) {
      return sendCommunityError(reply, err)
    }
  })
  app.get('/installations', async (request, reply) => {
    try {
      return { data: await listOwnedSchedules(request.user.id) }
    } catch (err) {
      return sendCommunityError(reply, err)
    }
  })

  app.patch('/installations/:installationId', async (request, reply) => {
    try {
      const body = request.body ?? {}
      const updated = await repo.updateProgramInstallation(
        request.user.id,
        String(request.params.installationId ?? ''),
        body.expectedRevision,
        { status: body.status }
      )
      return { data: { id: updated.id, status: updated.status, revision: updated.revision } }
    } catch (err) {
      return sendCommunityError(reply, err)
    }
  })

  app.get('/calendar/research/:sessionId', async (request, reply) => {
    try {
      return { data: await readOwnerEducationalResearch(request.user.id, String(request.params.sessionId ?? '')) }
    } catch (err) {
      return sendCommunityError(reply, err)
    }
  })

  app.post('/calendar/research-admissions', async (request, reply) => {
    try {
      const data = await admissions.admitToday(request.user.id)
      return reply.code(201).send({ data })
    } catch (err) {
      return sendCommunityError(reply, err)
    }
  })
  app.post('/schedules/:packageId/sync', async (request, reply) => {
    try {
      const data = await imports.importResearchSchedule(request.user.id, String(request.params.packageId), request.body ?? {})
      return reply.code(201).send({ data })
    } catch (err) {
      if (err.code === 'CAPABILITY_UNAVAILABLE') err.capability = 'sync'
      return sendCommunityError(reply, err)
    }
  })
  app.get('/syncs', async (request) => {
    return { data: { syncs: await personalitySyncs.list(request.user.id) } }
  })

  app.get('/buy-lists', async (request) => {
    return { data: { buyLists: await buyLists.listOwned(request.user.id) } }
  })
  app.post('/buy-lists', async (request, reply) => {
    try {
      const data = await buyLists.create(request.user.id, request.body ?? {}, { actorIsPlatform: platformActor(request) })
      return reply.code(201).send({ data })
    } catch (err) {
      return sendCommunityError(reply, err)
    }
  })
  app.get('/buy-lists/:id', async (request, reply) => {
    try {
      return { data: await buyLists.getOwned(request.user.id, String(request.params.id)) }
    } catch (err) {
      return sendCommunityError(reply, err)
    }
  })
  app.patch('/buy-lists/:id', async (request, reply) => {
    try {
      return { data: await buyLists.update(request.user.id, String(request.params.id), request.body ?? {}) }
    } catch (err) {
      return sendCommunityError(reply, err)
    }
  })
  app.get('/saved-buy-lists', async (request) => {
    return { data: { buyLists: await savedLists.list(request.user.id) } }
  })
  app.post('/buy-lists/:id/save', async (request, reply) => {
    try {
      const data = await savedLists.save(request.user.id, String(request.params.id))
      return reply.code(201).send({ data })
    } catch (err) {
      return sendCommunityError(reply, err)
    }
  })
  app.delete('/buy-lists/:id/save', async (request, reply) => {
    try {
      return { data: await savedLists.unsave(request.user.id, String(request.params.id)) }
    } catch (err) {
      return sendCommunityError(reply, err)
    }
  })
  app.post('/buy-lists/:id/publish', async (request, reply) => {
    try {
      const data = await buyLists.publish(request.user.id, String(request.params.id), request.body ?? {})
      return reply.code(201).send({ data })
    } catch (err) {
      return sendCommunityError(reply, err)
    }
  })

  app.post('/schedules/:packageId/customize', async (request, reply) => {
    try {
      const data = await imports.customizeImportedResearch(request.user.id, String(request.params.packageId), request.body ?? {})
      return { data }
    } catch (err) {
      if (err.code === 'CAPABILITY_UNAVAILABLE') err.capability = 'customize'
      return sendCommunityError(reply, err)
    }
  })
}

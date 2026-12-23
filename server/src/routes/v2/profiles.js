// Thin /api/v2/profiles routes (implements docs/architecture/V2_MEMBER_PROFILES_SPEC.md).
// Strictly separate from legacy /api/public/profiles and profileViewService.js.
import defaultPrisma from '../../loaders/prisma.js'
import { attachUser, authenticate, requireVerified } from '../../middleware/authenticate.js'
import {
  ProfileError,
  getMyProfile,
  createMyProfile,
  updateMyProfile,
  updateMyPrivacy,
  publishRecap,
  deleteRecap,
  getProfileByHandle,
  listProfileRecaps,
  listProfilePlans,
  listDirectory,
  followProfile,
  unfollowProfile,
  listFollowing,
  listFollowingRecaps,
} from '../../v2/profiles.js'

export default async function v2ProfileRoutes(fastify, opts = {}) {
  const prisma = opts.prisma ?? defaultPrisma
  const fail = (reply, err) => {
    if (err instanceof ProfileError) {
      return reply.code(err.statusCode).send({
        error: { code: err.code, message: err.message, ...(err.field ? { field: err.field } : {}) },
      })
    }
    throw err
  }

  // Owner & authenticated write/follow endpoints (verified email required).
  await fastify.register(async (secured) => {
    secured.addHook('preHandler', authenticate)
    secured.addHook('preHandler', requireVerified)

    secured.get('/me', async (request, reply) => {
      try { return { data: await getMyProfile(prisma, { userId: request.user.id }) } } catch (err) { return fail(reply, err) }
    })
    secured.post('/me', async (request, reply) => {
      try { return reply.code(201).send({ data: await createMyProfile(prisma, { userId: request.user.id, body: request.body ?? {} }) }) } catch (err) { return fail(reply, err) }
    })
    secured.patch('/me', async (request, reply) => {
      try { return { data: await updateMyProfile(prisma, { userId: request.user.id, body: request.body ?? {} }) } } catch (err) { return fail(reply, err) }
    })
    secured.put('/me/privacy', async (request, reply) => {
      try { return { data: await updateMyPrivacy(prisma, { userId: request.user.id, body: request.body ?? {} }) } } catch (err) { return fail(reply, err) }
    })
    secured.post('/me/recaps', async (request, reply) => {
      try {
        const b = request.body ?? {}
        return reply.code(201).send({ data: await publishRecap(prisma, { userId: request.user.id, eventId: b.eventId, note: b.note ?? null }) })
      } catch (err) { return fail(reply, err) }
    })
    secured.delete('/me/recaps/:recapId', async (request, reply) => {
      try { return { data: await deleteRecap(prisma, { userId: request.user.id, recapId: request.params.recapId }) } } catch (err) { return fail(reply, err) }
    })
    secured.get('/following', async (request, reply) => {
      try { return { data: await listFollowing(prisma, { userId: request.user.id, limit: request.query?.limit }) } } catch (err) { return fail(reply, err) }
    })
    secured.get('/following/recaps', async (request, reply) => {
      try { return { data: await listFollowingRecaps(prisma, { userId: request.user.id, limit: request.query?.limit }) } } catch (err) { return fail(reply, err) }
    })
    secured.post('/:handle/follow', async (request, reply) => {
      try { return { data: await followProfile(prisma, { followerUserId: request.user.id, handle: request.params.handle }) } } catch (err) { return fail(reply, err) }
    })
    secured.delete('/:handle/follow', async (request, reply) => {
      try { return { data: await unfollowProfile(prisma, { followerUserId: request.user.id, handle: request.params.handle }) } } catch (err) { return fail(reply, err) }
    })
  })

  // Public read endpoints (optional auth so owners can preview private profiles and viewers see isFollowing).
  await fastify.register(async (reader) => {
    reader.addHook('preHandler', attachUser)

    reader.get('/', async (request, reply) => {
      try {
        const q = request.query ?? {}
        return {
          data: await listDirectory(prisma, {
            q: q.q,
            tag: q.tag,
            verifiedOnly: q.verifiedOnly === 'true' || q.verifiedOnly === true,
            limit: q.limit,
            viewerUserId: request.user?.id ?? null,
          }),
        }
      } catch (err) { return fail(reply, err) }
    })
    reader.get('/:handle', async (request, reply) => {
      try {
        return {
          data: await getProfileByHandle(prisma, {
            handle: request.params.handle,
            viewerUserId: request.user?.id ?? null,
            period: request.query?.period,
          }),
        }
      } catch (err) { return fail(reply, err) }
    })
    reader.get('/:handle/recaps', async (request, reply) => {
      try {
        return {
          data: await listProfileRecaps(prisma, {
            handle: request.params.handle,
            viewerUserId: request.user?.id ?? null,
            limit: request.query?.limit,
          }),
        }
      } catch (err) { return fail(reply, err) }
    })
    reader.get('/:handle/plans', async (request, reply) => {
      try {
        return {
          data: await listProfilePlans(prisma, {
            handle: request.params.handle,
            viewerUserId: request.user?.id ?? null,
            limit: request.query?.limit,
          }),
        }
      } catch (err) { return fail(reply, err) }
    })
  })
}

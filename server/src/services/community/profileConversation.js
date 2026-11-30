/**
 * A public profile runs a viewer-private research session on published material.
 * The owner's mandate is used only when that snapshot included it.
 * The session does not revise the profile and does not place an order.
 */
import prisma from '../../loaders/prisma.js'
import { createAgentDispatch } from '../researchPartner/agentDispatch.js'
import { createResearchSessionService } from '../researchPartner/researchSession.js'
import { createCommunityRepository } from './repository.js'
import { buildViewerScopedConverseContext } from './profileDomain.js'
import { CommunityForbiddenError, CommunityValidationError } from './errors.js'

function present(session, extra = {}) {
  return {
    id: session.id,
    question: session.question,
    status: session.status,
    createdAt: session.createdAt,
    answer: session.report && session.report.summary ? session.report.summary : null,
    paperOnly: true,
    executesAutomatically: false,
    ...extra
  }
}

async function authorizedSnapshot(viewerUserId, handle, repo, db) {
  const profile = await repo.getPublicProfileByHandle(handle)
  if (!profile.publishedAgentSnapshotId) {
    throw new CommunityValidationError('This profile has no published agent to talk with', {
      code: 'MISSING_PUBLISHED_AGENT_SNAPSHOT'
    })
  }
  if (profile.ownerUserId === viewerUserId) {
    throw new CommunityForbiddenError('Use My Agents for your own agent. A public conversation is for another viewer.')
  }
  const snapshot = await db.publishedAgentSnapshot.findUnique({
    where: { id: profile.publishedAgentSnapshotId }
  })
  buildViewerScopedConverseContext({ viewerUserId, profile, publishedSnapshot: snapshot })
  if (!snapshot.sourceConfigurationVersionId || snapshot.ownerUserId !== profile.ownerUserId) {
    throw new CommunityValidationError('Published configuration is unavailable', {
      code: 'MISSING_PUBLISHED_CONFIGURATION'
    })
  }
  return { profile, snapshot }
}

async function publishedConfiguration(snapshot, db) {
  const portable = snapshot.portableConfig || {}
  if (portable.includesConfiguration) return portable.configuration
  const row = await db.agentConfigurationVersion.findFirst({
    where: {
      id: snapshot.sourceConfigurationVersionId,
      partnerId: snapshot.sourceResearchPartnerId
    }
  })
  return row && row.content ? row.content : null
}

export function createProfileConversationService({
  db = prisma,
  repo = createCommunityRepository(db),
  dispatch = createAgentDispatch(db),
  research = createResearchSessionService({ db })
} = {}) {
  return {
    async start(viewerUserId, handle, question) {
      const { profile, snapshot } = await authorizedSnapshot(viewerUserId, handle, repo, db)
      const session = await dispatch.openViewerConversation({
        ownerUserId: profile.ownerUserId,
        viewerUserId,
        partnerId: snapshot.sourceResearchPartnerId,
        configurationVersionId: snapshot.sourceConfigurationVersionId,
        question
      })
      const publications = await db.publicResearchPublication.findMany({
        where: { profileId: profile.id },
        orderBy: { publishedAt: 'desc' },
        take: 5
      })
      try {
        const report = await research.runPublished({
          viewerUserId,
          partnerId: snapshot.sourceResearchPartnerId,
          sessionId: session.id,
          publishedMandate: snapshot.portableConfig && snapshot.portableConfig.includesMandate
            ? snapshot.portableConfig.mandate
            : null,
          publishedConfiguration: await publishedConfiguration(snapshot, db),
          publications
        })
        return present({ ...session, status: 'completed', report })
      } catch (err) {
        if (err.statusCode === 503) return present(session, { researchEnabled: false })
        throw err
      }
    },
    async list(viewerUserId, handle) {
      const { snapshot } = await authorizedSnapshot(viewerUserId, handle, repo, db)
      const rows = await dispatch.listViewerConversations(viewerUserId, snapshot.sourceResearchPartnerId)
      return rows.map(row => present(row))
    }
  }
}

/**
 * A public profile may open a conversation only for a signed-in viewer.
 * The session is stamped with that viewer and the published configuration.
 * It does not revise the profile, the mandate, or place an order.
 */
import prisma from '../../loaders/prisma.js'
import { createAgentDispatch } from '../researchPartner/agentDispatch.js'
import { createCommunityRepository } from './repository.js'
import { buildViewerScopedConverseContext } from './profileDomain.js'
import { CommunityForbiddenError, CommunityValidationError } from './errors.js'

function present(session) {
  return {
    id: session.id,
    question: session.question,
    status: session.status,
    createdAt: session.createdAt,
    executesAutomatically: false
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

export function createProfileConversationService({
  db = prisma,
  repo = createCommunityRepository(db),
  dispatch = createAgentDispatch(db)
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
      return present(session)
    },
    async list(viewerUserId, handle) {
      const { snapshot } = await authorizedSnapshot(viewerUserId, handle, repo, db)
      const rows = await dispatch.listViewerConversations(viewerUserId, snapshot.sourceResearchPartnerId)
      return rows.map(present)
    }
  }
}

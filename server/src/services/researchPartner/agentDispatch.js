/**
 * Boundaries for Antigravity.
 * Viewer conversations are private to one viewer. Scheduled research is admitted
 * once per occurrence. Execution stays on the existing research session service.
 */
import prisma from '../../loaders/prisma.js'
import { validateResearchQuestion, ResearchPartnerInputError } from './mandate.js'
import { ResearchPartnerNotFoundError, ResearchPartnerConflictError } from './repository.js'

const token = (value, field) => {
  if (typeof value !== 'string' || !value.trim() || value.length > 191) {
    throw new ResearchPartnerInputError('Invalid ' + field)
  }
  return value.trim()
}

export function createAgentDispatch(db = prisma) {
  return {
    async openViewerConversation({ ownerUserId, viewerUserId, partnerId, configurationVersionId, question }) {
      const owner = token(ownerUserId, 'owner')
      const viewer = token(viewerUserId, 'viewer')
      const partnerKey = token(partnerId, 'partner id')
      const configurationKey = token(configurationVersionId, 'configuration version')
      if (viewer === owner) throw new ResearchPartnerInputError('Viewer scope is required')
      const partner = await db.researchPartner.findFirst({
        where: { id: partnerKey, userId: owner, status: { not: 'archived' } }
      })
      if (!partner) throw new ResearchPartnerNotFoundError()
      const configuration = await db.agentConfigurationVersion.findFirst({
        where: { id: configurationKey, partnerId: partnerKey }
      })
      if (!configuration) throw new ResearchPartnerInputError('Published configuration is unavailable')
      const text = validateResearchQuestion(question)
      return db.$transaction(async tx => {
        const session = await tx.researchSession.create({
          data: {
            partnerId: partnerKey, viewerUserId: viewer, question: text, status: 'queued',
            mandateVersion: partner.currentMandateVersion, configurationVersionId: configuration.id
          }
        })
        await tx.researchMessage.create({ data: { sessionId: session.id, role: 'user', content: text } })
        return session
      })
    },
    async listViewerConversations(viewerUserId, partnerId) {
      const viewer = token(viewerUserId, 'viewer')
      const partnerKey = token(partnerId, 'partner id')
      return db.researchSession.findMany({
        where: { partnerId: partnerKey, viewerUserId: viewer },
        orderBy: { createdAt: 'desc' }, take: 100
      })
    },
    async admitScheduledResearch({
      ownerUserId, installationId, scheduleVersionId, occurrenceId, activityId, agent, question
    }) {
      const owner = token(ownerUserId, 'owner')
      token(scheduleVersionId, 'schedule version')
      const key = [
        token(installationId, 'installation'),
        token(occurrenceId, 'occurrence'),
        token(activityId, 'activity')
      ].join(':')
      if (key.length > 191) throw new ResearchPartnerInputError('Invalid admission key')
      const existing = await db.researchSession.findUnique({ where: { admissionKey: key } })
      if (existing) {
        if (existing.partnerId !== agent?.agentId || existing.viewerUserId) {
          throw new ResearchPartnerConflictError('Admission belongs to another agent')
        }
        return { session: existing, created: false }
      }
      const partner = await db.researchPartner.findFirst({
        where: { id: token(agent?.agentId, 'agent'), userId: owner, status: { not: 'archived' } }
      })
      if (!partner) throw new ResearchPartnerNotFoundError()
      const configuration = await db.agentConfigurationVersion.findFirst({
        where: { id: token(agent.configurationVersionId, 'configuration version'), partnerId: partner.id }
      })
      const mandate = await db.researchMandateVersion.findFirst({
        where: { id: token(agent.mandateVersionId, 'mandate version'), partnerId: partner.id }
      })
      if (!configuration || !mandate) throw new ResearchPartnerInputError('Scheduled agent reference is not valid')
      const text = validateResearchQuestion(question || mandate.content?.objective)
      const session = await db.$transaction(async tx => {
        const row = await tx.researchSession.create({
          data: {
            partnerId: partner.id, admissionKey: key, question: text, status: 'queued',
            mandateVersion: mandate.version, configurationVersionId: configuration.id
          }
        })
        await tx.researchMessage.create({ data: { sessionId: row.id, role: 'user', content: text } })
        return row
      })
      return { session, created: true }
    }
  }
}

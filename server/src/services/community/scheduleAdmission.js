/**
 * Queue one research session per owned agent for the current Eastern day.
 * A repeat returns the same session. This does not call a model or place an order.
 */
import { createHash } from 'node:crypto'
import prisma from '../../loaders/prisma.js'
import { createAgentDispatch } from '../researchPartner/agentDispatch.js'

const etDate = date => new Date(date).toLocaleDateString('en-CA', { timeZone: 'America/New_York' })

export function createScheduleAdmissionService({
  db = prisma,
  dispatch = createAgentDispatch(db),
  now = () => new Date()
} = {}) {
  return {
    async admitToday(userId) {
      const date = etDate(now())
      const partners = await db.researchPartner.findMany({
        where: { userId, status: { not: 'archived' }, currentConfigurationVersionId: { not: null } },
        take: 20
      })
      const admitted = []
      const installationId = createHash('sha256').update('owner:' + userId).digest('hex').slice(0, 32)
      for (const partner of partners) {
        const configuration = await db.agentConfigurationVersion.findFirst({
          where: { id: partner.currentConfigurationVersionId, partnerId: partner.id }
        })
        const mandate = await db.researchMandateVersion.findUnique({
          where: { partnerId_version: { partnerId: partner.id, version: partner.currentMandateVersion } }
        })
        if (!configuration || !mandate) continue
        const result = await dispatch.admitScheduledResearch({
          ownerUserId: userId,
          installationId,
          scheduleVersionId: 'owner-current',
          occurrenceId: date,
          activityId: partner.id,
          agent: {
            agentId: partner.id,
            configurationVersionId: configuration.id,
            mandateVersionId: mandate.id
          },
          question: mandate.content?.objective
        })
        admitted.push({
          partnerId: partner.id,
          sessionId: result.session.id,
          created: result.created,
          status: result.session.status
        })
      }
      return { date, admitted, executesAutomatically: false }
    }
  }
}

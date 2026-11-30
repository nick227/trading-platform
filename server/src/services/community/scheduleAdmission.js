/**
 * Admit one owner research session per agent for the current Eastern day,
 * then run it through the existing research session service.
 * A repeat finds the same session and does not call the model again.
 * This path does not place an order.
 */
import { createHash } from 'node:crypto'
import prisma from '../../loaders/prisma.js'
import { createAgentDispatch } from '../researchPartner/agentDispatch.js'
import { createResearchSessionService } from '../researchPartner/researchSession.js'

const etDate = date => new Date(date).toLocaleDateString('en-CA', { timeZone: 'America/New_York' })

async function executeOnce(db, sessions, userId, partnerId, session) {
  if (session.status !== 'queued') {
    return {
      status: session.status,
      answer: session.report && session.report.summary ? session.report.summary : null,
      executed: false
    }
  }
  try {
    const report = await sessions.run(userId, partnerId, session.id)
    return { status: 'completed', answer: report.summary, executed: true }
  } catch (err) {
    if (err.statusCode === 409) {
      const current = await db.researchSession.findFirst({
        where: { id: session.id, partnerId, viewerUserId: null }
      })
      return {
        status: current ? current.status : 'running',
        answer: current && current.report && current.report.summary ? current.report.summary : null,
        executed: false
      }
    }
    if (err.statusCode === 503) return { status: 'queued', answer: null, executed: false, researchEnabled: false }
    return { status: 'failed', answer: null, executed: false }
  }
}

export function createScheduleAdmissionService({
  db = prisma,
  dispatch = createAgentDispatch(db),
  sessions = createResearchSessionService({ db }),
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
      let researchEnabled = true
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
        const execution = await executeOnce(db, sessions, userId, partner.id, result.session)
        if (execution.researchEnabled === false) researchEnabled = false
        admitted.push({
          partnerId: partner.id,
          sessionId: result.session.id,
          created: result.created,
          status: execution.status,
          executed: execution.executed,
          answer: execution.answer
        })
      }
      return { date, admitted, executesAutomatically: false, paperOnly: true, researchEnabled }
    }
  }
}

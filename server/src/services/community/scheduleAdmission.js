/**
 * Admit due educational research on the fleet close clock.
 * The admission key is the installation, the session date, and the slot.
 * A later clock pass returns that session and does not call the model again.
 * This path does not place an order.
 */
import prisma from '../../loaders/prisma.js'
import { createAgentDispatch } from '../researchPartner/agentDispatch.js'
import { createResearchSessionService } from '../researchPartner/researchSession.js'
import { researchSlotDue } from './scheduleCadence.js'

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
    async admitDue({ userId = null, sessionDate = null } = {}) {
      const date = sessionDate || etDate(now())
      const installations = await db.programInstallation.findMany({
        where: {
          status: 'active',
          versionApprovedAt: { not: null },
          ...(userId ? { userId } : {})
        },
        take: 50
      })
      const admitted = []
      const seen = new Set()
      let researchEnabled = true
      for (const inst of installations) {
        const version = await db.scheduleVersion.findUnique({ where: { id: inst.pinnedVersionId } })
        const slots = version && version.manifest && Array.isArray(version.manifest.slots) ? version.manifest.slots : []
        const disabled = new Set(inst.customization && Array.isArray(inst.customization.disabledSlotKeys) ? inst.customization.disabledSlotKeys : [])
        for (const slot of slots) {
          if (disabled.has(slot.slotKey) || !researchSlotDue(slot, date)) continue
          const binding = inst.agentBindings && inst.agentBindings[slot.slotKey]
          const dispatchKey = inst.id + ':' + date + ':' + slot.slotKey
          if (!binding || seen.has(dispatchKey)) continue
          seen.add(dispatchKey)
          const partner = await db.researchPartner.findFirst({
            where: { id: binding.agentId, userId: inst.userId, status: { not: 'archived' } }
          })
          const configuration = partner && await db.agentConfigurationVersion.findFirst({
            where: { id: binding.configurationVersionId, partnerId: partner.id }
          })
          const mandate = partner && await db.researchMandateVersion.findFirst({
            where: { id: binding.mandateVersionId, partnerId: partner.id }
          })
          if (!partner || !configuration || !mandate) continue
          const result = await dispatch.admitScheduledResearch({
            ownerUserId: inst.userId,
            installationId: inst.id,
            scheduleVersionId: inst.pinnedVersionId,
            occurrenceId: date,
            activityId: slot.slotKey,
            agent: {
              agentId: partner.id,
              configurationVersionId: configuration.id,
              mandateVersionId: mandate.id
            },
            question: slot.title + '. ' + (mandate.content && mandate.content.objective ? mandate.content.objective : 'Review the published research topic.')
          })
          const execution = await executeOnce(db, sessions, inst.userId, partner.id, result.session)
          if (execution.researchEnabled === false) researchEnabled = false
          admitted.push({
            partnerId: partner.id,
            sessionId: result.session.id,
            installationId: inst.id,
            slotKey: slot.slotKey,
            created: result.created,
            status: execution.status,
            executed: execution.executed,
            answer: execution.answer
          })
        }
      }
      return { date, admitted, executesAutomatically: false, paperOnly: true, researchEnabled }
    },
    async admitToday(userId) {
      return this.admitDue({ userId })
    }
  }
}

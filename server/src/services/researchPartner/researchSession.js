
import prisma from '../../loaders/prisma.js'
import { createResearchUsageGovernor } from './usageGovernor.js'
import { createResearchPartnerEvidenceCollector } from './evidenceBridge.js'
import { defaultMandate, validateMandate, validateResearchQuestion } from './mandate.js'
import { executeQueuedResearch } from './researchExecution.js'
import { ResearchPartnerNotFoundError, ResearchPartnerConflictError } from './repository.js'


const FEEDBACK_CATEGORIES = new Set(['challenge', 'clarification', 'correction', 'additional_evidence'])
function validatedFeedback(input) {
  const content = validateResearchQuestion(input?.text)
  if (content.length > 2000 || !FEEDBACK_CATEGORIES.has(input?.category)) {
    const err = new Error('Invalid research feedback')
    err.statusCode = 400
    throw err
  }
  return { content, category: input.category }
}
const MAX_FINDINGS = 12
const bounded = (s, label, limit) => {
  if (typeof s !== 'string' || !s.trim() || s.length > limit) throw new Error('Invalid research report ' + label)
  return s.trim()
}
function strings(input, maxItems, maxChars, label) {
  if (!Array.isArray(input) || input.length > maxItems) throw new Error('Invalid report ' + label)
  return input.map(s => bounded(s, label, maxChars))
}
/** LLM references must resolve to actual sources in the supplied evidence snapshot. */
export function validateResearchReport(input, evidence = []) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new Error('Invalid research report')
  const sourceIds = new Set(evidence.map(s => s.id))
  if (!Array.isArray(input.findings) || input.findings.length > MAX_FINDINGS) throw new Error('Invalid research findings')
  const findings = input.findings.map(f => {
    const citations = strings(f?.evidenceIds || [], 10, 100, 'evidence ids')
    if (citations.some(id => !sourceIds.has(id))) throw new Error('Report references unavailable evidence')
    if (!['supported', 'challenged', 'inconclusive'].includes(f?.assessment)) throw new Error('Invalid finding assessment')
    return {
      claim: bounded(f.claim, 'claim', 500),
      assessment: citations.length ? f.assessment : 'inconclusive',
      reasoning: bounded(f.reasoning, 'reasoning', 1200),
      evidenceIds: citations
    }
  })
  return {
    summary: bounded(input.summary, 'summary', 3000),
    findings,
    uncertainties: strings(input.uncertainties || [], 12, 300, 'uncertainties'),
    followUpQuestions: strings(input.followUpQuestions || [], 10, 300, 'follow-ups'),
    evidence: evidence.map(s => ({
      id: s.id, source: s.source, title: s.title || null, url: s.url || null,
      quality: s.quality || 'unverified', publishedAt: s.publishedAt ?? null,
      availableAt: s.availableAt ?? null, contentHash: s.contentHash || null
    })),
    limitations: evidence.length ? [] : ['No independent external evidence was supplied; all findings are preliminary.']
  }
}

export function createResearchSessionService({
  db = prisma, governor = createResearchUsageGovernor(), provider = null,
  evidenceCollector = createResearchPartnerEvidenceCollector(), env = process.env
} = {}) {
  async function ownedPartner(userId, partnerId) {
    const partner = await db.researchPartner.findFirst({
      where: { id: partnerId, userId, status: { not: 'archived' } }
    })
    if (!partner) throw new ResearchPartnerNotFoundError()
    return partner
  }
  async function ownedSession(userId, partnerId, sessionId) {
    await ownedPartner(userId, partnerId)
    const session = await db.researchSession.findFirst({
      where: { id: sessionId, partnerId, viewerUserId: null }
    })
    if (!session) throw new ResearchPartnerNotFoundError()
    return session
  }
  return {
    async create(userId, partnerId, question) {
      const partner = await ownedPartner(userId, partnerId)
      const validated = validateResearchQuestion(question)
      return db.$transaction(async tx => {
        const session = await tx.researchSession.create({
          data: {
            partnerId, mandateVersion: partner.currentMandateVersion, question: validated, status: 'queued',
            ...(partner.currentConfigurationVersionId ? { configurationVersionId: partner.currentConfigurationVersionId } : {})
          }
        })
        await tx.researchMessage.create({ data: { sessionId: session.id, role: 'user', content: validated } })
        return session
      })
    },

    async addFeedback(userId, partnerId, sessionId, input) {
      const session = await ownedSession(userId, partnerId, sessionId)
      if (session.status !== 'completed') throw new ResearchPartnerConflictError('Feedback requires completed research')
      const feedback = validatedFeedback(input)
      return db.researchMessage.create({
        data: { sessionId, role: 'user', content: feedback.content,
          sources: { kind: 'feedback', category: feedback.category } }
      })
    },
    async createFollowUp(userId, partnerId, parentId, question) {
      const previous = await ownedSession(userId, partnerId, parentId)
      if (previous.status !== 'completed') throw new ResearchPartnerConflictError('Follow-up requires completed research')
      const partner = await ownedPartner(userId, partnerId)
      const text = validateResearchQuestion(question)
      return db.$transaction(async tx => {
        const child = await tx.researchSession.create({
          data: {
            partnerId, parentSessionId: parentId,
            mandateVersion: partner.currentMandateVersion, question: text, status: 'queued',
            ...(partner.currentConfigurationVersionId ? { configurationVersionId: partner.currentConfigurationVersionId } : {})
          }
        })
        await tx.researchMessage.create({
          data: { sessionId: child.id, role: 'user', content: text,
            sources: { kind: 'follow_up', parentSessionId: parentId } }
        })
        return child
      })
    },
    async list(userId, partnerId) {
      await ownedPartner(userId, partnerId)
      return db.researchSession.findMany({
        where: { partnerId, viewerUserId: null }, orderBy: { createdAt: 'desc' }, take: 100
      })
    },
    async get(userId, partnerId, sessionId) {
      const session = await ownedSession(userId, partnerId, sessionId)
      const messages = await db.researchMessage.findMany({ where: { sessionId }, orderBy: { createdAt: 'asc' } })
      return { ...session, messages }
    },
    async run(userId, partnerId, sessionId) {
      if (!governor.enabled()) {
        const err = new Error('Research Partner AI is not enabled')
        err.statusCode = 503
        throw err
      }
      const session = await ownedSession(userId, partnerId, sessionId)
      return executeQueuedResearch({
        db, governor, provider, evidenceCollector, env,
        billedUserId: userId, partnerId, session, audience: 'owner',
        loadContext: async () => {
          const mandate = await db.researchMandateVersion.findUnique({
            where: { partnerId_version: { partnerId, version: session.mandateVersion } }
          })
          if (!mandate) throw new Error('Pinned research mandate is missing')
          const configuration = session.configurationVersionId
            ? await db.agentConfigurationVersion.findFirst({
              where: { id: session.configurationVersionId, partnerId }
            })
            : null
          if (session.configurationVersionId && !configuration) throw new Error('Pinned agent configuration is missing')
          const previous = session.parentSessionId
            ? await db.researchSession.findFirst({
              where: { id: session.parentSessionId, partnerId, viewerUserId: null, status: 'completed' }
            })
            : null
          if (previous && previous.viewerUserId) throw new Error('Research history crossed a viewer boundary')
          if (session.parentSessionId && !previous) throw new Error('Earlier research unavailable')
          const previousFeedback = previous ? await db.researchMessage.findMany({
            where: { sessionId: previous.id, role: 'user' },
            orderBy: { createdAt: 'asc' }, take: 20
          }) : []
          return {
            mandateContent: mandate.content,
            configurationContent: configuration?.content,
            parentSessionId: previous?.id ?? null,
            priorResearch: previous ? {
              question: previous.question, summary: previous.report?.summary,
              findings: previous.report?.findings, mandateVersion: previous.mandateVersion
            } : null,
            priorFeedback: previousFeedback.filter(msg => msg.sources?.kind === 'feedback')
              .map(msg => ({ category: msg.sources.category, text: msg.content.slice(0, 2000) })),
            extraEvidence: [],
            validateReport: validateResearchReport
          }
        }
      })
    },
    async runPublished({ viewerUserId, partnerId, sessionId, publishedMandate, publishedConfiguration, publications = [] }) {
      if (!governor.enabled()) {
        const err = new Error('Research Partner AI is not enabled')
        err.statusCode = 503
        throw err
      }
      const session = await db.researchSession.findFirst({
        where: { id: sessionId, partnerId, viewerUserId, admissionKey: null }
      })
      if (!session || session.viewerUserId !== viewerUserId) throw new ResearchPartnerNotFoundError()
      const mandateContent = publishedMandate
        ? validateMandate(publishedMandate)
        : defaultMandate('Answer using only the published sources supplied with this question.')
      return executeQueuedResearch({
        db, governor, provider, evidenceCollector, env,
        billedUserId: viewerUserId, partnerId, session, audience: 'viewer',
        loadContext: async () => {
          const rows = await db.researchSession.findMany({
            where: { partnerId, viewerUserId, status: 'completed' },
            orderBy: { createdAt: 'desc' }, take: 5
          })
          const history = rows.filter(row => row.viewerUserId === viewerUserId && row.id !== session.id).slice(0, 4)
          return {
            mandateContent,
            configurationContent: publishedConfiguration || null,
            parentSessionId: null,
            priorResearch: null,
            priorFeedback: [],
            priorViewerResearch: history.map(row => ({
              question: row.question,
              summary: row.report && typeof row.report.summary === 'string' ? row.report.summary : ''
            })),
            extraEvidence: publications.slice(0, 5).map((item, index) => ({
              id: 'publication:' + (index + 1),
              source: 'public_research',
              title: String(item.headline || 'Published research').slice(0, 200),
              url: null,
              quality: 'published',
              content: String(item.summary || '').slice(0, 2000),
              publishedAt: null,
              availableAt: null,
              contentHash: null
            })),
            validateReport: validateResearchReport
          }
        }
      })
    }
  }
}

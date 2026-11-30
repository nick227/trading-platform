/** Publish research an existing platform bot or agent already completed. Creates neither. */
import { replayStoredResearchCycle } from '../ai/researchBundle.js'
import { buildPublicResearchPublication } from './profileDomain.js'

const SESSION_DATE = /^\d{4}-\d{2}-\d{2}$/

export function recordedResearchCopy(event) {
  const replayed = replayStoredResearchCycle(event)
  if (replayed.failure || !replayed.decision) return null
  const decision = replayed.decision
  const evaluations = Array.isArray(decision.symbolEvaluations) ? decision.symbolEvaluations : []
  const thesis = [decision.thesis, decision.summary, ...evaluations.map(row => row && row.thesis)]
    .find(text => typeof text === 'string' && text.trim())
  if (!thesis) return null
  const sessionDate = [decision.asOfSession, replayed.snapshot && replayed.snapshot.asOfSession]
    .find(value => SESSION_DATE.test(value || ''))
  if (!sessionDate) return null
  const lead = evaluations.find(row => row && row.symbol && row.action)
  return {
    sessionDate,
    headline: (lead ? `${lead.symbol} ${lead.action}` : thesis.trim()).slice(0, 240),
    summary: thesis.trim().slice(0, 8000)
  }
}

function sessionCopy(session) {
  if (!session || session.viewerUserId || session.status !== 'completed' || !session.report) return null
  const findings = Array.isArray(session.report.findings) ? session.report.findings : []
  const first = findings.find(item => item && (item.summary || item.claim || item.title))
  if (!first) return null
  const summary = String(first.summary || first.claim || first.title).trim()
  const headline = String(first.title || summary).trim()
  const completed = session.completedAt ? new Date(session.completedAt).toISOString().slice(0, 10) : ''
  if (!summary || !SESSION_DATE.test(completed)) return null
  return { sessionDate: completed, headline: headline.slice(0, 240), summary: summary.slice(0, 8000) }
}

async function publishOne(prismaClient, profile, sourceKind, sourceRecord, copy) {
  const prior = await prismaClient.publicResearchPublication.findFirst({
    where: { profileId: profile.id, sourceKind, sourceRefId: sourceRecord.id }
  })
  if (prior) return false
  const data = buildPublicResearchPublication({
    profile,
    publishedByUserId: profile.ownerUserId,
    sourceKind,
    sourceRecord,
    sessionDate: copy.sessionDate,
    headline: copy.headline,
    summary: copy.summary
  })
  await prismaClient.publicResearchPublication.create({ data })
  return true
}

export async function publishRecordedProfileResearch(prismaClient, profile, botId) {
  let published = 0
  const events = await prismaClient.botEvent.findMany({
    where: { botId, type: 'decision_made' },
    orderBy: { createdAt: 'desc' },
    take: 12
  })
  for (const event of events) {
    let copy = null
    try { copy = recordedResearchCopy(event) } catch { copy = null }
    if (copy && await publishOne(prismaClient, profile, 'bot_research_bundle', event, copy)) published += 1
  }
  if (!profile.researchPartnerId) return published
  const sessions = await prismaClient.researchSession.findMany({
    where: { partnerId: profile.researchPartnerId, viewerUserId: null, status: 'completed' },
    orderBy: { completedAt: 'desc' },
    take: 12
  })
  for (const session of sessions) {
    const copy = sessionCopy(session)
    if (copy && await publishOne(prismaClient, profile, 'research_session', session, copy)) published += 1
  }
  return published
}

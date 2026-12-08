/**
 * Research on one security, for its stock page: each public analyst's perspective (open thesis,
 * newest publication, dated events and checked expectations on that symbol), plus the macro
 * backdrop from the regime analyst. Public personalities only; research, not advice.
 */
import prisma from '../../loaders/prisma.js'
import { author, listPublications, visibleHandles } from './publications.js'
import { PERSONALITY_METHODOLOGIES } from './methodologies.js'

const AGENT = 'platform_agent'
const BACKDROP = 'victor'

const MISSING_ZERO_METRIC_KEY_RE = /^(net_sales|total_net_sales|net_revenue|total_revenues|operating_income|gross_profit|net_income|.*_revenue)$/i

export function normalizeReportedMetric(m) {
  if (!m || typeof m !== 'object') return m
  const key = String(m.metricKey ?? '')
  const label = String(m.label ?? '')
  let unit = m.unit
  if (unit !== 'PER_SHARE' && (/per[_\s-]?share/i.test(key) || /\bper\s+share\b/i.test(label))) {
    unit = 'PER_SHARE'
  }
  const num = Number(m.value)
  const isMissingPlaceholder = Number.isFinite(num) && num === 0 && (
    (unit === 'OTHER' && /revenue|sales|income|margin|ebitda|eps/i.test(`${key} ${label}`)) ||
    MISSING_ZERO_METRIC_KEY_RE.test(key)
  )
  return {
    ...m,
    unit,
    value: isMissingPlaceholder ? null : m.value,
    ...(isMissingPlaceholder ? { valueStatus: 'not_disclosed' } : {}),
  }
}

export async function symbolResearch(symbol, { prismaClient = prisma, today = null } = {}) {
  const sym = String(symbol ?? '').toUpperCase().trim()
  if (!/^[A-Z][A-Z0-9.-]{0,9}$/.test(sym)) return null
  const open = await visibleHandles(prismaClient)
  const handles = Object.keys(PERSONALITY_METHODOLOGIES).filter(h => open.has(h))
  const bodyOf = async e => (await prismaClient.researchLedgerRevision.findFirst({ where: { entryId: e.id, revision: e.currentRevision } }))?.body ?? {}
  const entries = handles.length ? await prismaClient.researchLedgerEntry.findMany({
    where: { ownerKind: AGENT, ownerId: { in: handles }, symbol: sym, kind: { in: ['thesis', 'watch_item', 'question'] } },
    orderBy: { createdAt: 'desc' }
  }) : []
  const publications = await listPublications({ symbol: sym, limit: 12 }, { prismaClient })

  const perspectives = []
  for (const h of handles) {
    const mine = entries.filter(e => e.ownerId === h)
    const pubs = publications.filter(p => p.author.handle === h)
    if (!mine.length && !pubs.length) continue
    const thesisRow = mine.find(e => e.kind === 'thesis' && ['active', 'investigating', 'forming'].includes(e.status)) ?? null
    const tb = thesisRow ? await bodyOf(thesisRow) : null
    const events = []
    for (const w of mine.filter(e => e.kind === 'watch_item' && e.status !== 'cancelled')) {
      const b = await bodyOf(w)
      events.push({ id: w.id, title: w.title, date: w.eventDate, dateBasis: w.eventDateBasis ?? null, status: w.status, expectation: b.expectation ?? null, check: b.check ?? null, grade: b.grade ?? null })
    }
    events.sort((a, b) => String(a.date ?? '').localeCompare(String(b.date ?? '')))
    const questions = []
    for (const q of mine.filter(e => e.kind === 'question' && ['open', 'investigating'].includes(e.status))) questions.push({ id: q.id, question: (await bodyOf(q)).question ?? q.title, due: q.dueSession })
    perspectives.push({
      author: author(h),
      thesis: thesisRow ? { id: thesisRow.id, title: thesisRow.title, status: thesisRow.status, statement: tb.statement ?? null, conviction: typeof tb.conviction === 'number' ? tb.conviction : null,
        convictionBasis: tb.convictionBasis ?? null, reviewBy: thesisRow.dueSession, wrongIf: tb.invalidationConditions ?? [], since: thesisRow.openedSession,
        dossier: tb.dossier?.recordKind === 'factual_company_dossier' ? {
          recordKind: 'factual_company_dossier',
          lastAccession: tb.dossier.lastAccession ?? null,
          lastFilingDate: tb.dossier.lastFilingDate ?? null,
          verifiedFacts: Array.isArray(tb.dossier.verifiedFacts) ? tb.dossier.verifiedFacts : [],
          reportedMetrics: Array.isArray(tb.dossier.reportedMetrics) ? tb.dossier.reportedMetrics.map(normalizeReportedMetric) : [],
          managementStatements: Array.isArray(tb.dossier.managementStatements) ? tb.dossier.managementStatements : [],
          disclosedRisks: Array.isArray(tb.dossier.disclosedRisks) ? tb.dossier.disclosedRisks : [],
          macroObservations: Array.isArray(tb.dossier.macroObservations) ? tb.dossier.macroObservations : [],
          industryComparisons: Array.isArray(tb.dossier.industryComparisons) ? tb.dossier.industryComparisons : [],
          quantFindings: Array.isArray(tb.dossier.quantFindings) ? tb.dossier.quantFindings : []
        } : null } : null,
      publication: pubs[0] ?? null, publications: pubs.length, events, questions
    })
  }

  let backdrop = null
  if (open.has(BACKDROP)) {
    const [o] = await prismaClient.researchLedgerEntry.findMany({ where: { ownerKind: AGENT, ownerId: BACKDROP, kind: 'outlook' }, orderBy: { createdAt: 'desc' }, take: 1 })
    const b = o ? await bodyOf(o) : null
    if (b?.stance) backdrop = { author: author(BACKDROP), stance: b.stance, posture: b.posture ?? null, session: o.openedSession }
  }
  return { symbol: sym, perspectives, publications, backdrop, today }
}

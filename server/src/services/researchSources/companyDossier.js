/**
 * CR2: Persistent Factual Company Dossiers & Bounded Research Memory Loader.
 *
 * Uses existing ResearchLedgerEntry (kind: 'thesis', naturalKey: 'dossier:<handle>:<symbol>'),
 * ResearchLedgerRevision (append-only with expectedRevision concurrency protection),
 * ResearchLedgerEvidence, and ResearchLedgerLink.
 *
 * Strictly separates:
 *   - Verified source evidence & factual dossier items
 *   - Management statements / guidance
 *   - Historical AI interpretations (never treated as authoritative evidence)
 *   - Unresolved questions
 */
import prisma from '../../loaders/prisma.js'
import { createEntry, linkEntries, reviseEntry } from '../researchLedger/ledger.js'

const OWNER_KIND = 'platform_agent'

export function dossierNaturalKey(handle, symbol) {
  return `dossier:${String(handle).toLowerCase()}:${String(symbol).toUpperCase()}`
}

function dedupeDossierItems(items = [], max = 12) {
  const seen = new Set()
  const out = []
  for (const item of items) {
    if (!item?.text) continue
    const key = `${item.accession || ''}:${item.text.toLowerCase().slice(0, 80)}`
    if (seen.has(key)) continue
    seen.add(key)
    out.push(item)
    if (out.length >= max) break
  }
  return out
}

/**
 * Loads prior factual dossier, historical findings, verified source evidence,
 * and unresolved questions for (handle, symbol) up to asOfSession, within bounded size.
 */
export async function loadCompanyResearchContext({
  handle,
  symbol,
  asOfSession,
  prismaClient = prisma,
  maxContextChars = 3500
}) {
  const sym = String(symbol ?? '').toUpperCase().trim()
  const naturalKey = dossierNaturalKey(handle, sym)

  const dossierEntry = await prismaClient?.researchLedgerEntry?.findUnique?.({
    where: { naturalKey }
  }).catch(() => null)

  const dossierRevision = dossierEntry
    ? await prismaClient?.researchLedgerRevision?.findFirst?.({
        where: { entryId: dossierEntry.id, revision: dossierEntry.currentRevision }
      }).catch(() => null)
    : null

  const rawFindings = await prismaClient?.researchLedgerEntry?.findMany?.({
    where: {
      ownerKind: OWNER_KIND,
      ownerId: handle,
      symbol: sym,
      kind: 'finding',
      status: 'published'
    },
    orderBy: [{ openedSession: 'desc' }, { createdAt: 'desc' }],
    take: 5
  }).catch(() => []) ?? []

  const historicalFindings = []
  for (const f of rawFindings.filter(r => !asOfSession || r.openedSession <= asOfSession).slice(0, 3)) {
    const rev = await prismaClient?.researchLedgerRevision?.findFirst?.({
      where: { entryId: f.id, revision: f.currentRevision }
    }).catch(() => null)
    historicalFindings.push({
      id: f.id,
      session: f.openedSession,
      title: f.title,
      claim: rev?.body?.claim ?? '',
      basis: rev?.body?.basis ?? ''
    })
  }

  const rawEvidence = await prismaClient?.researchLedgerEvidence?.findMany?.({
    where: {
      ownerKind: OWNER_KIND,
      ownerId: handle,
      sourceKind: 'filing',
      evidenceClass: 'measured'
    },
    orderBy: { createdAt: 'desc' },
    take: 25
  }).catch(() => []) ?? []

  const verifiedEvidence = rawEvidence
    .filter(e => String(e.title ?? '').toUpperCase().startsWith(`${sym} `) && (!asOfSession || e.session <= asOfSession))
    .slice(0, 3)
    .map(e => ({
      id: e.id,
      accession: e.sourceRef,
      title: e.title,
      session: e.session,
      excerpt: String(e.summary || e.provenance?.evidenceExcerpt || '').slice(0, 450)
    }))

  const rawQuestions = await prismaClient?.researchLedgerEntry?.findMany?.({
    where: {
      ownerKind: OWNER_KIND,
      ownerId: handle,
      symbol: sym,
      kind: 'question',
      status: { in: ['open', 'investigating'] }
    },
    orderBy: { createdAt: 'desc' },
    take: 5
  }).catch(() => []) ?? []

  const unresolvedQuestions = []
  for (const q of rawQuestions.filter(r => !asOfSession || r.openedSession <= asOfSession).slice(0, 5)) {
    const rev = await prismaClient?.researchLedgerRevision?.findFirst?.({
      where: { entryId: q.id, revision: q.currentRevision }
    }).catch(() => null)
    unresolvedQuestions.push({
      id: q.id,
      session: q.openedSession,
      question: rev?.body?.question ?? q.title
    })
  }

  const dossier = dossierRevision?.body?.dossier ?? null
  const lines = []

  if (dossier?.verifiedFacts?.length) {
    lines.push('=== FACTUAL COMPANY DOSSIER (PRIOR VERIFIED FACTS) ===')
    for (const f of dossier.verifiedFacts.slice(0, 6)) {
      lines.push(`- [VERIFIED_FACT${f.accession ? ` ${f.accession}` : ''}] ${f.text}`)
    }
  }
  if (dossier?.managementStatements?.length) {
    lines.push('=== PRIOR MANAGEMENT STATEMENTS (UNVERIFIED CLAIMS / GUIDANCE) ===')
    for (const m of dossier.managementStatements.slice(0, 5)) {
      lines.push(`- [MANAGEMENT_STATEMENT${m.accession ? ` ${m.accession}` : ''}] ${m.text}`)
    }
  }
  if (verifiedEvidence.length) {
    lines.push('=== PRIOR VERIFIED SOURCE EVIDENCE EXCERPTS ===')
    for (const ev of verifiedEvidence) {
      lines.push(`- [VERIFIED_SOURCE_EVIDENCE ${ev.title} (${ev.accession})] ${ev.excerpt}`)
    }
  }
  if (historicalFindings.length) {
    lines.push('=== HISTORICAL AI INTERPRETATIONS (NOT AUTHORITATIVE EVIDENCE) ===')
    for (const h of historicalFindings) {
      lines.push(`- [HISTORICAL_AI_INTERPRETATION ${h.session}] ${h.title}: ${String(h.claim).slice(0, 220)}`)
    }
  }
  if (unresolvedQuestions.length) {
    lines.push('=== UNRESOLVED RESEARCH QUESTIONS ===')
    for (const q of unresolvedQuestions) {
      lines.push(`- [UNRESOLVED_QUESTION ${q.id}] ${q.question}`)
    }
  }

  const rawText = lines.join('\n')
  const contextText = rawText.length > maxContextChars ? `${rawText.slice(0, maxContextChars - 3)}...` : rawText

  return {
    dossierEntry,
    dossier,
    historicalFindings,
    verifiedEvidence,
    unresolvedQuestions,
    contextText
  }
}

/**
 * Creates or appends an append-only revision to the company's factual dossier
 * with expectedRevision optimistic concurrency protection.
 */
export async function upsertCompanyDossier({
  handle,
  symbol,
  session,
  draft,
  evidenceItems = [],
  evidenceIds = [],
  prismaClient = prisma
}) {
  const sym = String(symbol ?? '').toUpperCase().trim()
  const naturalKey = dossierNaturalKey(handle, sym)
  const primaryAcc = draft.accession || evidenceItems[0]?.accession || null
  const primaryDate = evidenceItems[0]?.filingDate || session

  const newFacts = [
    ...(Array.isArray(draft.verifiedFacts) ? draft.verifiedFacts : []),
    ...(Array.isArray(draft.financialChanges) ? draft.financialChanges : []),
    ...(Array.isArray(draft.factualContext) ? draft.factualContext : [])
  ].map(t => ({ text: String(t).trim().slice(0, 300), accession: primaryAcc, period: primaryDate }))

  const newMgmt = [
    ...(Array.isArray(draft.managementStatements) ? draft.managementStatements : []),
    ...(Array.isArray(draft.managementExplanations) ? draft.managementExplanations : [])
  ].map(t => ({ text: String(t).trim().slice(0, 300), accession: primaryAcc, period: primaryDate, status: 'open' }))

  const newInterp = [{
    text: String(draft.summary || draft.title || '').trim().slice(0, 300),
    accession: primaryAcc,
    period: session
  }]

  const existing = await prismaClient?.researchLedgerEntry?.findUnique?.({
    where: { naturalKey }
  }).catch(() => null)

  if (!existing) {
    const dossier = {
      recordKind: 'factual_company_dossier',
      lastAccession: primaryAcc,
      lastFilingDate: primaryDate,
      verifiedFacts: dedupeDossierItems(newFacts, 12),
      managementStatements: dedupeDossierItems(newMgmt, 10),
      historicalInterpretations: dedupeDossierItems(newInterp, 8)
    }
    const { entry } = await createEntry({
      ownerKind: OWNER_KIND,
      ownerId: handle,
      kind: 'thesis',
      status: 'investigating',
      session,
      actor: 'model',
      title: `${sym} Factual Company Dossier`,
      symbol: sym,
      naturalKey,
      body: {
        statement: String(draft.summary || draft.title || `${sym} cumulative company dossier`).slice(0, 600),
        invalidationConditions: ['Material financial restatement or contradictory SEC filing evidence'],
        expectedCatalysts: [],
        assumptions: [],
        dossier
      }
    }, { prismaClient })

    for (const evidenceId of evidenceIds) {
      await linkEntries({
        fromEntryId: entry.id,
        evidenceId,
        relation: 'supports',
        session,
        note: `Dossier evidence (${primaryAcc || sym})`
      }, { prismaClient }).catch(() => null)
    }
    return { entry, revision: 1, created: true }
  }

  const latestRev = await prismaClient?.researchLedgerRevision?.findFirst?.({
    where: { entryId: existing.id, revision: existing.currentRevision }
  }).catch(() => null)
  const prevDossier = latestRev?.body?.dossier ?? {}

  const mergedDossier = {
    recordKind: 'factual_company_dossier',
    lastAccession: primaryAcc || prevDossier.lastAccession || null,
    lastFilingDate: primaryDate || prevDossier.lastFilingDate || null,
    verifiedFacts: dedupeDossierItems([...newFacts, ...(prevDossier.verifiedFacts ?? [])], 12),
    managementStatements: dedupeDossierItems([...newMgmt, ...(prevDossier.managementStatements ?? [])], 10),
    historicalInterpretations: dedupeDossierItems([...newInterp, ...(prevDossier.historicalInterpretations ?? [])], 8)
  }

  const { entry, revision } = await reviseEntry({
    entryId: existing.id,
    expectedRevision: existing.currentRevision,
    session,
    actor: 'model',
    status: existing.status === 'forming' ? 'investigating' : existing.status,
    body: {
      statement: String(draft.summary || latestRev?.body?.statement || `${sym} cumulative company dossier`).slice(0, 600),
      dossier: mergedDossier
    },
    reason: `Cumulative update from ${primaryAcc || session}`
  }, { prismaClient })

  for (const evidenceId of evidenceIds) {
    await linkEntries({
      fromEntryId: entry.id,
      evidenceId,
      relation: 'supports',
      session,
      note: `Dossier update (${primaryAcc || sym})`
    }, { prismaClient }).catch(() => null)
  }

  return { entry, revision, created: false }
}

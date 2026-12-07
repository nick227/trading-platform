/**
 * CR2 & CR3: Persistent Factual Company Dossiers, Normalized Financial Metric History,
 * Restatement Detection & Management Statement Tracking.
 *
 * Uses existing ResearchLedgerEntry (kind: 'thesis', naturalKey: 'dossier:<handle>:<symbol>'),
 * ResearchLedgerRevision (append-only with expectedRevision concurrency protection),
 * ResearchLedgerEvidence, and ResearchLedgerLink.
 */
import prisma from '../../loaders/prisma.js'
import { createEntry, linkEntries, reviseEntry } from '../researchLedger/ledger.js'
import { sha256Hex } from './sourceSecurity.js'

const OWNER_KIND = 'platform_agent'

export const VALID_PERIOD_TYPES = Object.freeze(['quarter', 'ytd', 'annual', 'point_in_time'])
export const VALID_METRIC_UNITS = Object.freeze(['USD_M', 'USD_B', 'USD_K', 'USD', 'PCT', 'PER_SHARE', 'COUNT', 'OTHER'])
export const VALID_ACCOUNTING_BASES = Object.freeze(['gaap', 'non_gaap', 'operational', 'guidance'])
export const VALID_STATEMENT_STATUSES = Object.freeze(['open', 'confirmed', 'revised', 'missed', 'withdrawn', 'superseded', 'indeterminate'])
export const VALID_RISK_STATUSES = Object.freeze(['new', 'escalated', 'quantified', 'unchanged', 'superseded', 'omitted_unverified'])

export function makeRiskId(title) {
  return `risk_${sha256Hex(String(title ?? '').toLowerCase().trim()).slice(0, 8)}`
}

function mergeDisclosedRisks({ incoming = [], existing = [], accession = null, period = null }) {
  const byId = new Map()
  for (const r of existing) {
    if (!r?.title) continue
    const id = r.riskId || makeRiskId(r.title)
    // Omitted disclosures must NEVER be marked resolved without explicit evidence
    const nextStatus = r.status === 'superseded' ? 'superseded' : 'omitted_unverified'
    byId.set(id, { ...r, riskId: id, status: nextStatus })
  }
  for (const r of incoming) {
    if (!r?.title) continue
    const title = String(r.title).trim().slice(0, 240)
    const id = r.riskId || makeRiskId(title)
    const prev = byId.get(id)
    const status = VALID_RISK_STATUSES.includes(r.status) ? r.status : (prev ? 'escalated' : 'new')
    byId.set(id, {
      riskId: id,
      category: r.category ? String(r.category).trim().slice(0, 60) : (prev?.category ?? 'operational'),
      title,
      status,
      quantifiedExposure: r.quantifiedExposure ? String(r.quantifiedExposure).trim().slice(0, 160) : (prev?.quantifiedExposure ?? null),
      accession: accession || prev?.accession || null,
      period: period || prev?.period || null,
      citedRef: r.citedRef ? String(r.citedRef).trim().slice(0, 20) : null
    })
  }
  return [...byId.values()].slice(-15)
}

function mergeMacroObservations({ incoming = [], existing = [] }) {
  const byKey = new Map()
  for (const m of existing) {
    if (!m?.seriesId || !m?.observationDate) continue
    byKey.set(`${m.seriesId}:${m.observationDate}`, { ...m })
  }
  for (const m of incoming) {
    if (!m?.seriesId || !m?.observationDate) continue
    const key = `${m.seriesId}:${m.observationDate}`
    const prev = byKey.get(key)
    let revisionStatus = m.revisionStatus || 'initial'
    let priorVintageValue = m.priorVintageValue ?? null
    if (prev && prev.value != null && m.value != null) {
      if (Math.abs(Number(prev.value) - Number(m.value)) > 1e-6) {
        revisionStatus = 'revised'
        priorVintageValue = Number(prev.value)
      } else {
        revisionStatus = 'unchanged'
      }
    }
    byKey.set(key, {
      seriesId: String(m.seriesId).trim().slice(0, 48),
      releaseKey: m.releaseKey ? String(m.releaseKey).trim().slice(0, 80) : null,
      observationDate: String(m.observationDate).trim().slice(0, 20),
      releaseDate: m.releaseDate ? String(m.releaseDate).trim().slice(0, 20) : null,
      vintageDate: m.vintageDate ? String(m.vintageDate).trim().slice(0, 20) : null,
      revisionStatus,
      value: m.value != null && Number.isFinite(Number(m.value)) ? Number(m.value) : null,
      priorValue: m.priorValue != null && Number.isFinite(Number(m.priorValue)) ? Number(m.priorValue) : null,
      priorVintageValue,
      deltaAbs: m.deltaAbs != null && Number.isFinite(Number(m.deltaAbs)) ? Number(m.deltaAbs) : null,
      deltaPct: m.deltaPct != null && Number.isFinite(Number(m.deltaPct)) ? Number(m.deltaPct) : null,
      bpsChange: m.bpsChange != null && Number.isFinite(Number(m.bpsChange)) ? Number(m.bpsChange) : null,
      unit: m.unit ? String(m.unit).trim().slice(0, 40) : null,
      sourceKind: m.sourceKind ? String(m.sourceKind).trim().slice(0, 40) : null,
      citedRef: m.citedRef ? String(m.citedRef).trim().slice(0, 20) : null
    })
  }
  return [...byKey.values()].slice(-30)
}

function mergeIndustryComparisons({ incoming = [], existing = [] }) {
  const byKey = new Map()
  for (const c of existing) {
    if (!c?.industryKey || !c?.metricKey) continue
    byKey.set(`${c.industryKey}:${c.metricKey}`, { ...c })
  }
  for (const c of incoming) {
    if (!c?.industryKey || !c?.metricKey) continue
    byKey.set(`${c.industryKey}:${c.metricKey}`, { ...c })
  }
  return [...byKey.values()].slice(-15)
}

function mergeQuantFindings({ incoming = [], existing = [] }) {
  const byKey = new Map()
  for (const q of existing) {
    if (!q?.quantEventKey) continue
    byKey.set(q.quantEventKey, { ...q })
  }
  for (const q of incoming) {
    if (!q?.quantEventKey) continue
    byKey.set(q.quantEventKey, { ...q })
  }
  return [...byKey.values()].slice(-20)
}
export const VALID_STATEMENT_CATEGORIES = Object.freeze(['guidance', 'capital_allocation', 'operational', 'risk_outlook', 'executive'])

export function dossierNaturalKey(handle, symbol) {
  return `dossier:${String(handle).toLowerCase()}:${String(symbol).toUpperCase()}`
}

export function makeStatementId(text, accession = '') {
  return `stmt_${sha256Hex(`${accession}:${String(text ?? '').toLowerCase().trim()}`).slice(0, 8)}`
}

export function inferComparablePriorPeriod(fiscalPeriod) {
  const fp = String(fiscalPeriod ?? '').trim()
  const qMatch = fp.match(/^Q([1-4])\s+(20\d\d)$/i)
  if (qMatch) return `Q${qMatch[1]} ${Number(qMatch[2]) - 1}`
  const fyMatch = fp.match(/^FY\s*(20\d\d)$/i)
  if (fyMatch) return `FY${Number(fyMatch[1]) - 1}`
  const ytdMatch = fp.match(/^([369]M)\s+(20\d\d)$/i)
  if (ytdMatch) return `${ytdMatch[1].toUpperCase()} ${Number(ytdMatch[2]) - 1}`
  return null
}

function normalizeUnit(rawUnit) {
  const u = String(rawUnit ?? '').trim()
  if (VALID_METRIC_UNITS.includes(u)) return u
  const low = u.toLowerCase()
  if (low === 'billion' || low === 'usd_billion' || low === 'b' || low === '$b') return 'USD_B'
  if (low === 'million' || low === 'usd_million' || low === 'm' || low === '$m') return 'USD_M'
  if (low === 'thousand' || low === 'k' || low === '$k') return 'USD_K'
  if (low === 'usd' || low === 'dollars') return 'USD'
  if (low === '%' || low === 'pct' || low === 'percent' || low === 'percentage') return 'PCT'
  if (low === 'per_share' || low === 'eps') return 'PER_SHARE'
  if (low === 'count' || low === 'shares') return 'COUNT'
  return 'OTHER'
}

export function normalizeReportedMetric(raw, { accession = null } = {}) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  const metricKey = String(raw.metricKey ?? raw.key ?? raw.metric ?? raw.name ?? raw.label ?? '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 64)
  const fiscalPeriod = String(raw.fiscalPeriod ?? raw.period ?? raw.normalizedFiscalPeriod ?? '').trim().slice(0, 40)
  const value = Number(raw.value)
  if (!metricKey || !fiscalPeriod || !Number.isFinite(value)) return null

  const periodType = VALID_PERIOD_TYPES.includes(raw.periodType) ? raw.periodType : 'quarter'
  const unit = normalizeUnit(raw.unit)
  const rawBasis = String(raw.accountingBasis ?? 'gaap').toLowerCase().replace(/[\s-]+/g, '_')
  const accountingBasis = VALID_ACCOUNTING_BASES.includes(rawBasis) ? rawBasis : 'gaap'
  const currency = raw.currency ? String(raw.currency).trim().toUpperCase().slice(0, 10) : (unit.startsWith('USD') || unit === 'PER_SHARE' ? 'USD' : null)

  return {
    metricKey,
    label: String(raw.label || metricKey).trim().slice(0, 100),
    fiscalPeriod,
    periodType,
    comparablePriorPeriod: raw.comparablePriorPeriod ? String(raw.comparablePriorPeriod).trim().slice(0, 40) : inferComparablePriorPeriod(fiscalPeriod),
    value: Math.round(value * 10000) / 10000,
    unit,
    currency,
    accountingBasis,
    isRestated: Boolean(raw.isRestated),
    ...(raw.restatedFromValue != null && Number.isFinite(Number(raw.restatedFromValue))
      ? { restatedFromValue: Math.round(Number(raw.restatedFromValue) * 10000) / 10000 }
      : {}),
    accession: raw.accession ? String(raw.accession).trim().slice(0, 40) : accession,
    citedRef: raw.citedRef ? String(raw.citedRef).trim().slice(0, 20) : null
  }
}

function mergeReportedMetrics(incoming = [], existing = []) {
  const map = new Map()
  // Seed existing first (oldest -> newest order preserved cleanly when overwritten/restated)
  for (const m of existing) {
    if (!m?.metricKey || !m?.fiscalPeriod) continue
    const k = `${m.metricKey}|${m.fiscalPeriod}|${m.accountingBasis || 'gaap'}`
    map.set(k, m)
  }
  for (const m of incoming) {
    if (!m?.metricKey || !m?.fiscalPeriod) continue
    const k = `${m.metricKey}|${m.fiscalPeriod}|${m.accountingBasis || 'gaap'}`
    const prev = map.get(k)
    if (prev && prev.accession && m.accession && prev.accession !== m.accession && prev.unit === m.unit && Math.abs(prev.value - m.value) > 0.0001) {
      // Later filing restated or updated a previously recorded period's value
      map.set(k, {
        ...m,
        isRestated: true,
        restatedFromValue: prev.value
      })
    } else {
      map.set(k, m)
    }
  }
  return [...map.values()].slice(-20)
}

function dedupeDossierItems(items = [], max = 12) {
  const seen = new Set()
  const out = []
  for (const item of items) {
    if (!item?.text) continue
    const key = item.statementId || `${item.accession || ''}:${item.text.toLowerCase().slice(0, 80)}`
    if (seen.has(key)) continue
    seen.add(key)
    out.push(item)
    if (out.length >= max) break
  }
  return out
}

function mergeManagementStatements({ incoming = [], updates = [], existing = [], accession = null }) {
  const byId = new Map()
  for (const s of existing) {
    if (!s?.text) continue
    const id = s.statementId || makeStatementId(s.text, s.accession || '')
    byId.set(id, { ...s, statementId: id, status: VALID_STATEMENT_STATUSES.includes(s.status) ? s.status : 'open' })
  }
  for (const u of updates) {
    if (!u?.statementId || !VALID_STATEMENT_STATUSES.includes(u.newStatus)) continue
    const prev = byId.get(u.statementId)
    if (prev) {
      byId.set(u.statementId, {
        ...prev,
        status: u.newStatus,
        resolutionNote: u.note ? String(u.note).trim().slice(0, 240) : prev.resolutionNote,
        resolvedByAccession: accession || prev.resolvedByAccession
      })
    }
  }
  const merged = [...incoming, ...byId.values()]
  return dedupeDossierItems(merged, 15)
}

/**
 * Loads prior factual dossier, normalized reported metrics, management statements,
 * historical findings, verified source evidence, and unresolved questions up to asOfSession.
 */
export async function loadCompanyResearchContext({
  handle,
  symbol,
  asOfSession,
  followUpForms = [],
  prismaClient = prisma,
  maxContextChars = 4200
}) {
  const sym = String(symbol ?? '').toUpperCase().trim()
  const naturalKey = dossierNaturalKey(handle, sym)

  const dossierEntry = await prismaClient?.researchLedgerEntry?.findUnique?.({
    where: { naturalKey }
  }).catch(() => null)

  let dossierRevision = null
  if (dossierEntry) {
    const revList = await prismaClient?.researchLedgerRevision?.findMany?.({
      where: { entryId: dossierEntry.id },
      orderBy: { revision: 'desc' }
    }).catch(() => []) ?? []
    dossierRevision = revList.find(r => !asOfSession || !r.session || r.session <= asOfSession)
      ?? (await prismaClient?.researchLedgerRevision?.findFirst?.({
          where: { entryId: dossierEntry.id, revision: dossierEntry.currentRevision }
        }).catch(() => null))
  }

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
      excerpt: String(e.summary || e.provenance?.evidenceExcerpt || '').slice(0, 400)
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
  const formHints = (Array.isArray(followUpForms) ? followUpForms : []).map(f => String(f).toUpperCase())
  for (const q of rawQuestions.filter(r => !asOfSession || r.openedSession <= asOfSession)) {
    const rev = await prismaClient?.researchLedgerRevision?.findFirst?.({
      where: { entryId: q.id, revision: q.currentRevision }
    }).catch(() => null)
    const method = String(rev?.body?.method ?? '')
    const matchesForm = formHints.length === 0 || !/Follow-up sources:/i.test(method) || formHints.some(f => method.toUpperCase().includes(f))
    if (!matchesForm) continue
    unresolvedQuestions.push({
      id: q.id,
      session: q.openedSession,
      question: rev?.body?.question ?? q.title,
      method
    })
    if (unresolvedQuestions.length >= 5) break
  }

  const dossier = dossierRevision?.body?.dossier ?? null
  const lines = []

  if (dossier?.reportedMetrics?.length) {
    lines.push('=== PRIOR REPORTED FINANCIAL METRICS (SOURCE-BACKED, NORMALIZED) ===')
    for (const m of dossier.reportedMetrics.slice(-10)) {
      const restateTag = m.isRestated ? ` [RESTATED from ${m.restatedFromValue}]` : ''
      lines.push(`- [METRIC ${m.metricKey}] ${m.label}: ${m.value} ${m.unit} (${m.fiscalPeriod}, ${m.periodType}, ${m.accountingBasis}, src=${m.accession || 'filing'})${restateTag}`)
    }
  }
  if (dossier?.verifiedFacts?.length) {
    lines.push('=== FACTUAL COMPANY DOSSIER (PRIOR VERIFIED FACTS) ===')
    for (const f of dossier.verifiedFacts.slice(0, 5)) {
      lines.push(`- [VERIFIED_FACT${f.accession ? ` ${f.accession}` : ''}] ${f.text}`)
    }
  }
  if (dossier?.managementStatements?.length) {
    lines.push('=== PRIOR MANAGEMENT STATEMENTS (TRACK STATUS: open|confirmed|revised|missed|withdrawn|superseded) ===')
    for (const m of dossier.managementStatements.slice(0, 6)) {
      const id = m.statementId || makeStatementId(m.text, m.accession || '')
      lines.push(`- [MANAGEMENT_STATEMENT id=${id} status=${m.status || 'open'}${m.targetPeriod ? ` target=${m.targetPeriod}` : ''}] ${m.text}`)
    }
  }
  if (dossier?.disclosedRisks?.length) {
    lines.push('=== PRIOR DISCLOSED RISKS (OMITTED != RESOLVED) ===')
    for (const r of dossier.disclosedRisks.slice(0, 8)) {
      lines.push(`- [DISCLOSED_RISK id=${r.riskId} status=${r.status}${r.quantifiedExposure ? ` exposure=${r.quantifiedExposure}` : ''}] ${r.title}`)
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
      lines.push(`- [HISTORICAL_AI_INTERPRETATION ${h.session}] ${h.title}: ${String(h.claim).slice(0, 200)}`)
    }
  }
  if (dossier?.macroObservations?.length) {
    lines.push('=== PRIOR MACRO OBSERVATIONS & VINTAGES ===')
    for (const m of dossier.macroObservations.slice(-12)) {
      const valStr = m.value != null ? `${m.value} ${m.unit || ''}`.trim() : 'text release'
      const revStr = m.revisionStatus === 'revised' && m.priorVintageValue != null
        ? `REVISED from ${m.priorVintageValue}`
        : (m.revisionStatus || 'initial')
      lines.push(`- ${m.seriesId} (${m.observationDate}, release ${m.releaseDate || 'n/a'}, vintage ${m.vintageDate || 'n/a'}): ${valStr} [${revStr}]`)
    }
  }
  if (dossier?.industryComparisons?.length) {
    lines.push('=== PRIOR INDUSTRY PEER COMPARISONS ===')
    for (const c of dossier.industryComparisons.slice(-10)) {
      lines.push(`- ${c.industryKey} ${c.metricKey} [${c.comparabilityBasis || 'comparable'}]: leader ${c.leaderSymbol}=${c.leaderValue} vs laggard ${c.laggardSymbol}=${c.laggardValue} (spread ${c.spread} ${c.unit || ''})`)
    }
  }
  if (dossier?.quantFindings?.length) {
    lines.push('=== PRIOR ALPHA ENGINE QUANTITATIVE RESULTS ===')
    for (const q of dossier.quantFindings.slice(-10)) {
      lines.push(`- ${q.quantEventKey} (${q.eventKind}): verdict=${q.verdict}, period=${q.studyPeriod}, n=${q.sampleSize ?? 'n/a'}${q.isNegativeResult ? ' [NEGATIVE/REFUTED]' : ''}`)
    }
  }
  if (unresolvedQuestions.length) {
    lines.push('=== UNRESOLVED RESEARCH QUESTIONS ===')
    for (const q of unresolvedQuestions) {
      lines.push(`- [UNRESOLVED_QUESTION id=${q.id}] ${q.question}${q.method ? ` (${q.method})` : ''}`)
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
 * with expectedRevision optimistic concurrency protection, normalized metric history,
 * restatement detection, and management statement lifecycle tracking.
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

  const newMetrics = (Array.isArray(draft.reportedMetrics) ? draft.reportedMetrics : [])
    .map(m => {
      const refAcc = m?.citedRef ? (evidenceItems.find(e => e.ref === m.citedRef)?.accession || primaryAcc) : primaryAcc
      return normalizeReportedMetric(m, { accession: refAcc })
    })
    .filter(Boolean)

  const rawMgmt = Array.isArray(draft.managementStatements) && draft.managementStatements.length > 0
    ? draft.managementStatements
    : (Array.isArray(draft.managementExplanations) ? draft.managementExplanations : [])

  const newMgmt = rawMgmt.map(m => {
    if (typeof m === 'string') {
      const txt = m.trim().slice(0, 300)
      return txt ? { statementId: makeStatementId(txt, primaryAcc || ''), text: txt, category: 'operational', status: 'open', accession: primaryAcc, period: primaryDate } : null
    }
    if (m && typeof m === 'object' && m.text) {
      const txt = String(m.text).trim().slice(0, 300)
      const refAcc = m.citedRef ? (evidenceItems.find(e => e.ref === m.citedRef)?.accession || primaryAcc) : primaryAcc
      return {
        statementId: m.statementId || makeStatementId(txt, refAcc || ''),
        text: txt,
        targetPeriod: m.targetPeriod ? String(m.targetPeriod).trim().slice(0, 40) : null,
        category: VALID_STATEMENT_CATEGORIES.includes(m.category) ? m.category : 'guidance',
        status: VALID_STATEMENT_STATUSES.includes(m.status) ? m.status : 'open',
        accession: refAcc,
        period: primaryDate,
        citedRef: m.citedRef ? String(m.citedRef).trim().slice(0, 20) : null
      }
    }
    return null
  }).filter(Boolean)

  const stmtUpdates = Array.isArray(draft.managementStatementUpdates) ? draft.managementStatementUpdates : []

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
      reportedMetrics: mergeReportedMetrics(newMetrics, []),
      managementStatements: mergeManagementStatements({ incoming: newMgmt, updates: [], existing: [], accession: primaryAcc }),
      disclosedRisks: mergeDisclosedRisks({ incoming: Array.isArray(draft.disclosedRisks) ? draft.disclosedRisks : [], existing: [], accession: primaryAcc, period: primaryDate }),
      macroObservations: mergeMacroObservations({ incoming: Array.isArray(draft.macroObservations) ? draft.macroObservations : [], existing: [] }),
      industryComparisons: mergeIndustryComparisons({ incoming: Array.isArray(draft.industryComparisons) ? draft.industryComparisons : [], existing: [] }),
      quantFindings: mergeQuantFindings({ incoming: Array.isArray(draft.quantFindings) ? draft.quantFindings : [], existing: [] }),
      historicalInterpretations: dedupeDossierItems(newInterp, 8)
    }
    const { entry } = await createEntry({
      ownerKind: OWNER_KIND,
      ownerId: handle,
      kind: 'thesis',
      status: 'investigating',
      session,
      actor: 'model',
      title: sym === 'MACRO'
        ? 'US Macroeconomic & Policy Dossier'
        : (sym === 'QUANT'
            ? 'Quantitative Science & Experimental Dossier'
            : (sym.startsWith('IND.') ? `${sym.replace(/^IND\./, '')} Industry Competitive Dossier` : `${sym} Factual Company Dossier`)),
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
  // Historical revisions must never overwrite newer dossier state
  if (latestRev?.session && session && latestRev.session > session) {
    return { entry: existing, revision: existing.currentRevision, created: false, skippedOlderSession: true }
  }
  const prevDossier = latestRev?.body?.dossier ?? {}

  const mergedDossier = {
    recordKind: 'factual_company_dossier',
    lastAccession: primaryAcc || prevDossier.lastAccession || null,
    lastFilingDate: primaryDate || prevDossier.lastFilingDate || null,
    verifiedFacts: dedupeDossierItems([...newFacts, ...(prevDossier.verifiedFacts ?? [])], 12),
    reportedMetrics: mergeReportedMetrics(newMetrics, prevDossier.reportedMetrics ?? []),
    managementStatements: mergeManagementStatements({
      incoming: newMgmt,
      updates: stmtUpdates,
      existing: prevDossier.managementStatements ?? [],
      accession: primaryAcc
    }),
    disclosedRisks: mergeDisclosedRisks({
      incoming: Array.isArray(draft.disclosedRisks) ? draft.disclosedRisks : [],
      existing: prevDossier.disclosedRisks ?? [],
      accession: primaryAcc,
      period: primaryDate
    }),
    macroObservations: mergeMacroObservations({
      incoming: Array.isArray(draft.macroObservations) ? draft.macroObservations : [],
      existing: prevDossier.macroObservations ?? []
    }),
    industryComparisons: mergeIndustryComparisons({
      incoming: Array.isArray(draft.industryComparisons) ? draft.industryComparisons : [],
      existing: prevDossier.industryComparisons ?? []
    }),
    quantFindings: mergeQuantFindings({
      incoming: Array.isArray(draft.quantFindings) ? draft.quantFindings : [],
      existing: prevDossier.quantFindings ?? []
    }),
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

  const revList = await prismaClient?.researchLedgerRevision?.findMany?.({
    where: { entryId: existing.id },
    orderBy: { revision: 'asc' }
  }).catch(() => []) ?? []
  const archivedCount = new Set(
    revList.flatMap(r => (r.body?.dossier?.reportedMetrics ?? []).map(m => `${m.metricKey}|${m.fiscalPeriod}|${m.accountingBasis}|${m.accession}`))
  ).size

  return { entry, revision, created: false, totalArchivedMetricObservations: archivedCount }
}

/**
 * Recovers the complete historical metric timeline across all append-only revisions
 * of a company's dossier, preserving observations beyond the 20-metric active window.
 */
export async function loadFullMetricHistory({ handle, symbol, asOfSession = null, prismaClient = prisma }) {
  const sym = String(symbol ?? '').toUpperCase().trim()
  const naturalKey = dossierNaturalKey(handle, sym)
  const dossierEntry = await prismaClient?.researchLedgerEntry?.findUnique?.({
    where: { naturalKey }
  }).catch(() => null)
  if (!dossierEntry) return []

  const revisions = await prismaClient?.researchLedgerRevision?.findMany?.({
    where: { entryId: dossierEntry.id },
    orderBy: { revision: 'asc' }
  }).catch(() => []) ?? []

  const seen = new Map()
  for (const rev of revisions) {
    if (asOfSession && rev.session && rev.session > asOfSession) continue
    for (const m of rev.body?.dossier?.reportedMetrics ?? []) {
      if (!m?.metricKey || !m?.fiscalPeriod) continue
      const key = `${m.metricKey}|${m.fiscalPeriod}|${m.accountingBasis || 'gaap'}|${m.accession || ''}`
      seen.set(key, { ...m, dossierRevision: rev.revision, recordedSession: rev.session })
    }
  }
  return [...seen.values()]
}

/**
 * Production integration for AI1–AI8 original-source research workflows.
 *
 * Connects Eleanor (10-K/10-Q fundamentals) and Maya (8-K corporate events)
 * with deterministic validation + Marcus (GPT-4o) independent verification,
 * persisting immutable evidence snapshots and verified findings to ResearchLedger.
 *
 * - Eleanor & Maya default to GPT-4o-mini (RESEARCH_ANALYST_MODEL).
 * - Marcus defaults to GPT-4o (RESEARCH_VERIFIER_MODEL), independently configurable.
 * - Alpaca/Benzinga news remains disabled unless ENABLE_ORIGINAL_SOURCE_NEWS=true.
 */
import prisma from '../../loaders/prisma.js'
import { getMethodology } from '../researchLedger/methodologies.js'
import { runEleanorFundamentals, runMayaCorporateEvents } from './eventDrivenAnalysts.js'
import { executeResearchLifecycle, marcusVerifierModel } from './researchVerifier.js'
import { sha256Hex } from './sourceSecurity.js'

const DEFAULT_ANALYST_MODEL = 'gpt-4o-mini'

export function analystResearchModel(env = process.env) {
  return String(env?.RESEARCH_ANALYST_MODEL || DEFAULT_ANALYST_MODEL).trim()
}

async function loadProcessedAccessions(handle, prismaClient) {
  const rows = await prismaClient?.researchLedgerEvidence?.findMany?.({
    where: { ownerKind: 'agent', ownerId: handle, sourceKind: 'sec_filing' },
    select: { sourceRef: true, provenance: true },
    take: 500,
    orderBy: { createdAt: 'desc' }
  }).catch(() => []) ?? []
  const set = new Set()
  for (const row of rows) {
    if (row.sourceRef) set.add(row.sourceRef)
    const acc = row.provenance?.accession
    if (acc) set.add(acc)
  }
  return set
}

async function loadRecentPublishedFindings(handle, prismaClient) {
  const rows = await prismaClient?.researchLedgerEntry?.findMany?.({
    where: { ownerKind: 'agent', ownerId: handle, kind: 'finding', status: 'published' },
    select: { id: true, naturalKey: true, symbol: true, title: true },
    take: 50,
    orderBy: { createdAt: 'desc' }
  }).catch(() => []) ?? []
  return rows.map(r => ({
    id: r.id,
    symbol: r.symbol,
    title: r.title,
    accession: r.naturalKey?.split(':').at(-1) ?? null,
    status: 'published'
  }))
}

async function persistEvidenceItems({ handle, session, symbol, result, evidenceClass, prismaClient }) {
  const evidenceIds = []
  for (const item of result.evidenceItems ?? []) {
    const prov = item.provenance ?? {}
    const contentHash = prov.contentSha256 || sha256Hex(prov.evidenceSnapshot || item.framedText || item.accession || item.ref)
    const evRow = await prismaClient?.researchLedgerEvidence?.upsert?.({
      where: {
        ownerKind_ownerId_contentHash: {
          ownerKind: 'agent',
          ownerId: handle,
          contentHash
        }
      },
      update: {},
      create: {
        ownerKind: 'agent',
        ownerId: handle,
        sourceKind: 'sec_filing',
        sourceRef: item.accession || prov.sourceRef || item.ref,
        session,
        observedAt: prov.acceptanceAt ? new Date(prov.acceptanceAt) : null,
        title: `${symbol} ${item.form || 'SEC'} (${item.filingDate || session})`.slice(0, 300),
        summary: (prov.evidenceSnapshot || '').slice(0, 500),
        url: prov.url ? String(prov.url).slice(0, 500) : null,
        contentHash,
        evidenceClass,
        provenance: {
          ...prov,
          outcome: result.status,
          analystModel: result.analystModel ?? null,
          marcusModel: result.marcusReview?.model ?? null
        }
      }
    }).catch(() => null)
    if (evRow?.id) evidenceIds.push(evRow.id)
  }
  return evidenceIds
}

async function persistPublishedFinding({ handle, session, symbol, result, prismaClient }) {
  const draft = result.draft
  const naturalKey = `orig:${handle}:${symbol}:${draft.accession || sha256Hex(draft.title).slice(0, 16)}`
  const existing = await prismaClient?.researchLedgerEntry?.findUnique?.({
    where: { naturalKey }
  }).catch(() => null)
  if (existing) return { entryId: existing.id, deduplicated: true }

  const evidenceIds = await persistEvidenceItems({
    handle,
    session,
    symbol,
    result,
    evidenceClass: 'measured',
    prismaClient
  })

  const entry = await prismaClient?.researchLedgerEntry?.create?.({
    data: {
      naturalKey,
      ownerKind: 'agent',
      ownerId: handle,
      kind: 'finding',
      status: 'published',
      title: String(draft.title || `${symbol} ${handle} research`).slice(0, 300),
      symbol,
      origin: 'original_source',
      currentRevision: 1,
      openedSession: session
    }
  }).catch(() => null)

  if (!entry?.id) return { entryId: null, deduplicated: false }

  await prismaClient?.researchLedgerRevision?.create?.({
    data: {
      entryId: entry.id,
      revision: 1,
      session,
      status: 'published',
      actor: 'agent',
      body: {
        discipline: draft.discipline,
        summary: draft.summary,
        financialChanges: draft.financialChanges ?? [],
        managementExplanations: draft.managementExplanations ?? [],
        emergingRisks: draft.emergingRisks ?? [],
        factualContext: draft.factualContext ?? [],
        sourceComparisons: draft.sourceComparisons ?? [],
        citations: draft.citations ?? [],
        limitations: draft.limitations ?? [],
        verification: {
          analystModel: result.analystModel,
          marcusModel: result.marcusReview?.model ?? null,
          marcusDecision: result.marcusReview?.decision ?? null,
          claimChecksCount: result.marcusReview?.claimChecks?.length ?? 0,
          revisionsUsed: result.revisionsUsed ?? 0
        }
      }
    }
  }).catch(() => null)

  for (const evidenceId of evidenceIds) {
    await prismaClient?.researchLedgerLink?.create?.({
      data: {
        ownerKind: 'agent',
        ownerId: handle,
        fromEntryId: entry.id,
        evidenceId,
        relation: 'cites',
        session
      }
    }).catch(() => null)
  }

  return { entryId: entry.id, evidenceIds, deduplicated: false }
}

/**
 * Executes event-driven original-source research workflows for Eleanor & Maya
 * with Marcus (GPT-4o) independent verification and persistent ledger storage.
 */
export async function runOriginalSourceWorkflows({
  session,
  handles = ['eleanor', 'maya'],
  provider,
  prismaClient = prisma,
  engine = null,
  env = process.env,
  symbols = null,
  maxSymbolsPerRun = 5,
  fetchImpl = globalThis.fetch,
  log = console
}) {
  if (env.ENABLE_ORIGINAL_SOURCE_RESEARCH === 'false') {
    return { status: 'disabled', runs: [] }
  }
  const targetHandles = handles.filter(h => h === 'eleanor' || h === 'maya')
  if (typeof provider?.completeStructured !== 'function') {
    return { status: 'no_provider', runs: targetHandles.map(handle => ({ handle, status: 'skipped_no_provider' })) }
  }

  const analystModel = analystResearchModel(env)
  const verifierModel = marcusVerifierModel(env)
  const includeNews = env.ENABLE_ORIGINAL_SOURCE_NEWS === 'true'
  const retrievedCutoff = `${session}T23:59:59Z`

  const p2DirectoryLookup = typeof engine?.getSecurity === 'function'
    ? async (sym) => {
        const sec = await engine.getSecurity(sym).catch(() => null)
        return sec?.cik ? { cik: sec.cik, name: sec.name || sec.issuerName || sym } : null
      }
    : null

  const runs = []

  for (const handle of targetHandles) {
    const persona = getMethodology(handle)
    const universe = (symbols && symbols.length > 0 ? symbols : persona?.symbols ?? ['AAPL', 'MSFT', 'NVDA', 'COST'])
      .slice(0, maxSymbolsPerRun)
    const processedAccessions = await loadProcessedAccessions(handle, prismaClient)
    const recentRecords = await loadRecentPublishedFindings(handle, prismaClient)
    const appliedLog = []
    const rejectedLog = []
    let handleCostUsd = 0
    let handleEvidenceCount = 0

    for (const symbol of universe) {
      try {
        const res = await executeResearchLifecycle({
          runAnalysis: ({ revisionFeedback }) => handle === 'maya'
            ? runMayaCorporateEvents({
                symbol,
                asOfSession: session,
                retrievedCutoff,
                processedAccessions,
                includeNews,
                p2DirectoryLookup,
                fetchImpl,
                modelClient: provider,
                model: analystModel,
                env,
                revisionFeedback
              })
            : runEleanorFundamentals({
                symbol,
                asOfSession: session,
                retrievedCutoff,
                processedAccessions,
                p2DirectoryLookup,
                fetchImpl,
                modelClient: provider,
                model: analystModel,
                env,
                revisionFeedback
              }),
          recentRecords,
          marcusModelClient: provider,
          marcusModel: verifierModel,
          maxRevisions: 1
        })

        handleCostUsd += res.totalCostUsd ?? 0
        handleEvidenceCount += (res.evidenceItems ?? []).length

        let persisted = null
        if (res.status === 'published' && res.draft) {
          persisted = await persistPublishedFinding({ handle, session, symbol, result: res, prismaClient })
          if (res.draft.accession) processedAccessions.add(res.draft.accession)
          recentRecords.unshift({ id: persisted.entryId || symbol, symbol, accession: res.draft.accession, title: res.draft.title, status: 'published' })
          appliedLog.push({ type: 'finding_published', symbol, accession: res.draft.accession, entryId: persisted?.entryId ?? null, title: res.draft.title })
        } else if (res.status === 'rejected' || res.status === 'insufficient_evidence' || res.status === 'not_published_not_material') {
          const evidenceClass = res.status === 'rejected' ? 'rejected' : 'absent'
          await persistEvidenceItems({ handle, session, symbol, result: res, evidenceClass, prismaClient })
          for (const item of res.evidenceItems ?? []) {
            if (item.accession) processedAccessions.add(item.accession)
          }
          if (res.draft?.accession) processedAccessions.add(res.draft.accession)
          rejectedLog.push({
            type: res.status,
            symbol,
            accession: res.draft?.accession ?? null,
            reason: res.draft?.insufficiencyReason || res.marcusReview?.issues?.[0] || res.deterministicResult?.flags?.[0] || res.status,
            flags: res.deterministicResult?.flags ?? []
          })
        }

        runs.push({
          handle,
          symbol,
          status: res.status,
          analystModel: res.analystModel ?? analystModel,
          marcusModel: res.marcusReview?.model ?? (res.marcusReview ? verifierModel : null),
          revisionsUsed: res.revisionsUsed ?? 0,
          costUsd: res.totalCostUsd ?? 0,
          persistedEntryId: persisted?.entryId ?? null
        })
      } catch (err) {
        log.warn?.(`[original_source] ${handle} ${symbol} failed: ${err?.message ?? err}`)
        runs.push({ handle, symbol, status: 'error', reason: err?.message ?? String(err) })
      }
    }

    await prismaClient?.researchRun?.upsert?.({
      where: { ownerKind_ownerId_session: { ownerKind: 'agent', ownerId: handle, session } },
      update: {
        status: 'completed',
        model: `${analystModel}+${verifierModel}`,
        costCents: Math.round(handleCostUsd * 100),
        evidenceCount: handleEvidenceCount,
        summary: `${appliedLog.length} published, ${rejectedLog.length} withheld/skipped`,
        applied: appliedLog,
        rejected: rejectedLog
      },
      create: {
        ownerKind: 'agent',
        ownerId: handle,
        session,
        workflow: handle === 'maya' ? 'original_source_events' : 'original_source_fundamentals',
        status: 'completed',
        model: `${analystModel}+${verifierModel}`,
        costCents: Math.round(handleCostUsd * 100),
        evidenceCount: handleEvidenceCount,
        summary: `${appliedLog.length} published, ${rejectedLog.length} withheld/skipped`,
        applied: appliedLog,
        rejected: rejectedLog
      }
    }).catch(() => null)
  }

  return {
    status: 'ran',
    session,
    analystModel,
    marcusModel: verifierModel,
    includeNews,
    runs
  }
}

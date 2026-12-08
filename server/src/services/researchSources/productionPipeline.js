/**
 * Production integration for AI1–AI8 original-source research workflows (CR1-aligned).
 *
 * - Uses canonical ResearchLedger operations (createEntry, recordEvidence, linkEntries)
 *   with ownerKind = 'platform_agent' and canonical finding body schema.
 * - Eleanor & Maya default to GPT-4o-mini (RESEARCH_ANALYST_MODEL).
 * - Marcus defaults to GPT-4o (RESEARCH_VERIFIER_MODEL), independently configurable.
 * - Alpaca/Benzinga news remains disabled unless ENABLE_ORIGINAL_SOURCE_NEWS=true.
 */
import prisma from '../../loaders/prisma.js'
import { createAiUsageGovernor } from '../ai/aiUsageGovernor.js'
import { researchBudgets } from '../researchWorkflows/budgets.js'
import { createEntry, linkEntries, recordEvidence } from '../researchLedger/ledger.js'
import { getMethodology } from '../researchLedger/methodologies.js'
import { loadCompanyResearchContext, loadFullMetricHistory, upsertCompanyDossier } from './companyDossier.js'
import { applyQuestionResolutions, persistNewQuestions } from './researchQuestions.js'
import { runAdrianCorporateRisk, runClaireCompetitiveIntelligence, runEleanorFundamentals, runJulianQuantitativeScience, runMayaCorporateEvents, runVictorMacroeconomics } from './eventDrivenAnalysts.js'
import { resolveIndustryCohorts } from './competitiveIntelligence.js'
import { executeResearchLifecycle, marcusVerifierModel } from './researchVerifier.js'
import { SEC_PARSER_VERSION } from './secFilingExtractor.js'
import { sha256Hex } from './sourceSecurity.js'

const DEFAULT_ANALYST_MODEL = 'gpt-4o-mini'
export const PLATFORM_AGENT_OWNER_KIND = 'platform_agent'

export class BudgetCeilingExceededError extends Error {
  constructor(message, spentUsd = 0, ceilingUsd = 0) {
    super(message)
    this.name = 'BudgetCeilingExceededError'
    this.code = 'BUDGET_CEILING_EXCEEDED'
    this.spentUsd = spentUsd
    this.ceilingUsd = ceilingUsd
  }
}

function estimateCallUsdFromUsage(usage = {}, model = '') {
  if (Number.isFinite(Number(usage?.costUsd))) return Number(usage.costUsd)
  const pt = Number(usage?.prompt_tokens ?? 0)
  const ct = Number(usage?.completion_tokens ?? 0)
  const isMini = String(model).includes('mini')
  const inRate = isMini ? 0.15 / 1e6 : 2.50 / 1e6
  const outRate = isMini ? 0.60 / 1e6 : 10.00 / 1e6
  return pt * inRate + ct * outRate
}

/**
 * Enforces a hard cumulative USD ceiling BEFORE every paid model call
 * (including analyst drafting, Marcus verification, and revision retries).
 */
export function createProspectiveBudgetProvider({
  provider,
  maxCumulativeCostUsd = 1.0,
  initialSpentUsd = 0
} = {}) {
  let spentUsd = Number(initialSpentUsd) || 0
  let callsExecuted = 0
  let callsBlocked = 0

  return {
    getBudgetState() {
      return {
        spentUsd: Math.round(spentUsd * 1e6) / 1e6,
        maxCumulativeCostUsd,
        remainingUsd: Math.max(0, Math.round((maxCumulativeCostUsd - spentUsd) * 1e6) / 1e6),
        callsExecuted,
        callsBlocked
      }
    },
    async completeStructured(params = {}) {
      const m = String(params.model || '')
      const projectedMaxUsd = m.includes('gpt-4o') && !m.includes('mini') ? 0.035 : 0.015
      if (spentUsd + projectedMaxUsd > maxCumulativeCostUsd + 1e-9) {
        callsBlocked += 1
        throw new BudgetCeilingExceededError(
          `Prospective budget ceiling reached: spent $${spentUsd.toFixed(4)} + projected $${projectedMaxUsd.toFixed(4)} > $${maxCumulativeCostUsd.toFixed(2)}`,
          spentUsd,
          maxCumulativeCostUsd
        )
      }
      const res = await provider.completeStructured(params)
      callsExecuted += 1
      spentUsd += estimateCallUsdFromUsage(res?.usage, res?.model || m)
      return res
    }
  }
}

export function createGovernedOriginalSourceProvider({ provider, governor, handle, session }) {
  if (!governor || typeof governor.reserve !== 'function') return provider
  let seq = 0
  return {
    ...(typeof provider?.getBudgetState === 'function' ? { getBudgetState: () => provider.getBudgetState() } : {}),
    async completeStructured(params = {}) {
      const model = String(params.model || 'gpt-4o-mini')
      const jobKey = `orig:${handle}:${session}:${Date.now()}:${++seq}`
      const reservation = await governor.reserve({
        botId: handle,
        jobKey,
        model,
        userId: handle,
        cycleId: session
      })
      try {
        const res = await provider.completeStructured(params)
        await governor.settle(reservation, { usage: res?.usage ?? null, uncertain: !res?.usage })
        return res
      } catch (err) {
        await governor.release(reservation, { failure: err?.message ?? 'failed' }).catch(() => null)
        throw err
      }
    }
  }
}

export function analystResearchModel(env = process.env) {
  return String(env?.RESEARCH_ANALYST_MODEL || DEFAULT_ANALYST_MODEL).trim()
}

function buildCompactProvenance(prov = {}, result = {}, priorAttemptedVersions = []) {
  const excerpt = String(prov.evidenceSnapshot ?? prov.evidenceExcerpt ?? '').slice(0, 3500)
  const parserVersion = prov.parserVersion ?? SEC_PARSER_VERSION
  const attemptedParserVersions = [...new Set([...(Array.isArray(priorAttemptedVersions) ? priorAttemptedVersions : []), parserVersion].filter(Boolean))].slice(-8)
  return {
    sourceKind: prov.sourceKind || 'sec_filing',
    sourceRef: prov.sourceRef || prov.accession || null,
    url: prov.url || null,
    ...(prov.accession ? { accession: prov.accession } : {}),
    ...(prov.section ? { section: String(prov.section).slice(0, 120) } : {}),
    acceptanceAt: prov.acceptanceAt ?? null,
    retrievedAt: prov.retrievedAt ?? null,
    ...(result.executionMode === 'historical_backfill'
      ? { executionMode: 'historical_backfill', backfill: true, originalSourceDate: prov.acceptanceAt ?? null }
      : {}),
    parserVersion,
    attemptedParserVersions,
    extractionCompleteness: prov.extractionCompleteness ?? 'complete',
    contentSha256: prov.contentSha256 ?? null,
    injectionSignalsDetected: prov.injectionSignalsDetected ?? 0,
    outcome: result.status ?? null,
    analystModel: result.analystModel ?? null,
    marcusModel: result.marcusReview?.model ?? null,
    evidenceExcerpt: excerpt
  }
}

export function buildCanonicalFindingBody({ draft, evidenceItems = [], result = {} }) {
  const claim = String(draft.summary || draft.title || 'Original-source filing update').trim().slice(0, 800)
  const basisParts = [
    ...(Array.isArray(draft.financialChanges) ? draft.financialChanges : []),
    ...(Array.isArray(draft.factualContext) ? draft.factualContext : []),
    ...(Array.isArray(draft.managementExplanations) ? draft.managementExplanations : []),
    ...(Array.isArray(draft.sourceComparisons) ? draft.sourceComparisons : [])
  ].map(s => String(s).trim()).filter(Boolean)
  const basis = (basisParts.length > 0 ? basisParts.join('; ') : claim).slice(0, 1500)

  const implications = (Array.isArray(draft.emergingRisks) ? draft.emergingRisks : [])
    .map(s => String(s).trim().slice(0, 300))
    .filter(Boolean)
    .slice(0, 5)

  const limitations = (Array.isArray(draft.limitations) && draft.limitations.length > 0
    ? draft.limitations
    : ['Based on extracted SEC filing sections.'])
    .map(s => String(s).trim().slice(0, 300))
    .filter(Boolean)
    .slice(0, 5)

  const evidenceRefs = (Array.isArray(draft.citations) && draft.citations.length > 0
    ? draft.citations.map(c => {
        const ref = typeof c === 'string' ? c : c?.ref
        const item = evidenceItems.find(e => e.ref === ref)
        const acc = item?.accession || ref || 'filing'
        const sup = typeof c === 'object' && c?.support ? `: ${String(c.support).trim()}` : ''
        return `${acc}${sup}`.slice(0, 300)
      })
    : evidenceItems.map(e => `${e.accession || e.ref}`).slice(0, 8))
    .filter(Boolean)
    .slice(0, 8)

  if (evidenceRefs.length === 0) {
    evidenceRefs.push(String(draft.accession || draft.symbol || 'sec-filing').slice(0, 300))
  }

  return {
    claim,
    basis,
    implications,
    limitations: limitations.length > 0 ? limitations : ['Based on extracted SEC filing sections.'],
    evidenceRefs,
    workflow: draft.discipline === 'corporate_events'
      ? 'original_source_events'
      : (draft.discipline === 'corporate_risk'
          ? 'original_source_risk'
          : (draft.discipline === 'macroeconomics'
              ? 'original_source_macro'
              : (draft.discipline === 'competitive_intelligence'
                  ? 'original_source_competitive'
                  : (draft.discipline === 'quantitative_science' ? 'original_source_quant' : 'original_source_fundamentals')))),
    verification: {
      analystModel: result.analystModel ?? null,
      marcusModel: result.marcusReview?.model ?? null,
      marcusDecision: result.marcusReview?.decision ?? null,
      claimChecksCount: result.marcusReview?.claimChecks?.length ?? 0,
      revisionsUsed: result.revisionsUsed ?? 0
    }
  }
}

export async function loadProcessedAccessions(handle, prismaClient, {
  currentParserVersion = SEC_PARSER_VERSION,
  forceReprocessAccessions = null,
  reprocessAbsentUnderNewParser = true
} = {}) {
  const forceSet = new Set(forceReprocessAccessions ? [...forceReprocessAccessions] : [])
  const rows = await prismaClient?.researchLedgerEvidence?.findMany?.({
    where: {
      ownerKind: { in: [PLATFORM_AGENT_OWNER_KIND, 'agent'] },
      ownerId: handle,
      sourceKind: { in: ['filing', 'sec_filing', 'engine'] }
    },
    select: { sourceRef: true, evidenceClass: true, provenance: true },
    take: 500,
    orderBy: { createdAt: 'desc' }
  }).catch(() => []) ?? []
  const set = new Set()
  for (const row of rows) {
    const acc = row.sourceRef || row.provenance?.accession
    if (!acc) continue
    if (forceSet.has(acc)) continue

    if (row.evidenceClass === 'absent' && reprocessAbsentUnderNewParser) {
      const attempted = Array.isArray(row.provenance?.attemptedParserVersions)
        ? row.provenance.attemptedParserVersions
        : [row.provenance?.parserVersion].filter(Boolean)
      if (!attempted.includes(currentParserVersion)) {
        continue
      }
    }

    if (row.sourceRef) set.add(row.sourceRef)
    if (row.provenance?.accession) set.add(row.provenance.accession)
  }
  return set
}

async function loadRecentPublishedFindings(handle, prismaClient) {
  const rows = await prismaClient?.researchLedgerEntry?.findMany?.({
    where: {
      ownerKind: { in: [PLATFORM_AGENT_OWNER_KIND, 'agent'] },
      ownerId: handle,
      kind: 'finding',
      status: 'published'
    },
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
    const sourceKind = item.kind === 'news_article'
      ? 'news'
      : (String(item.sourceKind || prov.sourceKind || '').startsWith('alpha_engine') ? 'engine' : 'filing')
    const baseAcc = String(item.accession || prov.sourceRef || item.ref).trim()
    const sourceRef = item.kind === 'sec_exhibit' && item.exhibitName ? `${baseAcc}:${item.exhibitName}` : baseAcc
    const title = `${symbol} ${item.form || 'SEC'}${item.exhibitName ? ` ${item.exhibitName}` : ''} (${item.filingDate || session})`.slice(0, 300)
    const summary = String(prov.evidenceSnapshot ?? '').slice(0, 4000) || null
    const rawUrl = String(prov.url ?? '')
    const url = (/^https:\/\//.test(rawUrl) || /^alpha-engine:\/\//.test(rawUrl)) ? rawUrl.slice(0, 500) : null
    const provenance = buildCompactProvenance(prov, result)

    const { evidence, created } = await recordEvidence({
      ownerKind: PLATFORM_AGENT_OWNER_KIND,
      ownerId: handle,
      sourceKind,
      sourceRef,
      session,
      title,
      summary,
      url,
      observedAt: prov.acceptanceAt ?? null,
      evidenceClass,
      provenance
    }, { prismaClient })
    if (!created && evidence?.id) {
      const mergedProv = buildCompactProvenance(prov, result, evidence.provenance?.attemptedParserVersions)
      await prismaClient?.researchLedgerEvidence?.update?.({
        where: { id: evidence.id },
        data: {
          evidenceClass: evidenceClass === 'measured' || evidence.evidenceClass === 'absent' ? evidenceClass : evidence.evidenceClass,
          summary: summary || evidence.summary,
          provenance: mergedProv
        }
      }).catch(() => null)
    }
    if (evidence?.id) evidenceIds.push(evidence.id)
  }
  return evidenceIds
}

async function persistPublishedFinding({ handle, session, symbol, result, prismaClient }) {
  const draft = result.draft
  const naturalKey = `orig:${handle}:${symbol}:${draft.accession || sha256Hex(draft.title).slice(0, 16)}`
  const evidenceIds = await persistEvidenceItems({
    handle,
    session,
    symbol,
    result,
    evidenceClass: 'measured',
    prismaClient
  })

  const body = buildCanonicalFindingBody({
    draft,
    evidenceItems: result.evidenceItems ?? [],
    result
  })

  const { entry, created } = await createEntry({
    ownerKind: PLATFORM_AGENT_OWNER_KIND,
    ownerId: handle,
    kind: 'finding',
    status: 'published',
    session,
    actor: 'model',
    title: String(draft.title || `${symbol} ${handle} research`).slice(0, 300),
    symbol,
    naturalKey,
    body
  }, { prismaClient })

  if (created && entry?.id) {
    for (const evidenceId of evidenceIds) {
      await linkEntries({
        fromEntryId: entry.id,
        evidenceId,
        relation: 'supports',
        session,
        note: `Original-source evidence (${draft.accession || symbol})`
      }, { prismaClient })
    }
    const priorFindingId = result.priorFindingId
    if (priorFindingId && priorFindingId !== entry.id) {
      const relation = draft.changeRelationship === 'supersedes' ? 'supersedes' : 'cites'
      await linkEntries({
        fromEntryId: entry.id,
        toEntryId: priorFindingId,
        relation,
        session,
        note: draft.changeFromPriorFinding || `${relation} prior ${symbol} finding`
      }, { prismaClient }).catch(() => null)
    }
  }

  return { entryId: entry?.id ?? null, evidenceIds, deduplicated: !created }
}

/**
 * Audits and safely repairs any incompatible pre-CR1 original-source records
 * (ownerKind='agent', sourceKind='sec_filing', relation='cites' on evidence, or non-canonical finding bodies).
 * Preserves existing evidence snapshots, timestamps, historical attribution, and idempotency.
 */
export async function repairIncompatibleOriginalSourceRecords({ prismaClient = prisma, dryRun = false } = {}) {
  const report = {
    audited: { entries: 0, evidence: 0, links: 0, runs: 0 },
    repaired: { entries: 0, revisions: 0, evidence: 0, links: 0, runs: 0 },
    dryRun
  }

  const badEvidence = await prismaClient?.researchLedgerEvidence?.findMany?.({
    where: { OR: [{ ownerKind: 'agent' }, { sourceKind: 'sec_filing' }] }
  }).catch(() => []) ?? []
  report.audited.evidence = badEvidence.length

  for (const ev of badEvidence) {
    if (!dryRun) {
      const nextSourceKind = ev.sourceKind === 'sec_filing' ? 'filing' : ev.sourceKind
      const nextProv = buildCompactProvenance(ev.provenance || {}, { status: ev.provenance?.outcome ?? null })
      const summary = ev.summary || String(ev.provenance?.evidenceSnapshot ?? '').slice(0, 4000) || null
      await prismaClient.researchLedgerEvidence.update({
        where: { id: ev.id },
        data: {
          ownerKind: PLATFORM_AGENT_OWNER_KIND,
          sourceKind: nextSourceKind,
          summary,
          provenance: nextProv
        }
      }).catch(() => null)
    }
    report.repaired.evidence += 1
  }

  const badEntries = await prismaClient?.researchLedgerEntry?.findMany?.({
    where: { OR: [{ ownerKind: 'agent' }, { origin: 'original_source' }] }
  }).catch(() => []) ?? []
  report.audited.entries = badEntries.length

  for (const entry of badEntries) {
    if (!dryRun) {
      await prismaClient.researchLedgerEntry.update({
        where: { id: entry.id },
        data: {
          ownerKind: PLATFORM_AGENT_OWNER_KIND,
          origin: entry.origin === 'original_source' ? 'model' : entry.origin
        }
      }).catch(() => null)

      const rev = await prismaClient.researchLedgerRevision?.findFirst?.({
        where: { entryId: entry.id, revision: entry.currentRevision }
      }).catch(() => null)
      if (rev && rev.body && !rev.body.claim) {
        const canonical = buildCanonicalFindingBody({
          draft: {
            title: entry.title,
            symbol: entry.symbol,
            summary: rev.body.summary,
            financialChanges: rev.body.financialChanges,
            managementExplanations: rev.body.managementExplanations,
            emergingRisks: rev.body.emergingRisks,
            factualContext: rev.body.factualContext,
            sourceComparisons: rev.body.sourceComparisons,
            citations: rev.body.citations,
            limitations: rev.body.limitations,
            discipline: rev.body.discipline
          },
          result: {
            analystModel: rev.body.verification?.analystModel ?? null,
            marcusReview: {
              model: rev.body.verification?.marcusModel ?? null,
              decision: rev.body.verification?.marcusDecision ?? null,
              claimChecks: Array.from({ length: rev.body.verification?.claimChecksCount ?? 0 })
            },
            revisionsUsed: rev.body.verification?.revisionsUsed ?? 0
          }
        })
        await prismaClient.researchLedgerRevision.update({
          where: { id: rev.id },
          data: {
            actor: rev.actor === 'agent' ? 'model' : rev.actor,
            body: canonical
          }
        }).catch(() => null)
        report.repaired.revisions += 1
      }
    }
    report.repaired.entries += 1
  }

  const badLinks = await prismaClient?.researchLedgerLink?.findMany?.({
    where: { ownerKind: 'agent' }
  }).catch(() => []) ?? []
  report.audited.links = badLinks.length

  for (const lnk of badLinks) {
    if (!dryRun) {
      await prismaClient.researchLedgerLink.update({
        where: { id: lnk.id },
        data: {
          ownerKind: PLATFORM_AGENT_OWNER_KIND,
          relation: lnk.evidenceId && lnk.relation === 'cites' ? 'supports' : lnk.relation
        }
      }).catch(() => null)
    }
    report.repaired.links += 1
  }

  const badRuns = await prismaClient?.researchRun?.findMany?.({
    where: { ownerKind: 'agent' }
  }).catch(() => []) ?? []
  report.audited.runs = badRuns.length

  for (const run of badRuns) {
    if (!dryRun) {
      await prismaClient.researchRun.update({
        where: { id: run.id },
        data: { ownerKind: PLATFORM_AGENT_OWNER_KIND }
      }).catch(() => null)
    }
    report.repaired.runs += 1
  }

  return report
}

/**
 * Executes event-driven original-source research workflows for Eleanor & Maya
 * with Marcus (GPT-4o) independent verification and canonical ResearchLedger storage.
 */
export async function runOriginalSourceWorkflows({
  session,
  handles = ['eleanor', 'maya', 'adrian', 'victor', 'claire', 'julian'],
  provider,
  prismaClient = prisma,
  engine = null,
  env = process.env,
  symbols = null,
  maxSymbolsPerRun = 5,
  currentParserVersion = SEC_PARSER_VERSION,
  forceReprocessAccessions = null,
  reprocessAbsentUnderNewParser = true,
  executionMode = 'contemporaneous',
  maxCumulativeCostUsd = null,
  governorFor = null,
  fetchImpl = globalThis.fetch,
  log = console
}) {
  if (env.ENABLE_ORIGINAL_SOURCE_RESEARCH === 'false') {
    return { status: 'disabled', runs: [] }
  }
  const targetHandles = handles.filter(h => h === 'eleanor' || h === 'maya' || h === 'adrian' || h === 'victor' || h === 'claire' || h === 'julian')
  if (typeof provider?.completeStructured !== 'function') {
    return { status: 'no_provider', runs: targetHandles.map(handle => ({ handle, status: 'skipped_no_provider' })) }
  }

  const activeProvider = Number.isFinite(Number(maxCumulativeCostUsd)) && Number(maxCumulativeCostUsd) > 0
    ? createProspectiveBudgetProvider({ provider, maxCumulativeCostUsd: Number(maxCumulativeCostUsd) })
    : provider

  const analystModel = analystResearchModel(env)
  const verifierModel = marcusVerifierModel(env)
  const includeNews = env.ENABLE_ORIGINAL_SOURCE_NEWS === 'true'
  const retrievedCutoff = `${session}T23:59:59Z`

  // Ensure any pre-CR1 records in the active database are safely repaired (idempotent no-op when clean)
  await repairIncompatibleOriginalSourceRecords({ prismaClient }).catch(() => null)

  const p2DirectoryLookup = typeof engine?.getSecurity === 'function'
    ? async (sym) => {
        const sec = await engine.getSecurity(sym).catch(() => null)
        return sec?.cik ? { cik: sec.cik, name: sec.name || sec.issuerName || sym } : null
      }
    : null

  const budgets = (() => {
    try { return researchBudgets(targetHandles, env) } catch { return null }
  })()
  const canAutoGovern = Boolean(
    budgets &&
    typeof prismaClient?.aiUsageBucket?.findUnique === 'function' &&
    env.ENABLE_AI_PAID_CALLS === 'true' &&
    env.ENABLE_RESEARCH_WORKFLOWS === 'true'
  )

  const runs = []

  for (const handle of targetHandles) {
    const handleGovernor = governorFor
      ? governorFor(handle, budgets?.perAgent?.[handle] ?? 25)
      : (canAutoGovern
          ? createAiUsageGovernor({
              audience: 'research',
              researchBudgetCents: budgets.perAgent[handle],
              prismaClient,
              env
            })
          : null)
    const governedProvider = createGovernedOriginalSourceProvider({
      provider: activeProvider,
      governor: handleGovernor,
      handle,
      session
    })
    const persona = getMethodology(handle)
    const universe = handle === 'victor'
      ? ['MACRO']
      : (handle === 'julian'
          ? ['QUANT']
          : (handle === 'claire'
              ? (await resolveIndustryCohorts({ engine, targetSymbols: symbols })).map(c => c.symbol).slice(0, maxSymbolsPerRun)
              : (symbols && symbols.length > 0 ? symbols : persona?.symbols ?? ['AAPL', 'MSFT', 'NVDA', 'COST'])
                  .slice(0, maxSymbolsPerRun)))
    const processedAccessions = await loadProcessedAccessions(handle, prismaClient, {
      currentParserVersion,
      forceReprocessAccessions,
      reprocessAbsentUnderNewParser
    })
    const recentRecords = await loadRecentPublishedFindings(handle, prismaClient)
    const appliedLog = []
    const rejectedLog = []
    let handleCostUsd = 0
    let handleEvidenceCount = 0

    for (const symbol of universe) {
      try {
        const companyContext = await loadCompanyResearchContext({
          handle,
          symbol,
          asOfSession: session,
          followUpForms: handle === 'maya' ? ['8-K'] : ['10-K', '10-Q'],
          prismaClient
        })
        companyContext.fullMetricHistory = await loadFullMetricHistory({ handle, symbol, asOfSession: session, prismaClient })

        const res = await executeResearchLifecycle({
          runAnalysis: ({ revisionFeedback }) => {
            if (handle === 'maya') {
              return runMayaCorporateEvents({
                symbol, asOfSession: session, retrievedCutoff, processedAccessions, includeNews,
                companyContext, p2DirectoryLookup, fetchImpl, modelClient: governedProvider, model: analystModel, env, revisionFeedback
              })
            }
            if (handle === 'adrian') {
              return runAdrianCorporateRisk({
                symbol, asOfSession: session, retrievedCutoff, processedAccessions,
                companyContext, p2DirectoryLookup, fetchImpl, modelClient: governedProvider, model: analystModel, env, revisionFeedback
              })
            }
            if (handle === 'victor') {
              return runVictorMacroeconomics({
                asOfSession: session, retrievedCutoff, processedAccessions,
                companyContext, engine, fetchImpl, modelClient: governedProvider, model: analystModel, env, revisionFeedback, executionMode
              })
            }
            if (handle === 'claire') {
              return runClaireCompetitiveIntelligence({
                symbol, asOfSession: session, processedAccessions,
                companyContext, prismaClient, modelClient: governedProvider, model: analystModel, revisionFeedback
              })
            }
            if (handle === 'julian') {
              return runJulianQuantitativeScience({
                asOfSession: session, retrievedCutoff, processedAccessions,
                companyContext, engine, modelClient: governedProvider, model: analystModel, revisionFeedback
              })
            }
            return runEleanorFundamentals({
              symbol, asOfSession: session, retrievedCutoff, processedAccessions,
              companyContext, p2DirectoryLookup, fetchImpl, modelClient: governedProvider, model: analystModel, env, revisionFeedback
            })
          },
          recentRecords,
          marcusModelClient: governedProvider,
          marcusModel: verifierModel,
          maxRevisions: 1
        })
        res.executionMode = executionMode

        handleCostUsd += res.totalCostUsd ?? 0
        handleEvidenceCount += (res.evidenceItems ?? []).length

        let persisted = null
        let dossierResult = null
        if (res.status === 'published' && res.draft) {
          res.priorFindingId = companyContext.historicalFindings?.[0]?.id ?? null
          persisted = await persistPublishedFinding({ handle, session, symbol, result: res, prismaClient })
          dossierResult = await upsertCompanyDossier({
            handle,
            symbol,
            session,
            draft: res.draft,
            evidenceItems: res.evidenceItems ?? [],
            evidenceIds: persisted.evidenceIds ?? [],
            prismaClient
          }).catch(() => null)
          if (res.draft.accession) processedAccessions.add(res.draft.accession)
          const resolvedQs = await applyQuestionResolutions({
            session,
            findingId: persisted.entryId,
            resolvedQuestions: res.draft.resolvedQuestions ?? [],
            evidenceItems: res.evidenceItems ?? [],
            evidenceIds: persisted.evidenceIds ?? [],
            prismaClient
          }).catch(() => [])
          const openedQs = await persistNewQuestions({
            handle,
            symbol,
            session,
            parentEntryId: dossierResult?.entry?.id ?? persisted.entryId,
            newQuestions: res.draft.newQuestions ?? [],
            existingQuestions: companyContext.unresolvedQuestions ?? [],
            evidenceItems: res.evidenceItems ?? [],
            evidenceIds: persisted.evidenceIds ?? [],
            prismaClient
          }).catch(() => [])
          recentRecords.unshift({ id: persisted.entryId || symbol, symbol, accession: res.draft.accession, title: res.draft.title, status: 'published' })
          appliedLog.push({ type: 'finding_published', symbol, accession: res.draft.accession, entryId: persisted?.entryId ?? null, dossierRevision: dossierResult?.revision ?? null, relationship: res.draft.changeRelationship, questionsOpened: openedQs.length, questionsResolved: resolvedQs.length, title: res.draft.title })
        } else if (res.status === 'rejected' || res.status === 'insufficient_evidence' || res.status === 'not_published_not_material' || res.status === 'not_published_no_substantive_change') {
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
      where: { ownerKind_ownerId_session: { ownerKind: PLATFORM_AGENT_OWNER_KIND, ownerId: handle, session } },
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
        ownerKind: PLATFORM_AGENT_OWNER_KIND,
        ownerId: handle,
        session,
        workflow: handle === 'maya'
          ? 'original_source_events'
          : (handle === 'adrian'
              ? 'original_source_risk'
              : (handle === 'victor'
                  ? 'original_source_macro'
                  : (handle === 'claire'
                      ? 'original_source_competitive'
                      : (handle === 'julian' ? 'original_source_quant' : 'original_source_fundamentals')))),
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
    executionMode,
    analystModel,
    marcusModel: verifierModel,
    includeNews,
    ...(typeof activeProvider.getBudgetState === 'function' ? { budget: activeProvider.getBudgetState() } : {}),
    runs
  }
}

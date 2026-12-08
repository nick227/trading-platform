/**
 * AD4: Claire — Competitive Intelligence (Peer-Cohort Research).
 *
 * - Reuses existing SEC evidence, verified company dossiers (Eleanor/Maya/Adrian),
 *   normalized CR3 financial metrics, and Alpha Engine industry classifications.
 * - Uses industry-specific comparison dimensions (never a universal template).
 * - Enforces strict comparability: fiscal periodType, currency, unit, accountingBasis,
 *   and segment boundaries.
 * - Never treats peer revenue ratios as market share without explicit TAM/share evidence.
 * - All numerical comparisons, spreads, and unit normalizations are deterministic.
 */
import prisma from '../../loaders/prisma.js'
import { loadFullMetricHistory } from './companyDossier.js'
import { frameUntrustedEvidence, sha256Hex } from './sourceSecurity.js'

export const PEER_BUSINESS_MODELS = Object.freeze({
  NVDA: 'fabless_compute',
  AMD: 'fabless_compute',
  AVGO: 'infra_software_semis',
  INTC: 'idm_foundry',
  MSFT: 'enterprise_cloud_software',
  ORCL: 'enterprise_cloud_software',
  CRM: 'enterprise_cloud_software',
  AMZN: 'ecommerce_cloud_hybrid',
  GOOGL: 'ads_cloud_hybrid',
  AAPL: 'consumer_hardware_ecosystem',
  COST: 'membership_mass_retail',
  WMT: 'membership_mass_retail',
  PG: 'consumer_packaged_goods',
  JPM: 'universal_money_center_bank',
  BAC: 'universal_money_center_bank',
  GS: 'investment_banking_markets'
})

export const INDUSTRY_COHORTS = Object.freeze([
  {
    industryKey: 'SEMICONDUCTORS',
    symbol: 'IND.SEMI',
    label: 'Semiconductors & AI Compute',
    peers: ['NVDA', 'AMD', 'AVGO', 'INTC'],
    preferredMetrics: [
      { metricKey: 'revenue', label: 'Total Revenue', unitFamily: 'USD' },
      { metricKey: 'data_center_revenue', label: 'Data Center Segment Revenue', unitFamily: 'USD' },
      { metricKey: 'gross_margin', label: 'Gross Margin', unitFamily: 'PCT' },
      { metricKey: 'operating_margin', label: 'Operating Margin', unitFamily: 'PCT' },
      { metricKey: 'supply_commitments', label: 'Supply / Purchase Commitments', unitFamily: 'USD' }
    ],
    industryNotes: 'Check Data Center vs Client/Gaming segment boundaries and GAAP vs Non-GAAP gross margin.'
  },
  {
    industryKey: 'CLOUD_SOFTWARE',
    symbol: 'IND.CLOUD',
    label: 'Cloud & Enterprise Software',
    peers: ['MSFT', 'AMZN', 'GOOGL', 'ORCL', 'CRM'],
    preferredMetrics: [
      { metricKey: 'revenue', label: 'Total Revenue', unitFamily: 'USD' },
      { metricKey: 'cloud_revenue', label: 'Cloud / Intelligent Cloud Revenue', unitFamily: 'USD' },
      { metricKey: 'remaining_performance_obligations', label: 'Remaining Performance Obligations (RPO)', unitFamily: 'USD' },
      { metricKey: 'operating_margin', label: 'Operating Margin', unitFamily: 'PCT' },
      { metricKey: 'capex', label: 'Capital Expenditures', unitFamily: 'USD' }
    ],
    industryNotes: 'Do not conflate consolidated revenue with cloud segment revenue (AWS vs Intelligent Cloud vs Google Cloud).'
  },
  {
    industryKey: 'CONSUMER_RETAIL',
    symbol: 'IND.RETAIL',
    label: 'Consumer Hardware & Retail',
    peers: ['AAPL', 'COST', 'WMT', 'PG'],
    preferredMetrics: [
      { metricKey: 'net_sales', label: 'Net Sales / Total Revenue', unitFamily: 'USD' },
      { metricKey: 'gross_margin', label: 'Gross Margin', unitFamily: 'PCT' },
      { metricKey: 'operating_margin', label: 'Operating Margin', unitFamily: 'PCT' },
      { metricKey: 'operating_cash_flow', label: 'Operating Cash Flow', unitFamily: 'USD' }
    ],
    industryNotes: 'Verify fiscal calendar alignment (e.g., 52/53-week retail calendars vs calendar/Sept fiscal quarters).'
  },
  {
    industryKey: 'FINANCIALS_BANKING',
    symbol: 'IND.BANK',
    label: 'Large-Cap Banking & Financials',
    peers: ['JPM', 'BAC', 'GS'],
    preferredMetrics: [
      { metricKey: 'net_interest_income', label: 'Net Interest Income', unitFamily: 'USD' },
      { metricKey: 'revenue', label: 'Total Net Revenue', unitFamily: 'USD' },
      { metricKey: 'cet1_ratio', label: 'CET1 Capital Ratio', unitFamily: 'PCT' }
    ],
    industryNotes: 'Use NII and regulatory capital ratios (CET1) rather than industrial gross margin.'
  }
])

export function getIndustryCohort(industryKeyOrSymbol) {
  const cleaned = String(industryKeyOrSymbol ?? '').toUpperCase().trim()
  const noPrefix = cleaned.replace(/^IND[._-]/, '')
  return INDUSTRY_COHORTS.find(c => c.symbol === cleaned || c.industryKey === noPrefix) ?? null
}

/**
 * Reuses Alpha Engine industry classifications when available, falling back to
 * curated SEC cohort definitions for uncovered tickers.
 */
export async function resolveIndustryCohorts({ engine = null, targetSymbols = null } = {}) {
  let aePayload = null
  if (typeof engine?.getResearchIndustries === 'function') {
    aePayload = await engine.getResearchIndustries().catch(() => null)
  }
  const aeCompanies = Array.isArray(aePayload?.companies) ? aePayload.companies : []
  const aeByTicker = new Map(aeCompanies.map(c => [String(c.ticker || c.symbol || '').toUpperCase(), c]))

  const filterSet = Array.isArray(targetSymbols) && targetSymbols.length > 0
    ? new Set(targetSymbols.map(s => String(s).toUpperCase().trim()))
    : null

  return INDUSTRY_COHORTS
    .filter(c => !filterSet || filterSet.has(c.symbol) || filterSet.has(c.industryKey) || c.peers.some(p => filterSet.has(p)))
    .map(c => ({
      ...c,
      aeClassificationCount: c.peers.filter(p => aeByTicker.has(p)).length,
      aeContract: aePayload?.contract || (aePayload ? 'alpha-engine-industry-research/v1' : null)
    }))
}

function toNormalizedUnitValue(metric) {
  const val = Number(metric?.value)
  if (!Number.isFinite(val)) return null
  const unit = String(metric?.unit || 'OTHER').toUpperCase()
  if (unit === 'USD_B') return { value: val, unit: 'USD_B', family: 'USD' }
  if (unit === 'USD_M') return { value: Math.round((val / 1000) * 10000) / 10000, unit: 'USD_B', family: 'USD' }
  if (unit === 'USD_K') return { value: Math.round((val / 1000000) * 1000000) / 1000000, unit: 'USD_B', family: 'USD' }
  if (unit === 'USD') return { value: Math.round((val / 1e9) * 1000000) / 1000000, unit: 'USD_B', family: 'USD' }
  if (unit === 'PCT') return { value: val, unit: 'PCT', family: 'PCT' }
  if (unit === 'PER_SHARE') return { value: val, unit: 'PER_SHARE', family: 'PER_SHARE' }
  return { value: val, unit, family: unit }
}

function inferSegmentScope(metricKey, label = '') {
  const s = `${metricKey} ${label}`.toLowerCase()
  if (/(data_center|cloud|aws|azure|segment|services|gaming|intelligent)/.test(s)) return 'segment'
  return 'consolidated'
}

/**
 * Loads existing verified dossiers, normalized metrics, and measured SEC evidence
 * for all peers in an industry cohort without making redundant SEC/LLM calls.
 */
export async function loadCohortPeerEvidence({
  cohort,
  asOfSession,
  prismaClient = prisma
}) {
  const peerSnapshots = []

  for (const sym of cohort.peers) {
    // Load Eleanor's verified dossier & full metric history (plus Maya/Adrian evidence if present)
    const eleanorDossierEntry = await prismaClient?.researchLedgerEntry?.findUnique?.({
      where: { naturalKey: `dossier:eleanor:${sym}` }
    }).catch(() => null)

    const dossierRev = eleanorDossierEntry
      ? await prismaClient?.researchLedgerRevision?.findFirst?.({
          where: { entryId: eleanorDossierEntry.id, revision: eleanorDossierEntry.currentRevision }
        }).catch(() => null)
      : null

    const dossier = dossierRev?.body?.dossier ?? null
    const metrics = await loadFullMetricHistory({ handle: 'eleanor', symbol: sym, prismaClient }).catch(() => [])

    const rawEv = await prismaClient?.researchLedgerEvidence?.findMany?.({
      where: {
        ownerKind: 'platform_agent',
        ownerId: { in: ['eleanor', 'maya', 'adrian'] },
        sourceKind: 'filing',
        evidenceClass: 'measured'
      },
      orderBy: { createdAt: 'desc' },
      take: 40
    }).catch(() => []) ?? []

    const latestMetricAcc = metrics.at(-1)?.accession || null
    const latestAcc = dossier?.lastAccession || latestMetricAcc || null
    const peerEv = rawEv
      .filter(e => String(e.title ?? '').toUpperCase().startsWith(`${sym} `) && (!asOfSession || e.session <= asOfSession))
      .sort((a, b) => {
        const aMatch = (latestAcc && (a.sourceRef === latestAcc || a.provenance?.accession === latestAcc)) ? 1 : 0
        const bMatch = (latestAcc && (b.sourceRef === latestAcc || b.provenance?.accession === latestAcc)) ? 1 : 0
        return bMatch - aMatch
      })
      .slice(0, 3)

    const hasRealContent = metrics.length > 0 || peerEv.length > 0 || (dossier?.verifiedFacts?.length ?? 0) > 0
    if (!hasRealContent) continue

    const resolvedAcc = latestAcc || peerEv[0]?.sourceRef || null
    const latestDate = dossier?.lastFilingDate || peerEv[0]?.session || null

    peerSnapshots.push({
      symbol: sym,
      businessModel: PEER_BUSINESS_MODELS[sym] || 'general',
      accession: resolvedAcc,
      filingDate: latestDate,
      metrics,
      evidence: peerEv,
      verifiedFacts: dossier?.verifiedFacts ?? []
    })
  }

  return peerSnapshots
}

/**
 * Deterministically compares peers on industry-specific metrics while enforcing
 * periodType, currency, accountingBasis, unit, and segment boundary comparability.
 */
export function buildDeterministicPeerComparison({ cohort, peerSnapshots = [] }) {
  const comparableMetrics = []
  const excludedComparisons = []

  if (peerSnapshots.length < 2) {
    return {
      sufficientCoverage: false,
      reason: `Only ${peerSnapshots.length} peer(s) in ${cohort.industryKey} have verified SEC filings/dossiers (minimum 2 required).`,
      comparableMetrics,
      excludedComparisons
    }
  }

  for (const spec of cohort.preferredMetrics) {
    const candidates = []
    for (const peer of peerSnapshots) {
      // Pick the most recent metric matching spec.metricKey (or close alias for net_sales/revenue)
      const matching = peer.metrics.filter(m => {
        const k = String(m.metricKey || '').toLowerCase()
        if (k === spec.metricKey) return true
        if (spec.metricKey === 'revenue' && (k === 'net_sales' || k === 'total_revenue')) return true
        if (spec.metricKey === 'net_sales' && (k === 'revenue' || k === 'total_revenue')) return true
        return false
      })
      if (matching.length === 0) continue
      const latest = matching[matching.length - 1]
      const norm = toNormalizedUnitValue(latest)
      if (!norm || norm.family !== spec.unitFamily || norm.family === 'OTHER' || norm.family === 'COUNT') {
        excludedComparisons.push({
          metricKey: spec.metricKey,
          symbol: peer.symbol,
          reason: `Incompatible unit family (${latest.unit} vs expected ${spec.unitFamily})`
        })
        continue
      }
      candidates.push({
        symbol: peer.symbol,
        businessModel: peer.businessModel || PEER_BUSINESS_MODELS[peer.symbol] || 'general',
        metricKey: latest.metricKey,
        label: latest.label || spec.label,
        fiscalPeriod: latest.fiscalPeriod,
        periodType: latest.periodType || 'quarter',
        accountingBasis: latest.accountingBasis || 'gaap',
        currency: latest.currency || 'USD',
        segmentScope: inferSegmentScope(latest.metricKey, latest.label),
        value: norm.value,
        unit: norm.unit,
        rawValue: latest.value,
        rawUnit: latest.unit,
        accession: latest.accession || peer.accession
      })
    }

    if (candidates.length < 2) continue

    // Group by (periodType, accountingBasis, currency, segmentScope, businessModel)
    // so we NEVER mix GAAP/Non-GAAP, quarter/annual, segment/consolidated, or unrelated business models
    const buckets = new Map()
    for (const c of candidates) {
      const bucketKey = `${c.periodType}|${c.accountingBasis}|${c.currency}|${c.segmentScope}|${c.businessModel}`
      if (!buckets.has(bucketKey)) buckets.set(bucketKey, [])
      buckets.get(bucketKey).push(c)
    }

    const sortedBuckets = [...buckets.entries()].sort((a, b) => b[1].length - a[1].length)
    const [bestKey, bestGroup] = sortedBuckets[0]

    for (const [k, grp] of sortedBuckets.slice(1)) {
      for (const item of grp) {
        excludedComparisons.push({
          metricKey: spec.metricKey,
          symbol: item.symbol,
          reason: `Excluded from ${bestKey} comparison due to incompatible business model, basis, period, or segment (${k})`
        })
      }
    }

    if (bestGroup.length < 2) {
      for (const item of bestGroup) {
        excludedComparisons.push({
          metricKey: spec.metricKey,
          symbol: item.symbol,
          reason: `No comparable peer with matching business model/basis/period (${bestKey})`
        })
      }
      continue
    }

    const ordered = [...bestGroup].sort((a, b) => b.value - a.value)
    const leader = ordered[0]
    const laggard = ordered[ordered.length - 1]
    const spread = Math.round((leader.value - laggard.value) * 10000) / 10000

    comparableMetrics.push({
      metricKey: spec.metricKey,
      label: spec.label,
      comparabilityBasis: bestKey,
      unit: leader.unit,
      leader: { symbol: leader.symbol, value: leader.value, fiscalPeriod: leader.fiscalPeriod },
      laggard: { symbol: laggard.symbol, value: laggard.value, fiscalPeriod: laggard.fiscalPeriod },
      spread,
      peers: ordered
    })
  }

  const modelGroups = new Map()
  for (const p of peerSnapshots.filter(x => x.evidence.length > 0 || x.metrics.length > 0)) {
    const bm = p.businessModel || PEER_BUSINESS_MODELS[p.symbol] || 'general'
    modelGroups.set(bm, (modelGroups.get(bm) || 0) + 1)
  }
  const hasSameModelPair = [...modelGroups.values()].some(cnt => cnt >= 2)

  return {
    sufficientCoverage: comparableMetrics.length > 0 || hasSameModelPair,
    reason: comparableMetrics.length === 0 && !hasSameModelPair
      ? 'Peers span unrelated business models or lack >= 2 comparable normalized metrics with matching businessModel/periodType/basis/segment.'
      : null,
    comparableMetrics,
    excludedComparisons
  }
}

export function buildCohortTriggerKey(industryKey, peerSnapshots = []) {
  const sig = [...peerSnapshots]
    .sort((a, b) => a.symbol.localeCompare(b.symbol))
    .map(p => `${p.symbol}:${p.accession || p.filingDate || 'none'}`)
    .join('|')
  return `cohort:${industryKey}:${sha256Hex(sig).slice(0, 12)}`
}

export function buildCohortEvidenceItems({ cohort, peerSnapshots, comparison }) {
  const items = []
  for (const peer of peerSnapshots) {
    const ref = `E${items.length + 1}`
    const primaryEv = peer.evidence[0]
    const metricLines = peer.metrics.slice(-4).map(m =>
      `${m.metricKey}=${m.value} ${m.unit} (${m.fiscalPeriod}, ${m.periodType}, ${m.accountingBasis})`
    )
    const factLines = peer.verifiedFacts.slice(-3).map(f => f.text)
    const text = [
      `Peer ${peer.symbol} (Latest Accession: ${peer.accession || 'n/a'}, Filing Date: ${peer.filingDate || 'n/a'}):`,
      metricLines.length ? `Normalized Metrics: ${metricLines.join('; ')}` : null,
      factLines.length ? `Verified Dossier Facts: ${factLines.join(' | ')}` : null,
      primaryEv?.summary ? `Measured SEC Excerpt: ${String(primaryEv.summary).slice(0, 1200)}` : null
    ].filter(Boolean).join('\n')

    const framed = frameUntrustedEvidence({
      ref,
      title: `${peer.symbol} Verified Peer Evidence (${peer.accession || peer.filingDate || 'dossier'})`,
      sourceUrl: primaryEv?.provenance?.url || 'https://www.sec.gov/edgar/searchedgar/companysearch',
      acceptanceAt: primaryEv?.provenance?.acceptanceAt || `${peer.filingDate || '2026-01-01'}T12:00:00Z`,
      text
    })

    items.push({
      ref,
      kind: 'peer_cohort_evidence',
      symbol: cohort.symbol,
      form: 'PEER_SEC',
      filingDate: peer.filingDate,
      accession: peer.accession || `${peer.symbol}-dossier`,
      sourceKind: 'filing',
      framedText: framed.framedText,
      provenance: {
        sourceKind: 'filing',
        sourceRef: buildCohortTriggerKey(cohort.industryKey, peerSnapshots),
        url: primaryEv?.provenance?.url || 'https://www.sec.gov/edgar/searchedgar/companysearch',
        section: `${cohort.industryKey}:${peer.symbol}`,
        acceptanceAt: primaryEv?.provenance?.acceptanceAt || `${peer.filingDate || '2026-01-01'}T12:00:00Z`,
        retrievedAt: new Date().toISOString(),
        extractionCompleteness: 'complete',
        contentSha256: sha256Hex(text),
        injectionSignalsDetected: framed.injectionSignalsDetected ?? 0,
        evidenceSnapshot: text.slice(0, 3500)
      }
    })
  }

  // Always include deterministic peer matrix / cohort trigger summary block as final evidence item
  const triggerKey = buildCohortTriggerKey(cohort.industryKey, peerSnapshots)
  if (cohort.aeContract || cohort.aeClassificationCount > 0) {
    const ref = `E${items.length + 1}`
    const aeText = `Alpha Engine Industry Classification (${cohort.aeContract || 'alpha-engine-industry-research/v1'}): ${cohort.aeClassificationCount || 0} peer(s) in ${cohort.industryKey} (${cohort.label}).`
    const framed = frameUntrustedEvidence({
      ref,
      title: `${cohort.industryKey} Alpha Engine Industry Classification`,
      sourceUrl: 'alpha-engine://api/research/industries',
      acceptanceAt: new Date().toISOString(),
      text: aeText
    })
    items.push({
      ref,
      kind: 'alpha_engine_industry',
      symbol: cohort.symbol,
      form: 'AE_INDUSTRY',
      filingDate: peerSnapshots[0]?.filingDate || null,
      accession: `${triggerKey}:ae_industries`,
      sourceKind: 'alpha_engine_industry',
      framedText: framed.framedText,
      provenance: {
        sourceKind: 'alpha_engine_industry',
        sourceRef: `${triggerKey}:ae_industries`,
        url: 'alpha-engine://api/research/industries',
        contract: cohort.aeContract || 'alpha-engine-industry-research/v1',
        section: `${cohort.industryKey}:ae_industries`,
        acceptanceAt: new Date().toISOString(),
        retrievedAt: new Date().toISOString(),
        extractionCompleteness: 'complete',
        contentSha256: sha256Hex(aeText),
        injectionSignalsDetected: 0,
        evidenceSnapshot: aeText
      }
    })
  }
  {
    const ref = `E${items.length + 1}`
    const compLines = comparison.comparableMetrics.map(m =>
      `- ${m.label} [${m.comparabilityBasis}, ${m.unit}]: ` +
      m.peers.map(p => `${p.symbol}=${p.value} (${p.fiscalPeriod})`).join(', ') +
      ` | spread=${m.spread}`
    )
    const exclLines = comparison.excludedComparisons.slice(0, 6).map(x =>
      `- EXCLUDED ${x.symbol} (${x.metricKey}): ${x.reason}`
    )
    const detText = [
      `Deterministic Industry Cohort Matrix (${cohort.label}):`,
      ...(compLines.length ? compLines : [`- Peers with verified filings: ${peerSnapshots.map(p => p.symbol).join(', ')} (qualitative & metric comparison grounded in E1..E${items.length}).`]),
      ...(exclLines.length ? ['Excluded Non-Comparable Items:', ...exclLines] : []),
      'NOTE: Peer revenue ratios reflect relative peer-cohort scale ONLY, NOT total market share.'
    ].join('\n')

    const framed = frameUntrustedEvidence({
      ref,
      title: `${cohort.industryKey} Deterministic Peer Matrix`,
      sourceUrl: 'https://www.sec.gov/edgar/searchedgar/companysearch',
      acceptanceAt: new Date().toISOString(),
      text: detText
    })

    items.push({
      ref,
      kind: 'deterministic_peer_matrix',
      symbol: cohort.symbol,
      form: 'PEER_MATRIX',
      filingDate: peerSnapshots[0]?.filingDate || null,
      accession: triggerKey,
      sourceKind: 'filing',
      framedText: framed.framedText,
      provenance: {
        sourceKind: 'filing',
        sourceRef: triggerKey,
        url: 'https://www.sec.gov/edgar/searchedgar/companysearch',
        section: `${cohort.industryKey}:deterministic_matrix`,
        acceptanceAt: new Date().toISOString(),
        retrievedAt: new Date().toISOString(),
        extractionCompleteness: 'complete',
        contentSha256: sha256Hex(detText),
        injectionSignalsDetected: 0,
        evidenceSnapshot: detText
      }
    })
  }

  return items
}

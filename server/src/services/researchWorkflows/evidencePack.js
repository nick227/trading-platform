import { USER_FACING_RANGE_HORIZONS } from '../alphaEngine/rangeHorizons.js'
/**
 * Builds a workflow's evidence pack from the consolidated Alpha Engine gateway (plus SEC filing
 * metadata and peer theses where a workflow asks for them). Each item gets a short ref (E1, E2,
 * ...) that the model may cite; a ref maps back to a citable record with provenance. The model
 * never sees an item it could not cite, and can cite nothing that is not in the pack.
 */
import {
  readHistoricalBaseRates, readMarketRegime, readResearchKnowledge
} from '../ai/evidence/alphaEngineEvidenceGateway.js'
import { fetchSecFilingsEvidence } from '../ai/evidence/secFilingsEvidenceFetcher.js'
import { findingRecord } from '../researchLedger/engineEvidence.js'
import { analogsItem, contradictionItems, dossierItem, fundamentalsItem, horizonsItem, industryCache, macroItem, synthesisCache, synthesisItem } from './labEvidence.js'

const MAX_ITEMS = 24
// Alpha Engine's longer research summaries carry more numbers; they get more room.
const LONG_KINDS = new Set(['fundamentals', 'company_dossier', 'historical_analogs', 'horizon_statistics', 'macro_regimes', 'research_synthesis', 'research_contradiction'])
const pct = x => (typeof x === 'number' ? `${(x * 100).toFixed(1)}%` : 'n/a')
const usd = x => (typeof x === 'number' ? `$${x.toFixed(2)}` : 'n/a')

function rangeText(pr) {
  const h = pr?.horizons ?? {}
  return USER_FACING_RANGE_HORIZONS.filter(k => h[k]).map(k =>
    `${k}-session 80% range ${usd(h[k].lower80)}–${usd(h[k].upper80)} (50%: ${usd(h[k].lower50)}–${usd(h[k].upper50)})`).join('; ')
}

/** The cited ranges as a chart series: today's close and the 50% and 80% bounds per horizon. */
function rangeChart(symbol, session, pr) {
  const h = pr?.horizons ?? {}
  const horizons = Object.fromEntries(USER_FACING_RANGE_HORIZONS.filter(k => h[k]).map(k => [k, {
    lower80: h[k].lower80 ?? null, upper80: h[k].upper80 ?? null, lower50: h[k].lower50 ?? null, upper50: h[k].upper50 ?? null }]))
  return typeof pr?.close === 'number' && Object.keys(horizons).length ? { type: 'range', symbol, session, close: pr.close, horizons } : null
}

function baseRateText(br) {
  if (!br || br.status !== 'available') return null
  const views = (br.views ?? []).map(v => {
    const parts = Object.entries(v.horizons ?? {}).filter(([, x]) => x?.label && x.label !== 'too few episodes')
      .map(([h, x]) => `${h}d: up ${pct(x.pct_up)} of ${x.episodes} episodes, ${x.label}`)
    return parts.length ? `${v.view} (${v.cell}): ${parts.join('; ')}` : null
  }).filter(Boolean)
  return views.length ? views.join(' | ') : br.summary ?? null
}

/** One quarter after the last periodic filing, rolled forward past the session if needed. */
export function nextReportEstimate(filed, session) {
  const d = new Date(`${filed}T12:00:00Z`)
  do { d.setUTCDate(d.getUTCDate() + 91) } while (d.toISOString().slice(0, 10) <= session)
  return d.toISOString().slice(0, 10)
}

export async function buildEvidencePack({ handle, request, session, engine, prismaClient, filingsClient = null, now = () => new Date() }) {
  const items = []
  const errors = []
  const estimates = {}
  const add = (kind, title, text, cite) => {
    if (items.length >= MAX_ITEMS) return
    items.push({ ref: `E${items.length + 1}`, kind, title: String(title).slice(0, 200), text: String(text).slice(0, LONG_KINDS.has(kind) ? 1100 : 700), cite })
  }

  for (const filter of request.knowledge ?? []) {
    try {
      const k = await readResearchKnowledge(engine, { ...filter, limit: 12 })
      if (k?.status !== 'available') continue
      for (const f of k.findings ?? []) {
        if (items.some(i => i.cite?.record?.source_ref === f.source_ref)) continue
        const rec = findingRecord(f, k.asOfSession ?? session)
        add('engine_finding', rec.title, rec.summary + (f.limitations?.length ? ` Limits: ${f.limitations.join(' ')}` : ''),
          { type: 'engine', record: rec })
      }
    } catch (e) { errors.push(`knowledge: ${e.message}`) }
  }

  for (const symbol of request.regime ?? []) {
    try {
      const r = await readMarketRegime(engine, symbol, { asOfSession: session, lookbackDays: 20 })
      if (r?.status !== 'available') continue
      const g = r.regime ?? {}
      const m = r.marketState ?? {}
      const hist = (r.recentHistory ?? []).map(x => x.regime ?? x.state).filter(Boolean)
      add('regime', `${symbol} regime ${session}`,
        `${symbol}: regime ${g.regime ?? 'n/a'} (score ${g.score ?? 'n/a'}), close ${usd(g.close)} vs SMA20 ${usd(g.sma20)} and SMA200 ${usd(g.sma200)}, confirmed ${g.confirmedBars ?? '?'} bars` +
        (hist.length ? `; last ${hist.length} sessions: ${[...new Set(hist)].join('/')}` : '') +
        (m.vixClose != null ? `. Market: VIX ${m.vixClose.toFixed(1)}, VIX/VIX3M ${m.vixToVix3m?.toFixed(2) ?? 'n/a'}, SPY 21d realized vol ${pct(m.spyRealizedVol21)}.` : '.') +
        ' Describes the trend; not a forecast.',
        { type: 'engine', record: r })
    } catch (e) { errors.push(`regime ${symbol}: ${e.statusCode === 404 ? 'not published for this session' : e.message}`) }
  }

  for (const symbol of request.context ?? []) {
    try {
      const b = await readHistoricalBaseRates(engine, symbol, { asOfSession: session })
      if (b?.status !== 'available') continue
      add('range_and_base_rates', `${symbol} ranges and base rates ${session}`,
        `${symbol} close ${usd(b.priceRange?.close)}. ${rangeText(b.priceRange)}. Ranges describe move size, not direction. ` +
        `Base rates: ${baseRateText(b.baseRates) ?? 'none'}. Directional signal: ${b.directionalSignal?.status ?? 'n/a'}.`,
        { type: 'engine', record: { ...b, chart: rangeChart(symbol, session, b.priceRange) } })
    } catch (e) { errors.push(`context ${symbol}: ${e.statusCode === 404 ? 'not published for this session' : e.message}`) }
  }

  if (request.filings?.length) {
    try {
      const rows = await fetchSecFilingsEvidence({ symbols: request.filings, asOfSession: session,
        retrievedCutoff: now().toISOString(), limit: 25, client: filingsClient })
      // Estimated next report date per company: last periodic filing (10-Q/10-K) plus one quarter.
      for (const symbol of request.filings) {
        const periodic = rows.filter(f => f.symbol === symbol && ['10-Q', '10-K'].includes(f.filingType))
          .sort((a, b) => String(b.publishedAt).localeCompare(String(a.publishedAt)))[0]
        if (!periodic) continue
        const filed = String(periodic.publishedAt).slice(0, 10)
        const estimate = nextReportEstimate(filed, session)
        estimates[symbol] = estimate
        add('earnings_date_estimate', `${symbol} next report (estimated ${estimate})`,
          `${symbol} last filed a ${periodic.filingType} on ${filed}. Companies report about once a quarter, so the next report is estimated near ${estimate}. ` +
          'Estimated from filing history, not a confirmed date; use it for earnings watch items.',
          { type: 'filing', sourceRef: periodic.url ?? periodic.id ?? periodic.title, url: typeof periodic.url === 'string' && periodic.url.startsWith('https://') ? periodic.url : null,
            title: `${symbol} ${periodic.filingType} filed ${filed}`, observedAt: periodic.publishedAt ?? null })
      }
      for (const f of rows.filter(r => !['10-Q', '10-K'].includes(r.filingType)).slice(0, 4)) {
        add('filing', f.title, `${f.title}. Metadata only (form type and date); the filing text was not read.`,
          { type: 'filing', sourceRef: f.url ?? f.id ?? f.title, url: typeof f.url === 'string' && f.url.startsWith('https://') ? f.url : null,
            title: f.title, observedAt: f.publishedAt ?? null })
      }
    } catch (e) { errors.push(`filings: ${e.message}`) }
  }

  // Longer-form Alpha Engine research: reported fundamentals with sector context, historical
  // analogs, return statistics by holding period, and macro regime tables.
  const industries = industryCache(engine)
  const syntheses = synthesisCache(engine)
  const lab = [
    ...(request.syntheses ?? []).map(topic => ['synthesis', topic, () => synthesisItem(syntheses, topic, session)]),
    // Fundamentals come as Alpha Engine's company file where it has one, otherwise the plain filings.
    ...(request.fundamentals ?? []).map(symbol => ['fundamentals', symbol, async () => (await dossierItem(engine, symbol, session, industries).catch(() => null)) ?? fundamentalsItem(engine, symbol, session, industries)]),
    ...(request.analogs ?? []).map(q => ['analogs', `${q.mode ?? 'macro'} ${q.symbol ?? 'SPY'}`, () => analogsItem(engine, q, session)]),
    ...(request.horizons ?? []).map(symbol => ['horizons', symbol, () => horizonsItem(engine, symbol, session)]),
    ...(request.macro ?? []).map(q => ['macro', q.asset ?? 'SPY', () => macroItem(engine, q, session)]),
    ...(request.contradictions ? [['contradictions', 'matching', () => contradictionItems(engine, request.contradictions, session)]] : [])
  ]
  for (const [label, subject, build] of lab) {
    try {
      for (const item of [await build()].flat()) {
        if (item && !items.some(i => i.cite?.record?.source_ref === item.cite.record.source_ref)) add(item.kind, item.title, item.text, item.cite)
      }
    } catch (e) { errors.push(`${label} ${subject}: ${e.message}`) }
  }

  const peers = []
  if (request.peers) {
    const rows = await prismaClient.researchLedgerEntry.findMany({
      where: { ownerKind: 'platform_agent', kind: 'thesis', status: { in: ['forming', 'investigating', 'active', 'under_review'] }, NOT: { ownerId: handle } },
      orderBy: { updatedAt: 'desc' }, take: 8
    })
    for (const row of rows) {
      const rev = await prismaClient.researchLedgerRevision.findFirst({ where: { entryId: row.id, revision: row.currentRevision } })
      const body = rev?.body ?? {}
      peers.push({ ref: `P${peers.length + 1}`, entryId: row.id, owner: row.ownerId, title: row.title, symbol: row.symbol,
        statement: body.statement ?? '', invalidation: body.invalidationConditions ?? [] })
    }
  }

  return { items, peers, errors, estimates }
}

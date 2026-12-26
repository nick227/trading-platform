/**
 * Alpha Engine's longer-form research as citable evidence for the analysts: reported fundamentals
 * with the company's place in its sector, historical analogs (what followed the most similar past
 * states), return statistics by horizon, and macro regime tables. Each builder reads through the
 * evidence gateway and returns a pack item: a plain summary the model reads, and a record the ledger
 * stores, including a compact `chart` series so a publication can draw exactly what was cited.
 * Everything here is descriptive history, never a forecast; the summaries say so.
 */
import {
  fetchContradictions, fetchFundamentalIntelligence, fetchHistoricalAnalogs, fetchHorizonStatistics, fetchIndustryResearch,
  fetchMacroIntelligence, fetchStockDossier, fetchSyntheses
} from '../ai/evidence/alphaEngineEvidenceGateway.js'

const pct = (x, d = 1) => (typeof x === 'number' && Number.isFinite(x) ? `${(x * 100).toFixed(d)}%` : 'n/a')
const signed = (x, d = 1) => (typeof x === 'number' && Number.isFinite(x) ? `${x >= 0 ? '+' : ''}${(x * 100).toFixed(d)}%` : 'n/a')
const r6 = x => (typeof x === 'number' && Number.isFinite(x) ? Math.round(x * 1e6) / 1e6 : null)
const money = x => {
  if (typeof x !== 'number' || !Number.isFinite(x)) return 'n/a'
  const a = Math.abs(x)
  return a >= 1e9 ? `$${(x / 1e9).toFixed(1)}B` : a >= 1e6 ? `$${(x / 1e6).toFixed(0)}M` : `$${x.toFixed(2)}`
}
const ordinal = n => { const v = n % 100; return n + (['th', 'st', 'nd', 'rd'][(v - 20) % 10] || ['th', 'st', 'nd', 'rd'][v] || 'th') }
const HORIZON_WORD = Object.freeze({ 1: 'next session', 5: 'next week', 21: 'next month', 63: 'next quarter', 126: 'next six months', 252: 'next year' })
const limits = (raw, extra = []) => [...extra, ...(Array.isArray(raw) ? raw : [])].slice(0, 4).map(x => String(x).slice(0, 300))

/** Industry research is one payload for every company; fetch it once per pack. */
export function industryCache(engine) {
  let pending = null
  return () => (pending ??= fetchIndustryResearch(engine).then(r => (r.status === 'available' ? r.data : null)).catch(() => null))
}

function quarterlyHistory(c) {
  return [...(c?.history ?? [])].filter(h => h.period_type === 'quarterly' || h.form === '10-Q')
    .sort((a, b) => String(a.period_end).localeCompare(String(b.period_end))).slice(-12)
}

async function sectorContext(industries, symbol, fallbackSector) {
  const ind = await industries?.()
  const peer = (ind?.companies ?? []).find(x => x.ticker === symbol)
  const sector = (ind?.sectors ?? []).find(x => x.sector === (peer?.sector ?? fallbackSector))
  const peers = sector ? (ind.companies ?? []).filter(x => x.sector === sector.sector) : []
  return { peer, sector, peers, medianOf: key => sector?.benchmarks?.[key]?.median }
}

function fundamentalsChart(symbol, history, ctx, fallbackSector) {
  return {
    type: 'fundamentals', symbol, sector: ctx.sector?.sector ?? fallbackSector ?? null,
    quarters: history.map(h => ({ period: h.period_end, filed: h.filed, revenue: r6(h.metrics?.revenue),
      operatingMargin: r6(h.derived?.operating_margin), netMargin: r6(h.derived?.net_margin), revenueYoy: r6(h.derived?.revenue_yoy_pct) })),
    peers: ctx.peers.slice(0, 16).map(x => ({ symbol: x.ticker, operatingMargin: r6(x.metrics?.operating_margin), revenueYoy: r6(x.metrics?.revenue_yoy_pct) })),
    sectorMedian: ctx.sector ? { operatingMargin: r6(ctx.medianOf('operating_margin')), revenueYoy: r6(ctx.medianOf('revenue_yoy_pct')) } : null
  }
}

export async function fundamentalsItem(engine, symbol, session, industries) {
  const r = await fetchFundamentalIntelligence(engine, { symbol, asOfSession: session })
  if (r.status !== 'available') return null
  const c = (r.data?.companies ?? []).find(x => x.ticker === symbol)
  const q = c?.latest_quarterly
  if (!q) return null
  const m = q.metrics ?? {}
  const d = q.derived ?? {}
  const history = quarterlyHistory(c)
  const margins = history.map(h => h.derived?.operating_margin).filter(v => typeof v === 'number')

  const ctx = await sectorContext(industries, symbol, c.sector)
  const { peer, sector, peers } = ctx
  const rank = key => {
    const vals = peers.map(x => x.metrics?.[key]).filter(v => typeof v === 'number').sort((a, b) => b - a)
    const v = peer?.metrics?.[key]
    return typeof v === 'number' && vals.length > 1 ? `${ordinal(vals.indexOf(v) + 1)} of ${vals.length}` : null
  }
  const medianOf = key => sector?.benchmarks?.[key]?.median

  const studies = (r.data?.empirical_studies ?? []).slice(0, 2)
    .map(s => `Alpha Engine tested "${String(s.hypothesis).trim().replace(/\.$/, '')}": ${String(s.verdict).replace(/_/g, ' ')} (p ${Number(s.p_value).toFixed(2)}).`)

  const text = [
    `${symbol} (${c.industry ?? c.sector}), ${q.form} for the quarter ended ${q.period_end}, filed ${q.filed}:`,
    `revenue ${money(m.revenue)} (${signed(d.revenue_yoy_pct)} y/y), operating margin ${pct(d.operating_margin)}` +
      `${typeof d.operating_margin_yoy_bps === 'number' ? ` (${d.operating_margin_yoy_bps >= 0 ? '+' : ''}${Math.round(d.operating_margin_yoy_bps)} bps y/y)` : ''}, ` +
      `net margin ${pct(d.net_margin)}, diluted EPS ${typeof m.eps_diluted === 'number' ? `$${m.eps_diluted.toFixed(2)}` : 'n/a'} (${signed(d.eps_yoy_pct)} y/y)` +
      `${typeof d.debt_to_equity === 'number' ? `, debt/equity ${d.debt_to_equity.toFixed(2)}` : ''}.`,
    margins.length >= 4 ? `Operating margin over the last ${margins.length} quarters: ${pct(Math.min(...margins))} to ${pct(Math.max(...margins))}, latest ${pct(margins.at(-1))}.` : null,
    sector ? `Against ${peers.length} ${sector.sector} companies Alpha Engine covers: revenue growth ${rank('revenue_yoy_pct') ?? 'unranked'} (sector median ${signed(medianOf('revenue_yoy_pct'))}), operating margin ${rank('operating_margin') ?? 'unranked'} (median ${pct(medianOf('operating_margin'))}).` : null,
    ...studies,
    'Reported figures from SEC XBRL filings, point-in-time by filing date. They describe the business, not the next price move.'
  ].filter(Boolean).join(' ')

  const record = {
    recordType: 'fundamentals',
    source_ref: `alpha-engine:fundamentals:${symbol}:${q.filed}`,
    sourceContract: r.sourceContract, gatewayContract: r.gatewayContract, contentHash: r.contentHash,
    title: `${symbol} reported fundamentals, ${q.form} filed ${q.filed}`,
    summary: text, asOfSession: session, symbol, evidence_kind: 'reported_filings',
    limitations: limits(r.data?.limitations),
    chart: fundamentalsChart(symbol, history, ctx, c.sector)
  }
  return { kind: 'fundamentals', title: record.title, text, cite: { type: 'engine', record } }
}

const STUDY_WORD = Object.freeze({ supported: 'supported', not_supported: 'not supported', insufficient_sample: 'too few cases to tell', unsupported: 'not supported', closed: 'closed' })

/**
 * A company dossier: Alpha Engine's single file on one stock (SEC fundamentals, its place among
 * sector peers, recent price behaviour and calibrated ranges, and the studies that apply to it).
 * Cited as one item with the fundamentals chart; analysts may write fundamental checks from it.
 */
export async function dossierItem(engine, symbol, session, industries) {
  const r = await fetchStockDossier(engine, symbol, { asOfSession: session })
  if (r.status !== 'available' || !r.data?.fundamentals?.latest_quarterly) return null
  const d = r.data
  const f = d.fundamentals
  const q = f.latest_quarterly
  const m = q.metrics ?? {}
  const dv = q.derived ?? {}
  const t = d.uncertainty_and_behavior?.trailing ?? {}
  const pr = d.uncertainty_and_behavior?.price_range?.horizons?.['5'] // the 21-session band is withdrawn (too narrow)
  const pctile = d.industry_comparison?.company?.sector_percentiles ?? {}
  const history = quarterlyHistory(f)
  const ctx = await sectorContext(industries, symbol, f.sector)
  const studies = (d.scientific_evidence?.records ?? []).slice(0, 3)
    .map(x => `"${String(x.title).replace(/\?$/, '')}?": ${STUDY_WORD[x.status] ?? String(x.status).replace(/_/g, ' ')}`)
  const text = [
    `${d.identity?.name ?? symbol} (${symbol}, ${f.industry ?? f.sector}). ${q.form} for the quarter ended ${q.period_end}, filed ${q.filed}:`,
    `revenue ${money(m.revenue)} (${signed(dv.revenue_yoy_pct)} y/y), operating margin ${pct(dv.operating_margin)}` +
      `${typeof dv.operating_margin_yoy_bps === 'number' ? ` (${dv.operating_margin_yoy_bps >= 0 ? '+' : ''}${Math.round(dv.operating_margin_yoy_bps)} bps y/y)` : ''}, net margin ${pct(dv.net_margin)}` +
      `${typeof m.eps_diluted === 'number' ? `, diluted EPS $${m.eps_diluted.toFixed(2)} (${signed(dv.eps_yoy_pct)} y/y)` : ''}.`,
    Object.keys(pctile).length ? `Among ${f.sector} peers it ranks above ${Math.round(pctile.operating_margin ?? 0)}% on operating margin and ${Math.round(pctile.revenue_yoy_pct ?? 0)}% on revenue growth.` : null,
    t.last_close != null ? `Price ${money(t.last_close)} on ${t.as_of_session}: ${signed(t.return_21s)} over a month, ${signed(t.return_63s)} over a quarter, annualized volatility ${pct(t.realized_vol_21s_ann)}.` : null,
    pr ? `5-session 80% range ${money(pr.lower80)} to ${money(pr.upper80)}.` : null,
    studies.length ? `Alpha Engine studies that apply: ${studies.join('; ')}.` : null,
    'Reported figures from SEC filings by filing date, and price ranges that describe uncertainty; none of it is a forecast.'
  ].filter(Boolean).join(' ')
  const record = {
    recordType: 'company_dossier',
    source_ref: `alpha-engine:dossier:${symbol}:${q.filed}:${String(d.dossier_sha256 ?? '').slice(0, 12) || session}`,
    sourceContract: r.sourceContract, gatewayContract: r.gatewayContract, contentHash: r.contentHash,
    title: `${symbol} company file: ${q.form} filed ${q.filed}`,
    summary: text, asOfSession: session, symbol, evidence_kind: 'reported_filings',
    limitations: limits(d.limitations),
    chart: fundamentalsChart(symbol, history, ctx, f.sector)
  }
  return { kind: 'company_dossier', title: record.title, text, cite: { type: 'engine', record } }
}

/** Syntheses are one payload; fetch once per pack. */
export function synthesisCache(engine) {
  let pending = null
  return () => (pending ??= fetchSyntheses(engine).then(r => (r.status === 'available' ? r : null)).catch(() => null))
}
const CONFIDENCE_WORD = Object.freeze({ high_evidence: 'strong evidence', moderate_evidence: 'moderate evidence', mixed_evidence: 'mixed evidence', low_evidence: 'limited evidence' })

/** One of Alpha Engine's research syntheses (its plain-language summary of a whole topic), by topic. */
export async function synthesisItem(syntheses, topic, session) {
  const r = await syntheses?.()
  const x = (r?.data?.syntheses ?? []).find(s => s.topic === topic || s.slug === topic || s.synthesis_id === topic)
  if (!x) return null
  const e = x.evidence_summary ?? {}
  const text = [
    `Alpha Engine synthesis "${x.title}" (${CONFIDENCE_WORD[x.confidence_label] ?? String(x.confidence_label ?? '').replace(/_/g, ' ')}; ${e.supporting_count ?? 0} supporting records, ${e.negative_count ?? 0} negative results, ${e.contradiction_count ?? 0} contradictions): ${x.dek}`,
    ...(x.key_takeaways ?? []).slice(0, 3),
    x.open_questions?.length ? `Still open: ${x.open_questions[0]}` : null,
    x.limitations?.length ? `Limits: ${x.limitations[0]}` : null
  ].filter(Boolean).join(' ')
  const record = {
    recordType: 'research_synthesis',
    source_ref: `alpha-engine:synthesis:${x.synthesis_id}:${String(x.published_at ?? session).slice(0, 10)}`,
    sourceContract: r.sourceContract, gatewayContract: r.gatewayContract, contentHash: r.contentHash,
    title: `Alpha Engine synthesis: ${x.title}`,
    summary: text, asOfSession: session, symbol: null, evidence_kind: 'research_synthesis',
    limitations: limits(x.limitations),
    link: `/alpha-engine/syntheses/${encodeURIComponent(x.slug ?? x.synthesis_id)}`
  }
  return { kind: 'research_synthesis', title: record.title, text, cite: { type: 'engine', record } }
}

const CONTRA_STATUS = Object.freeze({ regime_explained: 'explained by conditions', sample_limited: 'limited by sample size', unresolved: 'unresolved' })

/**
 * Alpha Engine's documented contradictions: two of its own results that disagree, and the condition
 * that may explain why. Picks those touching the given tickers or sectors (or of the given kinds).
 */
export async function contradictionItems(engine, { tickers = [], sectors = [], kinds = [], limit = 2 }, session) {
  const r = await fetchContradictions(engine, {})
  if (r.status !== 'available') return []
  const all = r.data?.contradictions ?? []
  const score = c => (c.related_tickers ?? []).filter(t => tickers.includes(t)).length * 2 + (c.related_sectors ?? []).filter(x => sectors.includes(x)).length + (kinds.includes(c.kind) ? 1 : 0) + (c.status === 'unresolved' ? 0.5 : 0)
  return all.map(c => [c, score(c)]).filter(([, n]) => n > 0).sort((a, b) => b[1] - a[1]).slice(0, limit).map(([c]) => {
    const text = [
      `Alpha Engine contradiction (${String(c.kind).replace(/_/g, ' ')}, ${CONTRA_STATUS[c.status] ?? c.status}): ${c.title}.`,
      c.plain_explanation,
      `One result: ${c.side_a?.claim} (${c.side_a?.metric_summary}). The other: ${c.side_b?.claim} (${c.side_b?.metric_summary}).`,
      c.condition_explaining_difference ? `What may explain it: ${c.condition_explaining_difference}` : null
    ].filter(Boolean).join(' ')
    const record = {
      recordType: 'research_contradiction',
      source_ref: `alpha-engine:contradiction:${c.contradiction_id}:${String(r.data?.artifact_sha256 ?? session).slice(0, 12)}`,
      sourceContract: r.sourceContract, gatewayContract: r.gatewayContract, contentHash: r.contentHash,
      title: `Where Alpha Engine's evidence disagrees: ${c.title}`,
      summary: text, asOfSession: session, symbol: null, evidence_kind: 'research_contradiction',
      limitations: [],
      chart: { type: 'contradiction', status: c.status, kind: c.kind, title: c.title,
        sideA: { claim: c.side_a?.claim ?? null, metric: c.side_a?.metric_summary ?? null },
        sideB: { claim: c.side_b?.claim ?? null, metric: c.side_b?.metric_summary ?? null },
        condition: c.condition_explaining_difference ?? null }
    }
    return { kind: 'research_contradiction', title: record.title, text, cite: { type: 'engine', record } }
  })
}

export async function analogsItem(engine, { mode = 'macro', symbol = 'SPY', horizon = 21 }, session) {
  const r = await fetchHistoricalAnalogs(engine, { mode, symbol, asOfSession: session, horizon, topK: 15 })
  if (r.status !== 'available') return null
  const a = r.data ?? {}
  const o = a.outcome_distribution
  if (!o || !(o.n_analogs > 0)) return null
  const q = a.query_state ?? {}
  const subject = mode === 'macro' ? 'the market' : a.symbol ?? symbol
  const state = [q.r21 != null && `21-session return ${signed(q.r21)}`, q.vol21 != null && `daily volatility ${pct(q.vol21, 2)}`,
    q.dist_high126 != null && `${pct(Math.abs(q.dist_high126))} below its six-month high`, q.vix != null && `VIX ${Number(q.vix).toFixed(1)}`].filter(Boolean).join(', ')
  const years = (a.analogs ?? []).map(x => String(x.session).slice(0, 4)).sort()
  const text = [
    `Historical analogs for ${subject} as of ${a.as_of_session ?? session} (${state}).`,
    `The ${o.n_analogs} most similar past states${years.length ? ` (${years[0]}–${years.at(-1)})` : ''} were followed over the ${HORIZON_WORD[a.horizon_sessions] ?? `${a.horizon_sessions} sessions`} by a median return of ${signed(o.median)}, positive ${pct(o.pct_positive, 0)} of the time, with 80% between ${signed(o.p10)} and ${signed(o.p90)}.`,
    o.unconditional_median != null ? `Across all ${Number(o.unconditional_sample_size ?? 0).toLocaleString('en-US')} periods in the sample: median ${signed(o.unconditional_median)}, 80% spread ${pct(o.unconditional_p90_p10_spread)} (analog spread is ${Number(o.spread_ratio_vs_unconditional).toFixed(2)}× that).` : null,
    `Sample quality: ${o.sample_quality ?? 'unknown'}. Analogs describe what followed similar conditions; they are not a forecast.`
  ].filter(Boolean).join(' ')
  const record = {
    recordType: 'historical_analogs',
    source_ref: `alpha-engine:analogs:${mode}:${a.symbol ?? symbol}:${a.horizon_sessions}:${a.as_of_session ?? session}`,
    sourceContract: r.sourceContract, gatewayContract: r.gatewayContract, contentHash: r.contentHash,
    title: `Historical analogs: ${subject === 'the market' ? 'market' : subject}, ${a.horizon_sessions}-session outcomes`,
    summary: text, asOfSession: a.as_of_session ?? session, symbol: a.symbol ?? symbol, evidence_kind: 'historical_analogs',
    limitations: limits(a.limitations, ['Descriptive, not a forecast.']),
    chart: {
      type: 'analogs', mode, symbol: a.symbol ?? symbol, horizon: a.horizon_sessions,
      distribution: { n: o.n_analogs, median: r6(o.median), p10: r6(o.p10), p25: r6(o.p25), p75: r6(o.p75), p90: r6(o.p90), pctPositive: r6(o.pct_positive) },
      unconditional: { n: o.unconditional_sample_size ?? null, median: r6(o.unconditional_median), spread: r6(o.unconditional_p90_p10_spread) },
      analogs: (a.analogs ?? []).slice(0, 20).map(x => ({ session: x.session, forwardReturn: r6(x.forward_return) }))
    }
  }
  return { kind: 'historical_analogs', title: record.title, text, cite: { type: 'engine', record } }
}

export async function horizonsItem(engine, symbol, session) {
  const r = await fetchHorizonStatistics(engine, { entity: symbol })
  if (r.status !== 'available') return null
  const rows = (r.data?.entity_horizon_records ?? []).filter(x => x.entity === symbol)
    .sort((a, b) => a.horizon_sessions - b.horizon_sessions)
  if (!rows.length) return null
  const ds = rows[0].dataset
  const text = [
    `${symbol} returns by holding period in Alpha Engine's pre-holdout history (${ds}):`,
    rows.map(x => `${HORIZON_WORD[x.horizon_sessions] ?? `${x.horizon_sessions} sessions`}: median ${signed(x.median_return, 2)}, 80% between ${signed(x.p10)} and ${signed(x.p90)}, up ${pct(x.pct_positive, 0)} of ${Number(x.independent_episodes).toLocaleString('en-US')} periods`).join('; ') + '.',
    rows[0].annualized_vol != null ? `Annualized volatility ${pct(rows[0].annualized_vol)}.` : null,
    rows.some(x => x.sample_sufficiency && x.sample_sufficiency !== 'sufficient')
      ? `Too few independent periods to rely on for: ${rows.filter(x => x.sample_sufficiency && x.sample_sufficiency !== 'sufficient').map(x => HORIZON_WORD[x.horizon_sessions] ?? `${x.horizon_sessions} sessions`).join(', ')}.` : null,
    'Longer horizons widen the range more slowly than they raise the median; this is history, not a forecast.'
  ].filter(Boolean).join(' ')
  const record = {
    recordType: 'horizon_statistics',
    source_ref: `alpha-engine:horizons:${symbol}:${r.data?.artifact_sha256?.slice(0, 16) ?? session}`,
    sourceContract: r.sourceContract, gatewayContract: r.gatewayContract, contentHash: r.contentHash,
    title: `${symbol} return distribution by holding period`,
    summary: text, asOfSession: session, symbol, evidence_kind: 'historical_simulation',
    limitations: limits(r.data?.limitations),
    chart: { type: 'horizons', symbol, dataset: ds,
      rows: rows.map(x => ({ horizon: x.horizon_sessions, median: r6(x.median_return), p10: r6(x.p10), p25: r6(x.p25), p75: r6(x.p75), p90: r6(x.p90), pctPositive: r6(x.pct_positive), n: x.independent_episodes })) }
  }
  return { kind: 'horizon_statistics', title: record.title, text, cite: { type: 'engine', record } }
}

const REGIME_WORD = Object.freeze({
  monetary_policy: 'Fed policy', yield_curve: 'yield curve', credit_spread: 'credit spreads', credit_and_labor: 'credit and labor',
  inflation: 'inflation', inflation_real_rates: 'real rates', growth: 'growth', volatility: 'volatility'
})
const factorWord = k => k.replace(/_?chg(\d+)$/, ' $1-session change').replace(/_?ret(\d+)$/, ' $1-session return').replace(/_/g, ' ').trim()
const contrastWord = c => `${String(c.asset ?? '').replace(/^CMD_/, '')} over ${c.horizon_sessions} sessions, ${String(c.high_regime).replace(/_/g, ' ')} vs ${String(c.low_regime).replace(/_/g, ' ')} (${REGIME_WORD[c.regime_type] ?? String(c.regime_type).replace(/_/g, ' ')})`

export async function macroItem(engine, { asset = 'SPY', horizon = 21 }, session) {
  const r = await fetchMacroIntelligence(engine, { asset, horizon })
  if (r.status !== 'available') return null
  const d = r.data ?? {}
  const tables = (d.regime_tables ?? []).filter(t => t.asset === asset && t.horizon_sessions === horizon).slice(0, 4)
  if (!tables.length) return null
  const sens = (d.factor_sensitivities ?? []).find(f => f.asset === asset && f.horizon_sessions === horizon)
  const strongest = sens ? Object.entries(sens.sensitivities ?? {}).filter(([, v]) => typeof v?.corr === 'number' && v.n >= 60)
    .sort((a, b) => Math.abs(b[1].corr) - Math.abs(a[1].corr)).slice(0, 2) : []
  const supported = (d.regime_contrasts ?? []).filter(c => c.holm_supported || (typeof c.p_holm === 'number' && c.p_holm < 0.05))
  const text = [
    `${asset} ${HORIZON_WORD[horizon] ?? `${horizon}-session`} returns by macro regime (point-in-time ALFRED data, ${d.summary?.pre_holdout_first ?? '?'} to ${d.summary?.pre_holdout_last ?? '?'}):`,
    tables.map(t => `${REGIME_WORD[t.regime_type] ?? String(t.regime_type).replace(/_/g, ' ')}: ` + Object.entries(t.buckets ?? {})
      .map(([k, b]) => `${k.replace(/_/g, ' ')} median ${signed(b.median_return)} (up ${pct(b.pct_positive, 0)}, ${b.episodes} periods)`).join(', ')).join('; ') + '.',
    strongest.length ? `Strongest measured sensitivities: ${strongest.map(([k, v]) => `${factorWord(k)} correlation ${v.corr.toFixed(2)} (n ${v.n})`).join('; ')}.` : null,
    `Of ${d.summary?.regime_contrasts_tested ?? '?'} regime contrasts tested, ${supported.length} survived multiple-testing correction${supported.length ? `: ${supported.slice(0, 2).map(contrastWord).join('; ')}` : ''}. Most regime differences are not distinguishable from noise.`
  ].filter(Boolean).join(' ')
  const record = {
    recordType: 'macro_regimes',
    source_ref: `alpha-engine:macro:${asset}:${horizon}:${d.artifact_sha256?.slice(0, 16) ?? session}`,
    sourceContract: r.sourceContract, gatewayContract: r.gatewayContract, contentHash: r.contentHash,
    title: `${asset} returns by macro regime, ${horizon} sessions`,
    summary: text, asOfSession: session, symbol: asset, evidence_kind: 'historical_simulation',
    limitations: limits(d.limitations),
    chart: { type: 'regimes', asset, horizon,
      tables: tables.map(t => ({ regime: t.regime_type, buckets: Object.entries(t.buckets ?? {}).map(([k, b]) => ({ name: k, median: r6(b.median_return), p10: r6(b.p10), p90: r6(b.p90), pctPositive: r6(b.pct_positive), n: b.episodes })) })) }
  }
  return { kind: 'macro_regimes', title: record.title, text, cite: { type: 'engine', record } }
}

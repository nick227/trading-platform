/**
 * Alpha Engine output -> typed research evidence items.
 *
 * Pure functions. They never compute a statistic: every number comes from Alpha Engine as
 * published, and each item says what kind of knowledge it is (evidenceClass) and where it came
 * from (provenance). Missing or malformed sections are skipped, never filled in.
 *
 * evidenceClass
 *   validated    passed Alpha Engine's forward validation rule
 *   supported    passed a pre-registered historical test (not yet forward-validated)
 *   rejected     a pre-registered test that failed; kept so nobody re-discovers it
 *   measured     a calibrated quantity with a measured track record (ranges, base rates)
 *   descriptive  current state, not a forecast (regime, market state)
 *   absent       the engine reports that something does not exist (no validated signal)
 */
import { createHash } from 'node:crypto'
import { EVIDENCE_CLASSES } from '../researchLedger/ledger.js'

export { EVIDENCE_CLASSES }
export const EVIDENCE_KINDS = Object.freeze([
  'directional_status', 'validated_finding', 'registered_hypothesis', 'experiment', 'range_reliability',
  'calibrated_range', 'base_rate', 'regime', 'market_state'
])

const SESSION = /^\d{4}-\d{2}-\d{2}$/
const num = v => (typeof v === 'number' && Number.isFinite(v) ? v : null)
const str = (v, max = 400) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : null)
const session = v => (typeof v === 'string' && SESSION.test(v.slice(0, 10)) ? v.slice(0, 10) : null)
const pct = (v, digits = 1) => (num(v) == null ? 'n/a' : `${(v * 100).toFixed(digits)}%`)

function itemId(parts) {
  return 'ae_' + createHash('sha256').update(parts.map(p => String(p ?? '')).join('|')).digest('hex').slice(0, 32)
}

function item({ kind, evidenceClass, key, title, summary, symbol = null, asOfSession, horizonSessions = null, data, provenance }) {
  return {
    id: itemId([kind, provenance.contract, asOfSession, symbol, key, provenance.fingerprint]),
    kind, evidenceClass, symbol, asOfSession, horizonSessions,
    title: String(title).slice(0, 300), summary: String(summary).slice(0, 1200),
    data, provenance: { source: 'alpha_engine', ...provenance }
  }
}

/** Engine-wide evidence from the research console summary. */
export function engineEvidence(summary) {
  if (!summary || typeof summary !== 'object') return null
  const asOf = session(summary.lifecycle?.market_session) ?? null
  const contract = str(summary.summary_contract, 80) ?? 'research-console-summary'
  const base = { contract, asOf }
  const items = []

  const headline = summary.headline ?? {}
  const verified = Array.isArray(headline.items) ? headline.items : []
  items.push(item({
    kind: 'directional_status', evidenceClass: verified.length ? 'validated' : 'absent', key: 'headline',
    title: verified.length ? `${verified.length} validated directional result${verified.length === 1 ? '' : 's'}` : 'No validated directional signal',
    summary: verified.length
      ? 'At least one forward result has passed Alpha Engine validation.'
      : 'No forward result or publication has passed Alpha Engine validation. Direction calls are unproven.',
    asOfSession: asOf, data: { validated: verified.length, rule: str(headline.rule, 600) },
    provenance: { ...base, method: 'headline' }
  }))
  for (const v of verified) {
    const name = str(v.strategy, 120) ?? str(v.kind, 60) ?? 'result'
    items.push(item({
      kind: 'validated_finding', evidenceClass: 'validated', key: `${name}:${v.horizon ?? ''}`,
      title: `${name} passed validation`,
      summary: `Hit rate ${pct(v.hit_rate ?? v.holdout_hit_rate)} vs ${pct(v.baseline_always_up)} always-up over n=${v.n ?? v.holdout_signals ?? 'n/a'}.`,
      asOfSession: session(v.window?.[1] ?? v.market_date) ?? asOf,
      data: { strategy: name, horizon: v.horizon ?? null, n: num(v.n), hitRate: num(v.hit_rate ?? v.holdout_hit_rate),
        hitRateCi95: Array.isArray(v.hit_rate_ci95) ? v.hit_rate_ci95 : null, baseline: num(v.baseline_always_up),
        meanExcessVsSpy: num(v.mean_excess_vs_spy), evidence: str(v.evidence, 40) },
      provenance: { ...base, method: str(v.validation, 200) ?? 'forward_eval' }
    }))
  }

  const lab = summary.research_lab
  if (lab && Array.isArray(lab.hypotheses)) {
    const tests = Number.isInteger(lab.tests) ? lab.tests : lab.hypotheses.length
    const supported = lab.hypotheses.filter(h => h?.supported).length
    const labAsOf = session(lab.panel?.last) ?? asOf
    const labProv = { contract: 'pit_findings', asOf: labAsOf, method: 'pre-registered panel test', dataset: str(lab.data_quality?.source, 200),
      registered: session(lab.registered) }
    items.push(item({
      kind: 'experiment', evidenceClass: supported ? 'supported' : 'rejected', key: `lab:${lab.registered}`,
      title: `${tests} pre-registered hypotheses, ${supported} supported`,
      summary: `Registered ${lab.registered ?? 'n/a'} before the data was inspected; tested on a survivorship-free panel of about ${num(lab.panel?.names_per_date) ?? 'n/a'} stocks a day (${lab.panel?.first ?? '?'} to ${lab.panel?.last ?? '?'}). Every test is reported and p-values are adjusted across all ${tests}.`,
      asOfSession: labAsOf,
      data: { registered: session(lab.registered), tests, supported, panel: lab.panel ?? null, dataQuality: lab.data_quality ?? null,
        note: str(lab.note, 400), holdout: { status: 'not_reported', note: 'Holdout use is controlled inside Alpha Engine and is not exposed here.' } },
      provenance: labProv
    }))
    for (const h of lab.hypotheses) {
      if (!h || !str(h.id, 20)) continue
      const ok = Boolean(h.supported)
      items.push(item({
        kind: 'registered_hypothesis', evidenceClass: ok ? 'supported' : 'rejected', key: h.id,
        title: `${h.id} ${str(h.name, 120) ?? ''}: ${ok ? 'supported' : 'rejected'}`.trim(),
        summary: `${h.horizon_sessions ?? '?'}-session horizon. Rank IC ${num(h.rank_ic)?.toFixed(3) ?? 'n/a'} (t ${num(h.ic_t_nw)?.toFixed(2) ?? 'n/a'}), Holm-adjusted p ${num(h.p_holm)?.toFixed(3) ?? 'n/a'}; smallest effect the test could detect: IC ${num(h.min_detectable_ic_80pct_power)?.toFixed(3) ?? 'n/a'}.`,
        asOfSession: labAsOf, horizonSessions: Number.isInteger(h.horizon_sessions) ? h.horizon_sessions : null,
        data: { hypothesisId: h.id, name: str(h.name, 120), rankIc: num(h.rank_ic), tStat: num(h.ic_t_nw), pValue: num(h.p_value),
          pHolm: num(h.p_holm), pBh: num(h.p_bh), minDetectableIc: num(h.min_detectable_ic_80pct_power),
          decileSpread: num(h.decile_spread), decileSpreadCi95: Array.isArray(h.decile_spread_ci95) ? h.decile_spread_ci95 : null,
          dates: h.dates ?? null, nonOverlappingDates: h.nonoverlapping_dates ?? null, testsInFamily: tests,
          evidence: str(h.evidence, 40) },
        provenance: labProv
      }))
    }
  }

  const ranges = summary.price_range_forecasts
  for (const [track, rows] of [['historical_simulation', ranges?.historical_simulation], ['forward', ranges?.forward]]) {
    for (const r of Array.isArray(rows) ? rows : []) {
      if (!Number.isInteger(r?.horizon_sessions) || num(r.coverage80) == null) continue
      items.push(item({
        kind: 'range_reliability', evidenceClass: 'measured', key: `${track}:${r.horizon_sessions}`,
        title: `${r.horizon_sessions}-session 80% ranges held ${pct(r.coverage80)} of the time (${track === 'forward' ? 'live' : 'backtest'})`,
        summary: `Target 80%. ${track === 'forward' ? 'Live forecasts scored after the fact' : 'Walk-forward backtest'}${r.test_dates ? ` over ${r.test_dates} dates` : ''}${r.status && r.status !== 'available' ? `; status: ${r.status}` : ''}.`,
        asOfSession: session(r.computed_at) ?? asOf, horizonSessions: r.horizon_sessions,
        data: { track, coverage80: num(r.coverage80), coverage80Ci95: r.coverage80_ci95 ?? null, coverage50: num(r.coverage50),
          testDates: r.test_dates ?? null, forecasts: r.forecasts ?? null, testWindow: r.test_window ?? null,
          meanWidth80Pct: num(r.mean_width80_pct), status: str(r.status, 160) },
        provenance: { ...base, method: str(r.method, 80) ?? 'price_range' }
      }))
    }
  }

  const gaps = (Array.isArray(summary.unavailable) ? summary.unavailable : [])
    .map(u => ({ metric: str(u?.metric, 80), reason: str(u?.reason, 300) })).filter(u => u.metric)
  return { asOfSession: asOf, contract, items, gaps }
}

/** Evidence for one symbol from Alpha Engine's market research context (v1.2). */
export function symbolEvidence(ctx) {
  if (!ctx || ctx.status !== 'available' || !str(ctx.symbol, 12)) return null
  const symbol = ctx.symbol
  const asOf = session(ctx.asOfSession)
  const base = { contract: str(ctx.contract, 80) ?? 'alpha-engine-market-research', asOf,
    fingerprint: str(ctx.barFingerprints?.[symbol], 80), limitations: (ctx.limitations ?? []).filter(l => typeof l === 'string').slice(0, 6) }
  const items = []

  const pr = ctx.priceRange
  if (pr?.horizons && typeof pr.horizons === 'object') {
    const reliability = (ctx.rangeReliability?.historicalSimulation ?? []).concat(ctx.rangeReliability?.forward ?? [])
    for (const [h, b] of Object.entries(pr.horizons)) {
      const horizon = Number(h)
      if (!Number.isInteger(horizon) || ![b?.lower80, b?.upper80].every(v => num(v) != null)) continue
      const measured = reliability.filter(r => r?.horizonSessions === horizon)
        .map(r => ({ track: 'forecastDates' in r ? 'forward' : 'historical_simulation', coverage80: num(r.coverage80), n: r.n ?? null, status: str(r.status, 160) }))
      items.push(item({
        kind: 'calibrated_range', evidenceClass: 'measured', key: `range:${horizon}`, symbol,
        title: `${symbol} ${horizon}-session 80% range $${b.lower80.toFixed(2)}–$${b.upper80.toFixed(2)}`,
        summary: `About ±${((b.width80Pct ?? 0) * 50).toFixed(1)}% around $${num(pr.close)?.toFixed(2) ?? 'n/a'}. Describes the size of likely moves, not their direction. Measured coverage is pooled across stocks.`,
        asOfSession: session(pr.featureSession) ?? asOf, horizonSessions: horizon,
        data: { close: num(pr.close), lower80: b.lower80, upper80: b.upper80, lower50: num(b.lower50), upper50: num(b.upper50),
          width80Pct: num(b.width80Pct), width50Pct: num(b.width50Pct), measuredCoverage: measured,
          reliabilityScope: str(ctx.rangeReliability?.scope, 200) },
        provenance: { ...base, method: str(pr.method, 80), availableAt: str(pr.availableAt, 40) }
      }))
    }
  }

  const br = ctx.baseRates
  if (br?.status === 'available' && Array.isArray(br.views)) {
    for (const view of br.views) {
      const horizons = Object.entries(view?.horizons ?? {})
        .map(([h, v]) => ({ horizonSessions: Number(h), episodes: v?.episodes ?? null, label: str(v?.label, 80),
          pctUp: num(v?.pct_up), median: num(v?.median), p10: num(v?.p10), p90: num(v?.p90),
          diffFromNormal: num(v?.diff_from_normal), diffCi95: Array.isArray(v?.diff_ci95) ? v.diff_ci95 : null,
          spreadLabel: str(v?.std_spread_label ?? v?.spread_label, 80) }))
        .filter(h => Number.isInteger(h.horizonSessions))
      if (!horizons.length) continue
      const usable = horizons.filter(h => h.label && h.label !== 'too few episodes')
      const notable = usable.filter(h => h.label !== 'no reliable difference')
      items.push(item({
        kind: 'base_rate', evidenceClass: 'measured', key: `base:${view.view}:${view.cell}`, symbol,
        title: `${symbol} historical base rate (${view.view === 'full' ? 'full state' : view.view}): ${notable.length ? notable.map(h => `${h.horizonSessions}d ${h.label}`).join(', ') : 'no reliable difference from normal'}`,
        summary: str(br.summary, 600) ?? 'Historical frequencies for similar situations across the survivorship-free panel; not a forecast.',
        asOfSession: asOf,
        data: { view: str(view.view, 40), cell: str(view.cell, 200), dimensions: view.dimensions ?? [], state: br.state ?? null,
          horizons, minEpisodes: br.minEpisodes ?? null },
        provenance: { ...base, method: 'base_rates', dataset: str(br.dataset, 40), tableAsOf: session(br.tableAsOf),
          note: str(br.evidence, 200) }
      }))
    }
  }

  if (ctx.regime && str(ctx.regime.regime, 40)) {
    items.push(item({
      kind: 'regime', evidenceClass: 'descriptive', key: `regime:${ctx.regime.regime}`, symbol,
      title: `${symbol} regime: ${ctx.regime.regime.replace(/_/g, ' ')}`,
      summary: `Close $${num(ctx.regime.close)?.toFixed(2) ?? 'n/a'} vs 20-day $${num(ctx.regime.sma20)?.toFixed(2) ?? 'n/a'} and 200-day $${num(ctx.regime.sma200)?.toFixed(2) ?? 'n/a'}; confirmed for ${ctx.regime.confirmedBars ?? '?'} bars. Describes the trend; it is not a forecast.`,
      asOfSession: session(ctx.regime.asOf) ?? asOf,
      data: { regime: ctx.regime.regime, score: num(ctx.regime.score), close: num(ctx.regime.close), sma20: num(ctx.regime.sma20),
        sma200: num(ctx.regime.sma200), confirmedBars: ctx.regime.confirmedBars ?? null },
      provenance: { ...base, method: 'sma20/sma200 regime' }
    }))
  }

  const ms = ctx.marketState
  if (ms && num(ms.vixClose) != null) {
    items.push(item({
      kind: 'market_state', evidenceClass: 'descriptive', key: 'market', symbol: null,
      title: `Market state: VIX ${ms.vixClose.toFixed(1)}, term ratio ${num(ms.vixToVix3m)?.toFixed(2) ?? 'n/a'}`,
      summary: `VIX/VIX3M ${num(ms.vixToVix3m)?.toFixed(2) ?? 'n/a'} (above 1 means near-term stress); SPY 21-day realized volatility ${pct(ms.spyRealizedVol21)} annualized.`,
      asOfSession: session(ms.asOfSession) ?? asOf,
      data: { vixClose: ms.vixClose, vixToVix3m: num(ms.vixToVix3m), spyRealizedVol21: num(ms.spyRealizedVol21) },
      provenance: { ...base, fingerprint: null, method: 'market_state' }
    }))
  }

  const ds = ctx.directionalSignal
  if (ds && str(ds.status, 40)) {
    items.push(item({
      kind: 'directional_status', evidenceClass: ds.status === 'none_validated' ? 'absent' : 'validated', key: `dir:${ds.status}`, symbol,
      title: ds.status === 'none_validated' ? `${symbol}: no validated directional signal` : `${symbol}: ${ds.validatedStrategies} validated strategies`,
      summary: ds.status === 'none_validated' ? 'Alpha Engine has no strategy whose direction calls passed forward validation.' : 'Validated strategies cover this symbol.',
      asOfSession: session(ds.asOf) ?? asOf,
      data: { status: ds.status, validatedStrategies: ds.validatedStrategies ?? 0 },
      provenance: { ...base, method: str(ds.method, 60) }
    }))
  }

  return { symbol, asOfSession: asOf, contract: base.contract, summary: str(ctx.summary, 800), items }
}

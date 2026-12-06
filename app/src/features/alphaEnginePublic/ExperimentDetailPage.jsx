import { Link, useParams } from 'react-router-dom'
import { SectionHead, tidyNumbers } from '../../ui/research/kit'
import { useSection } from './useSection'
import { cleanScientificCopy, formatHorizonPlain, loadRecord } from './data'
import { MetricComparisonChart } from './SciCharts'

const STATUS_PLAIN = {
  supported: 'Supported',
  pass: 'Supported',
  calibration: 'Calibration',
  experimental: 'In progress',
  open: 'Open question',
  queued: 'Queued',
  running: 'Running',
  unsupported: 'Did not hold up',
  not_supported: 'Did not hold up',
  closed: 'Closed',
  failed: 'Did not hold up',
}

const EDGE_PLAIN = {
  supports: 'Supports',
  contradicts: 'Disagrees with',
  tested_by: 'Tested by',
  inconclusive_on: 'Inconclusive on',
  extends: 'Builds on',
  motivates: 'Motivates',
  uses_dataset: 'Uses data',
  synthesizes: 'Synthesized in',
  follows_up: 'Follows up',
}

function comparisonPairs(metrics = {}, baseline = {}) {
  const keys = [
    ['interval_score', 'Interval error score', (v) => v.toFixed(4)],
    ['coverage80', '80% range hit rate', (v) => `${(v * 100).toFixed(1)}%`],
    ['median_width', 'Typical range width', (v) => `${(v * 100).toFixed(2)}%`],
    ['rank_ic', 'Rank correlation', (v) => v.toFixed(4)],
  ]
  const pairs = []
  for (const [k, label, fmt] of keys) {
    if (typeof metrics[k] === 'number' && typeof baseline[k] === 'number') {
      pairs.push({ label, candidate: metrics[k], baseline: baseline[k], format: fmt })
    }
  }
  if (!pairs.length && typeof metrics.high_mean === 'number' && typeof metrics.low_mean === 'number') {
    pairs.push({ label: 'Group average (high vs low)', candidate: metrics.high_mean, baseline: metrics.low_mean, format: (v) => v.toFixed(4) })
  }
  return pairs
}

function flatStats(metrics = {}) {
  const skip = new Set(['vs_baseline', 'baseline', 'metrics'])
  const nested = typeof metrics.metrics === 'object' && metrics.metrics ? metrics.metrics : {}
  const src = { ...metrics, ...nested }
  return Object.entries(src)
    .filter(([k, v]) => !skip.has(k) && (typeof v === 'number' || typeof v === 'string' || typeof v === 'boolean'))
    .slice(0, 18)
}

function targetRoute(recordId) {
  const id = String(recordId || '')
  if (id.startsWith('synthesis:')) return `/alpha-engine/syntheses/${encodeURIComponent(id.slice('synthesis:'.length))}`
  return `/alpha-engine/records/${encodeURIComponent(id)}`
}

/**
 * Editorial Research Record Dossier (/alpha-engine/records/:id and /alpha-engine/experiments/:id).
 * Leads with the plain conclusion, highlights one clear visual when benchmarked, and tucks raw statistics into <details>.
 */
export default function ExperimentDetailPage() {
  const { id } = useParams()
  const res = useSection(() => loadRecord(id), [id])

  if (res.status === 'loading') return <div className="aep-skeleton" aria-hidden="true" />
  if (res.status !== 'ready' || !res.data?.record) {
    return (
      <section className="aep-ed-empty" id="record-not-found">
        <h2 className="rk-display-m">Study not found</h2>
        <p className="rk-prose">This identifier is not in the published Alpha Engine registry.</p>
        <p className="aep-ed-actions">
          <Link to="/alpha-engine/library">← Back to Library</Link> ·{' '}
          <Link to="/alpha-engine/experiments">Pipeline</Link>
        </p>
      </section>
    )
  }

  const r = res.data.record
  const ctx = res.data.graph_context ?? {}
  const gov = res.data.governance ?? {}
  const st = String(r.status || 'experimental').toLowerCase()
  const pairs = comparisonPairs(r.metrics, r.baseline)
  const metricRows = flatStats(r.metrics)
  const incoming = ctx.incoming_edges ?? []
  const outgoing = ctx.outgoing_edges ?? []
  const sample = r.sample ?? {}
  const links = [
    ...incoming.map((e, i) => ({
      key: `in-${i}`,
      rel: EDGE_PLAIN[e.edge_type] ?? e.edge_type,
      label: e.node_label || e.source,
      to: targetRoute(e.record_id),
    })),
    ...outgoing.map((e, i) => ({
      key: `out-${i}`,
      rel: EDGE_PLAIN[e.edge_type] ?? e.edge_type,
      label: e.node_label || e.target,
      to: targetRoute(e.record_id),
    })),
  ]

  return (
    <article className="aep-ed rk-page--narrow" data-testid="alpha-engine-record-detail">
      <nav className="aep-ed-crumb" aria-label="Record breadcrumb">
        <Link to="/alpha-engine/library">← Library</Link>
        <span aria-hidden="true">/</span>
        <Link to="/alpha-engine/experiments">Pipeline</Link>
      </nav>

      <header className="aep-ed-lead">
        <p className="rk-kicker">
          {STATUS_PLAIN[st] ?? r.status}
          {r.horizon_sessions ? ` · ${formatHorizonPlain(r.horizon_sessions)}` : ''}
          {r.category ? ` · ${String(r.category).replace(/_/g, ' ')}` : ''}
        </p>
        <h1 className="rk-display-l">{tidyNumbers(cleanScientificCopy(r.title))}</h1>
        {r.hypothesis && r.hypothesis !== r.title ? (
          <p className="rk-dek">{tidyNumbers(cleanScientificCopy(r.hypothesis))}</p>
        ) : null}
      </header>

      {pairs.length ? (
        <section className="aep-ed-section" aria-labelledby="dossier-compare-head">
          <SectionHead id="dossier-compare-head" title="Result vs baseline" />
          <MetricComparisonChart
            pairs={pairs}
            candidateLabel={r.method || r.family || 'Tested method'}
            baselineLabel={r.baseline?.name || r.baseline_name || 'Baseline'}
          />
          {r.vs_baseline && Object.keys(r.vs_baseline).length ? (
            <p className="rk-meta">
              {r.vs_baseline.better === true
                ? 'Improved on the baseline out of sample before holdout.'
                : r.vs_baseline.better === false
                  ? 'Did not outperform the baseline out of sample.'
                  : 'No clear difference from the baseline.'}
            </p>
          ) : null}
        </section>
      ) : null}

      {links.length ? (
        <section className="aep-ed-section" aria-labelledby="dossier-links-head">
          <SectionHead
            id="dossier-links-head"
            title="Connected studies"
            action={<Link to="/alpha-engine/graph">Open graph →</Link>}
          />
          <ul className="aep-ed-list">
            {links.map((lk) => (
              <li key={lk.key} className="aep-ed-row">
                <div className="aep-ed-row__main">
                  <p className="aep-ed-row__body">
                    <Link to={lk.to}>{tidyNumbers(cleanScientificCopy(lk.label))}</Link>
                  </p>
                </div>
                <span className="aep-ed-status">{lk.rel}</span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <footer className="aep-ed-foot">
        <details className="aep-ed-details">
          <summary>Technical details, methodology &amp; raw statistics</summary>
          <div className="aep-ed-meta-grid">
            <div>
              <span className="rk-label">Record ID</span>
              <strong><code>{r.id}</code></strong>
            </div>
            <div>
              <span className="rk-label">Dataset</span>
              <strong>{r.dataset || 'pit_v4'}</strong>
            </div>
            <div>
              <span className="rk-label">Sample size</span>
              <strong>{String(sample.folds ?? sample.independent_episodes ?? sample.n ?? sample.dates ?? '—')}</strong>
            </div>
            <div>
              <span className="rk-label">Holdout lock</span>
              <strong>{gov.holdout_lock_from ?? '2026-05-28'} (untouched)</strong>
            </div>
          </div>

          {r.methodology ? (
            <div className="aep-ed-details__block">
              <p className="rk-label">Methodology</p>
              <p className="rk-meta">{cleanScientificCopy(r.methodology)}</p>
            </div>
          ) : null}

          {Array.isArray(r.limitations) && r.limitations.length ? (
            <div className="aep-ed-details__block">
              <p className="rk-label">Limitations</p>
              <ul className="aep-ed-bullets">
                {r.limitations.map((lim, i) => <li key={i} className="rk-meta">{cleanScientificCopy(lim)}</li>)}
              </ul>
            </div>
          ) : null}

          {metricRows.length ? (
            <div className="aep-scroll aep-ed-details__block">
              <table className="tl-table">
                <thead><tr><th>Metric</th><th className="r">Value</th></tr></thead>
                <tbody>
                  {metricRows.map(([k, v]) => (
                    <tr key={k}>
                      <td><code>{k}</code></td>
                      <td className="r rk-num">{typeof v === 'number' ? (Math.abs(v) < 10 ? v.toFixed(4) : v.toLocaleString('en-US')) : String(v)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : null}

          <p className="rk-meta">
            Source: <code>{r.source_ref ?? '—'}</code>
            {r.preregistration_hash ? <> · Pre-registration: <code>{r.preregistration_hash}</code></> : null}
          </p>
        </details>
      </footer>
    </article>
  )
}

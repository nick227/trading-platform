import { Link, useParams } from 'react-router-dom'
import { SectionHead, tidyNumbers } from '../../ui/research/kit'
import { useSection } from './useSection'
import { cleanScientificCopy, formatHorizonPlain, loadRecord } from './data'
import { MetricComparisonChart } from './SciCharts'
import { Details } from './parts'

const STATUS_LABEL = {
  supported: 'Supported',
  pass: 'Passed',
  calibration: 'Calibration',
  queued: 'Queued',
  running: 'Running',
  experimental: 'Open / Tentative',
  open: 'Open',
  unsupported: 'Did not hold',
  not_supported: 'Did not hold',
  closed: 'Closed',
}

function comparisonPairs(metrics = {}, baseline = {}) {
  const keys = [
    ['interval_score', 'Interval Score', (v) => v.toFixed(4)],
    ['coverage80', '80% Range Coverage', (v) => `${(v * 100).toFixed(1)}%`],
    ['median_width', 'Median Band Width', (v) => `${(v * 100).toFixed(2)}%`],
    ['rank_ic', 'Rank IC', (v) => v.toFixed(4)],
  ]
  const pairs = []
  for (const [k, label, fmt] of keys) {
    if (typeof metrics[k] === 'number' && typeof baseline[k] === 'number') {
      pairs.push({ label, candidate: metrics[k], baseline: baseline[k], format: fmt })
    }
  }
  if (!pairs.length && typeof metrics.high_mean === 'number' && typeof metrics.low_mean === 'number') {
    pairs.push({ label: 'Group Mean (High vs Low)', candidate: metrics.high_mean, baseline: metrics.low_mean, format: (v) => v.toFixed(4) })
  }
  return pairs
}

function flatStats(metrics = {}) {
  const skip = new Set(['vs_baseline', 'baseline', 'metrics'])
  const nested = typeof metrics.metrics === 'object' && metrics.metrics ? metrics.metrics : {}
  const src = { ...metrics, ...nested }
  return Object.entries(src)
    .filter(([k, v]) => !skip.has(k) && (typeof v === 'number' || typeof v === 'string' || typeof v === 'boolean'))
    .slice(0, 16)
}

export default function ExperimentDetailPage() {
  const { id } = useParams()
  const res = useSection(() => loadRecord(id), [id])

  if (res.status === 'loading') return <div className="aep-skeleton" aria-hidden="true" />
  if (res.status !== 'ready' || !res.data?.record) {
    return (
      <section className="aep-ed-empty" id="record-not-found">
        <h2 className="rk-display-m">Research record not found</h2>
        <p className="rk-prose">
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
  const neighbors = ctx.neighbors ?? []
  const sample = r.sample ?? {}

  return (
    <article className="rk-page--narrow aep-ed" data-testid="alpha-engine-record-detail">
      <nav className="aep-breadcrumb" aria-label="Record breadcrumb">
        <Link to="/alpha-engine/library">← Research Library</Link>
        <span>·</span>
        <Link to="/alpha-engine/experiments">Pipeline</Link>
      </nav>

      <header className="aep-ed-lead">
        <p className="rk-kicker">
          {STATUS_LABEL[st] ?? r.status} · {String(r.category || r.record_kind || '').replace(/_/g, ' ')}
          {r.horizon_sessions ? ` · ${formatHorizonPlain(r.horizon_sessions)}` : ''}
        </p>
        <h2 className="rk-display-l">{tidyNumbers(cleanScientificCopy(r.title))}</h2>
        {r.hypothesis ? <p className="rk-dek">{tidyNumbers(cleanScientificCopy(r.hypothesis))}</p> : null}
      </header>

      {pairs.length ? (
        <section className="aep-ed-section" aria-labelledby="dossier-outcomes-head">
          <SectionHead id="dossier-outcomes-head" title="Measured comparison vs baseline" />
          <MetricComparisonChart
            pairs={pairs}
            candidateLabel={r.method || r.family || 'Experiment'}
            baselineLabel={r.baseline?.name || r.baseline_name || 'Baseline'}
          />
          {r.vs_baseline && Object.keys(r.vs_baseline).length ? (
            <p className="rk-meta" style={{ marginTop: '8px' }}>
              Result vs baseline: diff {r.vs_baseline.diff ?? '—'} · t {r.vs_baseline.t ?? '—'} · {r.vs_baseline.better ? 'improved over baseline' : 'did not improve over baseline'}
            </p>
          ) : null}
        </section>
      ) : null}

      <section className="aep-ed-section" aria-labelledby="dossier-graph-head">
        <SectionHead
          id="dossier-graph-head"
          title="Connected research"
          action={<Link to="/alpha-engine/graph">Open Knowledge Graph →</Link>}
        />
        {neighbors.length ? (
          <ul className="aep-ed-list">
            {incoming.map((e, i) => (
              <li key={`in-${i}`} className="aep-ed-row">
                <div className="aep-ed-row__main">
                  <Link className="aep-row-link" to={`/alpha-engine/records/${encodeURIComponent(e.record_id)}`}>
                    {tidyNumbers(cleanScientificCopy(e.node_label || e.source))}
                  </Link>
                </div>
                <span className="aep-ed-status">{e.edge_type.replace(/_/g, ' ')} ←</span>
              </li>
            ))}
            {outgoing.map((e, i) => (
              <li key={`out-${i}`} className="aep-ed-row">
                <div className="aep-ed-row__main">
                  <Link className="aep-row-link" to={`/alpha-engine/records/${encodeURIComponent(e.record_id)}`}>
                    {tidyNumbers(cleanScientificCopy(e.node_label || e.target))}
                  </Link>
                </div>
                <span className="aep-ed-status">→ {e.edge_type.replace(/_/g, ' ')}</span>
              </li>
            ))}
          </ul>
        ) : <p className="rk-meta">No connected records indexed for this item yet.</p>}
      </section>

      <Details label="Statistical table, methodology &amp; provenance">
        <div className="aep-ed-meta-grid">
          <div><span className="rk-meta">Dataset</span><strong>{r.dataset || 'pit_v4'}</strong></div>
          <div><span className="rk-meta">Sample / Folds</span><strong>{String(sample.folds ?? sample.independent_episodes ?? sample.n ?? sample.dates ?? '—')}</strong></div>
          <div><span className="rk-meta">Requested by</span><strong>{r.requested_by_agent || 'Alpha Engine Lab'}</strong></div>
          <div><span className="rk-meta">Holdout lock</span><strong>{gov.holdout_lock_from ?? '2026-05-28'} (Untouched)</strong></div>
        </div>
        {r.methodology ? <p className="rk-prose">{cleanScientificCopy(r.methodology)}</p> : null}
        {r.preregistration_hash ? <p className="rk-meta">Pre-registration SHA-256: <code>{r.preregistration_hash}</code></p> : null}
        {Array.isArray(r.limitations) && r.limitations.length ? (
          <ul>
            {r.limitations.map((lim, i) => <li key={i} className="rk-meta">{cleanScientificCopy(lim)}</li>)}
          </ul>
        ) : null}
        {metricRows.length ? (
          <div className="aep-scroll">
            <table className="tl-table">
              <thead><tr><th>Statistic</th><th className="r">Value</th></tr></thead>
              <tbody>
                {metricRows.map(([k, v]) => (
                  <tr key={k}>
                    <td><code>{k}</code></td>
                    <td className="r tl-num">{typeof v === 'number' ? (Math.abs(v) < 10 ? v.toFixed(4) : v.toLocaleString('en-US')) : String(v)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : null}
        <p className="rk-meta">Record ID: <code>{r.id}</code> · Source: <code>{r.source_ref ?? '—'}</code></p>
      </Details>
    </article>
  )
}

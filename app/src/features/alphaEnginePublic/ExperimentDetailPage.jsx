import { Link, useParams } from 'react-router-dom'
import { useSection } from './useSection'
import { cleanScientificCopy, loadRecord } from './data'
import { MetricComparisonChart } from './SciCharts'
import { Chip, Details, Section, Stats } from './parts'

const STATUS_TONE = {
  supported: 'pos',
  pass: 'pos',
  calibration: 'accent',
  queued: 'accent',
  running: 'accent',
  experimental: 'warn',
  open: 'warn',
  unsupported: 'muted',
  not_supported: 'muted',
  closed: 'muted',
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

/**
 * Dedicated Experiment & Research Record Dossier (Req #3):
 * Displays hypothesis, methodology, pre-registration metadata, sample size, baseline comparison chart,
 * statistical outcomes, explicit limitations, and clickable 1-hop knowledge graph links.
 */
export default function ExperimentDetailPage() {
  const { id } = useParams()
  const res = useSection(() => loadRecord(id), [id])

  if (res.status === 'loading') return <div className="aep-skeleton" aria-hidden="true" />
  if (res.status !== 'ready' || !res.data?.record) {
    return (
      <Section id="record-not-found" title="Research record not found" lede="This identifier could not be resolved in the Alpha Engine registry.">
        {() => (
          <p>
            <Link to="/alpha-engine/library">← Back to Research Library</Link> ·{' '}
            <Link to="/alpha-engine/experiments">Laboratory Pipeline</Link>
          </p>
        )}
      </Section>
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
    <div data-testid="alpha-engine-record-detail">
      <nav className="aep-breadcrumb" aria-label="Record breadcrumb">
        <Link to="/alpha-engine/library">← Research Library</Link>
        <span>/</span>
        <Link to="/alpha-engine/experiments">Pipeline</Link>
        <span>/</span>
        <code>{r.id}</code>
      </nav>

      <header className="aep-dossier-head">
        <div className="aep-lib-item__chips">
          <Chip tone={STATUS_TONE[st] || 'muted'}>{r.status}</Chip>
          <span className="aep-meta-tag">{String(r.category || r.record_kind || '').replace(/_/g, ' ')}</span>
          {r.dataset ? <code className="aep-meta-code">{r.dataset}</code> : null}
          {r.stage ? <code className="aep-meta-code">stage: {r.stage}</code> : null}
          <span className="aep-meta-tag">Holdout: Untouched</span>
        </div>
        <h2 className="aep-dossier-title">{cleanScientificCopy(r.title)}</h2>
        {r.hypothesis ? <p className="aep-dossier-hyp">{cleanScientificCopy(r.hypothesis)}</p> : null}
      </header>

      <Stats
        cols={4}
        items={[
          ['Sample / Folds', String(sample.folds ?? sample.independent_episodes ?? sample.n ?? sample.dates ?? '—'), sample.dates ? `${sample.dates} dates` : (r.lane ? `${r.lane} lane` : null)],
          ['Horizon', r.horizon_sessions ? `${r.horizon_sessions} trading days` : 'Multi / Global', r.target ? `Target: ${r.target}` : null],
          ['Requested by', r.requested_by_agent || 'Alpha Engine Lab', r.family ? `Family: ${r.family}` : null],
          ['Dataset boundary', r.dataset || 'pit_v4', `Holdout lock: ${gov.holdout_lock_from ?? '2026-05-28'}`],
        ]}
      />

      <Section id="dossier-methodology" title="Methodology & Pre-Registration" lede="Fixed evaluation protocol recorded prior to statistical outcome inspection.">
        {() => (
          <div className="aep-dossier-grid">
            <div className="aep-ov-panel">
              <p><strong>Protocol:</strong> {cleanScientificCopy(r.methodology)}</p>
              {r.inputs?.length ? <p className="tl-small"><strong>Inputs:</strong> <code>{r.inputs.join(', ')}</code></p> : null}
              {r.baseline?.name || r.baseline_name ? <p className="tl-small"><strong>Benchmark baseline:</strong> <code>{r.baseline?.name || r.baseline_name}</code></p> : null}
              {r.preregistration_hash ? <p className="tl-small"><strong>Pre-registration SHA-256:</strong> <code>{r.preregistration_hash}</code></p> : null}
            </div>
            {Array.isArray(r.limitations) && r.limitations.length ? (
              <div className="aep-ov-banner" role="note">
                <strong>Explicit Limitations &amp; Scope:</strong>
                <ul className="aep-lib-limits">
                  {r.limitations.map((lim, i) => <li key={i}>{cleanScientificCopy(lim)}</li>)}
                </ul>
              </div>
            ) : null}
          </div>
        )}
      </Section>

      <Section id="dossier-outcomes" title="Statistical Outcomes & Benchmark Comparison" lede="Empirical test statistics reported verbatim, whether significant or null.">
        {() => (
          <>
            {pairs.length ? (
              <MetricComparisonChart
                pairs={pairs}
                candidateLabel={r.method || r.family || 'Experiment'}
                baselineLabel={r.baseline?.name || r.baseline_name || 'Baseline'}
              />
            ) : null}
            {r.vs_baseline && Object.keys(r.vs_baseline).length ? (
              <div className="aep-ov-banner" role="note">
                <strong>Versus Baseline:</strong> diff = <span className="tl-num">{r.vs_baseline.diff ?? '—'}</span> · t = <span className="tl-num">{r.vs_baseline.t ?? '—'}</span> · better = <code>{String(r.vs_baseline.better)}</code>
              </div>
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
            ) : <p className="tl-muted tl-small">No numeric outcome metrics published yet for this record.</p>}
          </>
        )}
      </Section>

      <Section id="dossier-graph" title="Knowledge Graph Lineage" lede="Navigate directly to connected hypotheses, datasets, experiments, and follow-up questions.">
        {() => (
          neighbors.length ? (
            <div className="aep-ov-split">
              <div className="aep-ov-panel">
                <h3 className="aep-h4">Incoming &amp; Outgoing Links ({incoming.length + outgoing.length})</h3>
                <ul className="aep-compact-list">
                  {incoming.map((e, i) => (
                    <li key={`in-${i}`}>
                      <div className="aep-compact-list__main">
                        <Chip tone="muted">{e.edge_type} ←</Chip>
                        <span>{cleanScientificCopy(e.node_label || e.source)}</span>
                      </div>
                      <Link className="aep-compact-list__action" to={`/alpha-engine/records/${encodeURIComponent(e.record_id)}`}>Inspect →</Link>
                    </li>
                  ))}
                  {outgoing.map((e, i) => (
                    <li key={`out-${i}`}>
                      <div className="aep-compact-list__main">
                        <Chip tone="accent">→ {e.edge_type}</Chip>
                        <span>{cleanScientificCopy(e.node_label || e.target)}</span>
                      </div>
                      <Link className="aep-compact-list__action" to={`/alpha-engine/records/${encodeURIComponent(e.record_id)}`}>Inspect →</Link>
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          ) : <p className="tl-muted tl-small">No graph links indexed for this node yet.</p>
        )}
      </Section>

      <Details>
        <p className="tl-small tl-muted">Source reference: <code>{r.source_ref ?? '—'}</code> · Created: <code>{r.created_at ?? '—'}</code></p>
      </Details>
    </div>
  )
}

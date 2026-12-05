import { useCallback, useEffect, useMemo, useState } from 'react'
import { useSection } from './useSection'
import { loadAnalogs, loadLaboratory } from './data'
import { pct } from './rules'
import { Chip, Section, Stats, TabIntro } from './parts'

const LAB_SECTIONS = [
  ['discoveries', 'Discoveries'],
  ['analogs', 'Historical Analogs'],
  ['horizons', 'Multi-Horizon'],
  ['fundamentals_macro', 'Fundamentals & Macro'],
  ['graph', 'Knowledge Graph'],
  ['commissioned', 'Commissioned Queue'],
]

const DISCOVERY_CATS = [
  ['all', 'All categories'],
  ['volatility_structure', 'Volatility structure'],
  ['sector_behavior', 'Sector behavior'],
  ['economic_relationships', 'Economic links'],
  ['cross_asset_dependencies', 'Cross-asset'],
  ['stock_panel_behavior', 'Stock panel'],
]

const DISCOVERY_VERDICTS = [
  ['all', 'All outcomes'],
  ['supported', 'Supported'],
  ['tentative', 'Tentative'],
  ['not_supported', 'Not supported'],
]

const GRAPH_NODE_TYPES = [
  ['all', 'All nodes'],
  ['dataset', 'Datasets'],
  ['hypothesis', 'Hypotheses'],
  ['discovery', 'Discoveries'],
  ['finding', 'Findings'],
  ['experiment', 'Experiments'],
  ['open_question', 'Open questions'],
]

const VERDICT_TONE = {
  supported: 'pos',
  published: 'pos',
  sufficient: 'pos',
  tentative: 'warn',
  open: 'warn',
  experimental: 'warn',
  not_supported: 'muted',
  unsupported: 'muted',
  insufficient_sample: 'muted',
}

const cleanCopy = (text) =>
  String(text ?? '')
    .replace(/\bcalm\b/gi, 'low volatility')
    .replace(/\belevated\b/gi, 'higher')
    .replace(/\bstressed\b/gi, 'high-volatility')
    .replace(/\bsample data\b/gi, 'historical subset')

const num = (x, d = 3) => (typeof x === 'number' && Number.isFinite(x) ? x.toFixed(d) : '—')
const fmtMoney = (v) => {
  if (typeof v !== 'number' || !Number.isFinite(v)) return '—'
  if (Math.abs(v) >= 1e9) return `$${(v / 1e9).toFixed(2)}B`
  if (Math.abs(v) >= 1e6) return `$${(v / 1e6).toFixed(1)}M`
  return `$${v.toFixed(2)}`
}

export default function LaboratoryTab() {
  const labRes = useSection(loadLaboratory, [])
  const [activeTab, setActiveTab] = useState('discoveries')
  const [discCat, setDiscCat] = useState('all')
  const [discVerdict, setDiscVerdict] = useState('all')
  const [graphType, setGraphType] = useState('all')

  const [analogMode, setAnalogMode] = useState('macro')
  const [analogTicker, setAnalogTicker] = useState('SPY')
  const [analogHorizon, setAnalogHorizon] = useState(21)
  const [analogState, setAnalogState] = useState({ data: null, loading: false, error: null })

  const data = labRes.data

  const activeAnalogs = analogState.data ?? data?.macroAnalogs ?? null

  const refreshAnalogs = useCallback(async (mode, ticker, horizon) => {
    setAnalogState((prev) => ({ ...prev, loading: true, error: null }))
    try {
      const next = await loadAnalogs({ mode, ticker, horizon, topK: 15 })
      setAnalogState({ data: next, loading: false, error: null })
    } catch (err) {
      setAnalogState((prev) => ({ ...prev, loading: false, error: err?.message || 'Unable to load analogs' }))
    }
  }, [])

  useEffect(() => {
    if (!data) return
    if (analogMode === 'macro' && analogHorizon === 21 && !analogState.data) return
    refreshAnalogs(analogMode, analogTicker, analogHorizon)
  }, [analogMode, analogTicker, analogHorizon])

  const filteredDiscoveries = useMemo(() => {
    const items = data?.discoveries?.discoveries ?? []
    return items.filter(
      (item) => (discCat === 'all' || item.category === discCat) && (discVerdict === 'all' || item.verdict === discVerdict)
    )
  }, [data, discCat, discVerdict])

  const filteredNodes = useMemo(() => {
    const nodes = data?.graph?.nodes ?? []
    if (graphType === 'all') return nodes.slice(0, 60)
    return nodes.filter((n) => n.node_type === graphType).slice(0, 60)
  }, [data, graphType])

  if (labRes.loading) {
    return (
      <TabIntro
        title="Alpha Engine Scientific Laboratory"
        lede="Loading empirical discoveries, historical analogs, multi-horizon studies, SEC fundamentals, macro regimes, and the scientific knowledge graph."
      />
    )
  }

  if (labRes.error || !data) {
    return (
      <Section id="lab-unavailable" title="Laboratory offline">
        {() => (
          <p>Alpha Engine laboratory endpoints are currently unavailable. No placeholder numbers are displayed.</p>
        )}
      </Section>
    )
  }

  const discSummary = data.discoveries?.summary ?? {}
  const graphSummary = data.graph?.summary ?? {}
  const fundSummary = data.fundamentals?.summary ?? {}
  const macroSummary = data.macro?.summary ?? {}
  const commissionedReqs = data.commissioned?.requests ?? []

  return (
    <div data-testid="alpha-engine-laboratory">
      <TabIntro
        question="Alpha Engine Scientific Laboratory"
        value={`${discSummary.by_verdict?.supported ?? 0} / ${discSummary.total_hypotheses_tested ?? 0}`}
        answer="pre-holdout hypotheses supported after Holm correction across market behavior, SEC EDGAR filings, and ALFRED macro regimes."
      />

      <Stats
        cols={5}
        items={[
          ['Hypotheses tested', String(discSummary.total_hypotheses_tested ?? '—')],
          ['Holm-supported', String(discSummary.by_verdict?.supported ?? 0)],
          ['Knowledge graph', `${graphSummary.total_nodes ?? 0} nodes`, `${graphSummary.total_edges ?? 0} edges`],
          ['SEC companies', String(fundSummary.companies_covered ?? '—')],
          ['ALFRED series', String((macroSummary.alfred_series_loaded || []).length)],
        ]}
      />

      <div className="aep-lab-banner">
        <strong>Scientific Governance:</strong> Locked holdout periods remain strictly forbidden to automated agents
        ({data.discoveries?.governance?.pit_lock_from ?? '2026-05-28'} onward for stocks;{' '}
        {data.discoveries?.governance?.sandbox_holdout_start ?? '2023-12-01'} onward for macro sandbox). Both supported and
        negative findings are published transparently.
      </div>

      <div className="aep-lab-subnav" role="tablist" aria-label="Laboratory sections">
        {LAB_SECTIONS.map(([id, label]) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={activeTab === id}
            className={`aep-filter-pill ${activeTab === id ? 'is-active' : ''}`}
            onClick={() => setActiveTab(id)}
          >
            {label}
          </button>
        ))}
      </div>

      {activeTab === 'discoveries' && (
        <Section id="lab-discoveries" title="Automated Empirical Discoveries">
          {() => (
            <>
              <div className="aep-lab-controls">
            {DISCOVERY_CATS.map(([val, lbl]) => (
              <button
                key={val}
                type="button"
                className={`aep-filter-pill ${discCat === val ? 'is-active' : ''}`}
                onClick={() => setDiscCat(val)}
              >
                {lbl}
              </button>
            ))}
            {DISCOVERY_VERDICTS.map(([val, lbl]) => (
              <button
                key={val}
                type="button"
                className={`aep-filter-pill ${discVerdict === val ? 'is-active' : ''}`}
                onClick={() => setDiscVerdict(val)}
              >
                {lbl}
              </button>
            ))}
          </div>
          <div className="aep-lab-scroll">
            <table className="aep-lab-table">
              <thead>
                <tr>
                  <th>Hypothesis</th>
                  <th>Category</th>
                  <th>Episodes</th>
                  <th>Effect</th>
                  <th>NW t</th>
                  <th>Holm p</th>
                  <th>Split-half</th>
                  <th>Outcome</th>
                </tr>
              </thead>
              <tbody>
                {filteredDiscoveries.map((d) => (
                  <tr key={d.id}>
                    <td>{cleanCopy(d.hypothesis)}</td>
                    <td>{d.category}</td>
                    <td>{d.independent_episodes}</td>
                    <td>{num(d.effect, 4)}</td>
                    <td>{num(d.t_nw, 2)}</td>
                    <td>{num(d.p_holm, 4)}</td>
                    <td>{d.split_half_consistent ? 'Consistent' : 'Mixed / No'}</td>
                    <td><Chip tone={VERDICT_TONE[d.verdict] || 'muted'}>{d.verdict}</Chip></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
            </>
          )}
        </Section>
      )}

      {activeTab === 'analogs' && (
        <Section id="lab-analogs" title="Point-in-Time Historical Analogs">
          {() => (
            <>
              <div className="aep-lab-controls">
            <label>
              Mode{' '}
              <select
                aria-label="Analog mode"
                className="aep-lab-select"
                value={analogMode}
                onChange={(e) => setAnalogMode(e.target.value)}
              >
                <option value="macro">18-year macro state (sandbox_v1)</option>
                <option value="ticker">Single-stock session history</option>
              </select>
            </label>
            {analogMode === 'ticker' && (
              <label>
                Ticker{' '}
                <select
                  aria-label="Analog ticker"
                  className="aep-lab-select"
                  value={analogTicker}
                  onChange={(e) => setAnalogTicker(e.target.value)}
                >
                  {['AAPL', 'MSFT', 'NVDA', 'SPY', 'QQQ', 'JPM', 'XOM'].map((s) => (
                    <option key={s} value={s}>{s}</option>
                  ))}
                </select>
              </label>
            )}
            <label>
              Horizon{' '}
              <select
                aria-label="Analog horizon"
                className="aep-lab-select"
                value={analogHorizon}
                onChange={(e) => setAnalogHorizon(Number(e.target.value))}
              >
                <option value={5}>5 sessions (weekly)</option>
                <option value={21}>21 sessions (monthly)</option>
                <option value={63}>63 sessions (quarterly)</option>
              </select>
            </label>
          </div>
          {analogState.error && <p>{analogState.error}</p>}
          {activeAnalogs?.outcome_distribution && (
            <>
              <Stats
                cols={5}
                items={[
                  ['Matched episodes', String(activeAnalogs.outcome_distribution.n_analogs ?? '—')],
                  ['Positive share', pct(activeAnalogs.outcome_distribution.pct_positive, 1)],
                  ['Median return', pct(activeAnalogs.outcome_distribution.median, 2)],
                  ['P10 / P90 range', `${pct(activeAnalogs.outcome_distribution.p10, 1)} to ${pct(activeAnalogs.outcome_distribution.p90, 1)}`],
                  ['Spread ratio', num(activeAnalogs.outcome_distribution.spread_ratio_vs_unconditional, 2)],
                ]}
              />
              <div className="aep-lab-scroll">
                <table className="aep-lab-table">
                  <thead>
                    <tr>
                      <th>Analog session</th>
                      <th>Observed</th>
                      <th>Distance</th>
                      <th>Forward return</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(activeAnalogs.analogs || []).map((a) => (
                      <tr key={a.session}>
                        <td>{a.session}</td>
                        <td>{a.observed_session}</td>
                        <td>{num(a.distance, 3)}</td>
                        <td>{pct(a.forward_return, 2)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
            </>
          )}
        </Section>
      )}

      {activeTab === 'horizons' && (
        <Section id="lab-horizons" title="Multi-Horizon Scaling & Interval Calibration (1s / 5s / 21s / 63s)">
          {() => (
            <>
              <div className="aep-lab-scroll">
            <table className="aep-lab-table">
              <thead>
                <tr>
                  <th>Horizon</th>
                  <th>Entities</th>
                  <th>Median Variance Ratio</th>
                  <th>WF 80% Coverage</th>
                  <th>WF Interval Score</th>
                  <th>Holm non-RW</th>
                </tr>
              </thead>
              <tbody>
                {(data.horizons?.horizon_summary ?? []).map((h) => (
                  <tr key={h.horizon_sessions}>
                    <td>{h.horizon_sessions}s ({h.horizon_label})</td>
                    <td>{h.entities_evaluated}</td>
                    <td>{num(h.median_variance_ratio, 3)}</td>
                    <td>{pct(h.mean_wf_coverage80, 1)}</td>
                    <td>{num(h.mean_wf_interval_score, 4)}</td>
                    <td>{h.holm_significant_non_random_walk}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <h4>Survivorship-free Stock Panel Sufficiency (`pit_v4`)</h4>
          <div className="aep-lab-scroll">
            <table className="aep-lab-table">
              <thead>
                <tr>
                  <th>Horizon</th>
                  <th>Independent Windows</th>
                  <th>Sufficiency</th>
                  <th>P10..P90 Spread</th>
                </tr>
              </thead>
              <tbody>
                {(data.horizons?.pit_stock_panel_summary ?? []).map((p) => (
                  <tr key={p.horizon_sessions}>
                    <td>{p.horizon_sessions}s ({p.horizon_label})</td>
                    <td>{p.independent_episodes}</td>
                    <td><Chip tone={p.sample_sufficiency === 'sufficient' ? 'pos' : 'muted'}>{p.sample_sufficiency}</Chip></td>
                    <td>{typeof p.p90_p10_spread === 'number' ? pct(p.p90_p10_spread, 1) : (p.note || '—')}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
            </>
          )}
        </Section>
      )}

      {activeTab === 'fundamentals_macro' && (
        <Section id="lab-fund-macro" title="SEC EDGAR Fundamentals & ALFRED Macroeconomic Regimes">
          {() => (
            <>
              <h4>Latest Point-in-Time Quarterly Filings (Indexed by SEC `filed` Date)</h4>
          <div className="aep-lab-scroll">
            <table className="aep-lab-table">
              <thead>
                <tr>
                  <th>Ticker</th>
                  <th>Filed</th>
                  <th>Period End</th>
                  <th>Revenue</th>
                  <th>Rev YoY</th>
                  <th>Op Margin</th>
                  <th>Net Margin</th>
                </tr>
              </thead>
              <tbody>
                {(data.fundamentals?.companies ?? []).slice(0, 12).map((c) => {
                  const q = c.latest_quarterly || c.latest_filing || {}
                  const m = q.metrics || {}
                  const d = q.derived || {}
                  return (
                    <tr key={c.ticker}>
                      <td><strong>{c.ticker}</strong></td>
                      <td>{q.filed ?? '—'}</td>
                      <td>{q.period_end ?? '—'}</td>
                      <td>{fmtMoney(m.revenue)}</td>
                      <td>{typeof d.revenue_yoy_pct === 'number' ? pct(d.revenue_yoy_pct, 1) : '—'}</td>
                      <td>{typeof d.operating_margin === 'number' ? pct(d.operating_margin, 1) : '—'}</td>
                      <td>{typeof d.net_margin === 'number' ? pct(d.net_margin, 1) : '—'}</td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
          <h4>Top Macroeconomic Regime Contrasts (ALFRED Strict `available_at &lt; session`)</h4>
          <div className="aep-lab-scroll">
            <table className="aep-lab-table">
              <thead>
                <tr>
                  <th>Regime Axis</th>
                  <th>Asset</th>
                  <th>Horizon</th>
                  <th>Comparison</th>
                  <th>Diff</th>
                  <th>t-stat</th>
                  <th>Holm p</th>
                  <th>Verdict</th>
                </tr>
              </thead>
              <tbody>
                {(data.macro?.regime_contrasts ?? []).slice(0, 12).map((c) => (
                  <tr key={c.id}>
                    <td>{c.regime_type}</td>
                    <td>{c.asset}</td>
                    <td>{c.horizon_sessions}s</td>
                    <td>{c.high_regime} vs {c.low_regime}</td>
                    <td>{pct(c.diff, 2)}</td>
                    <td>{num(c.t_stat, 2)}</td>
                    <td>{num(c.p_holm, 4)}</td>
                    <td><Chip tone={VERDICT_TONE[c.verdict] || 'muted'}>{c.verdict}</Chip></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
            </>
          )}
        </Section>
      )}

      {activeTab === 'graph' && (
        <Section id="lab-graph" title="Scientific Knowledge Graph & Open Questions">
          {() => (
            <>
              <div className="aep-lab-controls">
            {GRAPH_NODE_TYPES.map(([val, lbl]) => (
              <button
                key={val}
                type="button"
                className={`aep-filter-pill ${graphType === val ? 'is-active' : ''}`}
                onClick={() => setGraphType(val)}
              >
                {lbl} ({val === 'all' ? (graphSummary.total_nodes ?? 0) : (graphSummary.by_node_type?.[val] ?? 0)})
              </button>
            ))}
          </div>
          <div className="aep-lab-scroll">
            <table className="aep-lab-table">
              <thead>
                <tr>
                  <th>Node ID</th>
                  <th>Type</th>
                  <th>Family</th>
                  <th>Description</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {filteredNodes.map((n) => (
                  <tr key={n.id}>
                    <td><code>{n.id}</code></td>
                    <td>{n.node_type}</td>
                    <td>{n.family}</td>
                    <td>{cleanCopy(n.label)}</td>
                    <td><Chip tone={VERDICT_TONE[n.status] || 'muted'}>{n.status}</Chip></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
            </>
          )}
        </Section>
      )}

      {activeTab === 'commissioned' && (
        <Section id="lab-commissioned" title="Commissioned Agent Laboratory Queue">
          {() => (commissionedReqs.length === 0 ? (
            <p>
              No agent-commissioned experiments are currently queued. Submitted bounded scenarios undergo cryptographic
              pre-registration and execute locally outside holdout boundaries.
            </p>
          ) : (
            <div className="aep-lab-scroll">
              <table className="aep-lab-table">
                <thead>
                  <tr>
                    <th>Request ID</th>
                    <th>Agent</th>
                    <th>Dataset</th>
                    <th>Target</th>
                    <th>Stage</th>
                    <th>Status</th>
                    <th>Verdict</th>
                  </tr>
                </thead>
                <tbody>
                  {commissionedReqs.map((r) => (
                    <tr key={r.request_id}>
                      <td><code>{r.request_id}</code></td>
                      <td>{r.requested_by_agent}</td>
                      <td>{r.dataset}</td>
                      <td>{r.target}</td>
                      <td>{r.stage}</td>
                      <td>{r.status}</td>
                      <td><Chip tone={VERDICT_TONE[r.result?.verdict] || 'muted'}>{r.result?.verdict ?? r.status}</Chip></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ))}
        </Section>
      )}
    </div>
  )
}

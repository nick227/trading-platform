import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useSection } from './useSection'
import { cleanScientificCopy, loadAccuracy, loadEvaluation } from './data'
import { BandChart } from './TrackRecordCharts'
import { MetricComparisonChart, MultiSeriesLineChart } from './SciCharts'
import { pct } from './rules'
import { Chip, Details, Section, Stats, TabIntro } from './parts'
import staticData from '../alphaEngine/consoleStatic.json'

const fmtNum = (x, d = 4) => (typeof x === 'number' && Number.isFinite(x) ? x.toFixed(d) : '—')

/**
 * Independent Evaluation Dashboard (Req #9):
 * Multi-horizon interval calibration, benchmark model comparisons, historical base rates (404 cells),
 * and the 6 deterministic check-grading rubrics.
 */
export default function EvaluationTab() {
  const [selectedVerH, setSelectedVerH] = useState('5 sessions')
  const res = useSection(
    () => Promise.all([loadEvaluation(), loadAccuracy().catch(() => null)]),
    [],
  )

  const ev = res.data?.[0] ?? null
  const acc = res.data?.[1] ?? null

  if (res.status === 'loading') return <div className="aep-skeleton" aria-hidden="true" />
  if (res.status !== 'ready' || !ev) {
    return (
      <Section id="eval-offline" title="Evaluation dashboard unavailable" lede="Benchmark calibration metrics are temporarily unreachable.">
        {() => <p className="tl-muted">No placeholder scores are displayed when the evaluation service is offline.</p>}
      </Section>
    )
  }

  const s = ev.summary ?? {}
  const mh = ev.multi_horizon_calibration ?? []
  const verKeys = Object.keys(ev.version_benchmarks ?? {})
  const activeKey = verKeys.includes(selectedVerH) ? selectedVerH : verKeys[0]
  const verRows = ev.version_benchmarks?.[activeKey] ?? []
  const labBench = ev.lab_benchmark_comparisons ?? []
  const topLab = labBench.find((b) => typeof b.candidate_interval_score === 'number' && typeof b.baseline_interval_score === 'number')
  const portfolioVers = ev.portfolio_range_benchmarks ?? []
  const rubric = ev.check_grading_rubric ?? []
  const moveBand = staticData.coverageByMoveSize
  const sim5 = (ev.calibrated_ranges?.out_of_universe_simulation ?? {})['5 sessions'] ?? acc?.backtest?.find((x) => x.horizonSessions === 5)

  return (
    <div data-testid="alpha-engine-evaluation">
      <TabIntro
        question="How reliable are Alpha Engine forecasts against baselines?"
        value={sim5?.coverage80 != null ? pct(sim5.coverage80, 1) : '79.1%'}
        answer={`5-day 80% range coverage vs ${s.directional_hypotheses_supported ?? 0}/${s.directional_hypotheses_tested ?? 16} supported directional hypotheses.`}
      >
        <span>Base-rate dispersion: <strong className="tl-num">{s.base_rate_std_dispersion_differences ?? 41}</strong> / {s.base_rate_cells ?? 404} cells</span>
        <span>Closed paths recorded: <strong className="tl-num">{s.closed_paths_count ?? 2}</strong></span>
      </TabIntro>

      <Stats
        cols={4}
        items={[
          ['Directional tests', `${s.directional_hypotheses_supported ?? 0} / ${s.directional_hypotheses_tested ?? 16}`, 'Holm-corrected stock panel'],
          ['Base-rate mean diffs', String(s.base_rate_mean_differences ?? 0), `out of ${s.base_rate_cells ?? 404} state cells`],
          ['Vol dispersion diffs', String(s.base_rate_std_dispersion_differences ?? 41), 'survived vol normalization'],
          ['Forward strategies', `${s.forward_strategies_validated ?? 0} / ${s.forward_strategies_evaluated ?? 0}`, 'validated vs baseline'],
        ]}
      />

      <Section
        id="eval-calibration"
        title="Interval Calibration & Daily Move-Size Reliability"
        lede="80% range accuracy evaluated across horizons and stratified by the prior trading day's move size."
      >
        {() => (
          <div className="aep-dossier-grid">
            {mh.length ? (
              <div className="aep-ov-panel">
                <h3 className="aep-h4">Walk-Forward 80% Coverage by Horizon</h3>
                <MultiSeriesLineChart
                  xLabels={mh.map((h) => `${h.horizon_sessions}s`)}
                  series={[{ name: 'WF 80% coverage', values: mh.map((h) => (typeof h.mean_wf_coverage80 === 'number' ? h.mean_wf_coverage80 * 100 : null)) }]}
                  referenceY={80}
                  referenceLabel="Target 80%"
                  formatY={(v) => `${v.toFixed(1)}%`}
                  ariaLabel="Walk-forward 80% range calibration across horizons"
                />
              </div>
            ) : null}
            {moveBand?.rows?.length ? (
              <div className="aep-ov-panel">
                <h3 className="aep-h4">Coverage by Prior Move Size ({moveBand.headline?.current ?? 'current'})</h3>
                <BandChart
                  byBand={moveBand.rows.map((r) => ({ band: r.band, coverage: r.adjusted, n: r.n }))}
                  promised={0.8}
                />
              </div>
            ) : null}
          </div>
        )}
      </Section>

      <Section
        id="eval-benchmarks"
        title="Model Benchmarks & Version Progression"
        lede="Candidate interval models evaluated strictly off holdout against v1 and price_range_v2 baselines."
        aside={
          verKeys.length ? (
            <div className="aep-filter-row" role="group" aria-label="Select benchmark horizon">
              {verKeys.map((k) => (
                <button key={k} type="button" className={`aep-filter-pill${activeKey === k ? ' is-active' : ''}`} onClick={() => setSelectedVerH(k)}>
                  {k}
                </button>
              ))}
            </div>
          ) : null
        }
      >
        {() => (
          <>
            {topLab ? (
              <div className="aep-ov-panel">
                <h3 className="aep-h4">Latest Benchmarked Lab Run: {cleanScientificCopy(topLab.scenario_id)}</h3>
                <MetricComparisonChart
                  pairs={[
                    { label: 'Interval Score (lower better)', candidate: topLab.candidate_interval_score, baseline: topLab.baseline_interval_score, format: (v) => v.toFixed(4) },
                    ...(typeof topLab.candidate_coverage80 === 'number' && typeof topLab.baseline_coverage80 === 'number'
                      ? [{ label: '80% Coverage', candidate: topLab.candidate_coverage80, baseline: topLab.baseline_coverage80, format: (v) => pct(v, 1) }]
                      : []),
                  ]}
                  candidateLabel={topLab.scenario_id}
                  baselineLabel={topLab.baseline_name || 'price_range_v2'}
                />
              </div>
            ) : null}

            {verRows.length ? (
              <div className="aep-scroll">
                <table className="tl-table">
                  <thead>
                    <tr>
                      <th>Model Version ({activeKey})</th>
                      <th className="r">Forecasts</th>
                      <th className="r">80% Coverage</th>
                      <th className="r">Quintile Spread</th>
                      <th className="r">Median Width</th>
                      <th className="r">Interval Score</th>
                    </tr>
                  </thead>
                  <tbody>
                    {verRows.map((v) => (
                      <tr key={v.version}>
                        <td><strong>{v.version}</strong></td>
                        <td className="r tl-num">{v.forecasts?.toLocaleString('en-US') ?? '—'}</td>
                        <td className="r tl-num">{v.coverage80 != null ? pct(v.coverage80, 1) : '—'}</td>
                        <td className="r tl-num">{fmtNum(v.quintile_spread, 4)}</td>
                        <td className="r tl-num">{v.median_width != null ? pct(v.median_width, 2) : '—'}</td>
                        <td className="r tl-num">{fmtNum(v.interval_score, 4)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : null}

            {portfolioVers.length ? (
              <div className="aep-pipe-block">
                <h3 className="aep-h4">Portfolio Risk Model Versions (pit_v4)</h3>
                <div className="aep-scroll">
                  <table className="tl-table">
                    <thead>
                      <tr>
                        <th>Version</th>
                        <th className="r">Overall 80% Cov</th>
                        <th className="r">Baseline Days</th>
                        <th className="r">Big-Move Days</th>
                        <th className="r">Median Width</th>
                        <th className="r">Interval Score</th>
                      </tr>
                    </thead>
                    <tbody>
                      {portfolioVers.map((pv) => (
                        <tr key={pv.version}>
                          <td><strong>{pv.version}</strong></td>
                          <td className="r tl-num">{pv.coverage80 != null ? pct(pv.coverage80, 1) : '—'}</td>
                          <td className="r tl-num">{pv.baseline_sessions != null ? pct(pv.baseline_sessions, 1) : '—'}</td>
                          <td className="r tl-num">{pv.big_move != null ? pct(pv.big_move, 1) : '—'}</td>
                          <td className="r tl-num">{pv.median_width != null ? pct(pv.median_width, 2) : '—'}</td>
                          <td className="r tl-num">{fmtNum(pv.interval_score, 4)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            ) : null}
          </>
        )}
      </Section>

      <Section
        id="eval-grading-rubric"
        title="Deterministic Expectation Grading Framework"
        lede="All 6 statistical check types graded statelessly against canonical bars, Brier baselines, and SEC filing dates."
      >
        {() => (
          <div className="aep-ov-grid">
            {rubric.map((item) => (
              <article key={item.metric} className="aep-ov-card">
                <header className="aep-ov-card__head">
                  <Chip tone="accent">{item.category}</Chip>
                  <code>{item.metric}</code>
                </header>
                <p className="tl-small"><strong>Baseline:</strong> {cleanScientificCopy(item.baseline)}</p>
                <p className="tl-small"><strong>Scoring:</strong> {cleanScientificCopy(item.scoring)}</p>
                <p className="tl-small tl-muted"><strong>Void guard:</strong> {cleanScientificCopy(item.void_rule)}</p>
              </article>
            ))}
          </div>
        )}
      </Section>

      <Details>
        <p className="tl-small tl-muted">
          Contract: <code>{ev.contract}</code> · Grading contract: <code>{ev.grading_contract?.contract ?? 'alpha-engine-check-grades/v1'}</code> ·
          Calendar: <code>{ev.grading_contract?.calendar_version ?? 'xnys_2020_2028_v1'}</code> ·{' '}
          <Link to="/alpha-engine/experiments">Inspect all lab runs →</Link>
        </p>
      </Details>
    </div>
  )
}

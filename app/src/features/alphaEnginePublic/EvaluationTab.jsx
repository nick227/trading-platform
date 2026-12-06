import { useState } from 'react'
import { Link } from 'react-router-dom'
import { SectionHead, tidyNumbers } from '../../ui/research/kit'
import { useSection } from './useSection'
import { cleanScientificCopy, formatHorizonPlain, humanizeRecordId, loadAccuracy, loadEvaluation } from './data'
import { BandChart } from './TrackRecordCharts'
import { MetricComparisonChart, MultiSeriesLineChart } from './SciCharts'
import { pct } from './rules'
import staticData from '../alphaEngine/consoleStatic.json'

const fmtNum = (x, d = 4) => (typeof x === 'number' && Number.isFinite(x) ? x.toFixed(d) : '—')

/**
 * Independent Model Evaluation & Benchmark Details (/alpha-engine/evaluation) — Boldly Simple, Mobile First.
 */
export default function EvaluationTab() {
  const [selectedVerH, setSelectedVerH] = useState('5 sessions')
  const [chartView, setChartView] = useState('horizons')
  const res = useSection(
    () => Promise.all([loadEvaluation(), loadAccuracy().catch(() => null)]),
    [],
  )

  const ev = res.data?.[0] ?? null
  const acc = res.data?.[1] ?? null

  if (res.status === 'loading') return <div className="aep-skeleton" aria-hidden="true" />
  if (res.status !== 'ready' || !ev) {
    return (
      <section className="aep-ed-empty" id="eval-offline">
        <h2 className="rk-display-m">Evaluation benchmarks unavailable</h2>
        <p className="rk-prose">No figures are shown when the research server cannot be reached.</p>
      </section>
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
    <div className="aep-ed" data-testid="alpha-engine-evaluation">
      <nav className="aep-breadcrumb" aria-label="Evaluation breadcrumb">
        <Link to="/alpha-engine/accuracy">← Statistical validation</Link>
      </nav>

      <header className="aep-ed-lead">
        <p className="rk-kicker">Independent Evaluation</p>
        <h2 className="rk-display-l">
          {sim5?.coverage80 != null ? `${pct(sim5.coverage80, 1)} weekly range hit rate` : 'Interval calibration'} vs{' '}
          {s.directional_hypotheses_supported ?? 0}/{s.directional_hypotheses_tested ?? 16} supported directional checks.
        </h2>
        <p className="rk-dek">
          Alpha Engine tracks range calibration and dispersion base rates alongside every rejected or closed experiment.
        </p>
      </header>

      <section className="aep-ed-section" id="eval-calibration" aria-labelledby="eval-cal-head">
        <SectionHead id="eval-cal-head" title="Interval Calibration & Daily Move-Size Reliability" />
        <div className="aep-ed-switch" role="tablist" aria-label="Calibration chart view">
          <button
            type="button"
            role="tab"
            aria-selected={chartView === 'horizons'}
            className={`aep-ed-switch__btn${chartView === 'horizons' ? ' is-active' : ''}`}
            onClick={() => setChartView('horizons')}
          >
            Across horizons
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={chartView === 'moves'}
            className={`aep-ed-switch__btn${chartView === 'moves' ? ' is-active' : ''}`}
            onClick={() => setChartView('moves')}
          >
            By prior move size
          </button>
        </div>

        {chartView === 'horizons' && mh.length ? (
          <MultiSeriesLineChart
            xLabels={mh.map((h) => formatHorizonPlain(h.horizon_sessions))}
            series={[{ name: '80% range hit rate', values: mh.map((h) => (typeof h.mean_wf_coverage80 === 'number' ? h.mean_wf_coverage80 * 100 : null)) }]}
            referenceY={80}
            referenceLabel="Target 80%"
            formatY={(v) => `${v.toFixed(1)}%`}
            ariaLabel="Walk-forward 80% range calibration across horizons"
          />
        ) : moveBand?.rows?.length ? (
          <BandChart
            byBand={moveBand.rows.map((r) => ({ band: r.band, coverage: r.adjusted, n: r.n }))}
            promised={0.8}
          />
        ) : null}
      </section>

      <section className="aep-ed-section" id="eval-benchmarks" aria-labelledby="eval-bench-head">
        <SectionHead id="eval-bench-head" title="Model Benchmarks & Version Progression" />
        {topLab ? (
          <div className="aep-ed-group">
            <h3 className="rk-display-s">Latest Benchmarked Lab Run: {cleanScientificCopy(topLab.title || humanizeRecordId(topLab.scenario_id))}</h3>
            <MetricComparisonChart
              pairs={[
                { label: 'Interval score (lower better)', candidate: topLab.candidate_interval_score, baseline: topLab.baseline_interval_score, format: (v) => v.toFixed(4) },
                ...(typeof topLab.candidate_coverage80 === 'number' && typeof topLab.baseline_coverage80 === 'number'
                  ? [{ label: '80% coverage', candidate: topLab.candidate_coverage80, baseline: topLab.baseline_coverage80, format: (v) => pct(v, 1) }]
                  : []),
              ]}
              candidateLabel={topLab.title || humanizeRecordId(topLab.scenario_id)}
              baselineLabel={topLab.baseline_label || 'Current baseline'}
            />
          </div>
        ) : null}

        {verKeys.length ? (
          <div className="aep-ed-group">
            <div className="aep-ed-switch" role="group" aria-label="Select benchmark horizon">
              {verKeys.map((k) => (
                <button
                  key={k}
                  type="button"
                  className={`aep-ed-switch__btn${activeKey === k ? ' is-active' : ''}`}
                  onClick={() => setSelectedVerH(k)}
                >
                  {k}
                </button>
              ))}
            </div>
            <div className="aep-scroll">
              <table className="tl-table">
                <thead>
                  <tr>
                    <th>Version ({activeKey})</th>
                    <th className="r">Forecasts</th>
                    <th className="r">80% coverage</th>
                    <th className="r">Median width</th>
                    <th className="r">Interval score</th>
                  </tr>
                </thead>
                <tbody>
                  {verRows.map((v) => (
                    <tr key={v.version}>
                      <td><strong>{v.version}</strong></td>
                      <td className="r rk-num">{v.forecasts?.toLocaleString('en-US') ?? '—'}</td>
                      <td className="r rk-num">{v.coverage80 != null ? pct(v.coverage80, 1) : '—'}</td>
                      <td className="r rk-num">{v.median_width != null ? pct(v.median_width, 2) : '—'}</td>
                      <td className="r rk-num">{fmtNum(v.interval_score, 4)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        ) : null}
      </section>

      <section className="aep-ed-section" id="eval-grading-rubric" aria-labelledby="eval-rubric-head">
        <SectionHead id="eval-rubric-head" title="How expectations are graded" />
        <ul className="aep-ed-list">
          {rubric.map((item) => (
            <li key={item.metric} className="aep-ed-row">
              <div className="aep-ed-row__main">
                <p className="aep-ed-row__meta">{item.category}</p>
                <h3 className="aep-ed-row__title">{tidyNumbers(cleanScientificCopy(item.scoring))}</h3>
                <p className="aep-ed-row__body">
                  Baseline: {cleanScientificCopy(item.baseline)} · Void guard: {cleanScientificCopy(item.void_rule)}
                </p>
              </div>
              <span className="aep-ed-status">{humanizeRecordId(item.metric)}</span>
            </li>
          ))}
        </ul>
      </section>

      <footer className="aep-ed-foot">
        <details className="aep-ed-details">
          <summary>Portfolio benchmarks &amp; grading contract details</summary>
          {portfolioVers.length ? (
            <div className="aep-scroll aep-ed-details__block">
              <table className="tl-table">
                <thead>
                  <tr>
                    <th>Portfolio version</th>
                    <th className="r">80% cov</th>
                    <th className="r">Big-move cov</th>
                    <th className="r">Median width</th>
                    <th className="r">Interval score</th>
                  </tr>
                </thead>
                <tbody>
                  {portfolioVers.map((pv) => (
                    <tr key={pv.version}>
                      <td><strong>{pv.version}</strong></td>
                      <td className="r rk-num">{pv.coverage80 != null ? pct(pv.coverage80, 1) : '—'}</td>
                      <td className="r rk-num">{pv.big_move != null ? pct(pv.big_move, 1) : '—'}</td>
                      <td className="r rk-num">{pv.median_width != null ? pct(pv.median_width, 2) : '—'}</td>
                      <td className="r rk-num">{fmtNum(pv.interval_score, 4)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : null}
          <p className="rk-meta">
            Contract: <code>{ev.contract}</code> · Grading contract: <code>{ev.grading_contract?.contract ?? 'alpha-engine-check-grades/v1'}</code> ·{' '}
            Calendar: <code>{ev.grading_contract?.calendar_version ?? 'xnys_2020_2028_v1'}</code> ·{' '}
            <Link to="/alpha-engine/experiments">Pipeline →</Link>
          </p>
        </details>
      </footer>
    </div>
  )
}

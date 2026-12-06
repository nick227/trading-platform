import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { SectionHead, tidyNumbers } from '../../ui/research/kit'
import { useSection } from './useSection'
import { cleanScientificCopy, formatHorizonPlain, loadHorizons } from './data'
import { MultiSeriesLineChart } from './SciCharts'
import { pct } from './rules'

const ASSET_CLASSES = [
  ['equity_index', 'U.S. stock indexes'],
  ['sector_etf', 'Sector ETFs'],
  ['commodity', 'Commodities'],
  ['fx', 'Major currencies'],
]

const fmtNum = (x, d = 3) => (typeof x === 'number' && Number.isFinite(x) ? x.toFixed(d) : '—')

/**
 * Time Horizons Explorer — Boldly Simple, Mobile First.
 * Covers 1 day through 1 year on 18-year macro history and discloses single-stock sample limits honestly.
 */
export default function HorizonsTab() {
  const res = useSection(() => loadHorizons(), [])
  const [assetClass, setAssetClass] = useState('equity_index')
  const [chartMetric, setChartMetric] = useState('scaling')

  const data = res.data
  const hSummary = data?.horizon_summary ?? []
  const pitPanel = data?.pit_stock_panel_summary ?? []
  const records = data?.entity_horizon_records ?? []

  const filteredRecords = useMemo(
    () => records.filter((r) => r.asset_class === assetClass),
    [records, assetClass],
  )

  const xLabels = hSummary.map((h) => formatHorizonPlain(h.horizon_sessions))

  const chartSeries = useMemo(() => {
    if (chartMetric === 'coverage') {
      return [
        {
          name: '80% range hit rate (%)',
          values: hSummary.map((h) => (typeof h.mean_wf_coverage80 === 'number' ? h.mean_wf_coverage80 * 100 : null)),
        },
      ]
    }
    const clsName = ASSET_CLASSES.find(([k]) => k === assetClass)?.[1] ?? assetClass
    const byClass = hSummary.map((h) => {
      const m = filteredRecords.filter((r) => r.horizon_sessions === h.horizon_sessions && typeof r.variance_ratio === 'number')
      if (!m.length) return null
      return m.reduce((s, r) => s + r.variance_ratio, 0) / m.length
    })
    return [
      { name: 'All benchmarks median', values: hSummary.map((h) => h.median_variance_ratio ?? null) },
      { name: clsName, values: byClass },
    ]
  }, [hSummary, filteredRecords, assetClass, chartMetric])

  if (res.status === 'loading') return <div className="aep-skeleton" aria-hidden="true" />
  if (res.status !== 'ready' || !data) {
    return (
      <section className="aep-ed-empty" id="horizons-offline">
        <h2 className="rk-display-m">Time-horizon research unavailable</h2>
        <p className="rk-prose">No figures are shown when the research server cannot be reached.</p>
      </section>
    )
  }

  const h1 = hSummary[0]
  const hLast = hSummary[hSummary.length - 1]
  const insufficientPit = pitPanel.filter((p) => p.sample_sufficiency !== 'sufficient')

  return (
    <div className="aep-ed" data-testid="alpha-engine-horizons">
      <header className="aep-ed-lead">
        <p className="rk-kicker">Time Horizons · 18-Year Benchmark Panel</p>
        <h2 className="rk-display-l">
          How uncertainty changes from {formatHorizonPlain(h1?.horizon_sessions ?? 1)} to {formatHorizonPlain(hLast?.horizon_sessions ?? 252)}.
        </h2>
        <p className="rk-dek">
          Across 18 pre-holdout years, equity benchmarks mean-revert mildly over months while currency trends compound over a full year.
        </p>
      </header>

      <section className="aep-ed-section" aria-labelledby="horizon-chart-head">
        <SectionHead id="horizon-chart-head" title="Scaling & range hit rate across horizons" />
        <div className="aep-ed-controls">
          <select
            aria-label="Select asset group"
            className="aep-ed-select"
            value={assetClass}
            onChange={(e) => setAssetClass(e.target.value)}
          >
            {ASSET_CLASSES.map(([val, lbl]) => (
              <option key={val} value={val}>{lbl}</option>
            ))}
          </select>
          <div className="aep-ed-switch" role="tablist" aria-label="Horizon chart metric">
            <button
              type="button"
              role="tab"
              aria-selected={chartMetric === 'scaling'}
              className={`aep-ed-switch__btn${chartMetric === 'scaling' ? ' is-active' : ''}`}
              onClick={() => setChartMetric('scaling')}
            >
              Return scaling
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={chartMetric === 'coverage'}
              className={`aep-ed-switch__btn${chartMetric === 'coverage' ? ' is-active' : ''}`}
              onClick={() => setChartMetric('coverage')}
            >
              80% range hit rate
            </button>
          </div>
        </div>

        <MultiSeriesLineChart
          xLabels={xLabels}
          series={chartSeries}
          referenceY={chartMetric === 'coverage' ? 80 : 1.0}
          referenceLabel={chartMetric === 'coverage' ? '80% target' : 'Random walk (1.0)'}
          formatY={chartMetric === 'coverage' ? (v) => `${v.toFixed(1)}%` : (v) => fmtNum(v, 2)}
          ariaLabel={chartMetric === 'coverage' ? '80% range hit rate across time horizons' : 'Return variance scaling across time horizons'}
        />
      </section>

      {insufficientPit.length ? (
        <section className="aep-ed-section" aria-labelledby="horizon-limits-head">
          <SectionHead id="horizon-limits-head" title="Single-stock sample limits" />
          <p className="rk-prose">
            Single-stock history only covers roughly 15 pre-holdout months cleanly — enough to evaluate{' '}
            <strong>1 day</strong>, <strong>1 week</strong>, and <strong>1 month</strong> windows, not quarters or full years.
          </p>
          <ul className="aep-ed-list">
            {pitPanel.map((p) => {
              const ok = p.sample_sufficiency === 'sufficient'
              return (
                <li key={p.horizon_sessions} className="aep-ed-row">
                  <div className="aep-ed-row__main">
                    <h3 className="aep-ed-row__title">
                      <Link to={`/alpha-engine/records/${encodeURIComponent(ok ? `horizon_study:${p.horizon_sessions}s` : `open_question:pit_horizon_${p.horizon_sessions}s_sample`)}`}>
                        {formatHorizonPlain(p.horizon_sessions)} ({p.independent_episodes} non-overlapping windows)
                      </Link>
                    </h3>
                    {!ok && p.note ? <p className="aep-ed-row__body">{tidyNumbers(cleanScientificCopy(p.note))}</p> : null}
                  </div>
                  <span className={ok ? 'aep-ed-status aep-ed-status--pos' : 'aep-ed-status'}>
                    {ok ? 'Sufficient' : 'Too short'}
                  </span>
                </li>
              )
            })}
          </ul>
        </section>
      ) : null}

      <footer className="aep-ed-foot">
        <details className="aep-ed-details">
          <summary>Entity breakdown &amp; statistical tables ({filteredRecords.length} rows)</summary>
          <div className="aep-scroll aep-ed-details__block">
            <table className="tl-table">
              <thead>
                <tr>
                  <th>Benchmark</th>
                  <th>Horizon</th>
                  <th className="r">Ann. vol</th>
                  <th className="r">Variance ratio</th>
                  <th className="r">80% hit rate</th>
                  <th className="r">P10 .. P90</th>
                </tr>
              </thead>
              <tbody>
                {filteredRecords.slice(0, 48).map((r) => (
                  <tr key={`${r.entity}-${r.horizon_sessions}`}>
                    <td><strong>{r.entity}</strong></td>
                    <td>{formatHorizonPlain(r.horizon_sessions)}</td>
                    <td className="r rk-num">{r.annualized_vol != null ? pct(r.annualized_vol, 1) : '—'}</td>
                    <td className="r rk-num">{fmtNum(r.variance_ratio, 3)}</td>
                    <td className="r rk-num">{r.walkforward_range80?.coverage80 != null ? pct(r.walkforward_range80.coverage80, 1) : '—'}</td>
                    <td className="r rk-num">{r.p10 != null && r.p90 != null ? `${pct(r.p10, 1)} to ${pct(r.p90, 1)}` : '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="rk-meta">Contract: <code>{data.contract}</code></p>
        </details>
      </footer>
    </div>
  )
}

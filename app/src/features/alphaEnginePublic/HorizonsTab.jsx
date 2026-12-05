import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { useSection } from './useSection'
import { cleanScientificCopy, loadHorizons } from './data'
import { MultiSeriesLineChart } from './SciCharts'
import { pct } from './rules'
import { Chip, Details, Section, Stats, TabIntro } from './parts'

const ASSET_CLASSES = [
  ['all', 'All asset classes'],
  ['equity_index', 'Equity indices'],
  ['sector_etf', 'Sector ETFs'],
  ['fx', 'FX'],
  ['commodity', 'Commodities'],
]

const fmtNum = (x, d = 3) => (typeof x === 'number' && Number.isFinite(x) ? x.toFixed(d) : '—')

/**
 * Multi-Horizon Research Visualizations (Req #6):
 * Variance-ratio scaling across 1s/5s/21s/63s horizons, walk-forward interval coverage,
 * and survivorship-free pit_v4 sample-sufficiency guardrails.
 */
export default function HorizonsTab() {
  const res = useSection(() => loadHorizons(), [])
  const [assetClass, setAssetClass] = useState('all')
  const [horizonFilter, setHorizonFilter] = useState('all')

  const data = res.data
  const hSummary = data?.horizon_summary ?? []
  const pitPanel = data?.pit_stock_panel_summary ?? []
  const records = data?.entity_horizon_records ?? []

  const filteredRecords = useMemo(
    () =>
      records.filter(
        (r) =>
          (assetClass === 'all' || r.asset_class === assetClass) &&
          (horizonFilter === 'all' || String(r.horizon_sessions) === String(horizonFilter)),
      ),
    [records, assetClass, horizonFilter],
  )

  // Compute VR curve series by asset class vs overall median
  const horizonLabels = hSummary.map((h) => `${h.horizon_sessions}s`)
  const vrSeries = useMemo(() => {
    const overall = {
      name: 'Median (all entities)',
      values: hSummary.map((h) => h.median_variance_ratio ?? null),
    }
    const cls = assetClass === 'all' ? 'equity_index' : assetClass
    const byH = hSummary.map((h) => {
      const match = records.filter((r) => r.asset_class === cls && r.horizon_sessions === h.horizon_sessions && typeof r.variance_ratio === 'number')
      if (!match.length) return null
      return match.reduce((s, r) => s + r.variance_ratio, 0) / match.length
    })
    return [overall, { name: `${cls.replace(/_/g, ' ')} mean`, values: byH }]
  }, [hSummary, records, assetClass])

  const covSeries = useMemo(
    () => [
      { name: 'WF 80% range coverage', values: hSummary.map((h) => (typeof h.mean_wf_coverage80 === 'number' ? h.mean_wf_coverage80 * 100 : null)) },
    ],
    [hSummary],
  )

  if (res.status === 'loading') return <div className="aep-skeleton" aria-hidden="true" />
  if (res.status !== 'ready' || !data) {
    return (
      <Section id="horizons-offline" title="Multi-horizon science unavailable" lede="Horizon scaling results are currently unreachable.">
        {() => <p className="tl-muted">No placeholder values are displayed when the service is offline.</p>}
      </Section>
    )
  }

  return (
    <div data-testid="alpha-engine-horizons">
      <TabIntro
        question="How do volatility, dispersion, and range accuracy scale across horizons?"
        value={`${hSummary.length} horizons`}
        answer="evaluated across daily (1s), weekly (5s), monthly (21s), and quarterly (63s) windows before holdout."
      >
        <span>Entities studied: <strong className="tl-num">{hSummary[0]?.entities_evaluated ?? 18}</strong></span>
        <span>Holdout excluded: <code>{data.governance?.holdout_lock_from ?? '2023-12-01'}</code></span>
      </TabIntro>

      <Stats
        cols={4}
        items={hSummary.map((h) => [
          `${h.horizon_sessions}d (${h.horizon_label})`,
          h.mean_wf_coverage80 != null ? pct(h.mean_wf_coverage80, 1) : '—',
          `VR ${fmtNum(h.median_variance_ratio, 3)} · IS ${fmtNum(h.mean_wf_interval_score, 3)}`,
        ])}
      />

      <Section
        id="horizon-charts"
        title="Variance-Ratio Scaling & 80% Range Calibration"
        lede="Variance ratios below 1.0 indicate sub-diffusive mean reversion; walk-forward 80% coverage tracks calibration across horizons."
      >
        {() => (
          <>
            <div className="aep-filter-row" role="group" aria-label="Filter asset class">
              {ASSET_CLASSES.map(([val, lbl]) => (
                <button
                  key={val}
                  type="button"
                  className={`aep-filter-pill${assetClass === val ? ' is-active' : ''}`}
                  onClick={() => setAssetClass(val)}
                >
                  {lbl}
                </button>
              ))}
            </div>
            <div className="aep-dossier-grid">
              <div className="aep-ov-panel">
                <h3 className="aep-h4">Variance Ratio Across Horizons</h3>
                <MultiSeriesLineChart
                  xLabels={horizonLabels}
                  series={vrSeries}
                  referenceY={1.0}
                  referenceLabel="Random walk (1.0)"
                  formatY={(v) => fmtNum(v, 3)}
                  ariaLabel="Variance ratio across 1s, 5s, 21s, and 63s horizons"
                />
              </div>
              <div className="aep-ov-panel">
                <h3 className="aep-h4">Walk-Forward 80% Coverage Across Horizons</h3>
                <MultiSeriesLineChart
                  xLabels={horizonLabels}
                  series={covSeries}
                  referenceY={80}
                  referenceLabel="Nominal 80% target"
                  formatY={(v) => `${v.toFixed(1)}%`}
                  ariaLabel="Walk-forward 80% coverage across 1s, 5s, 21s, and 63s horizons"
                />
              </div>
            </div>
          </>
        )}
      </Section>

      <Section
        id="horizon-pit-sufficiency"
        title="Stock-Panel Sample Sufficiency (pit_v4)"
        lede="Quarterly inference is omitted whenever non-overlapping pre-holdout windows fall below statistical power thresholds."
      >
        {() => (
          <div className="aep-scroll">
            <table className="tl-table">
              <thead>
                <tr>
                  <th>Horizon</th>
                  <th className="r">Independent Windows</th>
                  <th>Sufficiency Status</th>
                  <th className="r">Median Return</th>
                  <th className="r">P10 .. P90 Spread</th>
                  <th>Scientific Link</th>
                </tr>
              </thead>
              <tbody>
                {pitPanel.map((p) => {
                  const ok = p.sample_sufficiency === 'sufficient'
                  return (
                    <tr key={p.horizon_sessions}>
                      <td><strong>{p.horizon_sessions}d ({p.horizon_label})</strong></td>
                      <td className="r tl-num">{p.independent_episodes}</td>
                      <td>
                        <Chip tone={ok ? 'pos' : 'warn'}>{ok ? 'Sufficient' : 'Insufficient episodes'}</Chip>
                      </td>
                      <td className="r tl-num">{typeof p.median_return === 'number' ? pct(p.median_return, 2) : '—'}</td>
                      <td className="r tl-num">{typeof p.p90_p10_spread === 'number' ? pct(p.p90_p10_spread, 1) : cleanScientificCopy(p.note || 'Omitted')}</td>
                      <td>
                        <Link to={`/alpha-engine/records/${encodeURIComponent(ok ? `horizon_study:${p.horizon_sessions}s` : `open_question:pit_horizon_${p.horizon_sessions}s_sample`)}`}>
                          {ok ? 'Study dossier →' : 'Open question →'}
                        </Link>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
      </Section>

      <Section
        id="horizon-entity-table"
        title="Entity-Level Horizon Calibration"
        lede="Inspect variance ratios, walk-forward interval coverage, and return quantiles per symbol and horizon."
        aside={
          <div className="aep-filter-row" role="group" aria-label="Filter horizon">
            {[['all', 'All'], ['1', '1d'], ['5', '5d'], ['21', '21d'], ['63', '63d']].map(([v, l]) => (
              <button key={v} type="button" className={`aep-filter-pill${horizonFilter === v ? ' is-active' : ''}`} onClick={() => setHorizonFilter(v)}>{l}</button>
            ))}
          </div>
        }
      >
        {() => (
          <div className="aep-scroll">
            <table className="tl-table">
              <thead>
                <tr>
                  <th>Entity</th>
                  <th>Class</th>
                  <th>Horizon</th>
                  <th className="r">Ann. Vol</th>
                  <th className="r">Variance Ratio</th>
                  <th className="r">WF 80% Cov</th>
                  <th className="r">P10 .. P90</th>
                </tr>
              </thead>
              <tbody>
                {filteredRecords.slice(0, 48).map((r) => (
                  <tr key={`${r.entity}-${r.horizon_sessions}`}>
                    <td><strong>{r.entity}</strong></td>
                    <td>{String(r.asset_class || '').replace(/_/g, ' ')}</td>
                    <td>{r.horizon_sessions}d</td>
                    <td className="r tl-num">{pct(r.annualized_vol ?? 0, 1)}</td>
                    <td className="r tl-num">{fmtNum(r.variance_ratio, 3)}</td>
                    <td className="r tl-num">{r.walkforward_range80?.coverage80 != null ? pct(r.walkforward_range80.coverage80, 1) : '—'}</td>
                    <td className="r tl-num">{r.p10 != null && r.p90 != null ? `${pct(r.p10, 1)} to ${pct(r.p90, 1)}` : '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Section>

      <Details>
        <p className="tl-small tl-muted">Contract: <code>{data.contract}</code></p>
      </Details>
    </div>
  )
}

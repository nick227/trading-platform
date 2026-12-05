import { useState } from 'react'
import { useSection } from './useSection'
import { cleanScientificCopy, loadAnalogs } from './data'
import { DistributionHistogramChart } from './SciCharts'
import { pct } from './rules'
import { Chip, Details, Section, Stats, TabIntro } from './parts'

const QUICK_TICKERS = ['SPY', 'QQQ', 'AAPL', 'MSFT', 'NVDA', 'JPM', 'XOM']
const HORIZONS = [
  [5, '5 trading days (weekly)'],
  [21, '21 trading days (monthly)'],
  [63, '63 trading days (quarterly)'],
]

const fmtNum = (x, d = 3) => (typeof x === 'number' && Number.isFinite(x) ? x.toFixed(d) : '—')

/**
 * Interactive Point-in-Time Historical Analog Explorer (Req #5):
 * Compares current market/ticker state vector to thinned pre-holdout episodes
 * and presents descriptive outcome distributions vs unconditional baselines.
 */
export default function AnalogsTab() {
  const [mode, setMode] = useState('macro')
  const [symbol, setSymbol] = useState('SPY')
  const [horizon, setHorizon] = useState(21)

  const res = useSection(
    () => loadAnalogs({ mode, symbol: mode === 'macro' ? 'SPY' : symbol, horizon, topK: 20 }),
    [mode, symbol, horizon],
  )

  const d = res.data
  const dist = d?.outcome_distribution ?? {}
  const qState = d?.query_state ?? {}
  const analogs = d?.analogs ?? []
  const gov = d?.governance ?? {}
  const maxDist = Math.max(0.001, ...analogs.map((a) => Number(a.distance) || 0))

  return (
    <div data-testid="alpha-engine-analogs">
      <TabIntro
        question="How have similar historical market states resolved?"
        value={dist.n_analogs != null ? `${dist.n_analogs} episodes` : '—'}
        answer={
          dist.median != null
            ? `matched current conditions over ${horizon} trading days with ${pct(dist.median, 2)} median return vs ${pct(dist.unconditional_median ?? 0, 2)} unconditional.`
            : 'point-in-time historical analogs filtered outside holdout windows.'
        }
      >
        <span>Thinned &gt;= {gov.episode_thinning_sessions ?? Math.max(21, horizon)} trading days apart</span>
        <span>Holdout excluded: <code>{gov.lock_from ?? '2023-12-01'}</code> onward</span>
      </TabIntro>

      <Section
        id="analog-controls"
        title="Query Controls & Current State Vector"
        lede="Select macro state space or single-stock history and adjust the forward observation window."
      >
        {() => (
          <>
            <div className="aep-lib-toolbar">
              <label className="aep-lib-select-wrap">
                <span className="tl-small tl-muted">Search Mode</span>
                <select
                  aria-label="Analog search mode"
                  className="aep-lib-select"
                  value={mode}
                  onChange={(e) => setMode(e.target.value)}
                >
                  <option value="macro">18-year macro state (sandbox_v1)</option>
                  <option value="ticker">Single-stock session history</option>
                </select>
              </label>

              <label className="aep-lib-select-wrap">
                <span className="tl-small tl-muted">Forward Horizon</span>
                <select
                  aria-label="Analog horizon"
                  className="aep-lib-select"
                  value={horizon}
                  onChange={(e) => setHorizon(Number(e.target.value))}
                >
                  {HORIZONS.map(([h, lbl]) => <option key={h} value={h}>{lbl}</option>)}
                </select>
              </label>

              {mode === 'ticker' ? (
                <div className="aep-filter-row" role="group" aria-label="Select analog ticker">
                  {QUICK_TICKERS.map((t) => (
                    <button
                      key={t}
                      type="button"
                      className={`aep-filter-pill${symbol === t ? ' is-active' : ''}`}
                      onClick={() => setSymbol(t)}
                    >
                      {t}
                    </button>
                  ))}
                </div>
              ) : null}
            </div>

            {res.status === 'loading' ? <div className="aep-skeleton" aria-hidden="true" /> : null}
            {res.status === 'error' ? <p className="tl-muted">Historical analog query unavailable for this selection.</p> : null}

            {d && Object.keys(qState).length ? (
              <Stats
                cols={5}
                items={[
                  ['5d Return', qState.r5 != null ? pct(qState.r5, 2) : '—'],
                  ['21d Return', qState.r21 != null ? pct(qState.r21, 2) : '—'],
                  ['21d Volatility', qState.vol21 != null ? pct(qState.vol21, 2) : '—'],
                  ['VIX Close', qState.vix != null ? fmtNum(qState.vix, 2) : '—'],
                  ['VIX / VIX3M', qState.vix_to_vix3m != null ? fmtNum(qState.vix_to_vix3m, 3) : '—'],
                ]}
              />
            ) : null}
          </>
        )}
      </Section>

      {d ? (
        <Section
          id="analog-distribution"
          title="Descriptive Outcome Distribution"
          lede="Matched analog percentiles (P10 to P90) contrasted with the unconditional pre-holdout sample."
          aside={<Chip tone={dist.sample_quality === 'adequate' ? 'pos' : 'warn'}>{String(dist.sample_quality || 'descriptive').replace(/_/g, ' ')}</Chip>}
        >
          {() => (
            <>
              <Stats
                cols={5}
                items={[
                  ['Matched Episodes', String(dist.n_analogs ?? analogs.length), `vs ${dist.unconditional_sample_size ?? '—'} unconditional`],
                  ['Positive Share', dist.pct_positive != null ? pct(dist.pct_positive, 1) : '—'],
                  ['Median Return', dist.median != null ? pct(dist.median, 2) : '—', `Unconditional: ${dist.unconditional_median != null ? pct(dist.unconditional_median, 2) : '—'}`],
                  ['P10 .. P90 Band', dist.p10 != null && dist.p90 != null ? `${pct(dist.p10, 1)} to ${pct(dist.p90, 1)}` : '—'],
                  ['Spread Ratio', dist.spread_ratio_vs_unconditional != null ? fmtNum(dist.spread_ratio_vs_unconditional, 2) : '—', 'vs unconditional P90-P10'],
                ]}
              />
              <DistributionHistogramChart
                values={analogs.map((a) => a.forward_return)}
                quantiles={dist}
                unconditionalMedian={dist.unconditional_median}
                ariaLabel={`Distribution of ${horizon}-day forward returns across ${analogs.length} historical analogs`}
              />
              <div className="aep-ov-banner" role="note">
                <strong>Descriptive Comparison Only:</strong> Historical analogs do not issue forecasts or adjust for
                structural regime changes. {(d.limitations || []).map((l) => cleanScientificCopy(l)).join(' ')}
              </div>
            </>
          )}
        </Section>
      ) : null}

      {analogs.length ? (
        <Section
          id="analog-table"
          title="Comparable Historical Observations"
          lede="Sorted by standardized Euclidean feature distance from the current state vector."
        >
          {() => (
            <div className="aep-scroll">
              <table className="tl-table">
                <thead>
                  <tr>
                    <th>Analog Date</th>
                    <th>Observed End</th>
                    <th>Distance</th>
                    <th className="r">Forward Return</th>
                    <th className="r">T10Y2Y</th>
                    <th className="r">BAA10Y</th>
                    <th className="r">DGS10 Δ21d</th>
                  </tr>
                </thead>
                <tbody>
                  {analogs.map((a) => {
                    const m = a.macro_context ?? {}
                    const barPct = Math.max(6, Math.round((1 - (Number(a.distance) || 0) / (maxDist * 1.15)) * 100))
                    return (
                      <tr key={`${a.session}-${a.observed_session}`}>
                        <td className="tl-num">{a.session}</td>
                        <td className="tl-num">{a.observed_session}</td>
                        <td>
                          <span className="aep-dur" aria-hidden="true"><span style={{ width: `${barPct}%` }} /></span>
                          <span className="tl-num">{fmtNum(a.distance, 3)}</span>
                        </td>
                        <td className={`r tl-num ${a.forward_return >= 0 ? 'aep-pos' : 'aep-neg'}`}>{pct(a.forward_return, 2)}</td>
                        <td className="r tl-num">{m.t10y2y != null ? fmtNum(m.t10y2y, 2) : '—'}</td>
                        <td className="r tl-num">{m.baa10y != null ? fmtNum(m.baa10y, 2) : '—'}</td>
                        <td className="r tl-num">{m.dgs10_chg21 != null ? fmtNum(m.dgs10_chg21, 2) : '—'}</td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          )}
        </Section>
      ) : null}

      {d ? (
        <Details>
          <p className="tl-small tl-muted">Contract: <code>{d.contract}</code> · Features: <code>{(d.features_used || []).join(', ')}</code></p>
        </Details>
      ) : null}
    </div>
  )
}

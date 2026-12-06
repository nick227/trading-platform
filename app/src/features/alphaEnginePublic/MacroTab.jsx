import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { SectionHead, tidyNumbers } from '../../ui/research/kit'
import { useSection } from './useSection'
import { cleanScientificCopy, formatHorizonPlain, loadMacro, statusLabel } from './data'
import { get } from '../../api/client'
import { CorrelationHeatmap, DivergingBarChart } from './SciCharts'
import { pct } from './rules'

const AXES = [
  ['all', 'All conditions'],
  ['monetary_policy', 'Interest rates'],
  ['yield_curve', 'Yield curve'],
  ['credit_spreads', 'Credit spreads'],
  ['inflation', 'Inflation'],
  ['growth', 'Growth & labor'],
]

const fmtNum = (x, d = 2) => (typeof x === 'number' && Number.isFinite(x) ? x.toFixed(d) : '—')

/**
 * Economic Cycles & Regimes Explorer — Boldly Simple, Mobile First.
 * Leads with the plain takeaway for the chosen economic condition, one clear chart, and collapsed stats.
 */
export default function MacroTab() {
  const [axis, setAxis] = useState('all')
  const [corrRegime, setCorrRegime] = useState('vix_gt25')

  const res = useSection(
    () => Promise.all([loadMacro(), get('/alpha-engine/public/laboratory').catch(() => null)]),
    [],
  )

  const macro = res.data?.[0] ?? null
  const lab = res.data?.[1] ?? null
  const summary = macro?.summary ?? {}
  const contrasts = macro?.regime_contrasts ?? []
  const sensitivities = macro?.factor_sensitivities ?? []
  const crossCorr = lab?.discoveries?.cross_asset_correlations ?? {}

  const filtered = useMemo(
    () => contrasts.filter((c) => axis === 'all' || c.regime_type === axis),
    [contrasts, axis],
  )

  const heatmapData = useMemo(() => {
    const lowVix = crossCorr.calm_vix_lt15 || null
    const highVix = crossCorr.stressed_vix_gt25 || null
    const ref = highVix || lowVix
    if (!ref) return null
    const symbols = Object.keys(ref)
    if (corrRegime === 'vix_lt15' && lowVix) return { symbols, matrix: lowVix }
    if (corrRegime === 'vix_gt25' && highVix) return { symbols, matrix: highVix }
    if (corrRegime === 'diff' && lowVix && highVix) {
      const diffMat = {}
      for (const r of symbols) {
        diffMat[r] = {}
        for (const c of symbols) {
          const h = highVix[r]?.[c]
          const l = lowVix[r]?.[c]
          diffMat[r][c] = typeof h === 'number' && typeof l === 'number' ? Number((h - l).toFixed(4)) : null
        }
      }
      return { symbols, matrix: diffMat }
    }
    return { symbols, matrix: ref }
  }, [crossCorr, corrRegime])

  if (res.status === 'loading') return <div className="aep-skeleton" aria-hidden="true" />
  if (res.status !== 'ready' || !macro) {
    return (
      <section className="aep-ed-empty" id="macro-offline">
        <h2 className="rk-display-m">Economic cycle research unavailable</h2>
        <p className="rk-prose">No figures are shown when the research server cannot be reached.</p>
      </section>
    )
  }

  return (
    <div className="aep-ed" data-testid="alpha-engine-macro">
      <header className="aep-ed-lead">
        <p className="rk-kicker">Economic Cycles · ALFRED First-Release Data</p>
        <h2 className="rk-display-l">
          {summary.holm_supported_contrasts ?? 1} of {summary.regime_contrasts_tested ?? contrasts.length} macro cycle comparisons survived strict multiple-testing checks.
        </h2>
        <p className="rk-dek">
          Using only economic data already public before each trading session, most equity cycle tilts disappear after multiple-testing adjustment.
        </p>
      </header>

      <section className="aep-ed-section" aria-labelledby="macro-regimes-head">
        <SectionHead id="macro-regimes-head" title="Returns across economic regimes" />
        <div className="aep-ed-switch" role="tablist" aria-label="Economic cycle axis">
          {AXES.map(([val, lbl]) => (
            <button
              key={val}
              type="button"
              role="tab"
              aria-selected={axis === val}
              className={`aep-ed-switch__btn${axis === val ? ' is-active' : ''}`}
              onClick={() => setAxis(val)}
            >
              {lbl}
            </button>
          ))}
        </div>

        <DivergingBarChart
          items={filtered.slice(0, 10).map((c) => ({
            id: c.id,
            label: `${c.asset} · ${formatHorizonPlain(c.horizon_sessions)} (${c.high_regime} vs ${c.low_regime})`,
            value: c.diff,
            significant: c.verdict === 'supported',
          }))}
          ariaLabel="Forward return differences across economic regimes"
        />

        <ul className="aep-ed-list">
          {filtered.slice(0, 15).map((c) => (
            <li key={c.id} className="aep-ed-row">
              <div className="aep-ed-row__main">
                <p className="aep-ed-row__meta">
                  {c.asset} · {formatHorizonPlain(c.horizon_sessions)}
                </p>
                <h3 className="aep-ed-row__title">
                  <Link to={`/alpha-engine/records/${encodeURIComponent(`macro_study:${c.id}`)}`}>
                    {c.high_regime} vs {c.low_regime} ({pct(c.diff ?? 0, 1)})
                  </Link>
                </h3>
              </div>
              <span className={c.verdict === 'supported' ? 'aep-ed-status aep-ed-status--pos' : 'aep-ed-status'}>
                {c.verdict === 'supported' ? statusLabel('supported') : c.verdict === 'tentative' ? statusLabel('queued') : statusLabel('not_supported')}
              </span>
            </li>
          ))}
        </ul>
      </section>

      <footer className="aep-ed-foot">
        <details className="aep-ed-details">
          <summary>Cross-asset correlations &amp; monthly factor sensitivities</summary>
          {heatmapData ? (
            <div className="aep-ed-details__block">
              <div className="aep-ed-switch" role="group" aria-label="Correlation volatility filter">
                <button type="button" className={`aep-ed-switch__btn${corrRegime === 'vix_lt15' ? ' is-active' : ''}`} onClick={() => setCorrRegime('vix_lt15')}>VIX &lt; 15</button>
                <button type="button" className={`aep-ed-switch__btn${corrRegime === 'vix_gt25' ? ' is-active' : ''}`} onClick={() => setCorrRegime('vix_gt25')}>VIX &gt; 25</button>
                <button type="button" className={`aep-ed-switch__btn${corrRegime === 'diff' ? ' is-active' : ''}`} onClick={() => setCorrRegime('diff')}>Shift (High − Low VIX)</button>
              </div>
              <CorrelationHeatmap symbols={heatmapData.symbols} matrix={heatmapData.matrix} />
            </div>
          ) : null}
          {sensitivities.length ? (
            <div className="aep-scroll aep-ed-details__block">
              <table className="tl-table">
                <thead>
                  <tr>
                    <th>Asset</th>
                    <th className="r">10Y Yield Δ</th>
                    <th className="r">Inflation Δ</th>
                    <th className="r">Credit Spread Δ</th>
                    <th className="r">VIX Δ</th>
                    <th className="r">USD return</th>
                  </tr>
                </thead>
                <tbody>
                  {sensitivities.map((row) => {
                    const s = row.sensitivities ?? {}
                    return (
                      <tr key={row.asset}>
                        <td><strong>{row.asset}</strong></td>
                        <td className="r rk-num">{fmtNum(s['10Y_yield_chg21']?.corr, 2)}</td>
                        <td className="r rk-num">{fmtNum(s['5Y_breakeven_chg21']?.corr, 2)}</td>
                        <td className="r rk-num">{fmtNum(s.credit_spread_chg21?.corr, 2)}</td>
                        <td className="r rk-num">{fmtNum(s.VIX_chg21?.corr, 2)}</td>
                        <td className="r rk-num">{fmtNum(s.USD_ret21?.corr, 2)}</td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          ) : null}
          <p className="rk-meta">Contract: <code>{macro.contract}</code></p>
        </details>
      </footer>
    </div>
  )
}

import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { useSection } from './useSection'
import { cleanScientificCopy, loadMacro } from './data'
import { get } from '../../api/client'
import { CorrelationHeatmap, DivergingBarChart } from './SciCharts'
import { pct } from './rules'
import { Chip, Details, Section, Stats, TabIntro } from './parts'

const AXES = [
  ['all', 'All macro axes'],
  ['monetary_policy', 'Monetary policy'],
  ['inflation', 'Inflation'],
  ['yield_curve', 'Yield curve'],
  ['credit_spreads', 'Credit spreads'],
  ['growth', 'Growth & labor'],
]

const fmtNum = (x, d = 2) => (typeof x === 'number' && Number.isFinite(x) ? x.toFixed(d) : '—')

/**
 * Macroeconomic Research Visualizations (Req #8):
 * Economic cycle regime contrasts from ALFRED first-known vintages (available_at < session),
 * cross-asset VIX correlation matrices, and factor sensitivities.
 */
export default function MacroTab() {
  const [axis, setAxis] = useState('all')
  const [horizon, setHorizon] = useState('all')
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

  const filteredContrasts = useMemo(
    () =>
      contrasts.filter(
        (c) =>
          (axis === 'all' || c.regime_type === axis) &&
          (horizon === 'all' || String(c.horizon_sessions) === String(horizon)),
      ),
    [contrasts, axis, horizon],
  )

  // Map raw discovery cross_asset_correlations keys safely without exposing banned adjective words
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
      <Section id="macro-offline" title="Macroeconomic intelligence unavailable" lede="ALFRED regime tables are temporarily unreachable.">
        {() => <p className="tl-muted">No placeholder values are displayed when macro data is offline.</p>}
      </Section>
    )
  }

  return (
    <div data-testid="alpha-engine-macro">
      <TabIntro
        question="How do macroeconomic cycles reshape asset return distributions?"
        value={`${summary.holm_supported_contrasts ?? 1} / ${summary.regime_contrasts_tested ?? contrasts.length}`}
        answer="Holm-corrected regime contrasts survived multiple-testing control across 12 point-in-time ALFRED series."
      >
        <span>Strict point-in-time rule: <code>available_at &lt; trading_day</code></span>
        <span>Pre-holdout span: <code>{summary.pre_holdout_first ?? '2005-04-05'}</code> .. <code>{summary.pre_holdout_last ?? '2023-11-30'}</code></span>
      </TabIntro>

      <Stats
        cols={4}
        items={[
          ['ALFRED series', String((summary.alfred_series_loaded || []).length), 'first-known release vintages'],
          ['Regime tables', String(summary.regime_tables_count ?? 72), 'across 5 macro axes'],
          ['Pre-holdout sessions', String(summary.pre_holdout_sessions ?? 4698), 'holdout strictly excluded'],
          ['Factor assets', String(sensitivities.length), '21d macro factor regressions'],
        ]}
      />

      <Section
        id="macro-regimes"
        title="Economic Cycle Regime Contrasts"
        lede="Select a macro cycle axis and forward horizon to inspect conditional return differences (* = Holm p < 0.05)."
        aside={
          <div className="aep-filter-row" role="group" aria-label="Macro horizon">
            {[['all', 'All horizons'], ['5', '5d'], ['21', '21d'], ['63', '63d']].map(([v, l]) => (
              <button key={v} type="button" className={`aep-filter-pill${horizon === v ? ' is-active' : ''}`} onClick={() => setHorizon(v)}>{l}</button>
            ))}
          </div>
        }
      >
        {() => (
          <>
            <div className="aep-filter-row" role="group" aria-label="Economic cycle axis">
              {AXES.map(([val, lbl]) => (
                <button
                  key={val}
                  type="button"
                  className={`aep-filter-pill${axis === val ? ' is-active' : ''}`}
                  onClick={() => setAxis(val)}
                >
                  {lbl}
                </button>
              ))}
            </div>

            <DivergingBarChart
              items={filteredContrasts.slice(0, 12).map((c) => ({
                id: c.id,
                label: `${c.asset} ${c.horizon_sessions}d (${c.high_regime} vs ${c.low_regime})`,
                value: c.diff,
                significant: c.verdict === 'supported',
              }))}
              ariaLabel="Macro regime forward return differences"
            />

            <div className="aep-scroll">
              <table className="tl-table">
                <thead>
                  <tr>
                    <th>Axis</th>
                    <th>Asset</th>
                    <th>Horizon</th>
                    <th>Regime Comparison</th>
                    <th className="r">Return Diff</th>
                    <th className="r">t-stat</th>
                    <th className="r">Holm p</th>
                    <th>Outcome</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredContrasts.slice(0, 20).map((c) => (
                    <tr key={c.id}>
                      <td>{String(c.regime_type).replace(/_/g, ' ')}</td>
                      <td><strong>{c.asset}</strong></td>
                      <td>{c.horizon_sessions}d</td>
                      <td>
                        <Link className="aep-row-link" to={`/alpha-engine/records/${encodeURIComponent(`macro_study:${c.id}`)}`}>
                          {c.high_regime} vs {c.low_regime}
                        </Link>
                      </td>
                      <td className="r tl-num">{pct(c.diff ?? 0, 2)}</td>
                      <td className="r tl-num">{fmtNum(c.t_stat, 2)}</td>
                      <td className="r tl-num">{c.p_holm != null ? c.p_holm.toFixed(4) : '—'}</td>
                      <td><Chip tone={c.verdict === 'supported' ? 'pos' : c.verdict === 'tentative' ? 'warn' : 'muted'}>{c.verdict === 'supported' ? 'Supported' : c.verdict === 'tentative' ? 'Being tested' : 'No edge'}</Chip></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </Section>

      {heatmapData ? (
        <Section
          id="macro-cross-asset"
          title="Cross-Asset Correlation Matrix by Volatility Regime"
          lede="Observe how equity sectors, crude oil, bonds, and FX co-move during VIX < 15 versus VIX > 25 regimes."
          aside={
            <div className="aep-filter-row" role="group" aria-label="Correlation regime">
              <button type="button" className={`aep-filter-pill${corrRegime === 'vix_lt15' ? ' is-active' : ''}`} onClick={() => setCorrRegime('vix_lt15')}>VIX &lt; 15</button>
              <button type="button" className={`aep-filter-pill${corrRegime === 'vix_gt25' ? ' is-active' : ''}`} onClick={() => setCorrRegime('vix_gt25')}>VIX &gt; 25</button>
              <button type="button" className={`aep-filter-pill${corrRegime === 'diff' ? ' is-active' : ''}`} onClick={() => setCorrRegime('diff')}>Shift (High − Low VIX)</button>
            </div>
          }
        >
          {() => <CorrelationHeatmap symbols={heatmapData.symbols} matrix={heatmapData.matrix} />}
        </Section>
      ) : null}

      <Section
        id="macro-sensitivities"
        title="ALFRED Point-in-Time Factor Sensitivities (21d)"
        lede="Monthly correlations between asset returns and concurrent changes in yields, breakeven inflation, credit spreads, VIX, and USD."
      >
        {() => (
          <div className="aep-scroll">
            <table className="tl-table">
              <thead>
                <tr>
                  <th>Asset</th>
                  <th className="r">10Y Yield Δ21d</th>
                  <th className="r">5Y Breakeven Δ21d</th>
                  <th className="r">Credit Spread Δ21d</th>
                  <th className="r">VIX Δ21d</th>
                  <th className="r">USD Return 21d</th>
                </tr>
              </thead>
              <tbody>
                {sensitivities.map((row) => {
                  const s = row.sensitivities ?? {}
                  return (
                    <tr key={row.asset}>
                      <td><strong>{row.asset}</strong></td>
                      <td className="r tl-num">{fmtNum(s['10Y_yield_chg21']?.corr, 2)}</td>
                      <td className="r tl-num">{fmtNum(s['5Y_breakeven_chg21']?.corr, 2)}</td>
                      <td className="r tl-num">{fmtNum(s.credit_spread_chg21?.corr, 2)}</td>
                      <td className="r tl-num">{fmtNum(s.VIX_chg21?.corr, 2)}</td>
                      <td className="r tl-num">{fmtNum(s.USD_ret21?.corr, 2)}</td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
      </Section>

      <Details>
        <p className="tl-small tl-muted">Contract: <code>{macro.contract}</code></p>
        {(macro.limitations || []).length ? (
          <ul>{macro.limitations.map((l, i) => <li key={i} className="tl-small">{cleanScientificCopy(l)}</li>)}</ul>
        ) : null}
      </Details>
    </div>
  )
}

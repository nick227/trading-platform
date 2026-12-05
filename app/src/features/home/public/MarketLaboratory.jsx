import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import staticData from '../../alphaEngine/consoleStatic.json'
import { pctText, summaryLine } from '../../strategies/strategiesApi'
import { strategyDisplayName } from '../../../ui/strategyPresentation'
import { DASH, pct, ratioPct, tone } from '../../../ui/format'

const TABS = [
  { id: '001', label: 'Price Range Accuracy' },
  { id: '002', label: 'Strategy Comparisons' },
  { id: '003', label: 'Rejected Ideas' },
]

const BAND_LABELS = {
  'Under 1× average daily move': 'Calm weeks (under 1× typical daily move)',
  '1–2.5× average daily move': 'Active weeks (1–2.5× typical daily move)',
  '2.5× average or more': 'Large-move weeks (2.5× typical daily move or more)',
}

function bestBacktestWindow(strategy) {
  const sum = strategy?.summary
  if (!sum) return null
  if (sum['5Y']?.status === 'ok') return { window: '5Y', ...sum['5Y'] }
  if (sum['1Y']?.status === 'ok') return { window: '1Y', ...sum['1Y'] }
  const firstKey = ['5Y', '1Y', 'forward'].find((k) => sum[k])
  return firstKey ? { window: firstKey, ...sum[firstKey] } : null
}

export default function MarketLaboratory({
  accuracyState,
  potionsState,
  strategiesState,
  strategies,
}) {
  const [activeTab, setActiveTab] = useState('001')

  const band = staticData.coverageByMoveSize
  const accData = accuracyState.status === 'ready' ? accuracyState.data : null
  const week = accData?.backtest?.find((c) => c.horizonSessions === 5) ?? null

  const potions = useMemo(
    () => (potionsState.status === 'ready' && Array.isArray(potionsState.data?.potions) ? potionsState.data.potions : []),
    [potionsState]
  )
  const failedPotions = useMemo(() => potions.filter((p) => p.status === 'failed'), [potions])

  const comparativeRows = useMemo(() => {
    return strategies
      .map((s) => ({ strategy: s, best: bestBacktestWindow(s) }))
      .sort((a, b) => Number(b.best?.status === 'ok') - Number(a.best?.status === 'ok'))
      .slice(0, 6)
  }, [strategies])

  return (
    <section className="tl-home-section" id="market-laboratory" aria-labelledby="market-lab-title">
      <header className="tl-home-section-head">
        <div>
          <h2 id="market-lab-title">Alpha Engine research</h2>
          <p>
            Weekly price range forecasts and historical strategy backtests — showing both verified winners and rejected ideas.
          </p>
        </div>
        <div className="tl-home-lab-links">
          <Link className="tl-home-inline-link" to="/alpha-engine/accuracy">
            Accuracy report <span aria-hidden="true">↗</span>
          </Link>
        </div>
      </header>

      <div className="tl-home-panel" data-testid="market-laboratory">
        <div className="tl-home-panel__bar">
          <div className="tl-home-tabs" role="tablist" aria-label="Alpha Engine research">
            {TABS.map((tab) => {
              const active = activeTab === tab.id
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  className={active ? 'is-active' : ''}
                  onClick={() => setActiveTab(tab.id)}
                >
                  {tab.label}
                </button>
              )
            })}
          </div>
        </div>

        {activeTab === '001' && (
          <div className="tl-home-lab-panel" data-testid="lab-exp-001">
            <div className="tl-home-lab-split">
              <div className="tl-home-lab-copy">
                <div className="tl-home-lab-kpi tl-num">81.9%</div>
                <h3>More accurate price ranges after big market swings</h3>
                <p>
                  Alpha Engine targets 80% accuracy on weekly closing price bands. Across {band.rows.reduce((s, r) => s + r.n, 0).toLocaleString('en-US')} tested stock-weeks, the volatility adjustment lifted large-move accuracy from 71.8% to 81.9%.
                </p>
                <p className="tl-home-lab-live tl-num">
                  {week
                    ? `Live 1-year backtest: ${ratioPct(week.coverage80, 1)} of weeks held inside range (${week.testDates} weeks tested).`
                    : accuracyState.status === 'loading'
                      ? 'Checking live weekly range accuracy…'
                      : `Holdout measurement dated ${band.measured}.`}
                </p>
              </div>

              <div className="tl-home-lab-bars">
                <div className="tl-home-lab-bars__head">
                  <strong>80% weekly range accuracy by week type</strong>
                  <span>Target: 80.0%</span>
                </div>
                {band.rows.map((row) => (
                  <div key={row.band} className="tl-home-bar-row">
                    <div className="tl-home-bar-row__label">
                      <span>{BAND_LABELS[row.band] ?? row.band}</span>
                      <span className="tl-num tl-muted">{row.n.toLocaleString('en-US')} weeks</span>
                    </div>
                    <div className="tl-home-bar-pair">
                      <div className="tl-home-bar-line">
                        <span className="tl-home-bar-name">Current model</span>
                        <div className="tl-home-bar-track">
                          <span className="tl-home-bar-fill tl-home-bar-fill--base" style={{ width: `${row.v2 * 100}%` }} />
                        </div>
                        <span className="tl-home-bar-val tl-num">{ratioPct(row.v2, 1)}</span>
                      </div>
                      <div className="tl-home-bar-line">
                        <span className="tl-home-bar-name">Updated model</span>
                        <div className="tl-home-bar-track">
                          <span className="tl-home-bar-fill tl-home-bar-fill--next" style={{ width: `${row.adjusted * 100}%` }} />
                        </div>
                        <span className="tl-home-bar-val tl-num">{ratioPct(row.adjusted, 1)}</span>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}

        {activeTab === '002' && (
          <div className="tl-home-lab-panel" data-testid="lab-exp-002">
            {strategiesState.status === 'loading' ? (
              <div className="tl-home-skel-list" aria-busy="true" aria-label="Loading strategy comparisons">
                {[0, 1, 2, 3].map((i) => (
                  <div key={i} className="tl-home-skel-row">
                    <div className="tl-home-skel tl-home-skel--line-md" />
                    <div className="tl-home-skel tl-home-skel--line-sm" />
                  </div>
                ))}
              </div>
            ) : strategiesState.status === 'error' ? (
              <div className="tl-home-state" role="status">
                <span>Historical strategy comparisons are temporarily unavailable.</span>
                <Link to="/strategies">Open strategy catalog ↗</Link>
              </div>
            ) : comparativeRows.length === 0 ? (
              <div className="tl-home-state" role="status">No historical strategy comparisons published yet.</div>
            ) : (
              <div className="tl-home-table-wrap">
                <table className="tl-home-table">
                  <thead>
                    <tr>
                      <th scope="col">Strategy</th>
                      <th scope="col">Test Period</th>
                      <th scope="col" className="is-num">Median Return</th>
                      <th scope="col" className="is-num">Buy &amp; Hold</th>
                      <th scope="col" className="is-num">Typical Decline</th>
                    </tr>
                  </thead>
                  <tbody>
                    {comparativeRows.map(({ strategy, best }) => {
                      const ok = best?.status === 'ok'
                      const dd = best?.medianDrawdownPct ?? best?.worstDrawdownPct ?? null
                      return (
                        <tr key={strategy.templateId}>
                          <td>
                            <Link className="tl-home-inline-link" to={`/strategies/${encodeURIComponent(strategy.templateId)}`}>
                              {strategyDisplayName(strategy)}
                            </Link>
                          </td>
                          <td>{best?.window ?? DASH}</td>
                          {ok ? (
                            <>
                              <td className={`is-num tl-num ${tone(best.medianReturnPct)}`}>{pctText(best.medianReturnPct)}</td>
                              <td className="is-num tl-num">{pctText(best.medianBuyAndHoldPct)}</td>
                              <td className="is-num tl-num">{dd != null ? pct(dd, 1) : DASH}</td>
                            </>
                          ) : (
                            <td colSpan={3} className="tl-muted">{summaryLine(best)}</td>
                          )}
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}

        {activeTab === '003' && (
          <div className="tl-home-lab-panel" data-testid="lab-exp-003">
            <p className="tl-home-lab-intro">
              Methods that fail out-of-sample testing are documented and closed rather than quietly discarded.
            </p>
            <div className="tl-home-rejected-grid">
              {failedPotions.map((item) => (
                <article key={item.id} className="tl-home-rejected-item">
                  <div className="tl-home-rejected-item__head">
                    <h3>{item.name}</h3>
                    <span className="tl-home-tag tl-home-tag--neg">Rejected</span>
                  </div>
                  <p>{item.evidence?.result}</p>
                </article>
              ))}
            </div>
          </div>
        )}

        <footer className="tl-home-panel__foot tl-home-panel__foot--links">
          <Link className="tl-home-inline-link" to="/alpha-engine/accuracy">Full accuracy report ↗</Link>
          <Link className="tl-home-inline-link" to="/alpha-engine/potions">All research methods ↗</Link>
          <Link className="tl-home-inline-link" to="/assets">Browse stocks ↗</Link>
        </footer>
      </div>
    </section>
  )
}

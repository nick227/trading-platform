import { useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { SectionHead, tidyNumbers } from '../../ui/research/kit'
import { useSection } from './useSection'
import { cleanScientificCopy, formatHorizonPlain, loadAnalogs } from './data'
import { DistributionHistogramChart } from './SciCharts'
import { pct } from './rules'

const QUICK_TICKERS = ['SPY', 'QQQ', 'AAPL', 'MSFT', 'NVDA', 'JPM', 'XOM']
const HORIZONS = [
  [5, '1 week (5 days)'],
  [21, '1 month (21 days)'],
  [63, '3 months (63 days)'],
]

const fmtNum = (x, d = 2) => (typeof x === 'number' && Number.isFinite(x) ? x.toFixed(d) : '—')

/**
 * Historical Analogs Explorer — Boldly Simple, Mobile First.
 * Finds past market setups with similar volatility/trend profiles and summarizes how outcomes distributed.
 */
export default function AnalogsTab() {
  const [searchParams] = useSearchParams()
  const initialSym = searchParams.get('symbol')?.toUpperCase() || ''
  const [mode, setMode] = useState(initialSym && initialSym !== 'SPY' ? 'ticker' : 'macro')
  const [symbol, setSymbol] = useState(initialSym || 'SPY')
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
  const p50 = dist.median ?? dist.p50

  return (
    <div className="aep-ed" data-testid="alpha-engine-analogs">
      <header className="aep-ed-lead">
        <p className="rk-kicker">Historical Analogs · {formatHorizonPlain(horizon)}</p>
        <h2 className="rk-display-l">
          {dist.n_analogs != null && dist.p10 != null && dist.p90 != null
            ? `In ${dist.n_analogs} comparable past periods, ${formatHorizonPlain(horizon)} returns landed between ${pct(dist.p10, 1)} and ${pct(dist.p90, 1)}.`
            : 'Comparing current market conditions against past regimes.'}
        </h2>
        <p className="rk-dek">
          Descriptive historical context only — matched past periods show the spread of past outcomes, never a directional prediction.
        </p>
      </header>

      <section className="aep-ed-section" aria-labelledby="analog-dist-head">
        <SectionHead id="analog-dist-head" title="Outcome spread across matched periods" />
        <div className="aep-ed-controls">
          <select
            aria-label="Analog search mode"
            className="aep-ed-select"
            value={mode}
            onChange={(e) => setMode(e.target.value)}
          >
            <option value="macro">18-year macro history</option>
            <option value="ticker">Single-stock history</option>
          </select>
          <select
            aria-label="Analog horizon"
            className="aep-ed-select"
            value={horizon}
            onChange={(e) => setHorizon(Number(e.target.value))}
          >
            {HORIZONS.map(([h, lbl]) => <option key={h} value={h}>{lbl}</option>)}
          </select>
          {mode === 'ticker' ? (
            <select
              aria-label="Analog stock ticker"
              className="aep-ed-select"
              value={symbol}
              onChange={(e) => setSymbol(e.target.value)}
            >
              {Array.from(new Set([symbol, ...QUICK_TICKERS])).map((t) => (
                <option key={t} value={t}>{t}</option>
              ))}
            </select>
          ) : null}
        </div>

        {res.status === 'loading' ? <div className="aep-skeleton" aria-hidden="true" /> : null}
        {res.status === 'error' ? <p className="rk-prose">No analog matches are available for this selection.</p> : null}
        {res.status === 'ready' && !analogs.length ? (
          <p className="rk-meta">No historical matches met the similarity threshold for this selection.</p>
        ) : null}

        {d && analogs.length ? (
          <>
            {p50 != null ? (
              <p className="rk-prose">
                Median outcome: <strong className="rk-num">{pct(p50, 1)}</strong> (vs{' '}
                <span className="rk-num">{pct(dist.unconditional_median ?? 0, 1)}</span> overall baseline) ·{' '}
                {dist.pct_positive != null ? `${Math.round(dist.pct_positive * 100)}% ended positive.` : ''}
              </p>
            ) : null}
            <DistributionHistogramChart
              values={analogs.map((a) => a.forward_return)}
              quantiles={dist}
              unconditionalMedian={dist.unconditional_median}
              ariaLabel={`Distribution of ${formatHorizonPlain(horizon)} returns across ${analogs.length} historical matches`}
            />
          </>
        ) : null}
      </section>

      {analogs.length ? (
        <section className="aep-ed-section" aria-labelledby="analog-matches-head">
          <SectionHead id="analog-matches-head" title="Closest historical dates" />
          <ul className="aep-ed-list">
            {analogs.slice(0, 15).map((a) => (
              <li key={`${a.session}-${a.observed_session}`} className="aep-ed-row">
                <div className="aep-ed-row__main">
                  <h3 className="aep-ed-row__title rk-num">{a.session}</h3>
                  <p className="aep-ed-row__body rk-meta">
                    Observed through {a.observed_session} · Similarity distance {fmtNum(a.distance, 3)}
                  </p>
                </div>
                <span className={a.forward_return >= 0 ? 'aep-ed-status aep-ed-status--pos rk-num' : 'aep-ed-status aep-ed-status--neg rk-num'}>
                  {pct(a.forward_return, 2)}
                </span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {d ? (
        <footer className="aep-ed-foot">
          <details className="aep-ed-details">
            <summary>Current market state &amp; methodology</summary>
            {Object.keys(qState).length ? (
              <p className="rk-meta rk-num">
                5d return {qState.r5 != null ? pct(qState.r5, 2) : '—'} ·
                21d return {qState.r21 != null ? pct(qState.r21, 2) : '—'} ·
                VIX {qState.vix != null ? fmtNum(qState.vix, 1) : '—'}
              </p>
            ) : null}
            {(d.limitations ?? []).length ? (
              <ul className="aep-ed-bullets">
                {d.limitations.map((l, i) => <li key={i} className="rk-meta">{tidyNumbers(cleanScientificCopy(l))}</li>)}
              </ul>
            ) : null}
            <p className="rk-meta">
              Thinned &ge; {gov.episode_thinning_sessions ?? horizon} trading days apart · Holdout locked from {gov.lock_from ?? '2023-12-01'}
            </p>
          </details>
        </footer>
      ) : null}
    </div>
  )
}

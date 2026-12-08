import { useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { SectionHead, tidyNumbers } from '../../ui/research/kit'
import { useSection } from './useSection'
import { cleanScientificCopy, loadStockDossier, statusLabel } from './data'
import { MultiSeriesLineChart } from './SciCharts'
import { pct } from './rules'

const fmtMoney = (x) =>
  typeof x === 'number' && Number.isFinite(x)
    ? `$${x.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
    : '—'
const fmtB = (x) => (typeof x === 'number' && Number.isFinite(x) ? `$${(x / 1e9).toFixed(2)}B` : '—')
const fmtM = (x) => (typeof x === 'number' && Number.isFinite(x) ? `${(x * 100).toFixed(1)}%` : '—')

const PEER_LABELS = [
  ['revenue_yoy_pct', 'Revenue growth'],
  ['operating_margin', 'Operating margin'],
  ['net_margin', 'Net margin'],
  ['cfo_margin', 'Cash flow margin'],
  ['balance_sheet_stability', 'Balance-sheet strength'],
]

function PriceBandVisual({ range, trailing }) {
  const h21 = range?.horizons?.['21'] ?? range?.horizons?.['5']
  const horizonLabel = range?.horizons?.['21'] ? '1-month' : '1-week'
  const close = range?.close ?? trailing?.last_close
  if (!h21 || typeof close !== 'number') return null

  const extent = Math.max(close - h21.lower80, h21.upper80 - close, 0.01) * 1.15
  const x = (v) => 50 + ((v - close) / extent) * 50

  return (
    <section className="aep-ed-section" aria-labelledby="dossier-range-head">
      <SectionHead id="dossier-range-head" title="Expected price range" />
      <p className="rk-prose">
        Calibrated {horizonLabel} uncertainty spans{' '}
        <strong className="rk-num">{fmtMoney(h21.lower80)}</strong> to{' '}
        <strong className="rk-num">{fmtMoney(h21.upper80)}</strong> around the latest close of{' '}
        <span className="rk-num">{fmtMoney(close)}</span>.
      </p>
      <div
        className="aep-rangebar"
        role="img"
        aria-label={`80% expected price interval ${fmtMoney(h21.lower80)} to ${fmtMoney(h21.upper80)} around ${fmtMoney(close)}`}
      >
        <span
          className="aep-rangebar__band aep-rangebar__band--80"
          style={{ left: `${x(h21.lower80)}%`, width: `${x(h21.upper80) - x(h21.lower80)}%` }}
        />
        <span
          className="aep-rangebar__band aep-rangebar__band--50"
          style={{ left: `${x(h21.lower50)}%`, width: `${x(h21.upper50) - x(h21.lower50)}%` }}
        />
        <span className="aep-rangebar__close" style={{ left: `${x(close)}%` }} />
        <span className="aep-rangebar__end rk-num" style={{ left: `${x(h21.lower80)}%` }}>
          {fmtMoney(h21.lower80)}
        </span>
        <span className="aep-rangebar__end rk-num" style={{ left: `${x(h21.upper80)}%` }}>
          {fmtMoney(h21.upper80)}
        </span>
      </div>
      <p className="rk-meta aep-rangecard__legend">
        Darker band: 50% interval. Lighter band: 80% interval. Vertical line: close on {range.featureSession || trailing?.as_of_session || 'latest session'}.
      </p>
    </section>
  )
}

/**
 * Unified Single-Company Research Dossier (/alpha-engine/stocks/:ticker).
 * Combines SEC EDGAR point-in-time financials, sector peer percentiles, uncertainty ranges,
 * historical analogs, and linked Alpha Engine findings.
 */
export default function StockDossierPage() {
  const { ticker } = useParams()
  const [chartView, setChartView] = useState('revenue')
  const res = useSection(() => loadStockDossier(ticker), [ticker])

  if (res.status === 'loading') return <div className="aep-skeleton" aria-hidden="true" />
  if (res.status !== 'ready' || !res.data?.identity) {
    return (
      <section className="aep-ed-empty" id="dossier-not-found">
        <h2 className="rk-display-m">Company dossier not found</h2>
        <p className="rk-prose">No Alpha Engine coverage is packaged for {String(ticker || '').toUpperCase()} yet.</p>
        <p className="aep-ed-actions">
          <Link to="/alpha-engine/fundamentals">← Back to Companies</Link>
        </p>
      </section>
    )
  }

  const d = res.data
  const id = d.identity
  const history = d.fundamentals?.history ?? []
  const quarterly = history.filter((h) => h.period_type === 'quarterly')
  const chartRows = (quarterly.length >= 2 ? quarterly : history).slice(-12)
  const filedLabels = chartRows.map((h) => h.filed)

  const comp = d.industry_comparison?.company ?? null
  const pcts = comp?.sector_percentiles ?? {}
  const peers = (comp?.peer_tickers ?? []).slice(0, 8)

  const analogs = d.historical_analogs ?? null
  const dist = analogs?.outcome_distribution ?? null
  const evidence = d.scientific_evidence ?? {}
  const records = evidence.records ?? []
  const syntheses = evidence.syntheses ?? []
  const contradictions = evidence.contradictions ?? []
  const gov = d.governance ?? {}

  return (
    <article className="aep-ed rk-page--narrow" data-testid="alpha-engine-stock-dossier">
      <nav className="aep-breadcrumb" aria-label="Dossier breadcrumb">
        <Link to="/alpha-engine/fundamentals">← Companies</Link>
        <span>·</span>
        <Link to={`/assets/${encodeURIComponent(id.ticker)}`}>{id.ticker} stock page</Link>
      </nav>

      <header className="aep-ed-lead">
        <p className="rk-kicker">
          {[ 'Full research file', id.sector, id.industry ].filter(Boolean).join(' · ')}
        </p>
        <h2 className="rk-display-xl">{id.name} ({id.ticker})</h2>
        {(d.plain_summary ?? []).map((line, i) => (
          <p key={i} className={i === 0 ? 'rk-dek' : 'rk-prose'}>
            {tidyNumbers(cleanScientificCopy(line))}
          </p>
        ))}
      </header>

      <PriceBandVisual
        range={d.uncertainty_and_behavior?.price_range}
        trailing={d.uncertainty_and_behavior?.trailing}
      />

      {Object.keys(pcts).length ? (
        <section className="aep-ed-section" aria-labelledby="dossier-peers-head">
          <SectionHead
            id="dossier-peers-head"
            title={`How ${id.ticker} compares in ${id.sector || 'its sector'}`}
          />
          <dl className="aep-peer-bars">
            {PEER_LABELS.map(([key, label]) => {
              const val = pcts[key]
              if (typeof val !== 'number') return null
              return (
                <div key={key} className="aep-peer-row">
                  <dt>{label}</dt>
                  <dd className="aep-peer-row__track">
                    <span className="aep-peer-row__bar" style={{ width: `${Math.max(3, Math.min(100, val))}%` }} />
                  </dd>
                  <dd className="aep-peer-row__val rk-num">{Math.round(val)}th pct</dd>
                </div>
              )
            })}
          </dl>
          {peers.length ? (
            <p className="rk-meta">
              Sector peers:{' '}
              {peers.map((p, idx) => (
                <span key={p}>
                  {idx > 0 ? ', ' : ''}
                  <Link className="aep-row-link" to={`/alpha-engine/stocks/${encodeURIComponent(p)}`}>{p}</Link>
                </span>
              ))}
            </p>
          ) : null}
        </section>
      ) : null}

      {history.length ? (
        <section className="aep-ed-section" aria-labelledby="dossier-history-head">
          <SectionHead id="dossier-history-head" title="Financial history by SEC filing date" />
          {chartRows.length >= 2 ? (
            <>
              <div className="aep-ed-switch" role="tablist" aria-label="Financial metric chart">
                <button
                  type="button"
                  role="tab"
                  aria-selected={chartView === 'revenue'}
                  className={`aep-ed-switch__btn${chartView === 'revenue' ? ' is-active' : ''}`}
                  onClick={() => setChartView('revenue')}
                >
                  Quarterly revenue
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={chartView === 'margins'}
                  className={`aep-ed-switch__btn${chartView === 'margins' ? ' is-active' : ''}`}
                  onClick={() => setChartView('margins')}
                >
                  Profit margins
                </button>
              </div>
              {chartView === 'revenue' ? (
                <MultiSeriesLineChart
                  xLabels={filedLabels}
                  series={[
                    { name: 'Revenue ($B)', values: chartRows.map((h) => (typeof h.metrics?.revenue === 'number' ? h.metrics.revenue / 1e9 : null)) },
                  ]}
                  formatY={(v) => `$${v.toFixed(1)}B`}
                  ariaLabel={`${id.ticker} quarterly revenue ordered by SEC filed date`}
                />
              ) : (
                <MultiSeriesLineChart
                  xLabels={filedLabels}
                  series={[
                    { name: 'Operating margin %', values: chartRows.map((h) => (typeof h.derived?.operating_margin === 'number' ? h.derived.operating_margin * 100 : null)) },
                    { name: 'Net margin %', values: chartRows.map((h) => (typeof h.derived?.net_margin === 'number' ? h.derived.net_margin * 100 : null)) },
                  ]}
                  formatY={(v) => `${v.toFixed(1)}%`}
                  ariaLabel={`${id.ticker} margins ordered by SEC filed date`}
                />
              )}
            </>
          ) : null}

          <details className="aep-ed-details">
            <summary>Show all {history.length} SEC XBRL filings</summary>
            <div className="aep-scroll">
              <table className="tl-table">
                <thead>
                  <tr>
                    <th>SEC Filed</th>
                    <th>Period</th>
                    <th>Form</th>
                    <th className="r">Revenue</th>
                    <th className="r">YoY</th>
                    <th className="r">Op. margin</th>
                    <th className="r">Debt/Eq</th>
                  </tr>
                </thead>
                <tbody>
                  {[...history].reverse().map((h) => (
                    <tr key={`${h.filed}-${h.period_end}-${h.form}`}>
                      <td className="rk-num"><strong>{h.filed}</strong></td>
                      <td className="rk-num">{h.period_end}</td>
                      <td><code>{h.form}</code></td>
                      <td className="r rk-num">{fmtB(h.metrics?.revenue)}</td>
                      <td className="r rk-num">{h.derived?.revenue_yoy_pct != null ? pct(h.derived.revenue_yoy_pct, 1) : '—'}</td>
                      <td className="r rk-num">{fmtM(h.derived?.operating_margin)}</td>
                      <td className="r rk-num">{h.derived?.debt_to_equity != null ? `${h.derived.debt_to_equity.toFixed(2)}x` : '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </details>
        </section>
      ) : null}

      {dist ? (
        <section className="aep-ed-section" aria-labelledby="dossier-analogs-head">
          <SectionHead
            id="dossier-analogs-head"
            title="Comparable historical periods"
            action={<Link to={`/alpha-engine/markets?view=analogs&symbol=${encodeURIComponent(id.ticker)}`}>Explore analogs →</Link>}
          />
          <p className="rk-prose">
            Across <strong className="rk-num">{dist.sample_size}</strong> comparable past market setups,
            1-month returns landed between <strong className="rk-num">{pct(dist.p10, 1)}</strong> and{' '}
            <strong className="rk-num">{pct(dist.p90, 1)}</strong> most of the time (median{' '}
            <span className="rk-num">{pct(dist.p50 ?? dist.median, 1)}</span>).
          </p>
        </section>
      ) : null}

      {(syntheses.length || records.length || contradictions.length) ? (
        <section className="aep-ed-section" aria-labelledby="dossier-research-head">
          <SectionHead id="dossier-research-head" title="Relevant Alpha Engine research" />
          <ul className="aep-ed-list">
            {syntheses.slice(0, 3).map((s) => (
              <li key={s.synthesis_id} className="aep-ed-row">
                <div className="aep-ed-row__main">
                  <p className="aep-ed-row__meta">{s.topic}</p>
                  <h3 className="aep-ed-row__title">
                    <Link to={`/alpha-engine/syntheses/${encodeURIComponent(s.synthesis_id)}`}>
                      {cleanScientificCopy(s.title)}
                    </Link>
                  </h3>
                  <p className="aep-ed-row__body">{tidyNumbers(cleanScientificCopy(s.dek))}</p>
                </div>
                <span className="aep-ed-status">Synthesis</span>
              </li>
            ))}
            {contradictions.slice(0, 2).map((c) => (
              <li key={c.contradiction_id} className="aep-ed-row">
                <div className="aep-ed-row__main">
                  <h3 className="aep-ed-row__title">
                    <Link to={`/alpha-engine/records/${encodeURIComponent(`contradiction:${c.contradiction_id}`)}`}>
                      {tidyNumbers(cleanScientificCopy(c.title))}
                    </Link>
                  </h3>
                  {c.plain_explanation ? (
                    <p className="aep-ed-row__body">{tidyNumbers(cleanScientificCopy(c.plain_explanation))}</p>
                  ) : null}
                </div>
                <span className="aep-ed-status aep-ed-status--neg">Disagreement</span>
              </li>
            ))}
            {records.slice(0, 6).map((r) => (
              <li key={r.record_id} className="aep-ed-row">
                <div className="aep-ed-row__main">
                  <p className="aep-ed-row__body">
                    <Link to={`/alpha-engine/records/${encodeURIComponent(r.record_id)}`}>
                      {tidyNumbers(cleanScientificCopy(r.title))}
                    </Link>
                  </p>
                </div>
                <span className="aep-ed-status">{statusLabel(r.status)}</span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <footer className="aep-ed-foot">
        <details className="aep-ed-details">
          <summary>Research limitations &amp; point-in-time guarantee</summary>
          {(d.limitations ?? []).length ? (
            <ul className="aep-ed-bullets">
              {d.limitations.map((lim, i) => <li key={i} className="rk-meta">{cleanScientificCopy(lim)}</li>)}
            </ul>
          ) : null}
          <p className="rk-meta">
            Point-in-time key: <code>{gov.point_in_time_key ?? '—'}</code>
            {gov.holdout_lock_from ? <> · Unseen-data lock from <code>{gov.holdout_lock_from}</code></> : null}
          </p>
        </details>
      </footer>
    </article>
  )
}

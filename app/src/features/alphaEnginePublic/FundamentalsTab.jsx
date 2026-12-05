import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useSection } from './useSection'
import { cleanScientificCopy, loadFundamentals } from './data'
import { MultiSeriesLineChart } from './SciCharts'
import { pct } from './rules'
import { Chip, Details, Section, Stats, TabIntro } from './parts'

const fmtB = (x) => (typeof x === 'number' && Number.isFinite(x) ? `$${(x / 1e9).toFixed(2)}B` : '—')
const fmtM = (x) => (typeof x === 'number' && Number.isFinite(x) ? `${(x * 100).toFixed(1)}%` : '—')

/**
 * Corporate Fundamentals Explorer (Req #7):
 * Full multi-quarter SEC EDGAR XBRL statement history indexed strictly by SEC `filed` date,
 * revenue/margin charts, and pre-holdout post-filing event studies.
 */
export default function FundamentalsTab() {
  const [ticker, setTicker] = useState('AAPL')
  const listRes = useSection(() => loadFundamentals(), [])
  const detailRes = useSection(() => loadFundamentals(ticker), [ticker])

  const allCompanies = listRes.data?.companies ?? []
  const tickers = allCompanies.length ? allCompanies.map((c) => c.ticker) : ['AAPL', 'MSFT', 'NVDA', 'AMZN', 'GOOGL', 'META']
  const detail = detailRes.data
  const company = detail?.companies?.[0] ?? null
  const history = company?.history ?? []
  const latestQ = company?.latest_quarterly ?? company?.latest_filing ?? {}
  const studies = detail?.empirical_studies ?? listRes.data?.empirical_studies ?? []
  const sum = detail?.summary ?? listRes.data?.summary ?? {}

  const quarterlyHist = history.filter((h) => h.period_type === 'quarterly')
  const chartRows = (quarterlyHist.length >= 2 ? quarterlyHist : history).slice(-10)
  const filedLabels = chartRows.map((h) => h.filed)

  return (
    <div data-testid="alpha-engine-fundamentals">
      <TabIntro
        question="How do SEC EDGAR filings relate to post-filing stock behavior?"
        value={`${sum.companies_covered ?? tickers.length} companies`}
        answer={`${sum.total_filings_stored ?? '232'} discrete 10-Q and 10-K filings indexed strictly by SEC filing date to prevent look-ahead bias.`}
      >
        <span>Point-in-time key: <code>{detail?.governance?.point_in_time_key ?? 'sec_filed_date'}</code></span>
        <span>Event study lock: <code>{detail?.governance?.holdout_lock_from ?? '2026-05-28'}</code></span>
      </TabIntro>

      <Section
        id="fund-ticker-picker"
        title="Company Statement History & Provenance"
        lede="Select a company to plot chronological SEC XBRL filings ordered strictly by when figures became public."
      >
        {() => (
          <>
            <div className="aep-filter-row" role="group" aria-label="Select SEC company">
              {tickers.map((t) => (
                <button
                  key={t}
                  type="button"
                  className={`aep-filter-pill${ticker === t ? ' is-active' : ''}`}
                  onClick={() => setTicker(t)}
                >
                  {t}
                </button>
              ))}
            </div>

            {detailRes.status === 'loading' ? <div className="aep-skeleton" aria-hidden="true" /> : null}

            {company ? (
              <>
                <Stats
                  cols={4}
                  items={[
                    ['Latest Q Filed', latestQ.filed ?? '—', latestQ.period_end ? `Period ended ${latestQ.period_end}` : null],
                    ['Quarterly Revenue', fmtB(latestQ.metrics?.revenue), latestQ.derived?.revenue_yoy_pct != null ? `${pct(latestQ.derived.revenue_yoy_pct, 1)} YoY` : null],
                    ['Operating Margin', fmtM(latestQ.derived?.operating_margin), latestQ.derived?.operating_margin_yoy_bps != null ? `${latestQ.derived.operating_margin_yoy_bps > 0 ? '+' : ''}${latestQ.derived.operating_margin_yoy_bps} bps YoY` : null],
                    ['Filings Stored', String(history.length), `Form ${latestQ.form ?? '10-Q'}`],
                  ]}
                />

                {chartRows.length >= 2 ? (
                  <div className="aep-dossier-grid">
                    <div className="aep-ov-panel">
                      <h3 className="aep-h4">{ticker} Revenue ($B) by SEC Filed Date</h3>
                      <MultiSeriesLineChart
                        xLabels={filedLabels}
                        series={[
                          { name: 'Revenue ($B)', values: chartRows.map((h) => (typeof h.metrics?.revenue === 'number' ? h.metrics.revenue / 1e9 : null)) },
                        ]}
                        formatY={(v) => `$${v.toFixed(1)}B`}
                        ariaLabel={`${ticker} quarterly revenue over SEC filing dates`}
                      />
                    </div>
                    <div className="aep-ov-panel">
                      <h3 className="aep-h4">{ticker} Operating &amp; Net Margins (%)</h3>
                      <MultiSeriesLineChart
                        xLabels={filedLabels}
                        series={[
                          { name: 'Operating Margin %', values: chartRows.map((h) => (typeof h.derived?.operating_margin === 'number' ? h.derived.operating_margin * 100 : null)) },
                          { name: 'Net Margin %', values: chartRows.map((h) => (typeof h.derived?.net_margin === 'number' ? h.derived.net_margin * 100 : null)) },
                        ]}
                        formatY={(v) => `${v.toFixed(1)}%`}
                        ariaLabel={`${ticker} operating and net margins over SEC filing dates`}
                      />
                    </div>
                  </div>
                ) : null}

                <div className="aep-pipe-block">
                  <h3 className="aep-h4">{ticker} Filing Provenance Ledger ({history.length} filings)</h3>
                  <div className="aep-scroll">
                    <table className="tl-table">
                      <thead>
                        <tr>
                          <th>SEC Filed</th>
                          <th>Period End</th>
                          <th>Form</th>
                          <th className="r">Revenue</th>
                          <th className="r">Rev YoY</th>
                          <th className="r">Operating Margin</th>
                          <th className="r">Net Margin</th>
                          <th className="r">Diluted EPS</th>
                        </tr>
                      </thead>
                      <tbody>
                        {[...history].reverse().map((h) => (
                          <tr key={`${h.filed}-${h.period_end}-${h.form}`}>
                            <td className="tl-num"><strong>{h.filed}</strong></td>
                            <td className="tl-num">{h.period_end}</td>
                            <td><code>{h.form}</code></td>
                            <td className="r tl-num">{fmtB(h.metrics?.revenue)}</td>
                            <td className="r tl-num">{h.derived?.revenue_yoy_pct != null ? pct(h.derived.revenue_yoy_pct, 1) : '—'}</td>
                            <td className="r tl-num">{fmtM(h.derived?.operating_margin)}</td>
                            <td className="r tl-num">{fmtM(h.derived?.net_margin)}</td>
                            <td className="r tl-num">{h.metrics?.eps_diluted != null ? `$${Number(h.metrics.eps_diluted).toFixed(2)}` : '—'}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              </>
            ) : null}
          </>
        )}
      </Section>

      <Section
        id="fund-studies"
        title="Pre-Holdout Post-Filing Event Studies"
        lede="Empirical tests linking SEC revenue growth and margin expansion to subsequent 5-day and 21-day price behavior."
      >
        {() => (
          studies.length ? (
            <div className="aep-ov-grid">
              {studies.map((st) => (
                <article key={st.id} className="aep-ov-card">
                  <header className="aep-ov-card__head">
                    <Chip tone={st.verdict === 'supported' ? 'pos' : 'muted'}>{st.verdict === 'supported' ? 'Supported' : 'No edge'}</Chip>
                    <code>{st.id}</code>
                  </header>
                  <h3 className="aep-ov-card__title">{cleanScientificCopy(st.hypothesis)}</h3>
                  <dl className="aep-ov-metrics">
                    <div><dt>Diff</dt><dd className="tl-num">{st.diff != null ? st.diff.toFixed(4) : '—'}</dd></div>
                    <div><dt>t-stat</dt><dd className="tl-num">{st.t_stat != null ? st.t_stat.toFixed(2) : '—'}</dd></div>
                    <div><dt>Samples</dt><dd className="tl-num">{(st.n_high ?? 0) + (st.n_low ?? 0)}</dd></div>
                  </dl>
                  <footer className="aep-ov-card__foot">
                    <span>p = {st.p_value != null ? st.p_value.toFixed(4) : '—'}</span>
                    <Link to={`/alpha-engine/records/${encodeURIComponent(`fundamental_study:${st.id}`)}`}>Open dossier →</Link>
                  </footer>
                </article>
              ))}
            </div>
          ) : <p className="tl-muted">No post-filing event studies loaded.</p>
        )}
      </Section>

      <Details>
        <p className="tl-small tl-muted">Source: {detail?.source ?? 'SEC EDGAR XBRL companyfacts'}</p>
      </Details>
    </div>
  )
}

import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { SectionHead, tidyNumbers } from '../../ui/research/kit'
import { useSection } from './useSection'
import { useWidth } from './TrackRecordCharts'
import { cleanScientificCopy, loadIndustries, loadStocks } from './data'

const SECTOR_METRICS = [
  { id: 'operating_margin', label: 'Operating margin', fmt: (v) => `${(v * 100).toFixed(1)}%` },
  { id: 'revenue_yoy_pct', label: 'Revenue growth', fmt: (v) => `${v >= 0 ? '+' : ''}${(v * 100).toFixed(1)}%` },
  { id: 'debt_to_equity', label: 'Debt to equity', fmt: (v) => `${v.toFixed(2)}x` },
]

function SectorComparisonChart({ sectors, metricKey }) {
  const [box, W] = useWidth(640)
  const meta = SECTOR_METRICS.find((m) => m.id === metricKey) ?? SECTOR_METRICS[0]

  const rows = useMemo(() => {
    return (sectors || [])
      .map((s) => {
        const b = s.benchmarks?.[metricKey]
        return b && typeof b.median === 'number' ? { sector: s.sector, count: s.company_count, ...b } : null
      })
      .filter(Boolean)
      .sort((a, b) => b.median - a.median)
  }, [sectors, metricKey])

  if (!rows.length) return null

  const minVal = Math.min(0, ...rows.map((r) => r.p25 ?? r.median))
  const maxVal = Math.max(1e-6, ...rows.map((r) => r.p75 ?? r.median)) * 1.1
  const span = Math.max(1e-6, maxVal - minVal)
  const L = W < 480 ? 132 : 172
  const R = 64
  const rowH = 34
  const T = 16
  const H = T + rows.length * rowH + 12
  const plotW = Math.max(90, W - L - R)
  const x = (v) => L + ((v - minVal) / span) * plotW

  const leader = rows[0]

  return (
    <div>
      <p className="rk-prose">
        <strong>{leader.sector}</strong> leads on median {meta.label.toLowerCase()} at{' '}
        <span className="rk-num">{meta.fmt(leader.median)}</span> across {leader.count} tracked peers.
      </p>
      <figure className="aep-chart">
        <div className="aep-chart__plot" ref={box}>
          <svg
            viewBox={`0 0 ${W} ${H}`}
            width={W}
            height={H}
            role="img"
            aria-label={`Sector comparison for ${meta.label} across ${rows.length} sectors`}
          >
            {minVal < 0 ? <line x1={x(0)} x2={x(0)} y1={T} y2={H - 12} className="aep-grid" /> : null}
            {rows.map((r, i) => {
              const yMid = T + i * rowH + 14
              const xLo = x(r.p25 ?? r.median)
              const xHi = x(r.p75 ?? r.median)
              const xMed = x(r.median)
              return (
                <g key={r.sector}>
                  <text x={L - 10} y={yMid + 4} className="aep-axis" textAnchor="end">
                    {r.sector}
                  </text>
                  <line x1={xLo} x2={xHi} y1={yMid} y2={yMid} className="aep-sector-iqr" />
                  <circle cx={xMed} cy={yMid} r={5} className="aep-dot" />
                  <text x={Math.max(xHi, xMed) + 8} y={yMid + 4} className="aep-axis rk-num">
                    {meta.fmt(r.median)}
                  </text>
                </g>
              )
            })}
          </svg>
        </div>
        <p className="rk-meta">Dot shows sector median; horizontal bar marks the middle half (25th to 75th percentile).</p>
      </figure>
    </div>
  )
}

/**
 * Companies & Industry Comparisons Explorer (/alpha-engine/fundamentals) — Boldly Simple, Mobile First.
 * Shows one comparative sector benchmark chart and a searchable directory linking to full Stock Dossiers.
 */
export default function FundamentalsTab() {
  const [query, setQuery] = useState('')
  const [sectorFilter, setSectorFilter] = useState('all')
  const [metricKey, setMetricKey] = useState('operating_margin')

  const indRes = useSection(() => loadIndustries(), [])
  const stocksRes = useSection(() => loadStocks(), [])

  const sectors = indRes.data?.sectors ?? []
  const crossStudies = indRes.data?.cross_sector_studies ?? []
  const rawStocks = stocksRes.data?.stocks?.length
    ? stocksRes.data.stocks
    : (indRes.data?.companies ?? []).map((c) => ({
        ticker: c.ticker,
        name: c.name,
        sector: c.sector,
        industry: c.industry,
        latest_filed: c.latest_filed,
        revenue_yoy_pct: c.metrics?.revenue_yoy_pct ?? null,
        operating_margin: c.metrics?.operating_margin ?? null,
        debt_to_equity: c.metrics?.debt_to_equity ?? null,
        has_live_range: false,
      }))

  const filteredStocks = useMemo(() => {
    const q = query.trim().toLowerCase()
    return rawStocks.filter((s) => {
      if (sectorFilter !== 'all' && s.sector !== sectorFilter) return false
      if (!q) return true
      return (
        String(s.ticker || '').toLowerCase().includes(q)
        || String(s.name || '').toLowerCase().includes(q)
        || String(s.sector || '').toLowerCase().includes(q)
        || String(s.industry || '').toLowerCase().includes(q)
      )
    })
  }, [rawStocks, query, sectorFilter])

  const loading = indRes.status === 'loading' && stocksRes.status === 'loading'
  if (loading) return <div className="aep-skeleton" aria-hidden="true" />
  if (indRes.status !== 'ready' && stocksRes.status !== 'ready') {
    return (
      <section className="aep-ed-empty" id="companies-unavailable">
        <h2 className="rk-display-m">Company research unavailable</h2>
        <p className="rk-prose">No figures are shown when the research server cannot be reached.</p>
      </section>
    )
  }

  return (
    <div className="aep-ed" data-testid="alpha-engine-fundamentals">
      <header className="aep-ed-lead">
        <p className="rk-kicker">Companies &amp; Sectors</p>
        <h2 className="rk-display-l">
          {rawStocks.length} companies benchmarked across {sectors.length || 11} sectors.
        </h2>
        <p className="rk-dek">
          Every quarterly SEC report is indexed strictly by public filing date so comparisons never use future figures.
        </p>
      </header>

      {sectors.length ? (
        <section className="aep-ed-section" aria-labelledby="companies-sectors-head">
          <SectionHead id="companies-sectors-head" title="How sectors compare" />
          <div className="aep-ed-switch" role="tablist" aria-label="Sector benchmark metric">
            {SECTOR_METRICS.map((m) => (
              <button
                key={m.id}
                type="button"
                role="tab"
                aria-selected={metricKey === m.id}
                className={`aep-ed-switch__btn${metricKey === m.id ? ' is-active' : ''}`}
                onClick={() => setMetricKey(m.id)}
              >
                {m.label}
              </button>
            ))}
          </div>
          <SectorComparisonChart sectors={sectors} metricKey={metricKey} />
          {crossStudies.length ? (
            <details className="aep-ed-details">
              <summary>Cross-sector statistical tests &amp; filing rules</summary>
              <ul className="aep-ed-bullets">
                {crossStudies.map((cs) => (
                  <li key={cs.id} className="rk-meta">
                    {cleanScientificCopy(cs.hypothesis)} — H = {cs.h_statistic ?? '—'} (n = {cs.observations ?? '—'})
                  </li>
                ))}
              </ul>
            </details>
          ) : null}
        </section>
      ) : null}

      <section className="aep-ed-section" aria-labelledby="companies-dir-head">
        <SectionHead id="companies-dir-head" title="Tracked companies" />
        <div className="aep-ed-controls">
          <input
            type="search"
            aria-label="Search companies"
            className="aep-ed-search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search ticker or company name (e.g. AAPL, Microsoft)..."
          />
          {sectors.length ? (
            <select
              aria-label="Filter by sector"
              className="aep-ed-select"
              value={sectorFilter}
              onChange={(e) => setSectorFilter(e.target.value)}
            >
              <option value="all">All sectors ({rawStocks.length})</option>
              {sectors.map((s) => (
                <option key={s.sector} value={s.sector}>{s.sector} ({s.company_count})</option>
              ))}
            </select>
          ) : null}
        </div>

        {!filteredStocks.length ? (
          <p className="rk-prose">No tracked companies match that filter.</p>
        ) : (
          <ul className="aep-ed-list">
            {filteredStocks.map((c) => {
              const bits = []
              if (typeof c.revenue_yoy_pct === 'number') bits.push(`Revenue ${c.revenue_yoy_pct >= 0 ? '+' : ''}${(c.revenue_yoy_pct * 100).toFixed(1)}% YoY`)
              if (typeof c.operating_margin === 'number') bits.push(`Operating margin ${(c.operating_margin * 100).toFixed(1)}%`)
              if (typeof c.debt_to_equity === 'number') bits.push(`Debt/equity ${c.debt_to_equity.toFixed(2)}x`)
              return (
                <li key={c.ticker} className="aep-ed-row">
                  <div className="aep-ed-row__main">
                    {c.sector ? (
                      <p className="aep-ed-row__meta">
                        {c.sector}{c.industry ? ` · ${c.industry}` : ''}
                      </p>
                    ) : null}
                    <h3 className="aep-ed-row__title">
                      <Link to={`/alpha-engine/stocks/${encodeURIComponent(c.ticker)}`}>
                        {c.name && c.name !== c.ticker ? `${c.name} (${c.ticker})` : c.ticker}
                      </Link>
                    </h3>
                    {bits.length ? <p className="aep-ed-row__body rk-num">{tidyNumbers(bits.join(' · '))}</p> : null}
                  </div>
                  <span className="aep-ed-status">
                    {c.latest_filed ? `Filed ${c.latest_filed}` : 'Dossier →'}
                  </span>
                </li>
              )
            })}
          </ul>
        )}
      </section>
    </div>
  )
}

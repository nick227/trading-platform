import { Link } from 'react-router-dom'
import { EvidenceChart } from '../../ui/research/charts'
import { ratioPct } from '../../ui/format'

// null drops a row the company file has no figure for.
const pct = (v, d = 1) => (typeof v === 'number' && Number.isFinite(v) ? ratioPct(v, d) : null)
const signed = v => (typeof v === 'number' && Number.isFinite(v) ? `${v >= 0 ? '+' : ''}${(v * 100).toFixed(1)}%` : null)

/** The fundamentals chart series from the dossier's own quarterly history. */
function marginChart(symbol, f, benchmarks) {
  const quarters = [...(f?.history ?? [])].filter(h => h.period_type === 'quarterly' || h.form === '10-Q')
    .sort((a, b) => String(a.period_end).localeCompare(String(b.period_end))).slice(-8)
    .map(h => ({ period: h.period_end, filed: h.filed, revenue: h.metrics?.revenue ?? null, operatingMargin: h.derived?.operating_margin ?? null,
      netMargin: h.derived?.net_margin ?? null, revenueYoy: h.derived?.revenue_yoy_pct ?? null }))
  return { type: 'fundamentals', symbol, sector: f?.sector ?? null, quarters, peers: [],
    sectorMedian: benchmarks?.operating_margin?.median != null ? { operatingMargin: benchmarks.operating_margin.median } : null }
}

const evidenceHref = symbol => `/alpha-engine/stocks/${encodeURIComponent(symbol)}`

/**
 * The company overview on the stock page: what the latest SEC filing shows, where the company stands
 * among its sector peers, and its margins over recent quarters. Alpha Engine holds the deeper
 * evidence (the full research file), linked here rather than repeated.
 */
export default function StockCompanyFile({ symbol, dossier }) {
  const f = dossier?.fundamentals
  const q = f?.latest_quarterly
  if (!dossier) return null
  const head = (
    <div className="tl-stock-file__head">
      <h2 id="stock-file-title" className="tl-section-title">Company overview</h2>
      <Link className="tl-link" to={evidenceHref(symbol)}>Full research file →</Link>
    </div>
  )
  if (!q) return <section className="tl-stock-file" aria-labelledby="stock-file-title">{head}<p className="tl-meta">No recent filing figures yet.</p></section>
  const d = q.derived ?? {}
  // The sector comparison is the one sentence the figures below don't already say.
  const lede = (dossier.plain_summary ?? []).find(s => /sector/i.test(s) && !/uncertainty/i.test(s)) ?? null
  const figures = [
    ['Revenue, year on year', signed(d.revenue_yoy_pct)],
    ['Operating margin', pct(d.operating_margin)],
    ['Net margin', pct(d.net_margin)]
  ].filter(([, v]) => v)
  return (
    <section className="tl-stock-file" aria-labelledby="stock-file-title">
      {head}
      {lede ? <p className="tl-stock-file__lede">{lede}</p> : null}
      {figures.length ? (
        <dl className="tl-stock-file__figures">
          {figures.map(([label, value]) => <div key={label}><dt>{label}</dt><dd className="tl-num">{value}</dd></div>)}
        </dl>
      ) : null}
      <p className="tl-meta">From the {q.form} for the quarter ended {q.period_end}, filed {q.filed}. Reported figures, not a forecast. Alpha Engine’s full research file holds the sources, peer comparison and statistical evidence.</p>
      <div className="tl-stock-file__chart"><EvidenceChart chart={marginChart(symbol, f, dossier.industry_comparison?.sector_benchmark?.benchmarks)} /></div>
    </section>
  )
}

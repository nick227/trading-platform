import { Link } from 'react-router-dom'
import { EvidenceChart } from '../../ui/research/charts'

const pct = (v, d = 1) => (typeof v === 'number' && Number.isFinite(v) ? `${(v * 100).toFixed(d)}%` : null)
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

/**
 * Alpha Engine's company file, in brief: what the latest SEC filing shows, where the company stands
 * among its sector peers, and its margins over recent quarters. The full file lives on Alpha Engine.
 */
export default function StockCompanyFile({ symbol, dossier }) {
  const f = dossier?.fundamentals
  const q = f?.latest_quarterly
  if (!q) return null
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
      <div className="tl-stock-file__head">
        <h2 id="stock-file-title" className="tl-section-title">The company file</h2>
        <Link className="tl-link" to={`/alpha-engine/stocks/${encodeURIComponent(symbol)}`}>Full file on Alpha Engine</Link>
      </div>
      {lede ? <p className="tl-stock-file__lede">{lede}</p> : null}
      {figures.length ? (
        <dl className="tl-stock-file__figures">
          {figures.map(([label, value]) => <div key={label}><dt>{label}</dt><dd className="tl-num">{value}</dd></div>)}
        </dl>
      ) : null}
      <p className="tl-meta">From the {q.form} for the quarter ended {q.period_end}, filed {q.filed}. Reported figures, not a forecast.</p>
      <div className="tl-stock-file__chart"><EvidenceChart chart={marginChart(symbol, f, dossier.industry_comparison?.sector_benchmark?.benchmarks)} /></div>
    </section>
  )
}

import { compactMoney } from './stockDetailModel'

// Counts read at a glance: 296,129,930 → 296.1M.
const count = value => {
  const num = Number(value)
  if (!Number.isFinite(num)) return null
  if (num >= 1e9) return `${(num / 1e9).toFixed(1)}B`
  if (num >= 1e6) return `${(num / 1e6).toFixed(1)}M`
  if (num >= 1e4) return `${Math.round(num / 1e3)}K`
  return Math.round(num).toLocaleString()
}

/**
 * Market size and trading volume, in one line, when known. (The year's high and low are on the chart;
 * the older dashboard figures for them can disagree with it, so they are not repeated here.)
 */
export default function StockStats({ stats, company, pending }) {
  if (pending) return null
  const cap = stats?.marketCap ?? company?.marketCap
  const parts = [
    cap != null ? `Market value ${compactMoney(cap)}` : null,
    stats?.avgVolume != null ? `about ${count(stats.avgVolume)} shares traded a day` : null
  ].filter(Boolean)
  if (!parts.length) return null
  const text = parts.join('; ')
  return <p className="tl-meta tl-stock-market">{text[0].toUpperCase() + text.slice(1)}.</p>
}

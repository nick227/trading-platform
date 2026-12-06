import { compactMoney } from './stockDetailModel'

const whole = value => { const num = Number(value); return Number.isFinite(num) ? Math.round(num).toLocaleString() : null }

/**
 * Market size and trading volume, in one line, when known. (The year's high and low are on the chart;
 * the older dashboard figures for them can disagree with it, so they are not repeated here.)
 */
export default function StockStats({ stats, company, pending }) {
  if (pending) return null
  const cap = stats?.marketCap ?? company?.marketCap
  const parts = [
    cap != null ? `Market value ${compactMoney(cap)}` : null,
    stats?.avgVolume != null ? `about ${whole(stats.avgVolume)} shares traded a day` : null
  ].filter(Boolean)
  if (!parts.length) return null
  const text = parts.join('; ')
  return <p className="tl-meta tl-stock-market">{text[0].toUpperCase() + text.slice(1)}.</p>
}

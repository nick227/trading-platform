import { money, sessionDate } from '../../ui/format'

const WIDTH = 720
const HEIGHT = 280
const PAD = { l: 78, r: 108, t: 16, b: 32 }

function finite(value) {
  return Number.isFinite(Number(value))
}

function pointsOf(bars, forecast) {
  const fromBars = [...(bars ?? [])]
    .filter((row) => finite(row.close) && row.timestamp)
    .map((row) => ({ date: String(row.timestamp).slice(0, 10), close: Number(row.close) }))
    .sort((left, right) => left.date.localeCompare(right.date))
    .slice(-60)
  if (fromBars.length) return fromBars
  if (finite(forecast?.close) && forecast.feature_session) return [{ date: forecast.feature_session, close: Number(forecast.close) }]
  return []
}

export default function RangeChart({ ticker, bars, forecast, horizon }) {
  const series = pointsOf(bars, forecast)
  if (!forecast || !finite(forecast.lower80) || !finite(forecast.upper80) || !series.length) {
    return <p className="ae-read">No price range is stored for this stock.</p>
  }
  const values = [...series.map((row) => row.close), forecast.lower80, forecast.upper80]
  const lo = Math.min(...values)
  const hi = Math.max(...values)
  const span = hi - lo || 1
  const innerW = WIDTH - PAD.l - PAD.r
  const innerH = HEIGHT - PAD.t - PAD.b
  const y = (value) => PAD.t + (1 - (Number(value) - lo) / span) * innerH
  const x = (index) => PAD.l + (series.length === 1 ? innerW * 0.62 : (index / (series.length - 1)) * innerW)
  const lastX = x(series.length - 1)
  const bandX = WIDTH - PAD.r + 36
  const line = series.map((row, index) => `${index ? 'L' : 'M'}${x(index).toFixed(1)},${y(row.close).toFixed(1)}`).join(' ')
  const band = (low, high) => ({ y: y(high), height: Math.max(2, y(low) - y(high)) })
  const outer = band(forecast.lower80, forecast.upper80)
  const inner = finite(forecast.lower50) && finite(forecast.upper50) ? band(forecast.lower50, forecast.upper50) : null
  return (
    <figure className="ae-range">
      <figcaption>
        {ticker} · {horizon} sessions · reference {money(forecast.close)} · 80% range {money(forecast.lower80)} to {money(forecast.upper80)} · median {money(forecast.median)}
      </figcaption>
      <svg viewBox={`0 0 ${WIDTH} ${HEIGHT}`} role="img" aria-label={`${ticker} price and ${horizon}-session range`}>
        {[lo, (lo + hi) / 2, hi].map((value) => (
          <g key={value}>
            <line x1={PAD.l} x2={WIDTH - PAD.r} y1={y(value)} y2={y(value)} stroke="var(--tl-line)" />
            <text x={PAD.l - 8} y={y(value) + 4} textAnchor="end" fill="var(--tl-muted)" fontSize="12">{money(value)}</text>
          </g>
        ))}
        <path d={line} fill="none" stroke="var(--tl-ink)" strokeWidth="2" />
        <line x1={lastX} x2={bandX} y1={y(forecast.close)} y2={y(forecast.close)} stroke="var(--tl-line-strong)" strokeDasharray="3 3" />
        <circle cx={lastX} cy={y(series[series.length - 1].close)} r="3.5" fill="var(--tl-ink)" />
        <rect x={bandX - 8} y={outer.y} width="16" height={outer.height} rx="4" fill="var(--tl-surface-3)" stroke="var(--tl-ink-2)" />
        {inner ? <rect x={bandX - 4} y={inner.y} width="8" height={inner.height} rx="3" fill="var(--tl-ink-2)" /> : null}
        {finite(forecast.median) ? <line x1={bandX - 14} x2={bandX + 14} y1={y(forecast.median)} y2={y(forecast.median)} stroke="var(--tl-ink)" strokeWidth="2" /> : null}
        {series.length > 1 ? <text x={PAD.l} y={HEIGHT - 8} fill="var(--tl-muted)" fontSize="12">{sessionDate(series[0].date, { year: true })}</text> : null}
        <text x={lastX} y={HEIGHT - 8} textAnchor="middle" fill="var(--tl-muted)" fontSize="12">{sessionDate(series[series.length - 1].date, { year: true })}</text>
        <text x={bandX} y={HEIGHT - 8} textAnchor="middle" fill="var(--tl-muted)" fontSize="12">{horizon} sessions</text>
      </svg>
      <p className="ae-range-key"><span>Price</span><span>80% range</span><span>50% range</span><span>Median</span></p>
    </figure>
  )
}

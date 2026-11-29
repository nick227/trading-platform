import { money, sessionDate } from '../../ui/format'

const WIDTH = 720
const HEIGHT = 280
const PAD = { l: 78, r: 108, t: 16, b: 32 }

function finite(value) {
  return Number.isFinite(Number(value))
}

export function chartSeries(history, horizon) {
  return [...(history ?? [])]
    .filter((row) => finite(row.close) && row.feature_session)
    .filter((row) => row.horizon_sessions == null || Number(row.horizon_sessions) === Number(horizon))
    .sort((left, right) => String(left.feature_session).localeCompare(String(right.feature_session)))
}

export default function RangeChart({ ticker, history, horizon }) {
  const series = chartSeries(history, horizon)
  const latest = series[series.length - 1]
  if (!latest || !finite(latest.lower80) || !finite(latest.upper80)) {
    return <p className="ae-read">No price range is stored for this stock.</p>
  }
  const values = [...series.map((row) => row.close), latest.lower80, latest.upper80]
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
  const outer = band(latest.lower80, latest.upper80)
  const inner = finite(latest.lower50) && finite(latest.upper50) ? band(latest.lower50, latest.upper50) : null
  return (
    <figure className="ae-range">
      <figcaption>
        {ticker} · {horizon} sessions · reference {money(latest.close)} · 80% range {money(latest.lower80)} to {money(latest.upper80)} · median {money(latest.median)}
      </figcaption>
      <svg viewBox={`0 0 ${WIDTH} ${HEIGHT}`} role="img" aria-label={`${ticker} price and ${horizon}-session range`}>
        {[lo, (lo + hi) / 2, hi].map((value) => (
          <g key={value}>
            <line x1={PAD.l} x2={WIDTH - PAD.r} y1={y(value)} y2={y(value)} stroke="var(--tl-line)" />
            <text x={PAD.l - 8} y={y(value) + 4} textAnchor="end" fill="var(--tl-muted)" fontSize="12">{money(value)}</text>
          </g>
        ))}
        <path d={line} fill="none" stroke="var(--tl-ink)" strokeWidth="2" />
        <line x1={lastX} x2={bandX} y1={y(latest.close)} y2={y(latest.close)} stroke="var(--tl-line-strong)" strokeDasharray="3 3" />
        <circle cx={lastX} cy={y(latest.close)} r="3.5" fill="var(--tl-ink)" />
        <rect x={bandX - 8} y={outer.y} width="16" height={outer.height} rx="4" fill="var(--tl-surface-3)" stroke="var(--tl-ink-2)" />
        {inner ? <rect x={bandX - 4} y={inner.y} width="8" height={inner.height} rx="3" fill="var(--tl-ink-2)" /> : null}
        {finite(latest.median) ? <line x1={bandX - 14} x2={bandX + 14} y1={y(latest.median)} y2={y(latest.median)} stroke="var(--tl-ink)" strokeWidth="2" /> : null}
        {series.length > 1 ? <text x={PAD.l} y={HEIGHT - 8} fill="var(--tl-muted)" fontSize="12">{sessionDate(series[0].feature_session, { year: true })}</text> : null}
        <text x={lastX} y={HEIGHT - 8} textAnchor="middle" fill="var(--tl-muted)" fontSize="12">{sessionDate(latest.feature_session, { year: true })}</text>
        <text x={bandX} y={HEIGHT - 8} textAnchor="middle" fill="var(--tl-muted)" fontSize="12">{horizon} sessions</text>
      </svg>
      <p className="ae-range-key"><span>Price</span><span>80% range</span><span>50% range</span><span>Median</span></p>
    </figure>
  )
}

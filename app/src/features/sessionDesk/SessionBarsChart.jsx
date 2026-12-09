import { price } from './copy.js'
import { formatLocalTime } from './marketDay.js'

const W = 680
const H = 260
const PAD = { top: 18, right: 64, bottom: 26, left: 16 }

/**
 * Renders stored intraday bars and actual recorded price levels for a historical or simulated session.
 */
export default function SessionBarsChart({
  symbol,
  chart
}) {
  const bars = chart?.bars ?? []
  if (!bars.length) {
    return (
      <div className="desk-bars-empty" role="status">
        <p>No intraday bars recorded for {symbol} on this session.</p>
      </div>
    )
  }

  const prices = []
  for (const b of bars) {
    prices.push(Number(b.high), Number(b.low))
  }
  if (chart?.lockedZone) prices.push(Number(chart.lockedZone.low), Number(chart.lockedZone.high))
  if (chart?.hardInvalidation != null) prices.push(Number(chart.hardInvalidation))
  if (chart?.valueArea?.poc != null) prices.push(Number(chart.valueArea.poc))

  const minP = Math.min(...prices)
  const maxP = Math.max(...prices)
  const span = Math.max(1, maxP - minP)
  const plotW = W - PAD.left - PAD.right
  const plotH = H - PAD.top - PAD.bottom
  const yOf = (val) => PAD.top + ((maxP - Number(val)) / span) * plotH
  const stepX = plotW / Math.max(1, bars.length)
  const candleW = Math.max(6, Math.min(22, stepX * 0.55))

  return (
    <div className="desk-tv" aria-label={`${symbol} recorded session bars`}>
      <div className="desk-tv-stage desk-bars-stage">
        <svg className="desk-bars-svg" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`${symbol} session price bars`}>
          {chart?.lockedZone && (
            <rect
              x={PAD.left}
              y={yOf(chart.lockedZone.high)}
              width={plotW}
              height={Math.max(2, yOf(chart.lockedZone.low) - yOf(chart.lockedZone.high))}
              className="desk-bars-zone"
            />
          )}
          {chart?.valueArea?.poc != null && (
            <g>
              <line x1={PAD.left} y1={yOf(chart.valueArea.poc)} x2={PAD.left + plotW} y2={yOf(chart.valueArea.poc)} className="desk-bars-target" />
              <text x={W - 6} y={yOf(chart.valueArea.poc) + 4} textAnchor="end" className="desk-bars-axis">{price(chart.valueArea.poc)}</text>
            </g>
          )}
          {chart?.hardInvalidation != null && (
            <g>
              <line x1={PAD.left} y1={yOf(chart.hardInvalidation)} x2={PAD.left + plotW} y2={yOf(chart.hardInvalidation)} className="desk-bars-stop" />
              <text x={W - 6} y={yOf(chart.hardInvalidation) + 4} textAnchor="end" className="desk-bars-axis">{price(chart.hardInvalidation)}</text>
            </g>
          )}
          {bars.map((bar, idx) => {
            const cx = PAD.left + stepX * idx + stepX / 2
            const openY = yOf(bar.open)
            const closeY = yOf(bar.close)
            const highY = yOf(bar.high)
            const lowY = yOf(bar.low)
            const up = Number(bar.close) >= Number(bar.open)
            const bodyY = Math.min(openY, closeY)
            const bodyH = Math.max(2, Math.abs(closeY - openY))
            return (
              <g key={bar.timestamp ?? idx} className={bar.isBarUnderReview ? 'desk-bar is-review' : 'desk-bar'}>
                <line x1={cx} y1={highY} x2={cx} y2={lowY} className={up ? 'desk-wick is-up' : 'desk-wick is-down'} />
                <rect x={cx - candleW / 2} y={bodyY} width={candleW} height={bodyH} rx="1.5" className={up ? 'desk-candle is-up' : 'desk-candle is-down'} />
                {(idx === 0 || idx === bars.length - 1 || bar.isBarUnderReview) && (
                  <text x={cx} y={H - 6} textAnchor="middle" className="desk-bars-time">
                    {formatLocalTime(bar.timestamp)}
                  </text>
                )}
              </g>
            )
          })}
        </svg>
      </div>
    </div>
  )
}

import { useState } from 'react'
import { CHART, layoutChart } from './chartGeometry.js'
import { clock, price } from './copy.js'

function sourceLabel(provenance) {
  if (provenance?.isProxy) return 'Replay · Proxy'
  return 'Replay'
}

function readout(bar) {
  if (!bar) return ''
  return `O ${price(bar.open)} · H ${price(bar.high)} · L ${price(bar.low)} · C ${price(bar.close)} · Vol ${price(bar.volume)}`
}

/** Bars on the left, price pills pinned to an 84px spine on the right. */
export default function DeskChart({ chart, provenance, strategy }) {
  const layout = layoutChart(chart)
  const review = layout.bars.find(bar => bar.isBarUnderReview) ?? layout.bars.at(-1) ?? null
  const [hover, setHover] = useState(null)
  const active = hover ?? review
  const focus = active && review && active.timestamp === review.timestamp ? '5m Bars Under Review' : clock(active?.timestamp)
  const onMove = event => {
    const rect = event.currentTarget.getBoundingClientRect()
    const x = (event.clientX - rect.left) / rect.width * CHART.plotWidth
    const index = Math.floor(x / (CHART.plotWidth / Math.max(layout.bars.length, 1)))
    setHover(layout.bars[index] ?? null)
  }
  return (
    <figure className="desk-chart">
      <header className="desk-chart-head">
        <div>
          <p className="desk-chart-title">{strategy?.name}</p>
          <p className="desk-chart-purpose">{strategy?.rule}</p>
        </div>
        <div className="desk-chart-meta">
          <span>{sourceLabel(provenance)} · {focus}</span>
          <span className="desk-readout">{readout(active)}</span>
        </div>
      </header>
      <div className="desk-figure">
        <div className="desk-plot" onMouseMove={onMove} onMouseLeave={() => setHover(null)}>
          <svg viewBox={`0 0 ${CHART.plotWidth} ${CHART.height}`} preserveAspectRatio="none" role="img" aria-label="Session bars with the target zone, value area, and invalidation">
            {layout.grid.map(y => (
              <line key={y} className="desk-grid" vectorEffect="non-scaling-stroke" x1="0" x2={CHART.plotWidth} y1={y} y2={y} />
            ))}
            <rect className="desk-zone" vectorEffect="non-scaling-stroke" x="0" y={layout.zone.y} width={CHART.plotWidth} height={layout.zone.height} />
            {review && (
              <rect className="desk-spotlight" x={review.x - review.slot / 2} y={CHART.plotTop} width={review.slot} height={CHART.plotBottom - CHART.plotTop} />
            )}
            {layout.levels.filter(level => level.tone !== 'zone').map(level => (
              <line key={level.id} className={`desk-level desk-level--${level.tone}`} vectorEffect="non-scaling-stroke" x1="0" x2={CHART.plotWidth} y1={level.lineY} y2={level.lineY} />
            ))}
            {layout.bars.map(bar => (
              <g key={bar.timestamp}>
                <line className={bar.up ? 'desk-candle--up' : 'desk-candle--down'} vectorEffect="non-scaling-stroke" x1={bar.x} x2={bar.x} y1={bar.highY} y2={bar.lowY} />
                <rect className={bar.up ? 'desk-candle--up' : 'desk-candle--down'} vectorEffect="non-scaling-stroke" x={bar.x - bar.body / 2} y={bar.bodyY} width={bar.body} height={bar.bodyH} />
              </g>
            ))}
          </svg>
          {review && <span className="desk-pointer" style={{ left: `${review.x}%`, top: review.highY - 8 }} />}
        </div>
        <div className="desk-spine">
          {layout.levels.map(level => (
            <span key={level.id}>
              {level.nudged && (
                <span className={`desk-elbow desk-elbow--${level.tone}`} style={{ top: level.lineY, height: level.labelY - level.lineY }} />
              )}
              <span className={`desk-pill desk-pill--${level.tone}`} style={{ top: level.labelY - 9 }} aria-label={`${level.name} ${level.tag}`}>{level.tag}</span>
            </span>
          ))}
        </div>
      </div>
    </figure>
  )
}

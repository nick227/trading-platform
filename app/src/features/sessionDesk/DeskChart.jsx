import { useState } from 'react'
import { CHART, layoutChart, overlayLegend } from './chartGeometry.js'
import { price } from './copy.js'

function readout(bar) {
  if (!bar) return 'Hover a candle for Open, High, Low, Close, and Volume.'
  return `Open ${price(bar.open)} · High ${price(bar.high)} · Low ${price(bar.low)} · Close ${price(bar.close)} · Volume ${price(bar.volume)}`
}

function barAt(event, bars) {
  const rect = event.currentTarget.getBoundingClientRect()
  const x = (event.clientX - rect.left) / rect.width * CHART.plotWidth
  const index = Math.floor(x / (CHART.plotWidth / Math.max(bars.length, 1)))
  return bars[index] ?? null
}

/** Session candles on the plan’s price scale, with a toggleable plan overlay. */
export default function DeskChart({ chart }) {
  const [overlayOn, setOverlayOn] = useState(true)
  const [hover, setHover] = useState(null)
  const layout = layoutChart(chart)
  const review = layout.bars.find(bar => bar.isBarUnderReview) ?? layout.bars.at(-1) ?? null
  const active = hover ?? review
  const legend = overlayLegend(chart)

  return (
    <figure className="desk-chart">
      <div className="desk-chart-toolbar">
        {overlayOn ? (
          <ul className="desk-legend" aria-label="Overlay key">
            {legend.map(item => (
              <li key={item.label} className="desk-legend-item">
                <span className={`desk-swatch desk-swatch--${item.tone}`} aria-hidden="true" />
                <span>{item.label}</span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="desk-chart-quiet">Raw session candles</p>
        )}
        <label className="desk-overlay-toggle">
          <span>Plan overlay</span>
          <input
            type="checkbox"
            checked={overlayOn}
            onChange={event => setOverlayOn(event.target.checked)}
          />
        </label>
      </div>
      <p className="desk-readout">{readout(active)}</p>
      <div className={`desk-figure${overlayOn ? ' desk-figure--overlay' : ''}`}>
        <div className="desk-plot-column">
          <div
            className="desk-plot"
            onMouseMove={event => setHover(barAt(event, layout.bars))}
            onMouseLeave={() => setHover(null)}
          >
            <svg viewBox={`0 0 ${CHART.plotWidth} ${CHART.height}`} preserveAspectRatio="none" role="img" aria-label="Session candlesticks with optional plan overlay">
              {layout.grid.map(y => (
                <line key={y} className="desk-grid" vectorEffect="non-scaling-stroke" x1="0" x2={CHART.plotWidth} y1={y} y2={y} />
              ))}
              {overlayOn && (
                <rect className="desk-zone" vectorEffect="non-scaling-stroke" x="0" y={layout.zone.y} width={CHART.plotWidth} height={layout.zone.height} />
              )}
              {review && (
                <rect className="desk-spotlight" x={review.x - review.slot / 2} y={CHART.plotTop} width={review.slot} height={CHART.plotBottom - CHART.plotTop} />
              )}
              {overlayOn && layout.levels.filter(level => level.tone !== 'zone').map(level => (
                <line key={level.id} className={`desk-level desk-level--${level.tone}`} vectorEffect="non-scaling-stroke" x1="0" x2={CHART.plotWidth} y1={level.lineY} y2={level.lineY} />
              ))}
              {layout.bars.map(bar => (
                <g key={bar.timestamp}>
                  <line className={bar.up ? 'desk-candle--up' : 'desk-candle--down'} vectorEffect="non-scaling-stroke" x1={bar.x} x2={bar.x} y1={bar.highY} y2={bar.lowY} />
                  <rect className={bar.up ? 'desk-candle--up' : 'desk-candle--down'} vectorEffect="non-scaling-stroke" x={bar.x - bar.body / 2} y={bar.bodyY} width={bar.body} height={bar.bodyH} />
                </g>
              ))}
            </svg>
            {review && (
              <>
                <span className="desk-latest" style={{ left: `${review.x}%` }}>Latest</span>
                <span className="desk-pointer" style={{ left: `${review.x}%`, top: review.highY - 8 }} />
              </>
            )}
          </div>
          <div className="desk-xaxis" aria-label="Bar index">
            {layout.bars.map(bar => (
              <span key={bar.timestamp} className="desk-xaxis-tick" style={{ left: `${bar.x}%` }}>
                {bar.axisLabel}
              </span>
            ))}
          </div>
        </div>
        {overlayOn && (
          <div className="desk-spine">
            {layout.levels.map(level => (
              <span key={level.id}>
                {level.nudged && (
                  <span className={`desk-elbow desk-elbow--${level.tone}`} style={{ top: level.lineY, height: level.labelY - level.lineY }} />
                )}
                <span className={`desk-pill desk-pill--${level.tone}`} style={{ top: level.labelY - 9 }} aria-label={`${level.name} ${level.tag}`}>
                  <span className="desk-pill-role">{level.role}</span>
                  <span className="desk-pill-price">{level.tag}</span>
                </span>
              </span>
            ))}
          </div>
        )}
      </div>
    </figure>
  )
}

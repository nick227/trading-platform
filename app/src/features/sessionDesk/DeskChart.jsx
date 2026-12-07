import { useState } from 'react'
import { CHART, layoutChart } from './chartGeometry.js'
import { price } from './copy.js'

function readout(bar) {
  if (!bar) return 'Hover or click a candle to read Open, High, Low, Close, and Volume.'
  return `Open ${price(bar.open)} · High ${price(bar.high)} · Low ${price(bar.low)} · Close ${price(bar.close)} · Volume ${price(bar.volume)}`
}

function axisLabel(bar, index, total) {
  if (bar.isBarUnderReview || index === total - 1) return 'Latest'
  return `Bar ${index + 1}`
}

function legendItems(chart) {
  const zone = `${price(chart.lockedZone.low)}–${price(chart.lockedZone.high)}`
  const range = `${price(chart.valueArea.val)}–${price(chart.valueArea.vah)}`
  return [
    { tone: 'zone', label: `Entry zone (${zone})` },
    { tone: 'invalid', label: `Stop if wrong (${price(chart.hardInvalidation)})` },
    { tone: 'poc', label: `Yesterday’s middle (${price(chart.valueArea.poc)})` },
    { tone: 'value', label: `Yesterday’s range (${range})` }
  ]
}

function barAt(event, bars) {
  const rect = event.currentTarget.getBoundingClientRect()
  const x = (event.clientX - rect.left) / rect.width * CHART.plotWidth
  const index = Math.floor(x / (CHART.plotWidth / Math.max(bars.length, 1)))
  return bars[index] ?? null
}

/** Bars on the left, tagged price pills on a 104px spine. */
export default function DeskChart({ chart }) {
  const layout = layoutChart(chart)
  const review = layout.bars.find(bar => bar.isBarUnderReview) ?? layout.bars.at(-1) ?? null
  const [hover, setHover] = useState(null)
  const [pinned, setPinned] = useState(null)
  const active = hover ?? pinned ?? review
  return (
    <figure className="desk-chart">
      <ul className="desk-legend" aria-label="Chart key">
        {legendItems(chart).map(item => (
          <li key={item.label} className="desk-legend-item">
            <span className={`desk-swatch desk-swatch--${item.tone}`} aria-hidden="true" />
            <span>{item.label}</span>
          </li>
        ))}
      </ul>
      <p className="desk-readout">{readout(active)}</p>
      <div className="desk-figure">
        <div className="desk-plot-column">
          <div
            className="desk-plot"
            onMouseMove={event => setHover(barAt(event, layout.bars))}
            onMouseLeave={() => setHover(null)}
            onClick={event => setPinned(barAt(event, layout.bars))}
          >
            <svg viewBox={`0 0 ${CHART.plotWidth} ${CHART.height}`} preserveAspectRatio="none" role="img" aria-label="Session bars with the entry zone, yesterday’s range, and stop">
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
            {review && (
              <>
                <span className="desk-latest" style={{ left: `${review.x}%` }}>Latest Bar</span>
                <span className="desk-pointer" style={{ left: `${review.x}%`, top: review.highY - 8 }} />
              </>
            )}
          </div>
          <div className="desk-xaxis" aria-label="Bar index">
            {layout.bars.map((bar, index) => (
              <button
                key={bar.timestamp}
                type="button"
                className={`desk-xaxis-tick${active?.timestamp === bar.timestamp ? ' is-active' : ''}`}
                style={{ left: `${bar.x}%` }}
                onClick={() => setPinned(bar)}
              >
                {axisLabel(bar, index, layout.bars.length)}
              </button>
            ))}
          </div>
        </div>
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
      </div>
    </figure>
  )
}

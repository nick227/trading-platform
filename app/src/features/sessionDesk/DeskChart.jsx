import { useState } from 'react'
import { CHART, layoutChart } from './chartGeometry.js'
import { clock, GATE_COPY, price } from './copy.js'

function readout(bar, gate) {
  if (!bar) return 'Hover a bar to read its prices.'
  const ohlc = `${clock(bar.timestamp)}  ·  Open ${price(bar.open)}  ·  High ${price(bar.high)}  ·  Low ${price(bar.low)}  ·  Close ${price(bar.close)}  ·  Volume ${price(bar.volume)}`
  const focus = bar.isBarUnderReview ? '  ·  Bar under review' : ''
  if (!gate?.barTimestamp || gate.barTimestamp !== bar.timestamp) return ohlc + focus
  const checks = GATE_COPY.map(([key, label]) => `${label} ${gate[key] ? 'passed' : 'blocked'}`).join(', ')
  return `${ohlc}${focus}  ·  ${checks}`
}

/** Desk figure. Every line is named. The stored checks stay the decision. */
export default function DeskChart({ chart, gate }) {
  const layout = layoutChart(chart)
  const review = layout.bars.find(bar => bar.isBarUnderReview) ?? layout.bars.at(-1) ?? null
  const [hover, setHover] = useState(null)
  const active = hover ?? review
  const onMove = event => {
    const rect = event.currentTarget.getBoundingClientRect()
    const x = (event.clientX - rect.left) / rect.width * CHART.width
    const slot = (CHART.plotRight - CHART.plotLeft) / Math.max(layout.bars.length, 1)
    const index = Math.floor((x - CHART.plotLeft) / slot)
    setHover(layout.bars[index] ?? null)
  }
  return (
    <figure className="desk-chart">
      <p className="desk-readout">{readout(active, gate)}</p>
      <svg viewBox={`0 0 ${CHART.width} ${CHART.height}`} role="img" aria-label="Session bars with the target zone, value area, and invalidation labeled" onMouseMove={onMove} onMouseLeave={() => setHover(null)}>
        <rect className="desk-zone" x={CHART.plotLeft} y={layout.zone.y} width={CHART.plotRight - CHART.plotLeft} height={layout.zone.height} />
        <text className="desk-label" fontSize="13" x={CHART.plotLeft + 8} y={layout.zone.y + Math.min(16, layout.zone.height / 2)}>{layout.zone.label}</text>
        {layout.levels.map(level => (
          <g key={level.id}>
            <line className={`desk-level desk-level--${level.tone}`} x1={CHART.plotLeft} x2={CHART.width - 230} y1={level.lineY} y2={level.lineY} />
            {Math.abs(level.labelY - level.lineY) > 2 && <line className="desk-leader" x1={CHART.width - 230} x2={CHART.width - 214} y1={level.lineY} y2={level.labelY} />}
            <text className={`desk-label desk-label--${level.tone}`} fontSize="13" x={CHART.width - 84} y={level.labelY} dominantBaseline="middle" textAnchor="end">{level.name}</text>
            <text className="desk-price" fontSize="13" x={CHART.width - 8} y={level.labelY} dominantBaseline="middle" textAnchor="end">{level.tag}</text>
          </g>
        ))}
        {layout.bars.map(bar => (
          <g key={bar.timestamp} className={bar.isBarUnderReview ? 'is-review' : undefined}>
            <line className={bar.up ? 'desk-candle--up' : 'desk-candle--down'} x1={bar.x} x2={bar.x} y1={bar.highY} y2={bar.lowY} />
            <rect className={bar.up ? 'desk-candle--up' : 'desk-candle--down'} x={bar.x - bar.body / 2} y={bar.bodyY} width={bar.body} height={bar.bodyH} />
          </g>
        ))}
        {layout.bars.map(bar => (
          <text key={`${bar.timestamp}-t`} className="desk-tick" fontSize="12" x={bar.x} y={CHART.height - 8} textAnchor="middle">{clock(bar.timestamp)}</text>
        ))}
      </svg>
    </figure>
  )
}

function scale(chart) {
  const prices = chart.bars.flatMap(bar => [bar.high, bar.low])
  prices.push(chart.valueArea.vah, chart.valueArea.poc, chart.valueArea.val, chart.lockedZone.low, chart.lockedZone.high, chart.hardInvalidation)
  const gamma = chart.gammaLevels
  if (gamma) prices.push(gamma.gammaFlip, gamma.callWall, gamma.putWall)
  const finite = prices.filter(price => Number.isFinite(price))
  const min = Math.min(...finite)
  const max = Math.max(...finite)
  const pad = (max - min) * 0.08 || 1
  return { min: min - pad, max: max + pad }
}

function yOf(price, bounds, height) {
  return 16 + (bounds.max - price) / (bounds.max - bounds.min) * (height - 32)
}

function line(price, bounds, width, height, className) {
  const y = yOf(price, bounds, height)
  return <line key={className + price} className={className} x1={48} x2={width - 8} y1={y} y2={y} />
}

/** Desk-only figure. Levels come from the snapshot. The checklist remains the decision. */
export default function DeskChart({ chart, provenance }) {
  const width = 640
  const height = 280
  const bounds = scale(chart)
  const slot = chart.bars.length ? (width - 64) / chart.bars.length : 0
  const zoneTop = yOf(chart.lockedZone.high, bounds, height)
  const zoneBottom = yOf(chart.lockedZone.low, bounds, height)
  const gamma = chart.gammaLevels
  return (
    <figure className="desk-chart">
      <svg viewBox={`0 0 ${width} ${height}`} role="img" aria-label="Replay bars with the locked zone and value area">
        <rect className="desk-chart__zone" x={48} y={zoneTop} width={width - 56} height={Math.max(1, zoneBottom - zoneTop)} />
        {line(chart.valueArea.vah, bounds, width, height, 'desk-chart__value')}
        {line(chart.valueArea.poc, bounds, width, height, 'desk-chart__value')}
        {line(chart.valueArea.val, bounds, width, height, 'desk-chart__value')}
        {line(chart.hardInvalidation, bounds, width, height, 'desk-chart__invalid')}
        {gamma?.gammaFlip != null && line(gamma.gammaFlip, bounds, width, height, 'desk-chart__gamma')}
        {gamma?.callWall != null && line(gamma.callWall, bounds, width, height, 'desk-chart__gamma')}
        {gamma?.putWall != null && line(gamma.putWall, bounds, width, height, 'desk-chart__gamma')}
        {chart.bars.map((bar, index) => {
          const x = 56 + index * slot
          const bodyTop = yOf(Math.max(bar.open, bar.close), bounds, height)
          const bodyBottom = yOf(Math.min(bar.open, bar.close), bounds, height)
          return (
            <g key={bar.timestamp} className={bar.isBarUnderReview ? 'is-review' : undefined}>
              <line x1={x} x2={x} y1={yOf(bar.high, bounds, height)} y2={yOf(bar.low, bounds, height)} />
              <rect x={x - 4} y={bodyTop} width={8} height={Math.max(1, bodyBottom - bodyTop)} />
            </g>
          )
        })}
      </svg>
      <figcaption>
        <span>Value area {chart.valueArea.vah} / {chart.valueArea.poc} / {chart.valueArea.val}</span>
        <span>Zone {chart.lockedZone.low}–{chart.lockedZone.high}</span>
        <span>Invalidation {chart.hardInvalidation}</span>
        {gamma && <span>Gamma naive {gamma.gammaFlip} / {gamma.callWall} / {gamma.putWall}</span>}
        <span className="desk-badge">{provenance.isReplay ? 'REPLAY' : 'LIVE'}</span>
        {provenance.isProxy && <span className="desk-badge">PROXY</span>}
      </figcaption>
    </figure>
  )
}

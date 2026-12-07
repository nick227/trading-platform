import { price } from './copy.js'

function labelsFrom(chart) {
  if (!chart?.lockedZone || !chart?.valueArea || chart.hardInvalidation == null) {
    return { target: 'Target', buy: 'Buy', stop: 'Stop' }
  }
  return {
    target: `Target · ${price(chart.valueArea.poc)}`,
    buy: `Buy · ${price(chart.lockedZone.low)}–${price(chart.lockedZone.high)}`,
    stop: `Stop · ${price(chart.hardInvalidation)}`
  }
}

/** Bounce schematic over live candles — soft speculative veil, three level labels. */
export default function SetupPatternOverlay({ active, chart = null }) {
  const labels = labelsFrom(chart)

  return (
    <div
      className={`desk-pattern${active ? ' is-on' : ''}`}
      aria-hidden={!active}
    >
      <svg
        className="desk-pattern__svg"
        viewBox="0 0 260 320"
        role="img"
        aria-label="Projected bounce: buy the zone, target mid, stop below"
      >
        <title>Projected bounce setup</title>
        {/* Curve stays left of the label column so text never overlaps the path. */}
        <path
          d="M20 96 C48 110, 68 138, 88 174 C100 198, 110 206, 124 184 C140 156, 156 122, 172 96"
          className="desk-pattern__path"
          fill="none"
        />
        <polygon points="172,96 160,104 166,112" className="desk-pattern__arrow" />

        <line x1="16" y1="88" x2="168" y2="88" className="desk-pattern__target" />
        <text x="248" y="92" textAnchor="end" className="desk-pattern__label desk-pattern__label--target">
          {labels.target}
        </text>

        <rect x="16" y="148" width="152" height="52" rx="3" className="desk-pattern__zone" />
        <text x="248" y="178" textAnchor="end" className="desk-pattern__label desk-pattern__label--zone">
          {labels.buy}
        </text>

        <line x1="16" y1="248" x2="168" y2="248" className="desk-pattern__stop" />
        <text x="248" y="252" textAnchor="end" className="desk-pattern__label desk-pattern__label--stop">
          {labels.stop}
        </text>
      </svg>
    </div>
  )
}

import { price } from './copy.js'

function labelsFrom(chart) {
  if (!chart?.lockedZone || !chart?.valueArea || chart.hardInvalidation == null) {
    return {
      takeProfit: 'Take profit',
      buy: 'Buy bounce',
      exit: 'Exit if broken'
    }
  }
  return {
    takeProfit: `Take profit · ${price(chart.valueArea.poc)}`,
    buy: `Buy bounce · ${price(chart.lockedZone.low)}–${price(chart.lockedZone.high)}`,
    exit: `Exit if broken · ${price(chart.hardInvalidation)}`
  }
}

/** Bounce schematic floated over the live chart — no card chrome. */
export default function SetupPatternOverlay({ active, chart = null }) {
  const labels = labelsFrom(chart)

  return (
    <div
      className={`desk-pattern${active ? ' is-on' : ''}`}
      aria-hidden={!active}
    >
      <svg
        className="desk-pattern__svg"
        viewBox="0 0 280 320"
        role="img"
        aria-label="Buy the bounce into the entry zone, take profit at mid, exit if stop breaks"
      >
        <title>Buy the bounce setup pattern</title>
        {/* Drawing stops near x=200; empty right pad clears TradingView's price spine. */}
        <text x="12" y="58" className="desk-pattern__caption">
          1. Dip into zone → 2. Close higher
        </text>

        <line x1="12" y1="88" x2="200" y2="88" className="desk-pattern__target" />
        <text x="12" y="82" className="desk-pattern__label desk-pattern__label--target">
          {labels.takeProfit}
        </text>

        <rect x="12" y="148" width="188" height="52" rx="3" className="desk-pattern__zone" />
        <text x="12" y="142" className="desk-pattern__label desk-pattern__label--zone">
          {labels.buy}
        </text>

        <line x1="12" y1="248" x2="200" y2="248" className="desk-pattern__stop" />
        <text x="12" y="242" className="desk-pattern__label desk-pattern__label--stop">
          {labels.exit}
        </text>

        <path
          d="M28 108 C58 120, 78 144, 96 176 C108 198, 118 204, 132 184 C148 160, 168 124, 192 98"
          className="desk-pattern__path"
          fill="none"
        />
        <polygon points="192,98 180,106 186,114" className="desk-pattern__arrow" />
      </svg>
    </div>
  )
}

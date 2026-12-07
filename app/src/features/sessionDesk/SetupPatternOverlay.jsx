/** Bounce / range-reversal schematic floated over the live chart. */
export default function SetupPatternOverlay({ active }) {
  return (
    <div
      className={`desk-pattern${active ? ' is-on' : ''}`}
      aria-hidden={!active}
      aria-label={active ? 'Expected setup pattern' : undefined}
    >
      <svg
        className="desk-pattern__svg"
        viewBox="0 0 220 320"
        role="img"
        aria-label="Expected bounce path into entry zone toward target"
      >
        <title>Expected bounce path</title>
        {/* Target mid */}
        <line x1="18" y1="72" x2="202" y2="72" className="desk-pattern__target" />
        <text x="202" y="68" textAnchor="end" className="desk-pattern__label desk-pattern__label--target">
          Target
        </text>

        {/* Entry zone band */}
        <rect x="18" y="148" width="184" height="52" rx="4" className="desk-pattern__zone" />
        <text x="202" y="178" textAnchor="end" className="desk-pattern__label desk-pattern__label--zone">
          Entry Zone
        </text>

        {/* Stop */}
        <line x1="18" y1="248" x2="202" y2="248" className="desk-pattern__stop" />
        <text x="202" y="244" textAnchor="end" className="desk-pattern__label desk-pattern__label--stop">
          Stop
        </text>

        {/* Projected bounce path: dip into zone, reject higher */}
        <path
          d="M28 96 C58 108, 78 132, 96 168 C108 192, 118 198, 132 178 C148 154, 162 118, 188 88"
          className="desk-pattern__path"
          fill="none"
        />
        <polygon points="188,88 176,96 182,104" className="desk-pattern__arrow" />
        <text x="28" y="88" className="desk-pattern__caption">
          Projected path
        </text>
      </svg>
    </div>
  )
}

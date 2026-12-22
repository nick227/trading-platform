// Quiet geometric intraday ruler (9:30–16:00 ET). Uses CSS custom properties only (zero raw hex values).
const TICKS = [
  { label: '09:30', x: 30, major: true },
  { label: '11:00', x: 130, major: true },
  { label: '12:30', x: 230, major: true },
  { label: '14:00', x: 330, major: true },
  { label: '15:55', x: 420, major: false },
  { label: '16:00', x: 450, major: true },
]

export function SessionRuler() {
  return (
    <figure className="cd-ruler" aria-label="Regular market session ruler from 9:30 to 16:00 Eastern Time">
      <svg
        className="cd-ruler-svg"
        viewBox="0 0 480 220"
        role="img"
        aria-label="Session timeline showing an active window disc and a quiet sit-out band between 9:30 and 16:00 ET"
      >
        <defs>
          <pattern
            id="cd-sitout-hatch"
            width="8"
            height="8"
            patternTransform="rotate(45 0 0)"
            patternUnits="userSpaceOnUse"
          >
            <line
              x1="0"
              y1="0"
              x2="0"
              y2="8"
              stroke="var(--state-amber-hatch)"
              strokeWidth="2"
            />
          </pattern>
        </defs>

        {/* Quiet outer guides */}
        <line x1="30" y1="36" x2="30" y2="176" stroke="var(--border-hairline)" strokeWidth="1" />
        <line x1="450" y1="36" x2="450" y2="176" stroke="var(--border-hairline)" strokeWidth="1" />

        {/* Sit out / quiet-hours hatched band (midday) */}
        <rect
          x="212"
          y="72"
          width="88"
          height="72"
          fill="url(#cd-sitout-hatch)"
          stroke="var(--state-amber)"
          strokeWidth="1"
          strokeOpacity="0.45"
        />

        {/* Horizontal session axis */}
        <line x1="30" y1="108" x2="450" y2="108" stroke="var(--border-strong)" strokeWidth="1" />

        {/* Solid active trade window disc */}
        <circle cx="112" cy="108" r="24" fill="var(--accent-green)" />

        {/* Close-out marker at 15:55 */}
        <line x1="420" y1="88" x2="420" y2="128" stroke="var(--border-strong)" strokeWidth="1" />

        {/* Minor half-hour ticks */}
        {[63, 96, 163, 196, 263, 296, 363, 396].map((x) => (
          <line
            key={x}
            x1={x}
            y1="104"
            x2={x}
            y2="112"
            stroke="var(--border-hairline)"
            strokeWidth="1"
          />
        ))}

        {/* Major labeled ticks */}
        {TICKS.map((tick) => (
          <g key={tick.label}>
            <line
              x1={tick.x}
              y1={tick.major ? 98 : 102}
              x2={tick.x}
              y2={tick.major ? 118 : 114}
              stroke="var(--text-muted)"
              strokeWidth="1"
            />
            <text
              x={tick.x}
              y={tick.major ? 196 : 168}
              textAnchor="middle"
              fill="var(--text-muted)"
              fontFamily="var(--font-mono)"
              fontSize="11"
            >
              {tick.label}
            </text>
          </g>
        ))}

        {/* Upper annotation labels */}
        <text
          x="112"
          y="58"
          textAnchor="middle"
          fill="var(--accent-green)"
          fontFamily="var(--font-mono)"
          fontSize="11"
        >
          active window
        </text>
        <text
          x="256"
          y="58"
          textAnchor="middle"
          fill="var(--state-amber)"
          fontFamily="var(--font-mono)"
          fontSize="11"
        >
          sit out
        </text>
        <text
          x="450"
          y="24"
          textAnchor="end"
          fill="var(--text-muted)"
          fontFamily="var(--font-mono)"
          fontSize="11"
        >
          ET
        </text>
      </svg>
      <figcaption className="cd-ruler-legend">
        <span className="cd-status">
          <span className="cd-dot cd-dot-green" aria-hidden="true" />
          Planned window
        </span>
        <span className="cd-status">
          <span className="cd-ruler-swatch-hatch" aria-hidden="true" />
          Quiet hours
        </span>
        <span className="tabular-nums">15:55 close-out</span>
      </figcaption>
    </figure>
  )
}

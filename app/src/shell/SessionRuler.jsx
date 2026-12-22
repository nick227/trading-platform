import {
  TRACK_START_X,
  TRACK_END_X,
  MAJOR_TICKS,
  MINOR_TICK_MINUTES,
  CLOSE_OUT_MINUTE,
  ACTIVE_WINDOW_MINUTE,
  SIT_OUT_START_MINUTE,
  SIT_OUT_END_MINUTE,
  xForMinute,
} from './sessionRulerMath.js'

// Quiet geometric intraday ruler (09:30–16:00 ET). Linear scale, CSS custom properties only.
export function SessionRuler() {
  const activeX = xForMinute(ACTIVE_WINDOW_MINUTE)
  const sitOutStartX = xForMinute(SIT_OUT_START_MINUTE)
  const sitOutWidth = xForMinute(SIT_OUT_END_MINUTE) - sitOutStartX
  const sitOutCenterX = sitOutStartX + sitOutWidth / 2
  const closeOutX = xForMinute(CLOSE_OUT_MINUTE)

  return (
    <figure className="cd-ruler" aria-label="Regular market session ruler from 9:30 to 16:00 Eastern Time">
      <div className="cd-ruler-scroll">
      <svg
        className="cd-ruler-svg"
        viewBox="0 0 480 226"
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
        <line x1={TRACK_START_X} y1="36" x2={TRACK_START_X} y2="176" stroke="var(--border-hairline)" strokeWidth="1" />
        <line x1={TRACK_END_X} y1="36" x2={TRACK_END_X} y2="176" stroke="var(--border-hairline)" strokeWidth="1" />

        {/* Sit out / quiet-hours hatched band (12:00–13:30 ET) */}
        <rect
          x={sitOutStartX}
          y="72"
          width={sitOutWidth}
          height="72"
          fill="url(#cd-sitout-hatch)"
          stroke="var(--state-amber)"
          strokeWidth="1"
          strokeOpacity="0.45"
        />

        {/* Horizontal session axis */}
        <line x1={TRACK_START_X} y1="108" x2={TRACK_END_X} y2="108" stroke="var(--border-strong)" strokeWidth="1" />

        {/* Solid active trade window disc (centered at 10:30 ET) */}
        <circle cx={activeX} cy="108" r="24" fill="var(--accent-green)" />

        {/* True 30-minute minor ticks */}
        {MINOR_TICK_MINUTES.map((mins) => {
          const x = xForMinute(mins)
          return (
            <line
              key={mins}
              x1={x}
              y1="104"
              x2={x}
              y2="112"
              stroke="var(--border-hairline)"
              strokeWidth="1"
            />
          )
        })}

        {/* Major labeled ticks */}
        {MAJOR_TICKS.map((tick) => {
          const x = xForMinute(tick.mins)
          return (
            <g key={tick.label}>
              <line
                x1={x}
                y1="98"
                x2={x}
                y2="118"
                stroke="var(--text-muted)"
                strokeWidth="1"
              />
              <text
                x={x}
                y="198"
                textAnchor="middle"
                fill="var(--text-muted)"
                fontFamily="var(--font-mono)"
                fontSize="12"
              >
                {tick.label}
              </text>
            </g>
          )
        })}

        {/* True 15:55 close-out tick with upper leader callout so it never collides with 16:00 */}
        <line x1={closeOutX} y1="68" x2={closeOutX} y2="118" stroke="var(--border-strong)" strokeWidth="1" />
        <line x1={closeOutX} y1="68" x2={closeOutX - 18} y2="68" stroke="var(--border-strong)" strokeWidth="1" />
        <text
          x={closeOutX - 22}
          y="71"
          textAnchor="end"
          fill="var(--text-muted)"
          fontFamily="var(--font-mono)"
          fontSize="11.5"
        >
          15:55 close-out
        </text>

        {/* Upper annotation labels */}
        <text
          x={activeX}
          y="58"
          textAnchor="middle"
          fill="var(--accent-green)"
          fontFamily="var(--font-mono)"
          fontSize="12"
        >
          active window
        </text>
        <text
          x={sitOutCenterX}
          y="58"
          textAnchor="middle"
          fill="var(--state-amber)"
          fontFamily="var(--font-mono)"
          fontSize="12"
        >
          sit out
        </text>
        <text
          x={TRACK_END_X}
          y="24"
          textAnchor="end"
          fill="var(--text-muted)"
          fontFamily="var(--font-mono)"
          fontSize="12"
        >
          ET
        </text>
      </svg>
      </div>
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

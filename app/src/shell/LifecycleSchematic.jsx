import {
  SCHEMATIC_WIDTH,
  SCHEMATIC_HEIGHT,
  SPINE_Y,
  TRACK_START_X,
  TRACK_END_X,
  BROKER_BOUNDARY_X,
  LIFECYCLE_STAGES,
  xForStage,
} from './lifecycleSchematicMath.js'

// Quiet geometric trade-block lifecycle trace extending SessionRuler's 1px hairline grammar.
// Uses CSS custom properties only (zero raw hex or rgba literals).
export function LifecycleSchematic() {
  const watchingX = xForStage(2)
  const closeOutX = TRACK_START_X + (385 / 390) * (TRACK_END_X - TRACK_START_X)

  return (
    <figure
      className="cd-lifecycle"
      aria-label="Trade block lifecycle from Unscheduled to Closed across the market session"
    >
      <div className="cd-lifecycle-scroll">
      <svg
        className="cd-lifecycle-svg"
        viewBox={`0 0 ${SCHEMATIC_WIDTH} ${SCHEMATIC_HEIGHT}`}
        role="img"
        aria-label="Five-stage lifecycle trace: Unscheduled, Planned, Watching with IEX LIVE alerts, Broker and Live across the broker boundary, and Closed"
      >
        {/* Horizontal spine */}
        <line
          x1={TRACK_START_X}
          y1={SPINE_Y}
          x2={TRACK_END_X}
          y2={SPINE_Y}
          stroke="var(--border-strong)"
          strokeWidth="1"
        />

        {/* Quiet outer session ticks */}
        <line
          x1={TRACK_START_X}
          y1={SPINE_Y - 10}
          x2={TRACK_START_X}
          y2={SPINE_Y + 10}
          stroke="var(--border-hairline)"
          strokeWidth="1"
        />
        <line
          x1={TRACK_END_X}
          y1={SPINE_Y - 10}
          x2={TRACK_END_X}
          y2={SPINE_Y + 10}
          stroke="var(--border-hairline)"
          strokeWidth="1"
        />

        {/* Vertical dashed broker boundary */}
        <line
          x1={BROKER_BOUNDARY_X}
          y1="30"
          x2={BROKER_BOUNDARY_X}
          y2="126"
          stroke="var(--state-amber)"
          strokeWidth="1"
          strokeDasharray="3 3"
        />
        <text
          x={BROKER_BOUNDARY_X}
          y="20"
          textAnchor="middle"
          fill="var(--state-amber)"
          fontFamily="var(--font-mono)"
          fontSize="11"
        >
          broker boundary
        </text>

        {/* Upper callout above Watching */}
        <text
          x={watchingX}
          y="34"
          textAnchor="middle"
          fill="var(--accent-green)"
          fontFamily="var(--font-mono)"
          fontSize="11"
        >
          IEX LIVE alerts
        </text>
        <line
          x1={watchingX}
          y1="40"
          x2={watchingX}
          y2={SPINE_Y - 12}
          stroke="var(--accent-green)"
          strokeWidth="1"
        />

        {/* Five stage markers and labels */}
        {LIFECYCLE_STAGES.map((stage, index) => {
          const x = xForStage(index)
          return (
            <g key={stage.id}>
              {stage.id === 'unscheduled' && (
                <circle
                  cx={x}
                  cy={SPINE_Y}
                  r="7"
                  fill="var(--bg-canvas)"
                  stroke="var(--border-strong)"
                  strokeWidth="1.5"
                />
              )}
              {stage.id === 'planned' && (
                <circle
                  cx={x}
                  cy={SPINE_Y}
                  r="7"
                  fill="var(--bg-canvas)"
                  stroke="var(--accent-green)"
                  strokeWidth="1.5"
                />
              )}
              {stage.id === 'watching' && (
                <circle cx={x} cy={SPINE_Y} r="9" fill="var(--accent-green)" />
              )}
              {stage.id === 'broker' && (
                <>
                  <circle
                    cx={x}
                    cy={SPINE_Y}
                    r="8"
                    fill="var(--bg-canvas)"
                    stroke="var(--state-amber)"
                    strokeWidth="1.5"
                  />
                  <circle cx={x} cy={SPINE_Y} r="3" fill="var(--state-amber)" />
                </>
              )}
              {stage.id === 'closed' && (
                <circle cx={x} cy={SPINE_Y} r="7" fill="var(--text-primary)" />
              )}

              <text
                x={x}
                y="110"
                textAnchor="middle"
                fill="var(--text-primary)"
                fontFamily="var(--font-sans)"
                fontSize="12.5"
                fontWeight="600"
              >
                {stage.label}
              </text>
              <text
                x={x}
                y="128"
                textAnchor="middle"
                fill="var(--text-muted)"
                fontFamily="var(--font-mono)"
                fontSize="11"
              >
                {stage.sublabel}
              </text>
            </g>
          )
        })}

        {/* Bottom session axis reference line */}
        <line
          x1={TRACK_START_X}
          y1="152"
          x2={TRACK_END_X}
          y2="152"
          stroke="var(--border-hairline)"
          strokeWidth="1"
        />
        <text
          x={TRACK_START_X}
          y="168"
          textAnchor="start"
          fill="var(--text-muted)"
          fontFamily="var(--font-mono)"
          fontSize="11"
        >
          09:30 ET open
        </text>
        <line
          x1={closeOutX}
          y1="146"
          x2={closeOutX}
          y2="156"
          stroke="var(--border-strong)"
          strokeWidth="1"
        />
        <line
          x1={closeOutX}
          y1="146"
          x2={closeOutX - 18}
          y2="146"
          stroke="var(--border-strong)"
          strokeWidth="1"
        />
        <text
          x={closeOutX - 22}
          y="149"
          textAnchor="end"
          fill="var(--text-muted)"
          fontFamily="var(--font-mono)"
          fontSize="11"
        >
          15:55 close-out
        </text>
        <text
          x={TRACK_END_X}
          y="168"
          textAnchor="end"
          fill="var(--text-muted)"
          fontFamily="var(--font-mono)"
          fontSize="11"
        >
          16:00 ET close
        </text>
      </svg>
      </div>

      <figcaption className="cd-lifecycle-legend">
        <span className="cd-status">
          <span className="cd-dot cd-dot-green" aria-hidden="true" />
          Active watching
        </span>
        <span className="cd-status">
          <span className="cd-dot cd-dot-amber" aria-hidden="true" />
          Broker boundary
        </span>
        <span className="tabular-nums">09:30–16:00 ET session</span>
      </figcaption>
    </figure>
  )
}

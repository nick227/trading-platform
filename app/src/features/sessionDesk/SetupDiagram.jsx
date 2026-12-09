/**
 * Reusable educational pattern diagram driven purely by a setup's `illustration` definition.
 * Clearly separated from live or recorded market-price annotations.
 */
export default function SetupDiagram({ setup, compact = false }) {
  const ill = setup?.illustration
  if (!ill) return null
  const isShort = ill.direction === 'short'

  return (
    <figure className={`desk-diagram${compact ? ' is-compact' : ''}`}>
      <svg
        className="desk-diagram-svg"
        viewBox={compact ? '8 44 190 216' : '0 0 280 280'}
        role="img"
        aria-label={`Illustrative ${setup.title} diagram`}
      >
        <title>{setup.title} — illustrative pattern</title>
        {(ill.levels ?? []).map((lvl, idx) => {
          if (lvl.role === 'zone' || lvl.role === 'band') {
            const cls = lvl.role === 'band'
              ? 'desk-diagram-band'
              : isShort ? 'desk-diagram-zone is-fade' : 'desk-diagram-zone'
            return (
              <g key={`${lvl.role}-${idx}`}>
                <rect x="16" y={lvl.y} width="164" height={lvl.height ?? 44} rx="4" className={cls} />
                <text x="268" y={lvl.y + (lvl.height ?? 44) / 2 + 4} textAnchor="end" className="desk-diagram-label">
                  {lvl.label}
                </text>
              </g>
            )
          }
          const lineCls = lvl.role === 'target'
            ? 'desk-diagram-line is-target'
            : lvl.role === 'stop'
              ? 'desk-diagram-line is-stop'
              : 'desk-diagram-line is-ref'
          return (
            <g key={`${lvl.role}-${idx}`}>
              <line x1="16" y1={lvl.y} x2="180" y2={lvl.y} className={lineCls} />
              <text x="268" y={lvl.y + 4} textAnchor="end" className="desk-diagram-label">
                {lvl.label}
              </text>
            </g>
          )
        })}
        <path d={ill.path} className="desk-diagram-path" fill="none" />
        {ill.arrow && <polygon points={ill.arrow} className="desk-diagram-arrow" />}
      </svg>
      {!compact && (
        <figcaption className="desk-diagram-caption">
          Illustrative pattern · not live market prices
        </figcaption>
      )}
    </figure>
  )
}

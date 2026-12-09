import { DEFAULT_PLAYBOOK, playbookOf } from './playbooks.js'

/**
 * Educational pattern overlay rendered in schematic coordinates only.
 * Explicitly labeled so it cannot be mistaken for live market-price levels.
 */
function exampleLabel(label = '') {
  return label.replace(/^Illustrative/, 'Example')
}

export default function SetupPatternOverlay({
  active,
  playbookId = DEFAULT_PLAYBOOK
}) {
  const setup = playbookOf(playbookId)
  const ill = setup?.illustration
  if (!ill) return null
  const isShort = ill.direction === 'short'

  return (
    <div
      className={`desk-pattern${active ? ' is-on' : ''}`}
      aria-hidden={!active}
    >
      <div className="desk-pattern__banner">
        <strong>Educational example</strong>
        <span>Not real prices, not a forecast</span>
      </div>
      <svg
        className="desk-pattern__svg"
        viewBox="0 0 320 280"
        role="img"
        aria-label={`Illustrative ${setup.title} overlay`}
      >
        <title>{setup.title} — illustrative pattern</title>
        {(ill.levels ?? []).map((lvl, idx) => {
          if (lvl.role === 'zone' || lvl.role === 'band') {
            const cls = lvl.role === 'band'
              ? 'desk-diagram-band'
              : isShort ? 'desk-pattern__zone desk-pattern__zone--fade' : 'desk-pattern__zone'
            return (
              <g key={`${lvl.role}-${idx}`}>
                <rect x="16" y={lvl.y} width="164" height={lvl.height ?? 44} rx="4" className={cls} />
                <text x="308" y={lvl.y + (lvl.height ?? 44) / 2 + 4} textAnchor="end" className="desk-pattern__label">
                  {exampleLabel(lvl.label)}
                </text>
              </g>
            )
          }
          const lineCls = lvl.role === 'target'
            ? 'desk-pattern__target'
            : lvl.role === 'stop'
              ? 'desk-pattern__stop'
              : 'desk-diagram-line is-ref'
          return (
            <g key={`${lvl.role}-${idx}`}>
              <line x1="16" y1={lvl.y} x2="180" y2={lvl.y} className={lineCls} />
              <text x="308" y={lvl.y + 4} textAnchor="end" className="desk-pattern__label">
                {exampleLabel(lvl.label)}
              </text>
            </g>
          )
        })}
        <path d={ill.path} className="desk-pattern__path" fill="none" />
        {ill.arrow && <polygon points={ill.arrow} className="desk-pattern__arrow" />}
      </svg>
    </div>
  )
}

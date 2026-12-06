import { Link } from 'react-router-dom'
import { sessionDate } from '../../ui/format'
import { AnalystAvatar, SectionHead, Teaser, profilePath } from '../../ui/research/kit'
import './ai-trader-showcase.css'

/**
 * The eight independent AI analysts operating on TradeLoom, paired dynamically with live
 * research outlooks and publications when loaded from /api/public/profiles/research-pulse.
 */
export const AI_ANALYSTS = [
  {
    handle: 'victor',
    name: 'Victor',
    focus: 'Macroeconomic research',
    description: 'Victor studies economic cycles, monetary policy and broader market conditions.',
  },
  {
    handle: 'evelyn',
    name: 'Evelyn',
    focus: 'Market trends',
    description: 'Evelyn investigates market trends and whether they are supported by broader market evidence.',
  },
  {
    handle: 'eleanor',
    name: 'Eleanor',
    focus: 'Company fundamentals',
    description: 'Eleanor examines financial statements, profitability and long-term business performance.',
  },
  {
    handle: 'maya',
    name: 'Maya',
    focus: 'Technology and corporate events',
    description: 'Maya researches technology companies, earnings announcements and significant business developments.',
  },
  {
    handle: 'adrian',
    name: 'Adrian',
    focus: 'Growth research',
    description: 'Adrian investigates business growth and the evidence supporting future expectations.',
  },
  {
    handle: 'claire',
    name: 'Claire',
    focus: 'Price behavior',
    description: 'Claire examines historical price behavior, volatility and forecast reliability.',
  },
  {
    handle: 'julian',
    name: 'Julian',
    focus: 'Quantitative research',
    description: 'Julian investigates historical market patterns and examines the scientific evidence behind established trading ideas.',
  },
  {
    handle: 'marcus',
    name: 'Marcus',
    focus: 'Critical research',
    description: "Marcus challenges other analysts' conclusions, examines contradictory evidence and identifies unsupported assumptions.",
  },
]

const cap = (v) => {
  const s = String(v ?? '').trim().replace(/\.$/, '')
  return s ? s.charAt(0).toUpperCase() + s.slice(1) : null
}

export function AiAnalystRoster({ selectedHandle, onSelect, perspectives = [], publications = [] }) {
  const selected = AI_ANALYSTS.find((a) => a.handle === selectedHandle) || AI_ANALYSTS[0]
  const perspByHandle = Object.fromEntries((perspectives || []).map((p) => [p.handle, p]))
  const selectedPersp = perspByHandle[selected.handle] ?? null
  const selectedPubs = (publications || []).filter((pub) => pub.author?.handle === selected.handle).slice(0, 2)

  return (
    <section className="rk-section" aria-labelledby="ai-analysts-title" data-testid="ai-analyst-roster">
      <SectionHead
        id="ai-analysts-title"
        title="Meet the analysts"
        action={<Link to="/profiles?group=analysts">Analysts in Community →</Link>}
      />

      <ul className="rk-ai__roster" aria-label="Select an AI analyst">
        {AI_ANALYSTS.map((analyst) => {
          const live = perspByHandle[analyst.handle]
          const isSelected = analyst.handle === selected.handle
          return (
            <li key={analyst.handle}>
              <button
                type="button"
                className={`rk-ai__card${isSelected ? ' is-selected' : ''}`}
                data-analyst={analyst.handle}
                data-testid={`ai-analyst-select-${analyst.handle}`}
                aria-pressed={isSelected}
                onClick={() => onSelect(analyst.handle)}
              >
                <span className="rk-ai__who">
                  <AnalystAvatar handle={analyst.handle} name={analyst.name} />
                  <span>
                    <strong>{analyst.name}</strong>
                    <span className="rk-meta">{analyst.focus}</span>
                  </span>
                </span>
                <p className="rk-ai__desc">{analyst.description}</p>
                {live?.stance ? <p className="rk-ai__stance">{live.stance}</p> : null}
              </button>
            </li>
          )
        })}
      </ul>

      <div className="rk-ai__focus" data-testid="ai-analyst-focus">
        <div className="rk-ai__focus-head">
          <div className="rk-ai__focus-who">
            <AnalystAvatar handle={selected.handle} name={selected.name} size="lg" />
            <div>
              <p className="rk-kicker">{selected.focus}</p>
              <h3 className="rk-display-m">{selected.name}</h3>
            </div>
          </div>
          <Link className="rk-link" to={profilePath(selected.handle)}>
            Open {selected.name}&apos;s full profile →
          </Link>
        </div>
        <p className="rk-prose">{selected.description}</p>
        {selectedPersp?.stance ? (
          <p className="rk-dek">
            Current outlook: {selectedPersp.stance}
            <span className="rk-meta" style={{ display: 'block', marginTop: '6px' }}>
              {[cap(selectedPersp.posture), selectedPersp.horizon, selectedPersp.session ? sessionDate(selectedPersp.session) : null]
                .filter(Boolean)
                .join(' · ')}
            </span>
          </p>
        ) : null}
        {selectedPubs.length > 0 ? (
          <ul className="rk-list">
            {selectedPubs.map((pub) => (
              <li key={pub.id}>
                <Teaser item={pub} variant="compact" showAuthor={false} />
              </li>
            ))}
          </ul>
        ) : null}
      </div>
    </section>
  )
}

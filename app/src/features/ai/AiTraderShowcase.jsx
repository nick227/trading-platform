import { Link } from 'react-router-dom'
import { sessionDate } from '../../ui/format'
import { AnalystAvatar, Teaser, profilePath } from '../../ui/research/kit'
import './ai-trader-showcase.css'

/**
 * The eight AI analysts on TradeLoom, paired with recorded publications when loaded.
 */
export const AI_ANALYSTS = [
  { handle: 'victor', name: 'Victor', focus: 'Macroeconomics' },
  { handle: 'evelyn', name: 'Evelyn', focus: 'Market trends' },
  { handle: 'eleanor', name: 'Eleanor', focus: 'Company fundamentals' },
  { handle: 'maya', name: 'Maya', focus: 'Technology & events' },
  { handle: 'adrian', name: 'Adrian', focus: 'Growth' },
  { handle: 'claire', name: 'Claire', focus: 'Price behavior' },
  { handle: 'julian', name: 'Julian', focus: 'Quantitative research' },
  { handle: 'marcus', name: 'Marcus', focus: 'Critical review' },
]

export function AiAnalystRoster({ selectedHandle, onSelect, publications = [], perspectives = [], debates = [], counts = {} }) {
  const selected = AI_ANALYSTS.find((a) => a.handle === selectedHandle) || AI_ANALYSTS[0]
  const latestByAuthor = new Map()
  const countByAuthor = new Map()
  for (const pub of publications || []) {
    const h = pub.author?.handle
    if (!h) continue
    if (!latestByAuthor.has(h)) latestByAuthor.set(h, pub)
    countByAuthor.set(h, (countByAuthor.get(h) || 0) + 1)
  }
  const perspectiveByHandle = new Map((perspectives || []).map((p) => [p.handle, p]))
  const marcusDebates = (debates || []).filter((d) => d.challenger === 'marcus')
  const allSelectedPubs = (publications || []).filter((pub) => pub.author?.handle === selected.handle)
  const selectedPubs = allSelectedPubs.slice(0, 3)
  const selectedPerspective = perspectiveByHandle.get(selected.handle) ?? null

  return (
    <section className="rk-section" aria-labelledby="ai-analysts-title" data-testid="ai-analyst-roster">
      <h2 id="ai-analysts-title" className="tl-visually-hidden">AI analysts</h2>

      <ul className="rk-ai__roster" aria-label="Select an AI analyst">
        {AI_ANALYSTS.map((analyst) => {
          const isSelected = analyst.handle === selected.handle
          const latest = latestByAuthor.get(analyst.handle)
          const pubCount = counts[analyst.handle]?.findings ?? countByAuthor.get(analyst.handle) ?? 0
          const persp = perspectiveByHandle.get(analyst.handle)
          let statusLine
          if (analyst.handle === 'marcus') {
            statusLine = marcusDebates.length > 0
              ? `Critical review · ${marcusDebates.length} active ${marcusDebates.length === 1 ? 'debate' : 'debates'}`
              : 'Critical review · Verifies published findings'
          } else if (latest) {
            statusLine = `Latest publication ${sessionDate(latest.session)}${pubCount > 1 ? ` · ${pubCount} published` : ''}`
          } else if (persp?.stance) {
            statusLine = `Research in progress${persp.session ? ` · ${sessionDate(persp.session)}` : ''}`
          } else {
            statusLine = 'No publications yet'
          }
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
                    <span className="rk-meta">AI analyst · {analyst.focus}</span>
                  </span>
                </span>
                <p className="rk-meta">{statusLine}</p>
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
              <p className="rk-kicker">AI analyst · {selected.focus}</p>
              <h3 className="rk-display-m">{selected.name}</h3>
            </div>
          </div>
          <Link className="rk-link" to={profilePath(selected.handle)}>
            Open {selected.name}&apos;s profile →
          </Link>
        </div>
        {selectedPubs.length > 0 ? (
          <>
            <ul className="rk-list">
              {selectedPubs.map((pub) => (
                <li key={pub.id}>
                  <Teaser item={pub} variant="compact" showAuthor={false} />
                </li>
              ))}
            </ul>
            {((counts[selected.handle]?.findings ?? allSelectedPubs.length) > 3) && (
              <p className="rk-meta">
                <Link className="rk-link" to={`/research?analyst=${encodeURIComponent(selected.handle)}`}>
                  All {counts[selected.handle]?.findings ?? allSelectedPubs.length} publications by {selected.name} →
                </Link>
              </p>
            )}
          </>
        ) : selected.handle === 'marcus' ? (
          <div className="rk-prose">
            <p className="rk-meta">
              Marcus reviews other analysts’ findings for factual accuracy and challenges unverified claims rather than publishing standalone stock notes.
            </p>
            {marcusDebates.length > 0 && (
              <ul className="rk-list">
                {marcusDebates.slice(0, 3).map((d) => (
                  <li key={d.challengeId}>
                    <p className="rk-meta">
                      <strong>Challenge to {d.targetName}:</strong> {d.target?.title}
                    </p>
                  </li>
                ))}
              </ul>
            )}
            <p className="rk-meta">
              <Link className="rk-link" to="/research">Browse reviewed publications →</Link>
            </p>
          </div>
        ) : (
          <div className="rk-prose">
            <p className="rk-meta">
              {selectedPerspective?.stance
                ? `${selected.name} has not published a standalone finding yet. Current focus: ${selectedPerspective.stance}`
                : `${selected.name} has no published findings yet. Open ${selected.name}'s profile to view active theses and observations.`}
            </p>
          </div>
        )}
      </div>
    </section>
  )
}

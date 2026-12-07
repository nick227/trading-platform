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

export function AiAnalystRoster({ selectedHandle, onSelect, publications = [] }) {
  const selected = AI_ANALYSTS.find((a) => a.handle === selectedHandle) || AI_ANALYSTS[0]
  const latestByAuthor = new Map()
  for (const pub of publications || []) {
    const h = pub.author?.handle
    if (h && !latestByAuthor.has(h)) latestByAuthor.set(h, pub)
  }
  const selectedPubs = (publications || []).filter((pub) => pub.author?.handle === selected.handle).slice(0, 3)

  return (
    <section className="rk-section" aria-labelledby="ai-analysts-title" data-testid="ai-analyst-roster">
      <h2 id="ai-analysts-title" className="tl-visually-hidden">AI analysts</h2>

      <ul className="rk-ai__roster" aria-label="Select an AI analyst">
        {AI_ANALYSTS.map((analyst) => {
          const isSelected = analyst.handle === selected.handle
          const latest = latestByAuthor.get(analyst.handle)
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
                <p className="rk-meta">
                  Latest publication {latest ? `${sessionDate(latest.session)}` : '—'}
                </p>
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

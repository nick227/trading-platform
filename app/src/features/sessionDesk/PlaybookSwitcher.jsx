import SetupDiagram from './SetupDiagram'
import { PLAYBOOKS } from './playbooks.js'

/** Number of setups the selector shows at once. "Browse all" appears only beyond this. */
export const VISIBLE_SETUP_LIMIT = 6

/**
 * Graphical setup selector. Each card says whether the setup has a historical
 * study or is an educational concept only.
 */
export default function PlaybookSwitcher({
  value,
  onChange,
  onBrowseAll = null
}) {
  const visible = PLAYBOOKS.slice(0, VISIBLE_SETUP_LIMIT)
  const hasMore = PLAYBOOKS.length > VISIBLE_SETUP_LIMIT
  return (
    <div className="desk-browser">
      {onBrowseAll && hasMore && (
        <div className="desk-browser-head">
          <button
            type="button"
            className="desk-browse-all-btn"
            onClick={onBrowseAll}
          >
            Browse all ({PLAYBOOKS.length}) →
          </button>
        </div>
      )}
      <div className="desk-horizontal-rail" role="group" aria-label="Technical setups">
        {visible.map(item => {
          const active = value === item.id
          return (
            <button
              key={item.id}
              type="button"
              className={`desk-rail-card${active ? ' is-active' : ''}${item.measured ? ' is-measured' : ''}`}
              aria-pressed={active}
              onClick={() => onChange(item.id)}
            >
              <SetupDiagram setup={item} compact />
              <span className="desk-rail-title">{item.title}</span>
              {item.shortTag && <span className="desk-rail-tag">{item.shortTag}</span>}
              <span className={`desk-rail-evidence${item.measured ? ' is-measured' : ''}`}>
                {item.measured ? 'Historical study' : 'Concept only'}
              </span>
            </button>
          )
        })}
      </div>
    </div>
  )
}

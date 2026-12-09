import { useMemo, useState } from 'react'
import SetupDiagram from './SetupDiagram'
import { PLAYBOOKS, playbookFamilies, playbookOf } from './playbooks.js'

/**
 * Searchable & family-filterable catalog sheet for the growing Strategy Setups inventory.
 */
export default function SetupCatalogSheet({
  open,
  onClose,
  selectedId,
  lockedPlaybookId = null,
  onSelect
}) {
  const [query, setQuery] = useState('')
  const [familyFilter, setFamilyFilter] = useState('All')
  const families = useMemo(() => ['All', ...playbookFamilies(PLAYBOOKS)], [])

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    return PLAYBOOKS.filter(item => {
      if (familyFilter !== 'All' && item.family !== familyFilter) return false
      if (!q) return true
      return (
        item.title.toLowerCase().includes(q)
        || item.family.toLowerCase().includes(q)
        || item.summary.toLowerCase().includes(q)
      )
    })
  }, [query, familyFilter])

  if (!open) return null

  return (
    <div className="desk-sheet-backdrop" role="presentation" onClick={onClose}>
      <section
        className="desk-sheet"
        role="dialog"
        aria-modal="true"
        aria-label="Strategy setups catalog"
        onClick={(e) => e.stopPropagation()}
      >
        <header className="desk-sheet-head">
          <div>
            <h2 className="desk-sheet-title">All setups</h2>
            <p className="tl-help">{PLAYBOOKS.length} patterns across {families.length - 1} categories.</p>
          </div>
          <button type="button" className="tl-btn tl-btn--quiet tl-btn--sm" onClick={onClose}>
            Close
          </button>
        </header>

        <div className="desk-sheet-filters">
          <input
            type="search"
            className="tl-input desk-sheet-search"
            placeholder="Search setups…"
            aria-label="Search strategy setups"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          <div className="desk-family-pills" role="group" aria-label="Category">
            {families.map(fam => (
              <button
                key={fam}
                type="button"
                className={`desk-family-pill${familyFilter === fam ? ' is-active' : ''}`}
                aria-pressed={familyFilter === fam}
                onClick={() => setFamilyFilter(fam)}
              >
                {fam}
              </button>
            ))}
          </div>
        </div>

        <div className="desk-sheet-list">
          {filtered.length === 0 ? (
            <p className="tl-help">No setups match your search.</p>
          ) : (
            filtered.map(item => {
              const active = item.id === selectedId
              const locked = item.id === lockedPlaybookId
              return (
                <button
                  key={item.id}
                  type="button"
                  className={`desk-catalog-row${active ? ' is-active' : ''}`}
                  onClick={() => {
                    onSelect(item.id)
                    onClose()
                  }}
                >
                  <div className="desk-catalog-copy">
                    <div className="desk-setup-title-row">
                      <span className="desk-setup-family">{item.family}</span>
                      {locked && <span className="desk-setup-locked">Session</span>}
                    </div>
                    <h3 className="desk-catalog-title">{item.title}</h3>
                    <p className="desk-setup-summary">{item.summary}</p>
                    {item.relatedIds?.length > 0 && (
                      <p className="desk-setup-related">
                        Related: {item.relatedIds.map(id => playbookOf(id).title).join(', ')}
                      </p>
                    )}
                  </div>
                  <SetupDiagram setup={item} compact />
                </button>
              )
            })
          )}
        </div>
      </section>
    </div>
  )
}

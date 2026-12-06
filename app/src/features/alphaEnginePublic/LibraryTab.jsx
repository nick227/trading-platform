import { useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { SectionHead, tidyNumbers } from '../../ui/research/kit'
import { useSection } from './useSection'
import { cleanScientificCopy, formatHorizonPlain, loadLibrary } from './data'

const STATUS_FILTERS = [
  ['all', 'All'],
  ['negative_or_inconclusive', 'Negative & Inconclusive'],
  ['supported', 'Supported'],
  ['experimental', 'Open / Tentative'],
  ['calibration', 'Calibration'],
]

const CATEGORY_FILTERS = [
  ['all', 'All topics'],
  ['research_synthesis', 'Syntheses'],
  ['contradiction', 'Disagreements'],
  ['empirical_discovery', 'Discoveries'],
  ['directional_hypothesis', 'Directional tests'],
  ['fundamental_study', 'Fundamentals'],
  ['macro_study', 'Macro regimes'],
  ['multi_horizon_study', 'Time horizons'],
  ['connected_investigation', 'Investigations'],
  ['lab_experiment', 'Lab runs'],
  ['closed_path', 'Closed paths'],
  ['unresolved_question', 'Open questions'],
]

const STATUS_TEXT = {
  supported: 'Supported',
  calibration: 'Calibration',
  experimental: 'Open / Tentative',
  queued: 'Queued',
  running: 'Running',
  unsupported: 'Did not hold',
  not_supported: 'Did not hold',
  closed: 'Closed',
}

function recordHref(item) {
  if (item.category === 'research_synthesis' && String(item.id).startsWith('synthesis:')) {
    return `/alpha-engine/syntheses/${encodeURIComponent(String(item.id).slice('synthesis:'.length))}`
  }
  return `/alpha-engine/records/${encodeURIComponent(item.id)}`
}

export default function LibraryTab() {
  const [searchParams, setSearchParams] = useSearchParams()
  const [q, setQ] = useState(() => searchParams.get('q') || '')
  const [status, setStatus] = useState(() => searchParams.get('status') || 'all')
  const [category, setCategory] = useState(() => searchParams.get('category') || 'all')
  const [expandedId, setExpandedId] = useState(null)

  const res = useSection(
    () => loadLibrary({ q, status, category, limit: 180 }),
    [q, status, category],
  )

  const updateFilter = (next) => {
    const merged = { q, status, category, ...next }
    if (next.q !== undefined) setQ(next.q)
    if (next.status !== undefined) setStatus(next.status)
    if (next.category !== undefined) setCategory(next.category)
    const p = new URLSearchParams()
    if (merged.q?.trim()) p.set('q', merged.q.trim())
    if (merged.status && merged.status !== 'all') p.set('status', merged.status)
    if (merged.category && merged.category !== 'all') p.set('category', merged.category)
    setSearchParams(p, { replace: true })
  }

  const data = res.data
  const facets = data?.facets ?? {}
  const items = useMemo(() => data?.items ?? [], [data])

  return (
    <div className="aep-ed" data-testid="alpha-engine-library">
      <header className="aep-ed-lead">
        <h2 className="rk-display-l">Research Library</h2>
        <p className="rk-dek">
          Every tested hypothesis, synthesis, disagreement, and ruled-out idea ({data?.universe_total ?? items.length} records, including {facets.negative_or_inconclusive ?? 0} negative or inconclusive outcomes).
        </p>
      </header>

      <section className="aep-ed-section" aria-labelledby="library-head">
        <SectionHead
          id="library-head"
          title="Published records"
          action={
            <span>
              <Link to="/alpha-engine/graph">Knowledge graph</Link> · <Link to="/alpha-engine/experiments">Pipeline →</Link>
            </span>
          }
        />

        <div className="aep-lib-toolbar">
          <label className="aep-lib-search">
            <span className="rk-meta">Search hypothesis, ticker, or topic</span>
            <input
              type="search"
              aria-label="Search research library"
              className="aep-lib-input"
              value={q}
              onChange={(e) => updateFilter({ q: e.target.value })}
              placeholder="e.g. momentum, VIX, AAPL, conformal..."
            />
          </label>
          <label className="aep-lib-select-wrap">
            <span className="rk-meta">Topic</span>
            <select
              aria-label="Filter by topic"
              className="aep-lib-select"
              value={category}
              onChange={(e) => updateFilter({ category: e.target.value })}
            >
              {CATEGORY_FILTERS.map(([val, lbl]) => <option key={val} value={val}>{lbl}</option>)}
            </select>
          </label>
        </div>

        <div className="aep-filter-row" role="group" aria-label="Filter research records">
          {STATUS_FILTERS.map(([val, lbl]) => (
            <button
              key={val}
              type="button"
              className={`aep-filter-pill${status === val ? ' is-active' : ''}`}
              onClick={() => updateFilter({ status: val })}
            >
              {lbl}
              {val === 'negative_or_inconclusive' && facets.negative_or_inconclusive != null
                ? ` (${facets.negative_or_inconclusive})`
                : ''}
            </button>
          ))}
        </div>

        {res.status === 'loading' ? <div className="aep-skeleton" aria-hidden="true" /> : null}
        {res.status === 'error' ? <p className="rk-meta">Research library is temporarily unavailable.</p> : null}
        {res.status === 'ready' && !items.length ? (
          <p className="rk-meta">No records match your current search.</p>
        ) : null}

        {items.length ? (
          <ul className="aep-ed-list">
            {items.map((item) => {
              const isOpen = expandedId === item.id
              const st = String(item.status || 'experimental').toLowerCase()
              const statusTone = st === 'supported' ? 'pos' : st === 'unsupported' || st === 'not_supported' || st === 'closed' ? 'neg' : ''
              return (
                <li key={item.id} className="aep-ed-row" style={{ flexDirection: 'column', alignItems: 'stretch', gap: '8px' }}>
                  <div className="aep-ed-row" style={{ padding: 0, borderBottom: 'none' }}>
                    <div className="aep-ed-row__main">
                      <p className="aep-ed-row__meta">
                        {String(item.category || '').replace(/_/g, ' ')}
                        {item.horizon_sessions ? ` · ${formatHorizonPlain(item.horizon_sessions)}` : ''}
                      </p>
                      <h3 className="aep-ed-row__title">
                        <Link to={recordHref(item)}>{tidyNumbers(cleanScientificCopy(item.title))}</Link>
                      </h3>
                      {item.hypothesis && item.hypothesis !== item.title ? (
                        <p className="aep-ed-row__body">{tidyNumbers(cleanScientificCopy(item.hypothesis))}</p>
                      ) : null}
                    </div>
                    <div className="aep-lib-item__actions">
                      <span className={`aep-ed-status${statusTone ? ` aep-ed-status--${statusTone}` : ''}`}>
                        {STATUS_TEXT[st] || item.status}
                      </span>
                      <button
                        type="button"
                        className="aep-lib-expand"
                        onClick={() => setExpandedId(isOpen ? null : item.id)}
                        aria-expanded={isOpen}
                      >
                        {isOpen ? 'Hide details' : 'Method & limits'}
                      </button>
                    </div>
                  </div>
                  {isOpen ? (
                    <div className="aep-lib-drawer">
                      {item.methodology ? <p className="rk-meta">{cleanScientificCopy(item.methodology)}</p> : null}
                      {(item.limitations ?? []).length ? (
                        <ul className="aep-lib-limits">
                          {item.limitations.map((lim, i) => <li key={i} className="rk-meta">{cleanScientificCopy(lim)}</li>)}
                        </ul>
                      ) : null}
                      <p className="rk-meta" style={{ marginTop: '6px' }}>
                        <Link className="rk-link" to={recordHref(item)}>Open full dossier →</Link>
                      </p>
                    </div>
                  ) : null}
                </li>
              )
            })}
          </ul>
        ) : null}
      </section>
    </div>
  )
}

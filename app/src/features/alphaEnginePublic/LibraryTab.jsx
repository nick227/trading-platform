import { useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { SectionHead, tidyNumbers } from '../../ui/research/kit'
import { useSection } from './useSection'
import { cleanScientificCopy, formatHorizonPlain, loadLibrary } from './data'

const VIEW_FILTERS = [
  ['all', 'All studies'],
  ['syntheses', 'Syntheses'],
  ['supported', 'Supported'],
  ['negative_or_inconclusive', 'Did not hold up'],
  ['disagreements', 'Disagreements'],
  ['experimental', 'In progress'],
]

const CATEGORY_OPTIONS = [
  ['all', 'All topics'],
  ['research_synthesis', 'Research syntheses'],
  ['empirical_discovery', 'Market discoveries'],
  ['connected_investigation', 'Follow-up investigations'],
  ['contradiction', 'Disagreements'],
  ['directional_hypothesis', 'Directional tests'],
  ['price_range', 'Price ranges'],
  ['base_rates', 'Base rates'],
  ['multi_horizon_study', 'Time horizons'],
  ['fundamental_study', 'Company filings'],
  ['macro_study', 'Economic regimes'],
  ['commissioned_experiment', 'Commissioned lab'],
  ['lab_experiment', 'Lab experiments'],
  ['closed_path', 'Closed paths'],
  ['unresolved_question', 'Open questions'],
]

const STATUS_PLAIN = {
  supported: 'Supported',
  pass: 'Supported',
  calibration: 'Calibration',
  experimental: 'In progress',
  open: 'Open question',
  queued: 'Queued',
  running: 'Running',
  unsupported: 'Did not hold up',
  not_supported: 'Did not hold up',
  closed: 'Closed',
  failed: 'Did not hold up',
}

function statusClass(status, category) {
  if (category === 'contradiction') return 'aep-ed-status aep-ed-status--neg'
  if (status === 'supported' || status === 'pass') return 'aep-ed-status aep-ed-status--pos'
  return 'aep-ed-status'
}

function destinationFor(item) {
  const id = String(item.id || '')
  if (item.category === 'research_synthesis' || id.startsWith('synthesis:')) {
    const sid = id.startsWith('synthesis:') ? id.slice('synthesis:'.length) : id
    return `/alpha-engine/syntheses/${encodeURIComponent(sid)}`
  }
  return `/alpha-engine/records/${encodeURIComponent(id)}`
}

/**
 * Unified Searchable Research Library — Boldly Simple, Mobile First.
 * Presents syntheses, supported findings, ruled-out ideas, and disagreements in one plain list.
 */
export default function LibraryTab() {
  const [searchParams, setSearchParams] = useSearchParams()
  const [q, setQ] = useState(() => searchParams.get('q') || '')
  const [status, setStatus] = useState(() => searchParams.get('status') || 'all')
  const [category, setCategory] = useState(() => searchParams.get('category') || 'all')

  const activePill = useMemo(() => {
    if (category === 'research_synthesis') return 'syntheses'
    if (category === 'contradiction') return 'disagreements'
    if (status === 'supported') return 'supported'
    if (status === 'negative_or_inconclusive') return 'negative_or_inconclusive'
    if (status === 'experimental') return 'experimental'
    return 'all'
  }, [status, category])

  const res = useSection(
    () => loadLibrary({ q, status, category, limit: 150 }),
    [q, status, category],
  )

  const syncParams = (next) => {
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

  const pickPill = (pill) => {
    if (pill === 'all') return syncParams({ status: 'all', category: 'all' })
    if (pill === 'syntheses') return syncParams({ status: 'all', category: 'research_synthesis' })
    if (pill === 'disagreements') return syncParams({ status: 'all', category: 'contradiction' })
    return syncParams({ status: pill, category: 'all' })
  }

  const data = res.data
  const facets = data?.facets ?? {}
  const items = useMemo(() => data?.items ?? [], [data])

  return (
    <div className="aep-ed" data-testid="alpha-engine-library">
      <header className="aep-ed-lead">
        <p className="rk-kicker">Research Library</p>
        <h2 className="rk-display-l">
          {data?.universe_total ? `${data.universe_total} published studies, including what failed.` : 'Every study and outcome.'}
        </h2>
        <p className="rk-dek">
          Search across discoveries, syntheses, disagreements, and ruled-out tests.
        </p>
      </header>

      <section className="aep-ed-section" aria-labelledby="lib-catalog-head">
        <SectionHead
          id="lib-catalog-head"
          title="All research records"
          action={
            <span className="aep-ed-links-inline">
              <Link to="/alpha-engine/graph">Knowledge graph</Link>
              <span aria-hidden="true"> · </span>
              <Link to="/alpha-engine/experiments">Pipeline</Link>
            </span>
          }
        />

        <div className="aep-ed-controls">
          <input
            type="search"
            aria-label="Search research library"
            className="aep-ed-search"
            value={q}
            onChange={(e) => syncParams({ q: e.target.value })}
            placeholder="Search topic, company, or test (e.g. momentum, VIX, AAPL)..."
          />
          <select
            aria-label="Filter by topic"
            className="aep-ed-select"
            value={category}
            onChange={(e) => syncParams({ category: e.target.value })}
          >
            {CATEGORY_OPTIONS.map(([val, lbl]) => (
              <option key={val} value={val}>{lbl}</option>
            ))}
          </select>
        </div>

        <div className="aep-ed-switch" role="group" aria-label="Filter study outcomes">
          {VIEW_FILTERS.map(([val, lbl]) => (
            <button
              key={val}
              type="button"
              className={`aep-ed-switch__btn${activePill === val ? ' is-active' : ''}`}
              aria-pressed={activePill === val}
              onClick={() => pickPill(val)}
            >
              {lbl}
            </button>
          ))}
        </div>

        {res.status === 'loading' ? <div className="aep-skeleton" aria-hidden="true" /> : null}
        {res.status === 'error' ? <p className="rk-prose">Research library is temporarily unreachable.</p> : null}
        {res.status === 'ready' && !items.length ? (
          <p className="rk-prose">
            No matching studies found.{' '}
            {(q || status !== 'all' || category !== 'all') ? (
              <button type="button" className="aep-ed-reset" onClick={() => syncParams({ q: '', status: 'all', category: 'all' })}>
                Show all studies
              </button>
            ) : null}
          </p>
        ) : null}

        {items.length ? (
          <ul className="aep-ed-list">
            {items.map((item) => {
              const st = String(item.status || 'experimental').toLowerCase()
              const sub = item.hypothesis && item.hypothesis !== item.title ? item.hypothesis : item.methodology
              return (
                <li key={item.id} className="aep-ed-row">
                  <div className="aep-ed-row__main">
                    <p className="aep-ed-row__meta">
                      {String(item.category || '').replace(/_/g, ' ')}
                      {item.horizon_sessions ? ` · ${formatHorizonPlain(item.horizon_sessions)}` : ''}
                    </p>
                    <h3 className="aep-ed-row__title">
                      <Link to={destinationFor(item)}>{tidyNumbers(cleanScientificCopy(item.title))}</Link>
                    </h3>
                    {sub ? <p className="aep-ed-row__body">{tidyNumbers(cleanScientificCopy(sub))}</p> : null}
                    <details className="aep-ed-details-inline">
                      <summary>Method &amp; limits</summary>
                      {item.methodology ? <p className="rk-meta">{cleanScientificCopy(item.methodology)}</p> : null}
                      {Array.isArray(item.limitations) && item.limitations.length ? (
                        <ul className="aep-ed-bullets">
                          {item.limitations.map((lim, i) => <li key={i} className="rk-meta">{cleanScientificCopy(lim)}</li>)}
                        </ul>
                      ) : null}
                      <p className="rk-meta">
                        Record <code>{item.id}</code>
                        {item.dataset ? <> · Dataset <code>{item.dataset}</code></> : null}
                      </p>
                    </details>
                  </div>
                  <span className={statusClass(st, item.category)}>
                    {item.category === 'contradiction' ? 'Disagreement' : (STATUS_PLAIN[st] ?? item.status)}
                  </span>
                </li>
              )
            })}
          </ul>
        ) : null}
      </section>

      {data ? (
        <footer className="aep-ed-foot">
          <details className="aep-ed-details">
            <summary>Library summary &amp; holdout governance</summary>
            <p className="rk-meta">
              Showing {items.length} of {data.total ?? items.length} matching records
              {facets.negative_or_inconclusive != null ? ` · ${facets.negative_or_inconclusive} did not hold up or remain inconclusive` : ''}
              {' · '}Holdout used: <code>{String(data.governance?.holdout_used ?? false)}</code>
            </p>
          </details>
        </footer>
      ) : null}
    </div>
  )
}

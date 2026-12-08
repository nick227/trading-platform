import { useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { SectionHead, tidyNumbers } from '../../ui/research/kit'
import { useSection } from './useSection'
import { cleanScientificCopy, formatHorizonPlain, loadEvidence, loadLibrary, statusLabel } from './data'
import { shortDate } from './parts'

const STATUS_FILTERS = [
  ['all', 'All'],
  ['negative_or_inconclusive', 'Negative & Inconclusive'],
  ['supported', 'Supported'],
  ['experimental', 'Inconclusive'],
  ['calibration', 'Measured'],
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
  ['price_range', 'Price ranges'],
  ['forward_strategy', 'Forward strategy checks'],
  ['base_rates', 'Base rates'],
  ['lab_experiment', 'Lab runs'],
  ['closed_path', 'Closed paths'],
  ['unresolved_question', 'Open questions'],
]

const num = (x, d = 3) => (typeof x === 'number' && Number.isFinite(x) ? x.toFixed(d) : '—')

/**
 * How the lab works, from the evidence payload (moved from the retired Evidence page, P8): the holdout lock, spent
 * holdout periods, the pre-registered directional tests side by side, data quality and stated limitations.
 */
function LabRules() {
  const res = useSection(loadEvidence, [])
  const d = res.data
  if (!d) return null
  const h = d.holdoutGovernance
  const q = d.dataQuality
  const hyps = (d.findings ?? []).filter((f) => f.category === 'directional_hypothesis')
  return (
    <details className="aep-ed-details">
      <summary>Lab rules, directional tests and data quality</summary>
      <ul className="aep-ed-bullets">
        {h ? <li className="rk-meta">Unseen-data lock from {h.lock_from}: {String(h.policy).replace(/_/g, ' ')}; analysts' access: {h.agent_holdout_access}.</li> : null}
        {h?.spent_periods?.length ? <li className="rk-meta">Locked periods already used: {h.spent_periods.map((p) => `${p.period} (${p.scenario_id})`).join(', ')}</li> : null}
        {q ? <li className="rk-meta">Data: {q.source}; {q.sessions} sessions ({q.first} – {q.last}); {q.missing_sessions_vs_independent_calendar} missing against an independent calendar; {q.delisted_in_window} delisted stocks kept.</li> : null}
        {d.session ? <li className="rk-meta">Evidence through {shortDate(d.session)} · {d.contract}</li> : null}
        {(d.limitations ?? []).map((line) => <li key={line} className="rk-meta">{line}</li>)}
      </ul>
      {hyps.length ? (
        <div className="aep-scroll">
          <table className="tl-table">
            <caption className="aep-h4">Pre-registered directional tests (Holm-adjusted)</caption>
            <thead>
              <tr>
                <th scope="col">Test</th>
                <th scope="col" className="r">Horizon</th>
                <th scope="col" className="r">Periods</th>
                <th scope="col" className="r">Rank IC</th>
                <th scope="col" className="r">Smallest detectable</th>
                <th scope="col" className="r">p (Holm)</th>
              </tr>
            </thead>
            <tbody>
              {hyps.map((x) => (
                <tr key={x.id}>
                  <td><Link to={`/alpha-engine/records/${encodeURIComponent(x.id)}`}>{x.title}</Link></td>
                  <td className="r rk-num">{x.horizon_sessions}d</td>
                  <td className="r rk-num">{x.sample?.nonoverlapping_dates ?? '—'}</td>
                  <td className="r rk-num">{num(x.metrics?.rank_ic)}</td>
                  <td className="r rk-num">{num(x.metrics?.min_detectable_ic_80pct_power)}</td>
                  <td className="r rk-num">{num(x.metrics?.p_holm, 2)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}
    </details>
  )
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
        <h2 className="rk-display-l">Research</h2>
        <p className="rk-dek">
          Every test, experiment, disagreement, open question and ruled-out idea: {data?.universe_total ?? items.length} records, {facets.negative_or_inconclusive ?? 0} of them negative or inconclusive.
        </p>
      </header>

      <section className="aep-ed-section" aria-labelledby="library-head">
        <SectionHead id="library-head" title="Records" />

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
              {CATEGORY_FILTERS.map(([val, lbl]) => {
                const n = facets.by_category?.[val]
                return <option key={val} value={val}>{n != null ? `${lbl} (${n})` : lbl}</option>
              })}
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
                        {statusLabel(st)}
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

      <footer className="aep-ed-foot">
        <LabRules />
      </footer>
    </div>
  )
}

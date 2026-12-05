import { useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { useSection } from './useSection'
import { cleanScientificCopy, loadLibrary } from './data'
import { Chip, Details, Section, Stats, TabIntro } from './parts'

const STATUS_FILTERS = [
  ['all', 'All statuses'],
  ['negative_or_inconclusive', 'Negative & Inconclusive'],
  ['supported', 'Supported'],
  ['calibration', 'Calibration'],
  ['experimental', 'Experimental / Open'],
  ['closed', 'Closed paths'],
]

const CATEGORY_FILTERS = [
  ['all', 'All categories'],
  ['empirical_discovery', 'Discoveries'],
  ['directional_hypothesis', 'Directional tests'],
  ['price_range', 'Price ranges'],
  ['base_rates', 'Base rates'],
  ['lab_experiment', 'Lab runs'],
  ['commissioned_experiment', 'Commissioned'],
  ['multi_horizon_study', 'Multi-horizon'],
  ['fundamental_study', 'Fundamentals'],
  ['macro_study', 'Macro regimes'],
  ['closed_path', 'Closed paths'],
  ['unresolved_question', 'Open questions'],
]

const DATASET_FILTERS = [
  ['all', 'All datasets'],
  ['pit_v4', 'pit_v4 (stocks)'],
  ['sandbox_v1', 'sandbox_v1 (macro)'],
  ['sec_edgar_xbrl', 'SEC EDGAR XBRL'],
  ['alfred_macro_vintages', 'ALFRED vintages'],
  ['live_session_bars', 'Live session bars'],
]

const STATUS_TONE = {
  supported: 'pos',
  calibration: 'accent',
  experimental: 'warn',
  queued: 'accent',
  running: 'accent',
  unsupported: 'muted',
  not_supported: 'muted',
  closed: 'muted',
}

const STATUS_TEXT = {
  supported: 'Supported',
  calibration: 'Calibration',
  experimental: 'Being tested',
  queued: 'Queued',
  running: 'Running',
  unsupported: 'No edge',
  not_supported: 'No edge',
  closed: 'Closed',
}

function formatStatBadges(metrics = {}) {
  const badges = []
  if (typeof metrics.t_nw === 'number') badges.push(`NW t ${metrics.t_nw.toFixed(2)}`)
  if (typeof metrics.ic_t_nw === 'number') badges.push(`NW t ${metrics.ic_t_nw.toFixed(2)}`)
  if (typeof metrics.t_stat === 'number') badges.push(`t ${metrics.t_stat.toFixed(2)}`)
  if (typeof metrics.p_holm === 'number') badges.push(`Holm p ${metrics.p_holm.toFixed(4)}`)
  if (typeof metrics.rank_ic === 'number') badges.push(`Rank IC ${metrics.rank_ic.toFixed(4)}`)
  if (typeof metrics.coverage80 === 'number') badges.push(`80% cov ${(metrics.coverage80 * 100).toFixed(1)}%`)
  if (typeof metrics.interval_score === 'number') badges.push(`IS ${metrics.interval_score.toFixed(4)}`)
  if (typeof metrics.effect === 'number') badges.push(`Effect ${metrics.effect.toFixed(4)}`)
  return badges.slice(0, 4)
}

/**
 * Unified Searchable Research Library (Req #2):
 * Spans every published finding, empirical discovery, commissioned run, lab test,
 * closed path, and unresolved question — giving first-class visibility to negative results.
 */
export default function LibraryTab() {
  const [searchParams, setSearchParams] = useSearchParams()
  const [q, setQ] = useState(() => searchParams.get('q') || '')
  const [status, setStatus] = useState(() => searchParams.get('status') || 'all')
  const [category, setCategory] = useState(() => searchParams.get('category') || 'all')
  const [dataset, setDataset] = useState(() => searchParams.get('dataset') || 'all')
  const [expandedId, setExpandedId] = useState(null)

  const res = useSection(
    () => loadLibrary({ q, status, category, dataset, limit: 150 }),
    [q, status, category, dataset],
  )

  const updateFilter = (next) => {
    const merged = { q, status, category, dataset, ...next }
    if (next.q !== undefined) setQ(next.q)
    if (next.status !== undefined) setStatus(next.status)
    if (next.category !== undefined) setCategory(next.category)
    if (next.dataset !== undefined) setDataset(next.dataset)
    const p = new URLSearchParams()
    if (merged.q?.trim()) p.set('q', merged.q.trim())
    if (merged.status && merged.status !== 'all') p.set('status', merged.status)
    if (merged.category && merged.category !== 'all') p.set('category', merged.category)
    if (merged.dataset && merged.dataset !== 'all') p.set('dataset', merged.dataset)
    setSearchParams(p, { replace: true })
  }

  const data = res.data
  const facets = data?.facets ?? {}
  const items = useMemo(() => data?.items ?? [], [data])

  return (
    <div data-testid="alpha-engine-library">
      <TabIntro
        question="What has Alpha Engine tested and published?"
        value={String(data?.universe_total ?? items.length)}
        answer="scientific records indexed across discoveries, directional checks, calibrations, negative outcomes, and open questions."
      >
        <span>Negative findings indexed: <strong className="tl-num">{facets.negative_or_inconclusive ?? 0}</strong></span>
        <span>Zero holdout access enforced</span>
      </TabIntro>

      {data ? (
        <Stats
          cols={4}
          items={[
            ['Matching records', String(data.total ?? items.length), `of ${data.universe_total ?? items.length} published`],
            ['Negative / Inconclusive', String(facets.negative_or_inconclusive ?? 0), 'transparently published failures & closed paths'],
            ['Supported', String(facets.by_status?.supported ?? 0), 'passed Holm multiple-testing gates'],
            ['Experimental / Open', String(facets.by_status?.experimental ?? 0), 'tentative patterns & open questions'],
          ]}
        />
      ) : null}

      <Section
        id="research-library-catalog"
        title="Unified Research Library"
        lede="Search every empirical test across stocks, macro vintages, SEC filings, and commissioned investigations."
      >
        {() => (
          <>
            <div className="aep-lib-toolbar">
              <label className="aep-lib-search">
                <span className="tl-small tl-muted">Search hypothesis, ticker, ID, or family</span>
                <input
                  type="search"
                  aria-label="Search research library"
                  className="aep-lib-input"
                  value={q}
                  onChange={(e) => updateFilter({ q: e.target.value })}
                  placeholder="e.g. momentum, VIX, AAPL, H01, knn_conformal..."
                />
              </label>
              <label className="aep-lib-select-wrap">
                <span className="tl-small tl-muted">Dataset</span>
                <select
                  aria-label="Filter by dataset"
                  className="aep-lib-select"
                  value={dataset}
                  onChange={(e) => updateFilter({ dataset: e.target.value })}
                >
                  {DATASET_FILTERS.map(([val, lbl]) => <option key={val} value={val}>{lbl}</option>)}
                </select>
              </label>
              {(q || status !== 'all' || category !== 'all' || dataset !== 'all') ? (
                <button
                  type="button"
                  className="aep-filter-pill"
                  onClick={() => updateFilter({ q: '', status: 'all', category: 'all', dataset: 'all' })}
                >
                  Reset filters
                </button>
              ) : null}
            </div>

            <div className="aep-filters" role="group" aria-label="Filter research records">
              <div className="aep-filter-row">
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
              <div className="aep-filter-row">
                {CATEGORY_FILTERS.map(([val, lbl]) => (
                  <button
                    key={val}
                    type="button"
                    className={`aep-filter-pill${category === val ? ' is-active' : ''}`}
                    onClick={() => updateFilter({ category: val })}
                  >
                    {lbl}
                    {val !== 'all' && facets.by_category?.[val] != null ? ` (${facets.by_category[val]})` : ''}
                  </button>
                ))}
              </div>
            </div>

            {res.status === 'loading' ? <div className="aep-skeleton" aria-hidden="true" /> : null}
            {res.status === 'error' ? <p className="tl-muted">Research library service is temporarily unavailable.</p> : null}

            {res.status === 'ready' && !items.length ? (
              <p className="tl-muted">No published research records match your current search or filter criteria.</p>
            ) : null}

            {items.length ? (
              <div className="aep-lib-list">
                {items.map((item) => {
                  const isOpen = expandedId === item.id
                  const badges = formatStatBadges(item.metrics)
                  const st = String(item.status || 'experimental').toLowerCase()
                  return (
                    <article key={item.id} className={`aep-lib-item aep-lib-item--${st}`}>
                      <div className="aep-lib-item__head">
                        <div className="aep-lib-item__chips">
                          <Chip tone={STATUS_TONE[st] || 'muted'}>{STATUS_TEXT[st] || item.status}</Chip>
                          <span className="aep-meta-tag">{String(item.category || '').replace(/_/g, ' ')}</span>
                          {item.dataset ? <code className="aep-meta-code">{item.dataset}</code> : null}
                          {item.horizon_sessions ? <span className="aep-meta-tag">{item.horizon_sessions} trading days</span> : null}
                        </div>
                        <div className="aep-lib-item__actions">
                          <Link className="aep-compact-list__action" to={`/alpha-engine/records/${encodeURIComponent(item.id)}`}>Open dossier →</Link>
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

                      <h3 className="aep-lib-item__title">{cleanScientificCopy(item.title)}</h3>
                      {item.hypothesis && item.hypothesis !== item.title ? (
                        <p className="aep-lib-item__hyp">{cleanScientificCopy(item.hypothesis)}</p>
                      ) : null}

                      {badges.length ? (
                        <div className="aep-lib-badges">
                          {badges.map((b) => <span key={b} className="aep-stat-badge tl-num">{b}</span>)}
                        </div>
                      ) : null}

                      {isOpen ? (
                        <div className="aep-lib-drawer">
                          <p className="tl-small"><strong>Record ID:</strong> <code>{item.id}</code> · <strong>Source:</strong> <code>{item.source_ref ?? '—'}</code></p>
                          {item.methodology ? <p className="tl-small"><strong>Methodology:</strong> {cleanScientificCopy(item.methodology)}</p> : null}
                          {Array.isArray(item.limitations) && item.limitations.length ? (
                            <ul className="aep-lib-limits">
                              {item.limitations.map((lim, i) => <li key={i} className="tl-small tl-muted">{cleanScientificCopy(lim)}</li>)}
                            </ul>
                          ) : null}
                        </div>
                      ) : null}
                    </article>
                  )
                })}
              </div>
            ) : null}
          </>
        )}
      </Section>

      {data ? (
        <Details>
          <p className="tl-small tl-muted">Contract: <code>{data.contract}</code> · Holdout used: <code>{String(data.governance?.holdout_used ?? false)}</code></p>
        </Details>
      ) : null}
    </div>
  )
}

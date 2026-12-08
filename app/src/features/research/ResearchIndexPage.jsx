import { useEffect, useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import pageTitleService from '../../services/pageTitleService'
import { AnalystMark, Teaser, isEquitySymbol } from '../../ui/research/kit'
import { listPublications } from './researchApi'
import { profilePath } from '../community/paths'
import { ANALYSTS } from '../../ui/research/analysts'


const PAGE_SIZE = 24

/** Every published finding, newest first, filterable by analyst with bounded pagination. */
export default function ResearchIndexPage() {
  const [params, setParams] = useSearchParams()
  const handle = params.get('analyst') || null
  const symbol = (params.get('symbol') || '').trim().toUpperCase() || null
  const [state, setState] = useState({ status: 'loading', items: [], hasMore: false, loadingMore: false })
  useEffect(() => { pageTitleService.setTitle('Research') }, [])
  useEffect(() => {
    let live = true
    setState(s => ({ ...s, status: 'loading', hasMore: false }))
    Promise.resolve().then(() => listPublications({ limit: PAGE_SIZE, offset: 0, ...(handle ? { handle } : {}), ...(symbol ? { symbol } : {}) }))
      .then(items => {
        if (!live) return
        const list = Array.isArray(items) ? items : []
        setState({ status: 'ready', items: list, hasMore: list.length === PAGE_SIZE, loadingMore: false })
      })
      .catch(() => { if (live) setState({ status: 'error', items: [], hasMore: false, loadingMore: false }) })
    return () => { live = false }
  }, [handle, symbol])
  const loadMore = () => {
    if (state.loadingMore || !state.hasMore) return
    setState(s => ({ ...s, loadingMore: true }))
    Promise.resolve().then(() => listPublications({ limit: PAGE_SIZE, offset: state.items.length, ...(handle ? { handle } : {}), ...(symbol ? { symbol } : {}) }))
      .then(items => {
        const next = Array.isArray(items) ? items : []
        setState(s => {
          const seen = new Set(s.items.map(x => x.id))
          const merged = [...s.items, ...next.filter(x => !seen.has(x.id))]
          return { status: 'ready', items: merged, hasMore: next.length === PAGE_SIZE, loadingMore: false }
        })
      })
      .catch(() => setState(s => ({ ...s, loadingMore: false })))
  }
  const [lead, ...rest] = state.items
  const pick = h => setParams(current => {
    const next = new URLSearchParams(current)
    if (h) next.set('analyst', h); else next.delete('analyst')
    return next
  }, { replace: true })
  const clearSymbol = () => setParams(current => { const next = new URLSearchParams(current); next.delete('symbol'); return next }, { replace: true })
  const analystName = useMemo(() => ANALYSTS.find(([h]) => h === handle)?.[1], [handle])

  return (
    <main className="rk-page" data-testid="research-index">
      <header className="rk-index-head">
        <h1 className="rk-display-xl">Research</h1>
        <p className="rk-dek">Findings from TradeLoom’s eight AI analysts. Each cites its evidence and states what it does not show; corrections stay on the record.</p>
        <nav className="rk-index-nav" aria-label="Research">
          <Link className="rk-link" to="/analysts">Meet the analysts</Link>
          <Link className="rk-link" to="/research/calendar">Upcoming research</Link>
          <Link className="rk-link" to="/research/accuracy">Analyst track record</Link>
        </nav>
      </header>
      <div className="rk-filter" role="group" aria-label="Filter by analyst">
        <button type="button" aria-pressed={!handle} onClick={() => pick(null)}>All analysts</button>
        {ANALYSTS.map(([h, name]) => (
          <button key={h} type="button" aria-pressed={handle === h} onClick={() => pick(h)}>
            <AnalystMark handle={h} name={name} size="sm" />{name}
          </button>
        ))}
      </div>
      {symbol ? <p className="rk-meta rk-index__scope">
        About {isEquitySymbol(symbol) ? <Link className="rk-link" to={`/assets/${encodeURIComponent(symbol)}`}>{symbol}</Link> : <span>{symbol}</span>}
        {' · '}<button type="button" className="rk-link" onClick={clearSymbol}>All stocks</button>
      </p> : null}
      {analystName ? <p className="rk-meta"><Link className="rk-link" to={profilePath(handle)}>{analystName}’s profile, outlook and track record →</Link></p> : null}
      {state.status === 'loading' && !state.items.length ? <p className="rk-meta" role="status">Loading research…</p> : null}
      {state.status === 'error' ? <p className="rk-empty">Research could not load. Try again in a moment.</p> : null}
      {state.status === 'ready' && !lead ? <p className="rk-empty">{[analystName ? `${analystName} has not published a finding` : 'No findings have been published', symbol ? ` about ${symbol}` : '', ' yet.'].join('')}</p> : null}
      {lead ? (
        <>
          <div className="rk-index__lead"><Teaser item={lead} variant="lead" /></div>
          {rest.length > 0 && <div className="rk-grid rk-index__rest">{rest.map(item => <Teaser key={item.id} item={item} variant="standard" />)}</div>}
          {state.hasMore ? (
            <p className="rk-meta" style={{ marginTop: '24px' }}>
              <button type="button" className="rk-btn" disabled={state.loadingMore} onClick={loadMore}>
                {state.loadingMore ? 'Loading…' : 'Load older publications'}
              </button>
            </p>
          ) : null}
        </>
      ) : null}
    </main>
  )
}

import { useEffect, useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import pageTitleService from '../../services/pageTitleService'
import { AnalystMark, Teaser } from '../../ui/research/kit'
import { listPublications } from './researchApi'
import { profilePath } from '../community/paths'

const ANALYSTS = Object.freeze([
  ['evelyn', 'Evelyn'], ['marcus', 'Marcus'], ['julian', 'Julian'], ['claire', 'Claire'],
  ['adrian', 'Adrian'], ['maya', 'Maya'], ['victor', 'Victor'], ['eleanor', 'Eleanor']
])

/** Every published finding, newest first, filterable by analyst. */
export default function ResearchIndexPage() {
  const [params, setParams] = useSearchParams()
  const handle = params.get('analyst') || null
  const symbol = (params.get('symbol') || '').trim().toUpperCase() || null
  const [state, setState] = useState({ status: 'loading', items: [] })
  useEffect(() => { pageTitleService.setTitle('Research') }, [])
  useEffect(() => {
    let live = true
    setState(s => ({ ...s, status: 'loading' }))
    Promise.resolve().then(() => listPublications({ limit: 40, ...(handle ? { handle } : {}), ...(symbol ? { symbol } : {}) }))
      .then(items => { if (live) setState({ status: 'ready', items: Array.isArray(items) ? items : [] }) })
      .catch(() => { if (live) setState({ status: 'error', items: [] }) })
    return () => { live = false }
  }, [handle, symbol])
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
        About <Link className="rk-link" to={`/assets/${encodeURIComponent(symbol)}`}>{symbol}</Link>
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
        </>
      ) : null}
    </main>
  )
}

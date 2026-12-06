import { useEffect, useState } from 'react'
import { alphaFetch } from '../../../api/services/alphaEngineService.js'
import '../../assets/stocks.css'

const normalize = symbol => String(symbol || '').trim().toUpperCase()
const list = data => Array.isArray(data) ? data : Array.isArray(data?.tickers) ? data.tickers : []
const companyName = item => item?.name || item?.companyName || item?.company_name || 'Company name unavailable'

/** Search is discovery only. The builder and server still validate tradability. */
export default function StockSelector({
  selected = [],
  supported = null,
  onSelect,
  onPick,
  label = 'Find a stock to automate',
  note = 'Finding a ticker does not confirm trading eligibility. Your account and the server validate symbols when you save the bot.'
}) {
  const [query, setQuery] = useState('')
  const [status, setStatus] = useState('idle')
  const [matches, setMatches] = useState([])
  useEffect(() => {
    const q = query.trim()
    if (q.length < 2) { setMatches([]); setStatus('idle'); return }
    let active = true
    // Typing cancels the previous search, waiting or in flight.
    const controller = new AbortController()
    const timer = setTimeout(() => {
      setStatus('loading')
      alphaFetch('/api/tickers?q=' + encodeURIComponent(q), { signal: controller.signal }).then(data => {
        if (!active) return
        setMatches(list(data).slice(0, 8))
        setStatus('ready')
      }).catch(() => {
        if (!active) return
        setStatus('error')
        setMatches([])
      })
    }, 180)
    return () => { active = false; clearTimeout(timer); controller.abort() }
  }, [query])
  const supportedSet = Array.isArray(supported) ? new Set(supported.map(normalize)) : null
  return <div className="tl-stock-selector">
    <label className="tl-stock-selector-label" htmlFor="tl-stock-selector-search">{label}</label>
    <div className="tl-directory-search">
      <svg viewBox="0 0 16 16" aria-hidden="true"><circle cx="7" cy="7" r="4.25" /><path d="M10.5 10.5 14 14" /></svg>
      <input id="tl-stock-selector-search" type="search" value={query}
        onChange={event => setQuery(event.target.value)}
        placeholder="Search company or symbol" autoComplete="off" />
    </div>
    {status === 'loading' && <p role="status" className="tl-small">Searching available symbols…</p>}
    {status === 'error' && <p role="alert" className="tl-small">Company search is unavailable. You can still enter a known symbol above.</p>}
    {status === 'ready' && matches.length === 0 && <p className="tl-small">No matching symbols were found.</p>}
    {matches.length > 0 && <ul className="tl-stock-selector-results" aria-label="Stock search results">
      {matches.map((item, index) => {
        const symbol = normalize(item.ticker || item.symbol || item.tkr)
        if (!symbol) return null
        const chosen = selected.includes(symbol)
        const allowed = !supportedSet || supportedSet.has(symbol)
        return <li key={symbol + index}>
          <button type="button" disabled={!allowed || chosen} onClick={() => {
            onSelect?.(symbol)
            onPick?.(item)
            setQuery(''); setMatches([]); setStatus('idle')
          }}>
            <strong>{symbol}</strong>
            <span>{companyName(item)}</span>
            <small>{chosen ? 'Selected' : allowed ? 'Add stock' : 'Not available for this paper account'}</small>
          </button>
        </li>
      })}
    </ul>}
    {note ? <p className="tl-small tl-muted">{note}</p> : null}
  </div>
}

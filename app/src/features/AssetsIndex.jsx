import { useEffect, useMemo, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { get } from '../api/client'
import { alphaFetch } from '../api/services/alphaEngineService.js'
import { PageIdentity } from '../components/content/ContentBlocks'
import StockDiscoveryPanel from './ai/StockDiscoveryPanel'
import { loadRecentSearches, saveRecentSearches, useDebounced } from './assets/utils.js'
import { discoveryRows, mergedSearch, quoteMap, rowSymbol, tickerList } from './assets/directoryModel.js'
import './assets/stocks.css'

export default function AssetsIndex() {
  const [params, setParams] = useSearchParams()
  const [query, setQuery] = useState(params.get('symbol') || params.get('q') || '')
  const [sector, setSector] = useState(params.get('sector') || 'all')
  const [recent, setRecent] = useState(() => loadRecentSearches())
  const [discovery, setDiscovery] = useState(null)
  const [discoveryError, setDiscoveryError] = useState(false)
  const [matches, setMatches] = useState([])
  const [searchState, setSearchState] = useState('idle')
  const [quotes, setQuotes] = useState({})
  const debounced = useDebounced(query, 120)
  const searching = debounced.trim().length > 0

  useEffect(() => {
    let live = true
    setDiscoveryError(false)
    get('/public/ai-stock-trader/discovery?limit=30')
      .then(data => { if (live) setDiscovery(data) })
      .catch(() => { if (live) setDiscoveryError(true) })
    return () => { live = false }
  }, [])

  useEffect(() => {
    const q = debounced.trim()
    if (!q) { setMatches([]); setSearchState('idle'); return undefined }
    let live = true
    setSearchState('loading')
    alphaFetch(`/api/tickers?q=${encodeURIComponent(q)}`)
      .then(data => {
        if (!live) return
        setMatches(tickerList(data))
        setSearchState('ready')
      })
      .catch(() => {
        if (!live) return
        setMatches([])
        setSearchState('error')
      })
    return () => { live = false }
  }, [debounced])

  const rows = useMemo(
    () => (searching ? mergedSearch(matches, discovery, debounced, sector) : discoveryRows(discovery, sector)),
    [searching, matches, discovery, debounced, sector]
  )
  const symbols = rows.map(rowSymbol).filter(Boolean).slice(0, 40).join(',')

  useEffect(() => {
    if (!symbols) return undefined
    let live = true
    alphaFetch(`/api/quotes?symbols=${encodeURIComponent(symbols)}`)
      .then(data => { if (live) setQuotes(current => ({ ...current, ...quoteMap(data) })) })
      .catch(() => {})
    return () => { live = false }
  }, [symbols])

  const chooseSector = next => {
    setSector(next)
    const qp = new URLSearchParams(params)
    if (!next || next === 'all') qp.delete('sector')
    else qp.set('sector', next)
    qp.delete('strategy')
    qp.delete('template')
    setParams(qp, { replace: true })
  }

  const remember = symbol => {
    setRecent(prev => {
      const next = [symbol, ...prev.filter(item => item !== symbol)].slice(0, 8)
      saveRecentSearches(next)
      return next
    })
  }

  const status = searching
    ? (searchState === 'idle' ? 'loading' : searchState)
    : (discovery ? 'ready' : discoveryError ? 'error' : 'loading')

  return (
    <main className="tl-page tl-stocks" data-testid="stocks-directory">
      <PageIdentity title="Stocks" />
      <div className="tl-directory-bar">
        <label className="tl-directory-search">
          <svg viewBox="0 0 16 16" aria-hidden="true"><circle cx="7" cy="7" r="4.25" /><path d="M10.5 10.5 14 14" /></svg>
          <span className="tl-visually-hidden">Search stocks</span>
          <input
            type="search"
            value={query}
            placeholder="Search company or symbol"
            onChange={event => setQuery(event.target.value)}
          />
        </label>
        {recent.length > 0 && (
          <div className="tl-stocks-recent" aria-label="Recent searches">
            {recent.map(symbol => (
              <button key={symbol} type="button" className="tl-btn tl-btn--quiet tl-btn--sm" onClick={() => setQuery(symbol)}>{symbol}</button>
            ))}
          </div>
        )}
      </div>
      <StockDiscoveryPanel
        rows={rows}
        sectors={discovery?.sectors || []}
        sector={sector}
        onSector={chooseSector}
        quotes={quotes}
        status={status}
        onOpen={remember}
      />
    </main>
  )
}

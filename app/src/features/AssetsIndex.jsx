import { useEffect, useState } from 'react'
import { get } from '../api/client'
import { PageIdentity } from '../components/content/ContentBlocks'
import { loadWatchlist, toggleWatchlist, saveWatchlist } from '../utils/watchlist'
import StockDiscoveryPanel from './ai/StockDiscoveryPanel'
import { useDebounced } from './assets/utils.js'
import './assets/stocks.css'

const GROUPS = [
  ['etf', 'Index ETFs'],
  ['stock', 'Stocks'],
  ['watchlist', 'Watchlist'],
  ['holdings', 'Holdings']
]

export default function AssetsIndex() {
  const [group, setGroup] = useState('etf')
  const [query, setQuery] = useState('')
  const [page, setPage] = useState(1)
  const [sort, setSort] = useState({ key: 'priority', dir: 'asc' })
  const [directory, setDirectory] = useState(null)
  const [status, setStatus] = useState('loading')
  const [watched, setWatched] = useState(() => loadWatchlist())
  const debounced = useDebounced(query, 120)

  useEffect(() => {
    const onWatch = event => setWatched(Array.isArray(event.detail) ? event.detail : loadWatchlist())
    window.addEventListener('watchlist:updated', onWatch)
    return () => window.removeEventListener('watchlist:updated', onWatch)
  }, [])

  const watchKey = group === 'watchlist' ? watched.join(',') : ''

  useEffect(() => {
    let live = true
    const q = debounced.trim()
    if (group === 'watchlist' && !q && watchKey.length === 0) {
      setDirectory({ items: [], total: 0, page: 1, pageSize: 20 })
      setStatus('ready')
      return undefined
    }
    setStatus('loading')
    const params = { page, sort: sort.key, dir: sort.dir }
    if (q) params.q = q
    else params.group = group
    if (group === 'watchlist') params.symbols = watchKey
    get('/stocks', params)
      .then(data => { if (live) { setDirectory(data); setStatus('ready') } })
      .catch(() => { if (live) setStatus('error') })
    return () => { live = false }
  }, [group, debounced, page, sort, watchKey])

  const chooseGroup = next => {
    setGroup(next)
    setPage(1)
  }

  const chooseSort = key => {
    setSort(prev => (
      prev.key === key ? { key, dir: prev.dir === 'asc' ? 'desc' : 'asc' } : { key, dir: key === 'name' || key === 'symbol' ? 'asc' : 'desc' }
    ))
    setPage(1)
  }

  const watch = symbol => {
    const next = toggleWatchlist(watched, symbol)
    saveWatchlist(next)
    setWatched(next)
  }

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
            onChange={event => { setQuery(event.target.value); setPage(1) }}
          />
        </label>
      </div>
      <div className="tl-segment" role="tablist" aria-label="Stocks">
        {GROUPS.map(([id, label]) => (
          <button key={id} type="button" role="tab" aria-selected={group === id} onClick={() => chooseGroup(id)}>{label}</button>
        ))}
      </div>
      <StockDiscoveryPanel
        rows={directory?.items || []}
        status={status}
        sort={sort}
        onSort={chooseSort}
        watched={watched}
        onWatch={watch}
        page={directory?.page || page}
        pageSize={directory?.pageSize || 20}
        total={directory?.total || 0}
        onPage={setPage}
      />
    </main>
  )
}

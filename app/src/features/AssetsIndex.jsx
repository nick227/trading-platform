import { useEffect, useState } from 'react'
import { useDebouncedValue } from '../hooks/useDebouncedValue'
import { get } from '../api/client'
import { PageIdentity } from '../components/content/ContentBlocks'
import { loadWatchlist, toggleWatchlist, saveWatchlist } from '../utils/watchlist'
import StockDiscoveryPanel from './ai/StockDiscoveryPanel'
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
  const [watchError, setWatchError] = useState(null)
  useEffect(() => {
    const handle = event => setWatchError(event.detail)
    window.addEventListener('watchlist:error', handle)
    return () => window.removeEventListener('watchlist:error', handle)
  }, [])
  const [watched, setWatched] = useState(() => loadWatchlist())

  useEffect(() => {
    const onWatch = event => setWatched(Array.isArray(event.detail) ? event.detail : loadWatchlist())
    window.addEventListener('watchlist:updated', onWatch)
    return () => window.removeEventListener('watchlist:updated', onWatch)
  }, [])

  const watchKey = group === 'watchlist' ? watched.join(',') : ''

  // Typing searches once it pauses; a newer search or filter cancels the request in flight.
  const needle = useDebouncedValue(query.trim())

  useEffect(() => {
    let live = true
    if (group === 'watchlist' && watchKey.length === 0) {
      setDirectory({ items: [], total: 0, page: 1, pageSize: 20 })
      setStatus('ready')
      return undefined
    }
    setStatus('loading')
    const params = { group, page, sort: sort.key, dir: sort.dir }
    if (needle) params.q = needle
    if (group === 'watchlist') params.symbols = watchKey
    const controller = new AbortController()
    get('/stocks', params, { signal: controller.signal })
      .then(data => { if (live) { setDirectory(data); setStatus('ready') } })
      .catch(() => { if (live) setStatus('error') })
    return () => { live = false; controller.abort() }
  }, [group, page, sort, watchKey, needle])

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
      {watchError && <p role="alert">{watchError}</p>}
      <label className="tl-stocks-search">
        <span className="tl-visually-hidden">Search stocks</span>
        <input type="search" value={query} placeholder="Search the catalog" onChange={event => { setQuery(event.target.value); setPage(1) }} />
      </label>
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

import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { useAuth } from '../../app/AuthProvider'
import { ContentState, PageIdentity } from '../../components/content/ContentBlocks'
import { loadFollowedProfiles, loadMySyncs, loadPublicProfiles, loadPublishedBuyLists } from './communityApi'
import CommunityCatalog from './CommunityCatalog'
import './community.css'

const GROUPS = [
  { id: 'all', label: 'All' },
  { id: 'rules', label: 'Rules' },
  { id: 'bots', label: 'Bots' },
  { id: 'lists', label: 'Lists' },
  { id: 'person', label: 'People' },
  { id: 'following', label: 'Following' }
]

const LIST_FILTERS = [
  { id: 'all', label: 'All lists' },
  { id: 'buy', label: 'Buy' },
  { id: 'sell', label: 'Sell' },
  { id: 'trade', label: 'Trade' },
  { id: 'grab', label: 'Grab bags' }
]

function Segment({ label, value, onChange, items }) {
  return (
    <div className="tl-segment" role="tablist" aria-label={label}>
      {items.map(item => (
        <button key={item.id} type="button" role="tab" aria-selected={value === item.id} onClick={() => onChange(item.id)}>
          {item.label}
        </button>
      ))}
    </div>
  )
}

export default function ProfilesDirectoryPage() {
  const { user } = useAuth()
  const [params] = useSearchParams()
  const symbol = (params.get('symbol') || '').trim().toUpperCase() || null
  const requested = params.get('group')
  const [group, setGroup] = useState(GROUPS.some(item => item.id === requested) ? requested : 'all')
  const [listFilter, setListFilter] = useState('all')
  const [sort, setSort] = useState('return')
  const [query, setQuery] = useState('')
  const [followedIds, setFollowedIds] = useState([])
  const [syncedHandles, setSyncedHandles] = useState([])
  const [state, setState] = useState({ status: 'loading', profiles: [], following: [], error: null })

  const load = useCallback(async () => {
    setState(curr => ({ ...curr, status: 'loading', error: null }))
    try {
      const directory = await loadPublicProfiles()
      const lists = await loadPublishedBuyLists().catch(() => ({ buyLists: [] }))
      let following = []
      let syncs = []
      if (user) {
        following = (await loadFollowedProfiles())?.profiles ?? []
        syncs = (await loadMySyncs().catch(() => ({ syncs: [] })))?.syncs ?? []
      }
      const handles = syncs.map(sync => sync.handle)
      const followedHandles = new Set(following.map(profile => profile.handle))
      const syncedPeople = syncs.filter(sync => !followedHandles.has(sync.handle)).map(sync => ({
        id: `sync-${sync.handle}`,
        handle: sync.handle,
        displayName: sync.displayName,
        headline: sync.headline,
        profileKind: 'agent',
        synced: true
      }))
      setFollowedIds(following.map(profile => profile.id))
      setSyncedHandles(handles)
      setState({ status: 'ready', profiles: directory?.profiles ?? [], following: [...following, ...syncedPeople], buyLists: lists?.buyLists ?? [], error: null })
    } catch (err) {
      setState({
        status: 'error',
        profiles: [],
        following: [],
        error: err.serverMessage || err.message || 'Could not load profiles.'
      })
    }
  }, [user])

  useEffect(() => { load() }, [load])

  const catalogKind = group === 'rules' ? 'rule' : group === 'bots' ? 'bot' : group === 'lists' ? 'list' : group === 'person' ? 'person' : group === 'following' ? 'following' : 'all'
  const profileRows = group === 'following' ? state.following : state.profiles
  const visibleLists = useMemo(() => {
    const needle = query.trim().toLowerCase()
    return (state.buyLists ?? []).filter(list => {
      const kind = list.publisherKind === 'site' ? 'grab' : (list.listKind || 'buy')
      const matchesKind = listFilter === 'all' || kind === listFilter
      return matchesKind && (!needle || `${list.name} ${list.description} ${list.author}`.toLowerCase().includes(needle))
    })
  }, [listFilter, query, state.buyLists])

  const groups = user ? GROUPS : GROUPS.filter(item => item.id !== 'following')

  return (
    <main className="tl-page" data-testid="profiles-directory-page">
      <PageIdentity title="Community" action={user ? <Link to="/agents/new" className="tl-btn tl-btn--primary tl-btn--sm">New agent</Link> : null} />

      <div className="tl-directory-bar">
        <label className="tl-directory-search">
          <svg viewBox="0 0 16 16" aria-hidden="true"><circle cx="7" cy="7" r="4.25" /><path d="M10.5 10.5 14 14" /></svg>
          <span className="tl-visually-hidden">Search Community</span>
          <input
            type="search"
            value={query}
            placeholder="Search Community"
            onChange={event => setQuery(event.target.value)}
          />
        </label>
        <Segment label="Community" value={group} onChange={setGroup} items={groups} />
        {state.status === 'ready' && group === 'lists' && (
          <Segment label="List types" value={listFilter} onChange={setListFilter} items={LIST_FILTERS} />
        )}
      </div>

      {state.status === 'loading' && <p role="status">Loading profiles…</p>}
      {state.status === 'error' && (
        <ContentState title="Directory unavailable" description={state.error} tone="error">
          <button type="button" className="tl-btn tl-btn--sm" onClick={load}>Retry</button>
        </ContentState>
      )}
      {state.status === 'ready' && (
        <CommunityCatalog
          kind={catalogKind}
          query={query}
          symbol={symbol}
          profiles={profileRows}
          lists={group === 'lists' || group === 'all' ? visibleLists : []}
          user={user}
          followedIds={followedIds}
          syncedHandles={syncedHandles}
          onUnsync={handle => {
            setSyncedHandles(current => current.filter(item => item !== handle))
            setState(current => ({ ...current, following: current.following.filter(profile => profile.handle !== handle || !String(profile.id).startsWith('sync-')) }))
          }}
          sort={sort}
          onSort={setSort}
          onFollow={(id, next) => setFollowedIds(current => next ? [...current, id] : current.filter(item => item !== id))}
        />
      )}
    </main>
  )
}

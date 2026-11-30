import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { useAuth } from '../../app/AuthProvider'
import { ContentState, PageIdentity } from '../../components/content/ContentBlocks'
import { loadFollowedProfiles, loadPublicProfiles, loadPublishedBuyLists } from './communityApi'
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

const SORTS = [
  { id: 'return', label: 'Return' },
  { id: 'name', label: 'Name' }
]

const LIST_FILTERS = [
  { id: 'all', label: 'All lists' },
  { id: 'buy', label: 'Buy Lists' },
  { id: 'sell', label: 'Sell Lists' },
  { id: 'trade', label: 'Trade Lists' },
  { id: 'grab', label: 'Grab Bags' }
]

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
  const [state, setState] = useState({ status: 'loading', profiles: [], following: [], error: null })

  const load = useCallback(async () => {
    setState(curr => ({ ...curr, status: 'loading', error: null }))
    try {
      const directory = await loadPublicProfiles()
      const lists = await loadPublishedBuyLists().catch(() => ({ buyLists: [] }))
      let following = []
      if (user) following = (await loadFollowedProfiles())?.profiles ?? []
      setFollowedIds(following.map(profile => profile.id))
      setState({ status: 'ready', profiles: directory?.profiles ?? [], following, buyLists: lists?.buyLists ?? [], error: null })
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
      <PageIdentity
        title="Community"
        description="Rules, bots, lists, and people."
        action={user ? <Link to="/buy-lists/new" className="tl-btn tl-btn--sm">Create list</Link> : null}
      />

      <div className="tl-directory-tools">
        <label className="tl-studio-field tl-directory-search">
          <span className="tl-visually-hidden">Search Community</span>
          <input
            type="search"
            value={query}
            placeholder="Search rules, bots, lists, or people"
            onChange={event => setQuery(event.target.value)}
          />
        </label>
        <div className="tl-filter-tabs" role="tablist" aria-label="Community">
          {groups.map(item => (
            <button
              key={item.id}
              type="button"
              role="tab"
              aria-selected={group === item.id}
              className={`tl-btn tl-btn--sm ${group === item.id ? '' : 'tl-btn--secondary'}`}
              onClick={() => setGroup(item.id)}
            >
              {item.label}
            </button>
          ))}
        </div>
        <div className="tl-filter-tabs" role="group" aria-label="Sort">
          {SORTS.map(item => (
            <button key={item.id} type="button" className={`tl-btn tl-btn--sm ${sort === item.id ? '' : 'tl-btn--secondary'}`} aria-pressed={sort === item.id} onClick={() => setSort(item.id)}>{item.label}</button>
          ))}
        </div>
      </div>
      <p className="tl-small tl-muted">Return sorts by a published test or a recorded paper result. A list proposal is not a return, so lists stay at the end.</p>

      {state.status === 'loading' && <p role="status">Loading profiles…</p>}
      {state.status === 'error' && (
        <ContentState title="Directory unavailable" description={state.error} tone="error">
          <button type="button" className="tl-btn tl-btn--sm" onClick={load}>Retry</button>
        </ContentState>
      )}
      {state.status === 'ready' && group === 'lists' && (
        <div className="tl-filter-tabs" role="tablist" aria-label="List types">
          {LIST_FILTERS.map(item => (
            <button key={item.id} type="button" role="tab" aria-selected={listFilter === item.id} className={`tl-btn tl-btn--sm ${listFilter === item.id ? '' : 'tl-btn--secondary'}`} onClick={() => setListFilter(item.id)}>{item.label}</button>
          ))}
        </div>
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
          sort={sort}
          onFollow={(id, next) => setFollowedIds(current => next ? [...current, id] : current.filter(item => item !== id))}
        />
      )}
    </main>
  )
}

import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { useAuth } from '../../app/AuthProvider'
import { ContentState } from '../../components/content/ContentBlocks'
import { loadPlatformBots } from '../platformBots/platformBotsApi'
import { loadPublicStrategies } from '../strategies/strategiesApi'
import { loadFollowedProfiles, loadPublicProfiles, loadPublishedBuyLists } from './communityApi'
import CommunityCatalog from './CommunityCatalog'
import CommunityNetwork from './CommunityNetwork'
import './community.css'

const TABS = [
  { id: 'network', label: 'Research network' },
  { id: 'people', label: 'People' },
  { id: 'agents', label: 'Agents' },
  { id: 'rules', label: 'Rules' },
  { id: 'lists', label: 'Lists' }
]

const LIST_FILTERS = [
  { id: 'all', label: 'All lists' },
  { id: 'buy', label: 'Buy' },
  { id: 'sell', label: 'Sell' },
  { id: 'trade', label: 'Trade' },
  { id: 'grab', label: 'Grab bags' }
]

const FOLLOWING_FILTERS = [
  { id: 'all', label: 'All' },
  { id: 'following', label: 'Following' }
]

const SEARCH_COPY = {
  people: 'Search people, handles, or symbols',
  agents: 'Search agents or symbols',
  rules: 'Search rules or symbols',
  lists: 'Search lists, symbols, or authors'
}

const DESC_DEFAULT_COLUMNS = new Set(['amount', 'trades', 'lastActivity'])

function normalizeInitialTab(requested) {
  if (requested === 'people' || requested === 'person') return 'people'
  if (requested === 'agents' || requested === 'bots') return 'agents'
  if (requested === 'rules') return 'rules'
  if (requested === 'lists') return 'lists'
  if (requested === 'following') return 'people'
  return 'network'
}

function Segment({ label, value, onChange, items, disabled = false, title = undefined }) {
  return (
    <div
      className={`tl-segment${disabled ? ' tl-segment--disabled' : ''}`}
      role="tablist"
      aria-label={label}
      aria-disabled={disabled || undefined}
      title={title}
    >
      {items.map(item => (
        <button
          key={item.id}
          type="button"
          role="tab"
          disabled={disabled}
          aria-selected={!disabled && value === item.id}
          onClick={() => { if (!disabled) onChange(item.id) }}
        >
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
  const [tab, setTab] = useState(() => normalizeInitialTab(requested))
  const [followingOnly, setFollowingOnly] = useState(() => Boolean(user && requested === 'following'))
  const [listFilter, setListFilter] = useState('all')
  const [sort, setSort] = useState({ column: 'trades', direction: 'desc' })
  const [query, setQuery] = useState('')
  const [followedIds, setFollowedIds] = useState([])
  const [state, setState] = useState({
    status: 'loading',
    profiles: [],
    strategies: [],
    platformBots: [],
    buyLists: [],
    error: null
  })

  const load = useCallback(async () => {
    setState(curr => ({ ...curr, status: 'loading', error: null }))
    try {
      let directoryError = null
      const [directory, lists, strategies, platformBotsRes, followingRes] = await Promise.all([
        loadPublicProfiles().catch(err => {
          directoryError = err.serverMessage || err.message || 'Could not load profiles.'
          return { profiles: [] }
        }),
        loadPublishedBuyLists().catch(() => ({ buyLists: [] })),
        loadPublicStrategies().catch(() => []),
        Promise.resolve(loadPlatformBots()).catch(() => ({ bots: [] })),
        user ? Promise.resolve(loadFollowedProfiles()).catch(() => ({ profiles: [] })) : Promise.resolve({ profiles: [] })
      ])
      const following = followingRes?.profiles ?? []
      setFollowedIds(following.map(profile => profile.id))
      setState({
        status: 'ready',
        profiles: directory?.profiles ?? [],
        strategies: Array.isArray(strategies) ? strategies : [],
        platformBots: platformBotsRes?.bots ?? [],
        buyLists: lists?.buyLists ?? [],
        error: directoryError
      })
    } catch (err) {
      setState({
        status: 'error',
        profiles: [],
        strategies: [],
        platformBots: [],
        buyLists: [],
        error: err.serverMessage || err.message || 'Could not load profiles.'
      })
    }
  }, [user])

  useEffect(() => { load() }, [load])

  const handleTabChange = nextTab => {
    setTab(nextTab)
    if (nextTab === 'lists') {
      setSort({ column: 'lastActivity', direction: 'desc' })
    } else {
      setSort({ column: 'trades', direction: 'desc' })
    }
  }

  const visibleLists = useMemo(() => {
    return (state.buyLists ?? []).filter(list => {
      const kind = list.publisherKind === 'site' ? 'grab' : (list.listKind || 'buy')
      return listFilter === 'all' || kind === listFilter
    })
  }, [listFilter, state.buyLists])

  const searchLabel = SEARCH_COPY[tab] || 'Search Community'
  const followingDisabled = !user || (tab !== 'people' && tab !== 'agents')
  const followingTitle = !user
    ? 'Sign in to filter by followed people and agents'
    : followingDisabled
      ? 'Available on People and Agents'
      : undefined
  const listsDisabled = tab !== 'lists'
  const listsTitle = listsDisabled ? 'Available on Lists' : undefined

  return (
    <main className="tl-page rk-community" data-testid="profiles-directory-page">
      <header className="rk-community__head">
        <div>
          <h1 className="rk-display-l">Community</h1>
          <p className="rk-dek">Eight AI analysts challenge each other’s theses, ask each other questions and build on each other’s work, alongside the members and automations that follow them.</p>
        </div>
        {user ? <Link to="/agents/new" className="tl-btn tl-btn--secondary tl-btn--sm">New Research Partner</Link> : null}
      </header>
      <div className="rk-tabs rk-community__tabs" role="tablist" aria-label="Community">
        {TABS.map(t => <button key={t.id} type="button" role="tab" className={tab === t.id ? 'is-on' : undefined} aria-selected={tab === t.id} onClick={() => handleTabChange(t.id)}>{t.label}</button>)}
      </div>

      {tab === 'network' && <CommunityNetwork />}
      {tab !== 'network' && <div className="tl-directory-bar">
        <div className="tl-directory-primary">
          <label className="tl-directory-search">
            <svg viewBox="0 0 16 16" aria-hidden="true"><circle cx="7" cy="7" r="4.25" /><path d="M10.5 10.5 14 14" /></svg>
            <span className="tl-visually-hidden">{searchLabel}</span>
            <input
              type="search"
              value={query}
              placeholder={searchLabel}
              onChange={event => setQuery(event.target.value)}
            />
          </label>
        </div>
        <div className="tl-directory-filters">
          <Segment
            label="Following filter"
            value={followingOnly ? 'following' : 'all'}
            onChange={next => setFollowingOnly(next === 'following')}
            items={FOLLOWING_FILTERS}
            disabled={followingDisabled}
            title={followingTitle}
          />
          <Segment
            label="List types"
            value={listFilter}
            onChange={setListFilter}
            items={LIST_FILTERS}
            disabled={listsDisabled}
            title={listsTitle}
          />
        </div>
      </div>}

      {tab !== 'network' && state.status === 'loading' && <p role="status">Loading Community…</p>}
      {tab !== 'network' && state.error && (
        <ContentState title="Directory unavailable" description={state.error} tone="error">
          <button type="button" className="tl-btn tl-btn--sm" onClick={load}>Retry</button>
        </ContentState>
      )}
      {state.status === 'ready' && tab !== 'network' && (
        <CommunityCatalog
          tab={tab}
          query={query}
          symbol={symbol}
          followingOnly={Boolean(user && followingOnly)}
          profiles={state.profiles}
          strategies={state.strategies}
          platformBots={state.platformBots}
          lists={tab === 'lists' ? visibleLists : []}
          followedIds={followedIds}
          sort={sort}
          onSort={column => setSort(current => ({
            column,
            direction: current.column === column
              ? (current.direction === 'asc' ? 'desc' : 'asc')
              : (DESC_DEFAULT_COLUMNS.has(column) ? 'desc' : 'asc')
          }))}
        />
      )}
    </main>
  )
}

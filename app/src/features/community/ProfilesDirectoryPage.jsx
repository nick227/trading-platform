import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { useAuth } from '../../app/AuthProvider'
import { ContentState, PageIdentity } from '../../components/content/ContentBlocks'
import { moneyWhole, plural } from '../../ui/format'
import { AUDIENCE_LABEL, loadFollowedProfiles, loadPublicProfiles, loadPublishedBuyLists, profileAudience } from './communityApi'
import CommunityCatalog from './CommunityCatalog'
import './community.css'

const GROUPS = [
  { id: 'all', label: 'All' },
  { id: 'rules', label: 'Rules' },
  { id: 'bots', label: 'Bots' },
  { id: 'ai', label: 'Agents' },
  { id: 'lists', label: 'Lists' },
  { id: 'person', label: 'People' },
  { id: 'following', label: 'Following' }
]

const LIST_FILTERS = [
  { id: 'all', label: 'All lists' },
  { id: 'buy', label: 'Buy Lists' },
  { id: 'sell', label: 'Sell Lists' },
  { id: 'trade', label: 'Trade Lists' },
  { id: 'grab', label: 'Grab Bags' }
]

function matchesQuery(profile, query) {
  if (!query) return true
  const haystack = [profile.displayName, profile.handle, profile.headline, ...(profile.methodologyTags || [])]
    .join(' ')
    .toLowerCase()
  return haystack.includes(query)
}

function ProfileCard({ profile }) {
  const audience = profileAudience(profile)
  const facts = [
    profile.publishedResearchCount ? plural(profile.publishedResearchCount, 'note') : null,
    profile.publishedScheduleCount ? plural(profile.publishedScheduleCount, 'schedule') : null,
    profile.followerCount ? plural(profile.followerCount, 'follower') : null
  ].filter(Boolean)
  return (
    <article className={`tl-profile-card tl-profile-card--${audience}`} data-testid="directory-profile-card">
      <div className="tl-profile-card__head">
        <h2 className="tl-profile-card__title">
          <Link to={`/u/${encodeURIComponent(profile.handle)}`}>{profile.displayName}</Link>
        </h2>
        <span className="tl-tag">{AUDIENCE_LABEL[audience]}</span>
      </div>
      <div className="tl-small tl-muted">
        @{profile.handle}
        {profile.operatedBy ? ` · ${profile.operatedBy.displayName}` : ''}
      </div>
      {profile.headline && <p className="tl-profile-card__headline">{profile.headline}</p>}
      {profile.methodologyTags?.length > 0 && (
        <div className="tl-content-tags">
          {profile.methodologyTags.slice(0, 3).map(tag => <span key={tag} className="tl-tag">{tag}</span>)}
        </div>
      )}
      {facts.length > 0 && <p className="tl-small tl-muted" style={{ margin: 'auto 0 0' }}>{facts.join(' · ')}</p>}
    </article>
  )
}

export default function ProfilesDirectoryPage() {
  const { user } = useAuth()
  const [params] = useSearchParams()
  const symbol = (params.get('symbol') || '').trim().toUpperCase() || null
  const requested = params.get('group')
  const [group, setGroup] = useState(GROUPS.some(item => item.id === requested) ? requested : 'all')
  const [listFilter, setListFilter] = useState('all')
  const [query, setQuery] = useState('')
  const [state, setState] = useState({ status: 'loading', profiles: [], following: [], error: null })

  const load = useCallback(async () => {
    setState(curr => ({ ...curr, status: 'loading', error: null }))
    try {
      const directory = await loadPublicProfiles()
      const lists = await loadPublishedBuyLists().catch(() => ({ buyLists: [] }))
      let following = []
      if (user) following = (await loadFollowedProfiles())?.profiles ?? []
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

  const visible = useMemo(() => {
    const needle = query.trim().toLowerCase()
    const source = group === 'following' ? state.following : state.profiles
    return source.filter(profile => (
      (group === 'all' || group === 'following' || profileAudience(profile) === group) && matchesQuery(profile, needle)
    ))
  }, [group, query, state.following, state.profiles])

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
      </div>

      {state.status === 'loading' && <p role="status">Loading profiles…</p>}
      {state.status === 'error' && (
        <ContentState title="Directory unavailable" description={state.error} tone="error">
          <button type="button" className="tl-btn tl-btn--sm" onClick={load}>Retry</button>
        </ContentState>
      )}
      {state.status === 'ready' && (group === 'all' || group === 'rules' || group === 'bots') && (
        <CommunityCatalog kind={group === 'rules' ? 'rule' : group === 'bots' ? 'bot' : 'all'} query={query} symbol={symbol} />
      )}
      {state.status === 'ready' && group === 'lists' && (
        <>
          <div className="tl-filter-tabs" role="tablist" aria-label="List types">
            {LIST_FILTERS.map(item => (
              <button key={item.id} type="button" role="tab" aria-selected={listFilter === item.id} className={`tl-btn tl-btn--sm ${listFilter === item.id ? '' : 'tl-btn--secondary'}`} onClick={() => setListFilter(item.id)}>{item.label}</button>
            ))}
          </div>
          {visibleLists.length === 0 && <p className="tl-muted">No published lists of this kind yet.</p>}
          <div className="tl-profile-grid" data-testid="buy-list-directory">
            {visibleLists.map(list => (
              <article key={list.id} className="tl-profile-card" data-testid="buy-list-card">
                <h2 className="tl-profile-card__title"><Link to={`/lists/${list.id}`}>{list.name}</Link></h2>
                <p className="tl-small tl-muted">{list.listLabel || 'Buy List'} · {list.author}</p>
                <p className="tl-small tl-muted">{list.publishedAt ? new Date(list.publishedAt).toLocaleDateString() : ''}</p>
                {list.description && <p>{list.description}</p>}
                <p>{moneyWhole(list.total)} proposed</p>
              </article>
            ))}
          </div>
        </>
      )}
      {state.status === 'ready' && ['all', 'ai', 'person', 'following'].includes(group) && !visible.length && group !== 'all' && (
        <ContentState
          title={group === 'following' ? 'No followed profiles' : 'Nothing matches'}
          description={group === 'following' ? 'Follow a profile to keep it here.' : 'Try another name or type.'}
          testId="directory-empty"
        />
      )}
      {state.status === 'ready' && ['all', 'ai', 'person', 'following'].includes(group) && visible.length > 0 && (
        <div className="tl-profile-grid" data-testid="profiles-directory-grid">
          {visible.map(profile => <ProfileCard key={profile.id} profile={profile} />)}
        </div>
      )}
    </main>
  )
}

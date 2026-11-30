import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { useAuth } from '../../app/AuthProvider'
import { ContentState, PageIdentity } from '../../components/content/ContentBlocks'
import { plural, sessionDate } from '../../ui/format'
import { AUDIENCE_LABEL, loadFollowedProfiles, loadPublicProfiles, profileAudience } from './communityApi'
import ResearchFeed from './ResearchFeed'
import './community.css'

const GROUPS = [
  { id: 'all', label: 'All' },
  { id: 'person', label: 'People' },
  { id: 'ai', label: 'AI' },
  { id: 'rules', label: 'Rules' },
  { id: 'following', label: 'Following' }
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
      {profile.latestResearch && (
        <p className="tl-small" style={{ margin: 0 }}>
          {sessionDate(profile.latestResearch.sessionDate)} · {profile.latestResearch.headline}
        </p>
      )}
      {facts.length > 0 && <p className="tl-small tl-muted" style={{ margin: 'auto 0 0' }}>{facts.join(' · ')}</p>}
    </article>
  )
}

export default function ProfilesDirectoryPage() {
  const { user } = useAuth()
  const [view, setView] = useState('profiles')
  const [group, setGroup] = useState('all')
  const [query, setQuery] = useState('')
  const [state, setState] = useState({ status: 'loading', profiles: [], following: [], error: null })

  const load = useCallback(async () => {
    setState(curr => ({ ...curr, status: 'loading', error: null }))
    try {
      const directory = await loadPublicProfiles()
      let following = []
      if (user) following = (await loadFollowedProfiles())?.profiles ?? []
      setState({ status: 'ready', profiles: directory?.profiles ?? [], following, error: null })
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

  const groups = user ? GROUPS : GROUPS.filter(item => item.id !== 'following')

  return (
    <main className="tl-page" data-testid="profiles-directory-page">
      <PageIdentity
        title="Community"
        description="People, AI personalities, and rule-based strategies."
        action={user ? <Link to="/profile/public" className="tl-btn tl-btn--secondary tl-btn--sm">Your profile</Link> : null}
      />

      <div className="tl-filter-tabs" role="tablist" aria-label="Community">
        <button type="button" role="tab" aria-selected={view === 'profiles'} className={`tl-btn tl-btn--sm ${view === 'profiles' ? '' : 'tl-btn--secondary'}`} onClick={() => setView('profiles')}>Profiles</button>
        <button type="button" role="tab" aria-selected={view === 'research'} className={`tl-btn tl-btn--sm ${view === 'research' ? '' : 'tl-btn--secondary'}`} onClick={() => setView('research')}>Research</button>
      </div>

      {view === 'research' && <ResearchFeed />}

      {view === 'profiles' && (<>
      <div className="tl-directory-tools">
        <label className="tl-studio-field tl-directory-search">
          <span className="tl-visually-hidden">Search profiles</span>
          <input
            type="search"
            value={query}
            placeholder="Search name, handle, or approach"
            onChange={event => setQuery(event.target.value)}
          />
        </label>
        <div className="tl-filter-tabs" role="tablist" aria-label="Profile types">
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
      {state.status === 'ready' && !visible.length && (
        <ContentState
          title={group === 'following' ? 'No followed profiles' : 'Nothing matches'}
          description={group === 'following' ? 'Follow a profile to keep its research here.' : 'Try another name or type.'}
          testId="directory-empty"
        />
      )}
      {state.status === 'ready' && visible.length > 0 && (
        <div className="tl-profile-grid" data-testid="profiles-directory-grid">
          {visible.map(profile => <ProfileCard key={profile.id} profile={profile} />)}
        </div>
      )}
      </>
      )}
    </main>
  )
}

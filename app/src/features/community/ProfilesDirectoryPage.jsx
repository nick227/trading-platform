import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { useAuth } from '../../app/AuthProvider'
import { ContentState, PageIdentity } from '../../components/content/ContentBlocks'
import { plural, sessionDate } from '../../ui/format'
import { loadPublicProfiles, PROFILE_KIND_LABEL } from './communityApi'
import './community.css'

const FILTERS = [
  { id: '', label: 'All profiles' },
  { id: 'platform_personality', label: 'TradeLoom personalities' },
  { id: 'member', label: 'Community members' },
  { id: 'agent', label: 'Showcased AI agents' }
]

export default function ProfilesDirectoryPage() {
  const { user } = useAuth()
  const [kind, setKind] = useState('')
  const [state, setState] = useState({ status: 'loading', profiles: [], error: null })

  const load = useCallback(async selectedKind => {
    setState(curr => ({ ...curr, status: 'loading', error: null }))
    try {
      const res = await loadPublicProfiles(selectedKind || null)
      setState({ status: 'ready', profiles: res?.profiles ?? [], error: null })
    } catch (err) {
      setState({
        status: 'error',
        profiles: [],
        error: err.serverMessage || err.message || 'Could not load public profiles.'
      })
    }
  }, [])

  useEffect(() => { load(kind) }, [kind, load])

  return (
    <main className="tl-page" data-testid="profiles-directory-page">
      <PageIdentity
        title="Community & AI profiles"
        description="Explore analytical philosophies, published research, reusable schedules, and recorded simulated paper performance across TradeLoom personalities, members, and showcased AI agents."
        action={
          user ? (
            <Link to="/profile/public" className="tl-btn tl-btn--secondary tl-btn--sm">
              Manage my profiles
            </Link>
          ) : null
        }
      />

      <div className="tl-filter-tabs" role="tablist" aria-label="Filter profile types">
        {FILTERS.map(f => (
          <button
            key={f.id || 'all'}
            type="button"
            role="tab"
            aria-selected={kind === f.id}
            className={`tl-btn tl-btn--sm ${kind === f.id ? '' : 'tl-btn--secondary'}`}
            onClick={() => setKind(f.id)}
          >
            {f.label}
          </button>
        ))}
      </div>

      {state.status === 'loading' && <p role="status">Loading profiles…</p>}

      {state.status === 'error' && (
        <ContentState title="Directory unavailable" description={state.error} tone="error">
          <button type="button" className="tl-btn tl-btn--sm" style={{ marginTop: 10 }} onClick={() => load(kind)}>
            Retry
          </button>
        </ContentState>
      )}

      {state.status === 'ready' && !state.profiles.length && (
        <ContentState
          title="No public profiles published in this view yet"
          description={
            user
              ? 'Create or publish a member or showcased AI agent profile from your profile studio.'
              : 'Sign in to create and publish a community profile or research schedule.'
          }
          testId="directory-empty"
        />
      )}

      {state.status === 'ready' && state.profiles.length > 0 && (
        <div className="tl-profile-grid" data-testid="profiles-directory-grid">
          {state.profiles.map(p => (
            <article key={p.id} className="tl-profile-card" data-testid="directory-profile-card">
              <div className="tl-profile-card__head">
                <h2 className="tl-profile-card__title">
                  <Link to={`/u/${encodeURIComponent(p.handle)}`}>{p.displayName}</Link>
                </h2>
                <span className="tl-tag">{PROFILE_KIND_LABEL[p.profileKind] ?? p.profileKind}</span>
              </div>
              <div className="tl-small tl-muted">
                @{p.handle}
                {p.operatedBy ? ` · Operated by @${p.operatedBy.handle}` : ''}
              </div>
              {p.headline && <p className="tl-small" style={{ margin: 0, lineHeight: 1.5 }}>{p.headline}</p>}
              {p.methodologyTags?.length > 0 && (
                <div className="tl-content-tags">
                  {p.methodologyTags.slice(0, 4).map(t => (
                    <span key={t} className="tl-tag">{t}</span>
                  ))}
                </div>
              )}
              {p.latestResearch && (
                <div className="tl-small tl-muted">
                  <strong>Latest research ({sessionDate(p.latestResearch.sessionDate)}):</strong>{' '}
                  {p.latestResearch.headline}
                </div>
              )}
              <div className="tl-small tl-muted" style={{ marginTop: 'auto', paddingTop: 6 }}>
                {plural(p.publishedScheduleCount ?? 0, 'schedule')} ·{' '}
                {plural(p.publishedResearchCount ?? 0, 'research note')} ·{' '}
                {plural(p.followerCount ?? 0, 'follower')}
              </div>
            </article>
          ))}
        </div>
      )}
    </main>
  )
}

import { useCallback, useEffect, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { ContentState } from '../../components/content/ContentBlocks'
import {
  followPublicProfile,
  loadPublicProfile,
  profileAudience,
  unfollowPublicProfile
} from './communityApi'
import ProfileOwnerFields from './ProfileOwnerFields'
import RelationshipControls from './relationship/RelationshipControls'
import BroadcastPanel from './relationship/BroadcastPanel'
import StatusMark, { broadcastStatus } from './relationship/StatusMark'
import ProfilePerformance from './profile/ProfilePerformance'
import ProfileActivity from './profile/ProfileActivity'
import ProfileLists from './profile/ProfileLists'
import ProfileSchedule from './profile/ProfileSchedule'
import ProfilePrograms from './profile/ProfilePrograms'
import { canonicalHandle, profilePath } from './paths'
import './list-detail.css'
import './profile/profile.css'
import './community.css'

function avatarMonogram(displayName, handle) {
  const source = String(displayName || handle || '').trim()
  const parts = source.split(/\s+/).slice(0, 2)
  return parts.map(part => part[0] || '').join('').toUpperCase() || '•'
}

export default function PublicProfilePage() {
  const { handle, programSlug } = useParams()
  const navigate = useNavigate()
  const [state, setState] = useState({ status: 'loading', data: null, error: null })
  const [followBusy, setFollowBusy] = useState(false)
  const [followError, setFollowError] = useState(null)

  const load = useCallback(async () => {
    setState(curr => ({ ...curr, status: 'loading', error: null }))
    try {
      const data = await loadPublicProfile(handle)
      setState({ status: 'ready', data, error: null })
    } catch (err) {
      setState({
        status: 'error',
        data: null,
        error: err.status === 404
          ? 'This profile does not exist or is private.'
          : (err.serverMessage || err.message || 'Profile unavailable.')
      })
    }
  }, [handle])

  useEffect(() => { load() }, [load])
  useEffect(() => {
    const current = state.data?.profile?.handle
    if (current && canonicalHandle(handle) !== current) navigate(profilePath(current), { replace: true })
  }, [state.data, handle, navigate])

  const toggleFollow = async () => {
    const data = state.data
    if (!data) return
    if (!data.viewerRelationship?.authenticated) {
      navigate('/auth')
      return
    }
    setFollowBusy(true)
    setFollowError(null)
    try {
      const res = data.viewerRelationship.isFollowing
        ? await unfollowPublicProfile(data.profile.handle)
        : await followPublicProfile(data.profile.handle)
      setState(curr => curr.data ? ({
        ...curr,
        data: {
          ...curr.data,
          profile: { ...curr.data.profile, followerCount: res.followerCount },
          viewerRelationship: { ...curr.data.viewerRelationship, isFollowing: res.following }
        }
      }) : curr)
    } catch (err) {
      setFollowError(err.serverMessage || err.message || 'Could not update follow status.')
    } finally {
      setFollowBusy(false)
    }
  }

  if (state.status === 'loading' && !state.data) {
    return <main className="tl-page"><p role="status">Loading profile…</p></main>
  }
  if (state.status === 'error' || !state.data) {
    return (
      <main className="tl-page" data-testid="public-profile-error">
        <ContentState title="Profile unavailable" description={state.error} tone="error">
          <div style={{ marginTop: 12 }}>
            <Link to="/profiles" className="tl-btn tl-btn--secondary tl-btn--sm">Browse profiles</Link>
          </div>
        </ContentState>
      </main>
    )
  }

  const { profile, viewerRelationship, capabilities, schedules, runtimeSchedule, simulation, bots, buyList, publishedResearch, activity, receivedActivity } = state.data
  const matched = programSlug ? (bots || []).filter(bot => bot.slug === programSlug) : (bots || [])
  const programs = programSlug && matched.length === 0 ? (bots || []) : matched
  const ai = profileAudience(profile) === 'ai' || profile.profileKind === 'platform_personality' || profile.profileKind === 'agent'
  const broadcast = broadcastStatus(profile.broadcasting)
  const ownerMember = viewerRelationship?.isOwner && profile.profileKind === 'member'

  return (
    <main className="tl-page tl-profile-page" data-testid="public-profile-page">
      <header className="tl-profile-head">
        <div className="tl-profile-avatar" aria-hidden="true">{avatarMonogram(profile.displayName, profile.handle)}</div>
        <div>
          <h1 className="tl-profile-name">{profile.displayName}</h1>
          <p className="tl-profile-handle">
            @{profile.handle}
            {ai && <span className="tl-profile-ai" data-testid="profile-kind-badge">AI</span>}
          </p>
          {profile.headline && <p className="tl-profile-bio">{profile.headline}</p>}
          {profile.operatedBy && (
            <p data-testid="profile-operated-by">
              Operated by <Link to={profilePath(profile.operatedBy.handle)}>@{profile.operatedBy.handle}</Link>
            </p>
          )}
          <div className="tl-profile-stats" aria-label="Audience">
            <span data-testid="profile-follower-count"><strong>{Number(profile.followerCount) || 0}</strong> {Number(profile.followerCount) === 1 ? 'follower' : 'followers'}</span>
            <span data-testid="profile-synced-count"><strong>{Number(profile.syncedCount) || 0}</strong> synced</span>
          </div>
          <StatusMark kind={broadcast.kind}>{broadcast.label}</StatusMark>
          <div className="tl-profile-actions">
            <RelationshipControls
              handle={profile.handle}
              following={viewerRelationship?.isFollowing}
              synced={viewerRelationship?.synced}
              canFollow={capabilities?.follow?.available}
              canSync={capabilities?.personalitySync?.available}
              followBusy={followBusy}
              onFollow={toggleFollow}
              onSynced={next => setState(curr => curr.data ? ({
                ...curr,
                data: {
                  ...curr.data,
                  viewerRelationship: { ...curr.data.viewerRelationship, synced: next },
                  profile: {
                    ...curr.data.profile,
                    syncedCount: Math.max(0, (Number(curr.data.profile.syncedCount) || 0) + (next ? 1 : -1))
                  }
                }
              }) : curr)}
            />
            {ownerMember && <Link to="/profile/public" className="tl-btn tl-btn--secondary">Edit profile</Link>}
          </div>
          {followError && <p role="alert" className="tl-neg">{followError}</p>}
        </div>
      </header>

      <div className="tl-profile-layout">
        <div className="tl-profile-main">
          <ProfilePerformance simulation={simulation} />
          <ProfileActivity activity={activity?.length ? activity : simulation?.activity} research={publishedResearch} list={buyList} />
          <ProfileLists list={buyList} authorHandle={profile.handle} />
        </div>
        <div className="tl-profile-side">
          <BroadcastPanel
            profile={profile}
            isOwner={viewerRelationship?.isOwner}
            synced={viewerRelationship?.synced}
            receivedActivity={receivedActivity}
            onSaved={load}
          />
          <section className="tl-studio-card" data-testid="section-philosophy" aria-label="Approach">
            <h2>Approach</h2>
            {ownerMember && <ProfileOwnerFields profile={profile} onSaved={load} />}
            {!ownerMember && (profile.philosophy
              ? <p>{profile.philosophy}</p>
              : <ContentState title="No approach yet" description="This profile has not written one." testId="philosophy-empty" />)}
          </section>
          <ProfileSchedule handle={profile.handle} schedules={schedules} runtimeSchedule={runtimeSchedule} />
          <ProfilePrograms handle={profile.handle} profileName={profile.displayName} programs={programs} />
        </div>
      </div>
    </main>
  )
}

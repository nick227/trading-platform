import { useCallback, useEffect, useState } from 'react'
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom'
import { authPath, locationPath } from '../../app/authDestination'
import { ContentState } from '../../components/content/ContentBlocks'
import {
  followPublicProfile,
  loadPublicProfile,
  profileAudience,
  unfollowPublicProfile
} from './communityApi'
import RelationshipControls from './relationship/RelationshipControls'
import BroadcastControl from './relationship/BroadcastControl'
import StatusMark, { broadcastStatus } from './relationship/StatusMark'
import ProfilePerformance from './profile/ProfilePerformance'
import ProfileActivity from './profile/ProfileActivity'
import ProfileLists from './profile/ProfileLists'
import ProfileSchedule from './profile/ProfileSchedule'
import ProfilePrograms from './profile/ProfilePrograms'
import AnalystProfile from './profile/AnalystProfile'
import { canonicalHandle, profilePath } from './paths'
import './community.css'

function avatarMonogram(displayName, handle) {
  const source = String(displayName || handle || '').trim()
  const parts = source.split(/\s+/).slice(0, 2)
  return parts.map(part => part[0] || '').join('').toUpperCase() || '•'
}

function summarizePurpose(philosophy) {
  const text = String(philosophy || '').trim()
  if (!text) return null
  const firstPara = text.split(/\n\s*\n/)[0].trim()
  return firstPara.length > 260 ? `${firstPara.slice(0, 257)}…` : firstPara
}

function syncExplainerText({ capabilities, viewerRelationship, syncDisabled }) {
  if (!capabilities?.personalitySync) return null
  if (viewerRelationship?.synced) {
    return 'Synced — your paper account receives automated updates when this profile broadcasts.'
  }
  if (!viewerRelationship?.authenticated) {
    return 'Sign in to Sync — one click mirrors this profile’s broadcasts into your paper portfolio. No real money.'
  }
  if (syncDisabled) {
    return 'Sync is unavailable while broadcasting is paused. Follow for updates or inspect its rule below.'
  }
  return 'One-click Sync mirrors this profile’s broadcasts into your paper portfolio. Pause anytime.'
}

export default function PublicProfilePage() {
  const { handle, botSlug: programSlug } = useParams()
  const navigate = useNavigate()
  const location = useLocation()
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
      navigate(authPath(locationPath(location)))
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

  const { profile, viewerRelationship, capabilities, schedules, runtimeSchedule, simulation, bots, buyList, publishedResearch, activity, receivedActivity, latestEvaluation, recentEvaluations } = state.data
  const effectiveLatestEval = latestEvaluation ?? simulation?.latestEvaluation ?? null
  const effectiveEvaluations = recentEvaluations ?? simulation?.recentEvaluations ?? []
  const universeList = Array.isArray(profile?.starter?.symbols) && profile.starter.symbols.length
    ? profile.starter.symbols
    : (bots || []).flatMap(b => b.symbols || []).filter((v, i, a) => a.indexOf(v) === i)
  const matched = programSlug ? (bots || []).filter(bot => bot.slug === programSlug) : (bots || [])
  const programs = programSlug && matched.length === 0 ? (bots || []) : matched
  const ai = profileAudience(profile) === 'ai' || profile.profileKind === 'platform_personality' || profile.profileKind === 'agent'
  const broadcast = broadcastStatus(profile.broadcasting)
  const owner = Boolean(viewerRelationship?.isOwner)
  const ownerMember = owner && profile.profileKind === 'member'
  const waiting = Boolean(viewerRelationship?.synced) && profile.broadcasting && !(receivedActivity || []).length
  const followers = Number(profile.followerCount) || 0
  const syncedCount = Number(profile.syncedCount) || 0
  const syncDisabled = Boolean(viewerRelationship?.authenticated) && !capabilities?.personalitySync?.available && !viewerRelationship?.synced
  const syncNote = syncExplainerText({ capabilities, viewerRelationship, syncDisabled })
  const purpose = summarizePurpose(profile.philosophy) || profile.headline

  const analystPage = profile.profileKind === 'platform_personality'
  // On an analyst's page Follow is the one header action; Sync sits with the portfolio it mirrors.
  const syncControls = analystPage && capabilities?.personalitySync && !owner ? (
    <div className="rk-analyst__sync-row">
      <RelationshipControls
        handle={profile.handle}
        synced={viewerRelationship?.synced}
        canFollow={false}
        showSync
        syncDisabled={syncDisabled}
        signedIn={Boolean(viewerRelationship?.authenticated)}
        onNeedAuth={() => navigate(authPath(locationPath(location)))}
        onSynced={next => setState(curr => curr.data ? ({
          ...curr,
          data: {
            ...curr.data,
            viewerRelationship: { ...curr.data.viewerRelationship, synced: next },
            profile: { ...curr.data.profile, syncedCount: Math.max(0, (Number(curr.data.profile.syncedCount) || 0) + (next ? 1 : -1)) }
          }
        }) : curr)}
      />
      {syncNote && <p className="rk-meta rk-analyst__sync" data-testid="sync-explainer">{syncNote}</p>}
    </div>
  ) : null

  const controls = (
    <>
      <div className="tl-action-row">
        <RelationshipControls
          handle={profile.handle}
          following={viewerRelationship?.isFollowing}
          synced={viewerRelationship?.synced}
          canFollow={capabilities?.follow?.available}
          showSync={!analystPage && Boolean(capabilities?.personalitySync) && !owner}
          syncDisabled={syncDisabled}
          signedIn={Boolean(viewerRelationship?.authenticated)}
          followBusy={followBusy}
          onFollow={toggleFollow}
          onNeedAuth={() => navigate(authPath(locationPath(location)))}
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
        {owner && <BroadcastControl profile={profile} onSaved={load} variant="inline" />}
      </div>
      {followError && <p role="alert" className="tl-neg">{followError}</p>}
    </>
  )

  if (analystPage) {
    return (
      <AnalystProfile profile={profile} controls={controls} tradeControls={syncControls}>
        <ProfilePerformance simulation={simulation} compact />
        <ProfileActivity
          activity={activity?.length ? activity : simulation?.activity}
          research={[]}
          evaluations={effectiveEvaluations}
          copies={owner ? [] : receivedActivity}
        />
        <ProfilePrograms handle={profile.handle} profileName={profile.displayName} programs={programs} />
      </AnalystProfile>
    )
  }

  return (
    <main className="tl-page" data-testid="public-profile-page">
      <Link to="/profiles" className="tl-back">← Community</Link>
      <header className="tl-profile-banner">
        <div className="tl-avatar" aria-hidden="true">{avatarMonogram(profile.displayName, profile.handle)}</div>
        <div>
          <h1>{profile.displayName}</h1>
          <p className="tl-meta">
            @{profile.handle}
            {ai && <span data-testid="profile-kind-badge"> AI</span>}
          </p>
          {purpose && <p className="tl-profile-purpose" data-testid="profile-purpose">{purpose}</p>}
          {profile.operatedBy && (
            <p className="tl-meta" data-testid="profile-operated-by">
              Operated by <Link to={profilePath(profile.operatedBy.handle)}>@{profile.operatedBy.handle}</Link>
            </p>
          )}
          <div className="tl-profile-banner-meta" aria-label="Audience">
            <span data-testid="profile-follower-count"><strong>{followers}</strong> {followers === 1 ? 'follower' : 'followers'}</span>
            <span data-testid="profile-synced-count"><strong>{syncedCount}</strong> synced</span>
            <StatusMark kind={broadcast.kind}>{broadcast.label}</StatusMark>
            {waiting && <span>Waiting for activity</span>}
          </div>
          {(effectiveLatestEval || universeList.length > 0) && (
            <p className="tl-small tl-muted" data-testid="profile-activity-heartbeat">
              {effectiveLatestEval
                ? `Last check (${effectiveLatestEval.session}): ${effectiveLatestEval.humanSummary}`
                : `Watching ${universeList.length} symbols`}
              {effectiveLatestEval && universeList.length > 0 ? ` · Watching ${universeList.slice(0, 5).join(', ')}${universeList.length > 5 ? ` +${universeList.length - 5}` : ''}` : ''}
            </p>
          )}
          {controls}
          {syncNote && <p className="tl-sync-explainer" data-testid="sync-explainer">{syncNote}</p>}
        </div>
      </header>

      <div className="tl-stack">
        <ProfilePerformance simulation={simulation} />
        <div className="tl-split">
          <ProfileActivity
            activity={activity?.length ? activity : simulation?.activity}
            research={publishedResearch}
            evaluations={effectiveEvaluations}
            copies={owner ? [] : receivedActivity}
          />
          <ProfileLists list={buyList} authorHandle={profile.handle} />
        </div>
        <div className="tl-split">
          <ProfileSchedule handle={profile.handle} schedules={schedules} runtimeSchedule={runtimeSchedule} />
          <ProfilePrograms handle={profile.handle} profileName={profile.displayName} programs={programs} />
        </div>
      </div>
    </main>
  )
}

import { useCallback, useEffect, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { ContentSection, ContentState, TechnicalDetail } from '../../components/content/ContentBlocks'
import {
  ActivityList,
  HoldingsTable,
  LatestCheck,
  PerformanceChart,
  PerformanceKpis,
  TransactionsTable
} from '../platformBots/RecordedPerformance'
import { historyNote, STATUS_LABEL } from '../platformBots/platformBotsApi'
import { moneyWhole, plural, sessionDate } from '../../ui/format'
import {
  AUDIENCE_LABEL,
  followPublicProfile,
  loadPublicProfile,
  profileAudience,
  SLOT_CATEGORY_LABEL,
  unfollowPublicProfile
} from './communityApi'
import ProfileConversation from './ProfileConversation'
import { PublishedResearchBody } from './PublishedResearch'
import CloneSchedule from './CloneSchedule'
import ScheduleImport from './ScheduleImport'
import './community.css'

function avatarMonogram(displayName, handle) {
  const source = String(displayName || handle || '').trim()
  if (!source) return '•'
  const parts = source.split(/\s+/).slice(0, 2)
  return parts.map(p => p[0]).join('').toUpperCase()
}

export default function PublicProfilePage() {
  const { handle } = useParams()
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
    return (
      <main className="tl-page" data-testid="public-profile-loading">
        <p role="status">Loading profile…</p>
      </main>
    )
  }

  if (state.status === 'error' || !state.data) {
    return (
      <main className="tl-page" data-testid="public-profile-error">
        <ContentState title="Profile unavailable" description={state.error} tone="error">
          <div style={{ marginTop: 12, display: 'flex', gap: 8 }}>
            <Link to="/profiles" className="tl-btn tl-btn--secondary tl-btn--sm">Browse profiles</Link>
            <button type="button" className="tl-btn tl-btn--sm" onClick={load}>Retry</button>
          </div>
        </ContentState>
      </main>
    )
  }

  const { profile, viewerRelationship, capabilities, publishedResearch, schedules, runtimeSchedule, simulation, bots, activity } = state.data
  const kindLabel = AUDIENCE_LABEL[profileAudience(profile)]

  return (
    <main className="tl-page" data-testid="public-profile-page">
      <header className="tl-profile-hero">
        <div className="tl-profile-hero__identity">
          <div className="tl-profile-avatar" aria-hidden="true">
            {avatarMonogram(profile.displayName, profile.handle)}
          </div>
          <div style={{ flex: '1 1 320px', minWidth: 0 }}>
            <h1 className="tl-title" style={{ margin: 0 }}>{profile.displayName}</h1>
            <div className="tl-profile-meta" data-testid="profile-identity-meta">
              <span>@{profile.handle}</span>
              <span aria-hidden="true">·</span>
              <span data-testid="profile-kind-badge">{kindLabel}</span>
              {profile.visibility === 'private' && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="tl-tag">Private</span>
                </>
              )}
              {profile.operatedBy && (
                <>
                  <span aria-hidden="true">·</span>
                  <span data-testid="profile-operated-by">
                    Operated by <Link to={`/u/${encodeURIComponent(profile.operatedBy.handle)}`}>@{profile.operatedBy.handle}</Link>
                  </span>
                </>
              )}
              {profile.followerCount > 0 && (
                <>
                  <span aria-hidden="true">·</span>
                  <span data-testid="profile-follower-count">{plural(profile.followerCount, 'follower')}</span>
                </>
              )}
            </div>
            {profile.headline && <p className="tl-profile-headline">{profile.headline}</p>}
            {profile.methodologyTags?.length > 0 && (
              <div className="tl-content-tags" aria-label="Analytical methodology">
                {profile.methodologyTags.map(tag => (
                  <span key={tag} className="tl-tag">{tag}</span>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Five strictly independent community relationship actions */}
        <div className="tl-profile-relationships" data-testid="profile-relationships" aria-label="Profile actions">
          {capabilities?.clone?.available && (
            <CloneSchedule handle={profile.handle} slots={state.data.runtimeSchedule?.slots ?? []} />
          )}
          {capabilities?.follow?.available && (
            <button
              type="button"
              className="tl-btn tl-btn--secondary tl-btn--sm"
              data-testid="action-follow"
              disabled={followBusy}
              onClick={toggleFollow}
            >
              {followBusy ? 'Saving…' : viewerRelationship?.isFollowing ? 'Following' : 'Follow'}
            </button>
          )}
          {capabilities?.publish?.available && (
            <Link to="/profile/public" className="tl-btn tl-btn--secondary tl-btn--sm" data-testid="action-publish">
              Edit profile
            </Link>
          )}
        </div>
        {capabilities?.sync?.available && <ScheduleImport schedules={schedules} />}
        {followError && <p role="alert" className="tl-neg tl-small">{followError}</p>}
      </header>

      <ContentSection
        title="Approach"
        testId="section-philosophy"
      >
        {profile.philosophy ? (
          <p className="tl-profile-philosophy">{profile.philosophy}</p>
        ) : (
          <ContentState
            title="No approach yet"
            description="This profile has not written one."
            testId="philosophy-empty"
          />
        )}

        {profile.showcasedAgents?.length > 0 && (
          <div style={{ marginTop: 20 }} data-testid="showcased-agents">
            <h3 className="tl-content-subheading">Showcased AI agents operated by @{profile.handle}</h3>
            <div className="tl-profile-grid">
              {profile.showcasedAgents.map(agent => (
                <article key={agent.id} className="tl-profile-card">
                  <div className="tl-profile-card__head">
                    <h4 className="tl-profile-card__title">
                      <Link to={`/u/${encodeURIComponent(agent.handle)}`}>{agent.displayName}</Link>
                    </h4>
                    <span className="tl-tag">AI agent</span>
                  </div>
                  <div className="tl-small tl-muted">@{agent.handle}</div>
                  {agent.headline && <p className="tl-small" style={{ margin: 0 }}>{agent.headline}</p>}
                </article>
              ))}
            </div>
          </div>
        )}
      </ContentSection>

      <ContentSection
        title="Published research"
        testId="section-research"
      >
        {!publishedResearch?.length ? (
          <ContentState
            title="No published research"
            description="Published investigations appear here."
            testId="research-empty"
          />
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
            {publishedResearch.map(item => (
              <article key={item.id} className="tl-profile-card" data-testid="published-research-item">
                <div className="tl-profile-card__head">
                  <h3 className="tl-profile-card__title">{item.headline}</h3>
                  <span className="tl-small tl-muted">{sessionDate(item.sessionDate, { year: true })}</span>
                </div>
                <PublishedResearchBody item={item} />
                {item.citedEvidenceRefs?.length > 0 && (
                  <TechnicalDetail label={`Cited evidence (${item.citedEvidenceRefs.length})`}>
                    <ul style={{ margin: 0, paddingLeft: 18 }}>
                      {item.citedEvidenceRefs.map((ref, idx) => (
                        <li key={`${ref.source}-${ref.sourceItemId}-${idx}`}>
                          <code>{ref.source}</code> · {ref.sourceItemId}
                          {ref.asOf ? ` (${ref.asOf})` : ''}
                        </li>
                      ))}
                    </ul>
                  </TechnicalDetail>
                )}
              </article>
            ))}
          </div>
        )}
      </ContentSection>

      {capabilities?.converse?.available && (
        <ContentSection title="Private" testId="section-private">
          <p className="tl-private-note">Only you see this conversation. It stays off the published research.</p>
          <ProfileConversation handle={profile.handle} />
        </ContentSection>
      )}

      <ContentSection
        title="Schedule"
        testId="section-schedules"
      >
        {runtimeSchedule?.slots?.length > 0 && (
          <ul className="tl-schedule-slots" data-testid="runtime-schedule">
            {runtimeSchedule.slots.map(slot => (
              <li key={`${slot.botName}-${slot.slotKey}`} className="tl-schedule-slot">
                <div>
                  <strong>{slot.title}</strong>
                  {slot.botName ? <span className="tl-small tl-muted"> · {slot.botName}</span> : null}
                  {!slot.active && <span className="tl-tag">Paused</span>}
                </div>
                <span className="tl-schedule-slot__cadence">{slot.time} ET</span>
              </li>
            ))}
          </ul>
        )}
        {!schedules?.length && !runtimeSchedule?.slots?.length ? (
          <ContentState
            title="No published schedule"
            description="A published research schedule appears here."
            testId="schedules-empty"
          />
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
            {schedules.map(sched => (
              <article key={sched.id} className="tl-profile-card" data-testid="schedule-card">
                <div className="tl-profile-card__head">
                  <h3 className="tl-profile-card__title">{sched.title}</h3>
                  <span className="tl-small tl-muted">
                    v{sched.currentVersion}
                    {sched.recommendedCapital ? ` · Recommended ${moneyWhole(sched.recommendedCapital)}` : ''}
                  </span>
                </div>
                <p className="tl-small" style={{ margin: 0, lineHeight: 1.5 }}>{sched.summary}</p>
                {sched.slots?.length > 0 && (
                  <ul className="tl-schedule-slots" aria-label={`${sched.title} activities`}>
                    {sched.slots.map(slot => (
                      <li key={slot.slotKey} className="tl-schedule-slot">
                        <div>
                          <strong>{slot.title}</strong>
                          <span className="tl-small tl-muted">
                            {' · '}
                            {SLOT_CATEGORY_LABEL[slot.category] ?? slot.category}
                            {' · '}
                            {slot.target?.label}
                            {slot.allocationWeightBps ? ` (${Math.round(slot.allocationWeightBps / 100)}% allocation)` : ''}
                          </span>
                        </div>
                        <span className="tl-schedule-slot__cadence">{slot.cadenceLabel}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </article>
            ))}
          </div>
        )}
      </ContentSection>

      <ContentSection
        title="Simulated performance"
        testId="section-performance"
      >
        {!simulation ? (
          <ContentState
            title="No simulated record"
            description="Performance appears when a simulated portfolio is linked."
            testId="performance-empty"
          />
        ) : (
          <div className="tl-recorded" data-testid="profile-recorded-simulation" data-history={simulation.historyState}>
            <p className="tl-content-help">
              <strong>Simulated paper portfolio · {STATUS_LABEL[simulation.status] ?? simulation.status}.</strong>{' '}
              {historyNote(simulation)}.
              {simulation.asOf ? ` Values as of the ${sessionDate(simulation.asOf, { year: true })} close.` : ''}
            </p>
            <LatestCheck bot={simulation} />
            <PerformanceKpis bot={simulation} />
            <PerformanceChart bot={simulation} />
            <h3 className="tl-content-subheading">Current simulated positions</h3>
            <HoldingsTable positions={simulation.positions} />
            <h3 className="tl-content-subheading">Simulated transaction history</h3>
            <TransactionsTable transactions={simulation.transactions} />
            <p className="tl-public-disclosure tl-small tl-muted">{simulation.disclosure}</p>
          </div>
        )}
      </ContentSection>

      <ContentSection
        title="Simulated strategies"
        testId="section-bots"
      >
        {!bots?.length ? (
          <ContentState
            title="No simulated strategies"
            description="Strategies on the linked portfolio appear here."
            testId="bots-empty"
          />
        ) : (
          <div className="tl-profile-grid">
            {bots.map(bot => (
              <article key={bot.id} className="tl-profile-card" data-testid="profile-bot-card">
                <div className="tl-profile-card__head">
                  <h3 className="tl-profile-card__title">{bot.name}</h3>
                  <span className="tl-tag">{STATUS_LABEL[bot.status] ?? bot.status}</span>
                </div>
                <div className="tl-small tl-muted">
                  {bot.botType === 'strategy_based' ? 'AI strategy' : 'Rule-based'}
                  {bot.templateName ? ` · ${bot.templateName}` : ''}
                  {` · ${plural(bot.fillCount ?? 0, 'fill')}`}
                </div>
                {bot.symbols?.length > 0 && (
                  <div className="tl-small">
                    <strong>Universe:</strong> {bot.symbols.join(', ')}
                  </div>
                )}
                {bot.rules?.length > 0 && (
                  <div className="tl-content-tags">
                    {bot.rules.map(r => (
                      <span key={r.id} className="tl-tag">{r.name}</span>
                    ))}
                  </div>
                )}
              </article>
            ))}
          </div>
        )}
      </ContentSection>

      <ContentSection
        title="Activity"
        testId="section-activity"
      >
        <ActivityList activity={activity ?? []} />
      </ContentSection>
    </main>
  )
}

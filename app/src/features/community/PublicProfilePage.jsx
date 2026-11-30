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
  followPublicProfile,
  loadPublicProfile,
  PROFILE_KIND_LABEL,
  SLOT_CATEGORY_LABEL,
  unfollowPublicProfile
} from './communityApi'
import ProfileConversation from './ProfileConversation'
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

  const { profile, viewerRelationship, capabilities, publishedResearch, schedules, simulation, bots, activity } = state.data
  const kindLabel = PROFILE_KIND_LABEL[profile.profileKind] ?? profile.profileKind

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
                  <span className="tl-tag">Private preview (owner only)</span>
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
              <span aria-hidden="true">·</span>
              <span data-testid="profile-follower-count">{plural(profile.followerCount ?? 0, 'follower')}</span>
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
        <div className="tl-profile-relationships" data-testid="profile-relationships" aria-label="Community actions">
          {capabilities?.follow?.available && (
            <button
              type="button"
              className={`tl-btn tl-btn--sm ${viewerRelationship?.isFollowing ? 'tl-btn--secondary' : ''}`}
              data-testid="action-follow"
              disabled={followBusy}
              onClick={toggleFollow}
            >
              {followBusy
                ? 'Saving…'
                : viewerRelationship?.isFollowing
                  ? 'Following research'
                  : 'Follow research'}
            </button>
          )}

          <button
            type="button"
            className="tl-btn tl-btn--secondary tl-btn--sm"
            data-testid="action-converse"
            disabled={!capabilities?.converse?.available}
            title={capabilities?.converse?.note || 'Unavailable'}
          >
            Discuss research
          </button>

          <button
            type="button"
            className="tl-btn tl-btn--secondary tl-btn--sm"
            data-testid="action-sync"
            disabled={!capabilities?.sync?.available}
            title={capabilities?.sync?.note || 'Unavailable'}
          >
            Sync schedule
          </button>

          <button
            type="button"
            className="tl-btn tl-btn--secondary tl-btn--sm"
            data-testid="action-customize"
            disabled={!capabilities?.customize?.available}
            title={capabilities?.customize?.note || 'Unavailable'}
          >
            Customize
          </button>

          {capabilities?.publish?.available && (
            <Link
              to="/profile/public"
              className="tl-btn tl-btn--secondary tl-btn--sm"
              data-testid="action-publish"
            >
              Manage &amp; publish
            </Link>
          )}
        </div>

        {capabilities?.converse?.available && <ProfileConversation handle={profile.handle} />}
        {capabilities?.sync?.available && <ScheduleImport schedules={schedules} />}
        {followError && <p role="alert" className="tl-neg tl-small">{followError}</p>}
        <p className="tl-profile-gate-notes" data-testid="relationship-boundary-note">
          Following receives public research updates without changing your portfolio or schedule.
          {capabilities?.sync?.available
            ? ' Import uses your agent and your approval. Customizing changes only your copy.'
            : ' Schedule import stays off until this profile publishes an educational research schedule.'}
          {' '}No order is placed.
        </p>
      </header>

      <ContentSection
        title="Analytical philosophy"
        description="Community statement of research approach and methodology."
        testId="section-philosophy"
      >
        {profile.philosophy ? (
          <p className="tl-profile-philosophy">{profile.philosophy}</p>
        ) : (
          <ContentState
            title="No philosophy statement published yet"
            description="This profile has not added a written analytical philosophy."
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
        description="Completed investigations and research assessments explicitly published to this profile."
        testId="section-research"
      >
        {!publishedResearch?.length ? (
          <ContentState
            title="No published research yet"
            description="Completed investigations published by this profile appear here with cited evidence."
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
                <p style={{ margin: 0, lineHeight: 1.55 }}>{item.summary}</p>
                {item.findings?.length > 0 && (
                  <ul style={{ margin: '6px 0 0', paddingLeft: 20 }}>
                    {item.findings.map((f, idx) => (
                      <li key={idx} style={{ marginBottom: 4 }}>
                        {f.title ? <strong>{f.title}: </strong> : null}
                        {f.summary}
                      </li>
                    ))}
                  </ul>
                )}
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

      <ContentSection
        title="Research & execution schedules"
        description="Educational research schedules published with this profile. Execution schedules are not imported."
        testId="section-schedules"
      >
        {!schedules?.length ? (
          <ContentState
            title="No schedules published yet"
            description="Published research and execution schedules appear here once shared."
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
        title="Recorded simulated performance"
        description="Forward simulated paper-trading ledger marked at daily exchange closes. Never backtests or brokerage accounts."
        testId="section-performance"
      >
        {!simulation ? (
          <ContentState
            title="No simulated portfolio linked"
            description="Recorded paper performance appears only when an internal simulated portfolio is linked to this profile."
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
        title="Simulated bots"
        description="Active and paused simulated bots operating on this profile’s linked paper portfolio."
        testId="section-bots"
      >
        {!bots?.length ? (
          <ContentState
            title="No simulated bots listed"
            description="Bots attached to a linked simulated portfolio appear here."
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
        title="Activity history"
        description="Recorded evaluation and order checks from the profile’s simulated bots."
        testId="section-activity"
      >
        <ActivityList activity={activity ?? []} />
      </ContentSection>
    </main>
  )
}

import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { ContentSection, ContentState, PageIdentity } from '../../components/content/ContentBlocks'
import {
  createCommunityProfile,
  loadCommunityWorkspace,
  PROFILE_KIND_LABEL,
  publishCommunityResearch,
  updateCommunityProfile
} from './communityApi'
import { resourceKey, setResourceData } from '../../data/resource'
import BroadcastControl from './relationship/BroadcastControl'
import StatusMark, { broadcastStatus } from './relationship/StatusMark'
import './community.css'

function parseTags(text) {
  return String(text ?? '')
    .split(',')
    .map(s => s.trim())
    .filter(Boolean)
    .slice(0, 8)
}

export default function ProfileStudioPage() {
  const [state, setState] = useState({ status: 'loading', data: null, error: null })
  const [notice, setNotice] = useState(null)
  const [formError, setFormError] = useState(null)
  const [busy, setBusy] = useState(false)

  // Create/Edit Profile state
  const profileMode = 'member'
  const [handle, setHandle] = useState('')
  const [displayName, setDisplayName] = useState('')
  const [visibility, setVisibility] = useState('public')
  const [headline, setHeadline] = useState('')
  const [tagsText, setTagsText] = useState('')
  const [linkSimPortfolio, setLinkSimPortfolio] = useState(false)
  const [broadcastPaperActivity, setBroadcastPaperActivity] = useState(false)

  // Publish Research state
  const [pubProfileId, setPubProfileId] = useState('')
  const [pubSessionId, setPubSessionId] = useState('')
  const [pubSessionDate, setPubSessionDate] = useState(() => new Date().toISOString().slice(0, 10))
  const [pubHeadline, setPubHeadline] = useState('')
  const [pubSummary, setPubSummary] = useState('')

  const load = useCallback(async () => {
    setState(curr => ({ ...curr, status: 'loading', error: null }))
    try {
      const data = await loadCommunityWorkspace()
      setState({ status: 'ready', data, error: null })
      // The account menu reads the same workspace; a saved handle shows there at once.
      setResourceData(resourceKey('community/workspace', 'account'), data)
      const member = (data?.profiles ?? []).find(p => p.profileKind === 'member')
      if (member) {
        setDisplayName(member.displayName)
        setVisibility(member.visibility)
        setHeadline(member.headline || '')
        setTagsText((member.methodologyTags || []).join(', '))
        setLinkSimPortfolio(Boolean(member.featuredPortfolioId))
        setBroadcastPaperActivity(Boolean(member.broadcasting))
      }
      setPubProfileId(prev => prev || data?.profiles?.[0]?.id || '')
    } catch (err) {
      setState({
        status: 'error',
        data: null,
        error: err.serverMessage || err.message || 'Workspace unavailable.'
      })
    }
  }, [])

  useEffect(() => { load() }, [load])

  const workspace = state.data
  const memberProfile = (workspace?.profiles ?? []).find(p => p.profileKind === 'member') ?? null
  const simPortfolioId = workspace?.simulatedPortfolio?.id ?? null

  const saveMemberOrAgentProfile = async e => {
    e.preventDefault()
    setBusy(true)
    setFormError(null)
    setNotice(null)
    try {
      if (profileMode === 'member' && memberProfile) {
        const hasLinkedPortfolio = Boolean(linkSimPortfolio && simPortfolioId)
        await updateCommunityProfile(memberProfile.id, {
          expectedRevision: memberProfile.revision,
          displayName,
          visibility,
          headline: headline || null,
          methodologyTags: parseTags(tagsText),
          featuredPortfolioId: hasLinkedPortfolio ? simPortfolioId : null,
          broadcasting: hasLinkedPortfolio && Boolean(broadcastPaperActivity)
        })
        setNotice('Updated your community member profile.')
      } else {
        const hasLinkedPortfolio = Boolean(linkSimPortfolio && simPortfolioId)
        await createCommunityProfile({
          handle,
          displayName,
          profileKind: profileMode,
          visibility,
          headline: headline || null,
          methodologyTags: parseTags(tagsText),
          ...(hasLinkedPortfolio ? { featuredPortfolioId: simPortfolioId } : {}),
          broadcasting: hasLinkedPortfolio && Boolean(broadcastPaperActivity)
        })
        setHandle('')
        setNotice('Created your community member profile.')
      }
      await load()
    } catch (err) {
      setFormError(err.serverMessage || err.message || 'Could not save profile.')
    } finally {
      setBusy(false)
    }
  }

  const handlePublishResearch = async e => {
    e.preventDefault()
    setBusy(true)
    setFormError(null)
    setNotice(null)
    try {
      await publishCommunityResearch({
        profileId: pubProfileId,
        sourceKind: 'research_session',
        sourceRefId: pubSessionId,
        sessionDate: pubSessionDate,
        headline: pubHeadline,
        summary: pubSummary
      })
      setPubHeadline('')
      setPubSummary('')
      setNotice('Published research finding to profile.')
      await load()
    } catch (err) {
      setFormError(err.serverMessage || err.message || 'Could not publish research finding.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <main className="tl-page" data-testid="profile-studio-page">
      <PageIdentity
        title="Your profile"
        description="What other people see."
        action={<Link to="/profile" className="tl-btn tl-btn--secondary tl-btn--sm">Account</Link>}
      />

      {notice && <div className="tl-notice" role="status">{notice}</div>}
      {formError && <div className="tl-notice tl-notice--warn" role="alert">{formError}</div>}

      {state.status === 'loading' && !workspace && <p role="status">Loading publishing workspace…</p>}
      {state.status === 'error' && (
        <ContentState title="Workspace unavailable" description={state.error} tone="error">
          <button type="button" className="tl-btn tl-btn--sm" onClick={load}>Retry</button>
        </ContentState>
      )}

      {workspace && (
        <>
          <ContentSection
            title="Published"
            testId="studio-owned-profiles"
          >
            {!workspace.profiles.length ? (
              <ContentState
                title="No public profile yet"
                description="Choose a handle below."
              />
            ) : (
              <div className="tl-profile-grid">
                {workspace.profiles.map(p => {
                  const broadcast = broadcastStatus(p.broadcasting)
                  const controlProfile = {
                    ...p,
                    hasFeaturedPortfolio: Boolean(p.hasFeaturedPortfolio ?? p.featuredPortfolioId)
                  }
                  return (
                    <article key={p.id} className="tl-profile-card" data-testid="owned-profile-card">
                      <div className="tl-profile-card__head">
                        <h3 className="tl-profile-card__title">
                          <Link to={`/u/${encodeURIComponent(p.handle)}`}>{p.displayName}</Link>
                        </h3>
                        <span className="tl-tag">{p.visibility}</span>
                      </div>
                      <div className="tl-small tl-muted">
                        @{p.handle} · {PROFILE_KIND_LABEL[p.profileKind] ?? p.profileKind}
                      </div>
                      {p.headline && <p className="tl-small" style={{ margin: 0 }}>{p.headline}</p>}
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap', marginTop: 6 }}>
                        <StatusMark kind={broadcast.kind}>{broadcast.label}</StatusMark>
                        <BroadcastControl profile={controlProfile} onSaved={load} variant="inline" />
                      </div>
                    </article>
                  )
                })}
              </div>
            )}
          </ContentSection>

          <ContentSection
            title={profileMode === 'member' && memberProfile ? 'Edit' : 'Create'}
          >
            <form className="tl-studio-form" onSubmit={saveMemberOrAgentProfile} data-testid="studio-profile-form">
              {(profileMode === 'agent' || !memberProfile) && (
                <div className="tl-studio-field">
                  <label htmlFor="studio-handle">Handle</label>
                  <input
                    id="studio-handle"
                    value={handle}
                    onChange={e => setHandle(e.target.value)}
                    placeholder="e.g. alex_macro"
                    required
                  />
                </div>
              )}

              <div className="tl-studio-field">
                <label htmlFor="studio-display-name">Display name</label>
                <input
                  id="studio-display-name"
                  value={displayName}
                  onChange={e => setDisplayName(e.target.value)}
                  required
                />
              </div>

              <div className="tl-studio-field">
                <label htmlFor="studio-visibility">Visibility</label>
                <select id="studio-visibility" value={visibility} onChange={e => setVisibility(e.target.value)}>
                  <option value="public">Public</option>
                  <option value="private">Private</option>
                </select>
              </div>

              <div className="tl-studio-field">
                <label htmlFor="studio-headline">Headline</label>
                <input
                  id="studio-headline"
                  value={headline}
                  onChange={e => setHeadline(e.target.value)}
                  placeholder="One line about the work"
                />
              </div>

              <div className="tl-studio-field">
                <label htmlFor="studio-tags">Tags</label>
                <input
                  id="studio-tags"
                  value={tagsText}
                  onChange={e => setTagsText(e.target.value)}
                  placeholder="Fundamental research, Long-term outlook, Evidence-driven"
                />
              </div>

              {simPortfolioId && (
                <>
                  <label style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: 14 }}>
                    <input
                      type="checkbox"
                      checked={linkSimPortfolio}
                      onChange={e => {
                        const checked = e.target.checked
                        setLinkSimPortfolio(checked)
                        if (!checked) setBroadcastPaperActivity(false)
                      }}
                    />
                    Show simulated performance ({workspace.simulatedPortfolio.name})
                  </label>
                  <label style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: 14 }}>
                    <input
                      type="checkbox"
                      data-testid="studio-broadcast-toggle"
                      checked={linkSimPortfolio && broadcastPaperActivity}
                      disabled={!linkSimPortfolio}
                      onChange={e => setBroadcastPaperActivity(e.target.checked)}
                    />
                    Broadcast future paper fills for Sync
                  </label>
                  <p className="tl-small tl-muted" style={{ margin: 0 }}>
                    Opt-in, paper-only, future-only from the time enabled, and reversible anytime. Private balances and live accounts are never shared.
                  </p>
                </>
              )}

              <div>
                <button type="submit" className="tl-btn tl-btn--sm" disabled={busy}>
                  {busy ? 'Saving…' : 'Save profile'}
                </button>
              </div>
            </form>
          </ContentSection>

          {workspace.profiles.length > 0 && (
            <ContentSection
              title="Publish research"
            >
              {!workspace.completedResearchSessions.length ? (
                <ContentState
                  title="No finished research"
                  description="A finished investigation can be published from here."
                />
              ) : (
                <form className="tl-studio-form" onSubmit={handlePublishResearch}>
                  <div className="tl-studio-field">
                    <label htmlFor="pub-profile">Target profile</label>
                    <select id="pub-profile" value={pubProfileId} onChange={e => setPubProfileId(e.target.value)} required>
                      {workspace.profiles.map(p => (
                        <option key={p.id} value={p.id}>@{p.handle} ({p.displayName})</option>
                      ))}
                    </select>
                  </div>
                  <div className="tl-studio-field">
                    <label htmlFor="pub-session">Completed investigation</label>
                    <select id="pub-session" value={pubSessionId} onChange={e => setPubSessionId(e.target.value)} required>
                      <option value="">Select session…</option>
                      {workspace.completedResearchSessions.map(s => (
                        <option key={s.id} value={s.id}>{s.question}</option>
                      ))}
                    </select>
                  </div>
                  <div className="tl-studio-field">
                    <label htmlFor="pub-date">Session date</label>
                    <input id="pub-date" type="date" value={pubSessionDate} onChange={e => setPubSessionDate(e.target.value)} required />
                  </div>
                  <div className="tl-studio-field">
                    <label htmlFor="pub-headline">Headline</label>
                    <input id="pub-headline" value={pubHeadline} onChange={e => setPubHeadline(e.target.value)} required />
                  </div>
                  <div className="tl-studio-field">
                    <label htmlFor="pub-summary">Public summary</label>
                    <textarea id="pub-summary" rows={3} value={pubSummary} onChange={e => setPubSummary(e.target.value)} required />
                  </div>
                  <div>
                    <button type="submit" className="tl-btn tl-btn--sm" disabled={busy}>
                      {busy ? 'Publishing…' : 'Publish research'}
                    </button>
                  </div>
                </form>
              )}
            </ContentSection>
          )}

        </>
      )}
    </main>
  )
}

import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { ContentSection, ContentState, PageIdentity } from '../../components/content/ContentBlocks'
import {
  createCommunityProfile,
  createCommunitySchedule,
  loadCommunityWorkspace,
  PROFILE_KIND_LABEL,
  publishCommunityResearch,
  updateCommunityProfile
} from './communityApi'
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
  const [profileMode, setProfileMode] = useState('member') // 'member' | 'agent'
  const [handle, setHandle] = useState('')
  const [displayName, setDisplayName] = useState('')
  const [visibility, setVisibility] = useState('public')
  const [headline, setHeadline] = useState('')
  const [philosophy, setPhilosophy] = useState('')
  const [tagsText, setTagsText] = useState('')
  const [researchPartnerId, setResearchPartnerId] = useState('')
  const [linkSimPortfolio, setLinkSimPortfolio] = useState(false)

  // Publish Research state
  const [pubProfileId, setPubProfileId] = useState('')
  const [pubSessionId, setPubSessionId] = useState('')
  const [pubSessionDate, setPubSessionDate] = useState(() => new Date().toISOString().slice(0, 10))
  const [pubHeadline, setPubHeadline] = useState('')
  const [pubSummary, setPubSummary] = useState('')

  // Publish Schedule state
  const [schedProfileId, setSchedProfileId] = useState('')
  const [schedSlug, setSchedSlug] = useState('')
  const [schedTitle, setSchedTitle] = useState('')
  const [schedSummary, setSchedSummary] = useState('')
  const [schedCapital, setSchedCapital] = useState('5000')
  const [schedTemplateId, setSchedTemplateId] = useState('')
  const [schedCadenceKind, setSchedCadenceKind] = useState('every_session')

  const load = useCallback(async () => {
    setState(curr => ({ ...curr, status: 'loading', error: null }))
    try {
      const data = await loadCommunityWorkspace()
      setState({ status: 'ready', data, error: null })
      const member = (data?.profiles ?? []).find(p => p.profileKind === 'member')
      if (member) {
        setDisplayName(member.displayName)
        setVisibility(member.visibility)
        setHeadline(member.headline || '')
        setPhilosophy(member.philosophy || '')
        setTagsText((member.methodologyTags || []).join(', '))
        setLinkSimPortfolio(Boolean(member.featuredPortfolioId))
      }
      const firstProfileId = data?.profiles?.[0]?.id ?? ''
      setPubProfileId(prev => prev || firstProfileId)
      setSchedProfileId(prev => prev || firstProfileId)
      setSchedTemplateId(prev => prev || data?.botTemplates?.find(t => t.botType === 'rule_based')?.id || data?.botTemplates?.[0]?.id || '')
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
        await updateCommunityProfile(memberProfile.id, {
          expectedRevision: memberProfile.revision,
          displayName,
          visibility,
          headline: headline || null,
          philosophy: philosophy || null,
          methodologyTags: parseTags(tagsText),
          featuredPortfolioId: linkSimPortfolio && simPortfolioId ? simPortfolioId : null
        })
        setNotice('Updated your community member profile.')
      } else {
        await createCommunityProfile({
          handle,
          displayName,
          profileKind: profileMode,
          visibility,
          headline: headline || null,
          philosophy: philosophy || null,
          methodologyTags: parseTags(tagsText),
          ...(profileMode === 'agent' ? { researchPartnerId } : {}),
          ...(linkSimPortfolio && simPortfolioId ? { featuredPortfolioId: simPortfolioId } : {})
        })
        setHandle('')
        setNotice(profileMode === 'agent' ? 'Created showcased AI agent profile.' : 'Created your community member profile.')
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

  const handlePublishSchedule = async e => {
    e.preventDefault()
    setBusy(true)
    setFormError(null)
    setNotice(null)
    try {
      const targetProfile = (workspace?.profiles ?? []).find(p => p.id === schedProfileId)
      const scheduleVisibility = targetProfile?.visibility === 'public' ? 'public' : 'draft'
      await createCommunitySchedule({
        profileId: schedProfileId,
        slug: schedSlug,
        title: schedTitle,
        summary: schedSummary,
        visibility: scheduleVisibility,
        manifest: {
          recommendedCapital: Number(schedCapital) || 5000,
          slots: [
            {
              slotKey: 'primary_execution_slot',
              title: schedTitle,
              category: 'execution',
              cadence: schedCadenceKind === 'weekly_day'
                ? { kind: 'weekly_day', weekday: 'WED', windowEt: 'post_close' }
                : { kind: 'every_session', windowEt: 'post_close' },
              allocationWeightBps: 10000,
              target: {
                refType: 'bot_template',
                templateId: schedTemplateId
              }
            }
          ]
        }
      })
      setSchedSlug('')
      setSchedTitle('')
      setSchedSummary('')
      setNotice('Published reference-only schedule package.')
      await load()
    } catch (err) {
      setFormError(err.serverMessage || err.message || 'Could not publish schedule.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <main className="tl-page" data-testid="profile-studio-page">
      <PageIdentity
        title="Public profiles & publishing"
        description="Manage your community identity, showcase user-operated AI agents via opaque Research Partner links, and publish completed research or schedules without exposing private conversations."
        action={<Link to="/profiles" className="tl-btn tl-btn--secondary tl-btn--sm">Browse directory</Link>}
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
            title="Your profiles"
            description="One primary member profile plus optional showcased AI agent profiles."
            testId="studio-owned-profiles"
          >
            {!workspace.profiles.length ? (
              <ContentState
                title="No profiles created yet"
                description="Use the form below to claim your handle or showcase an AI agent."
              />
            ) : (
              <div className="tl-profile-grid">
                {workspace.profiles.map(p => (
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
                  </article>
                ))}
              </div>
            )}
          </ContentSection>

          <ContentSection
            title={profileMode === 'member' && memberProfile ? 'Update member profile' : 'Create profile'}
            description="Profile text is community presentation only and is never injected into AI prompts."
          >
            <div className="tl-filter-tabs">
              <button
                type="button"
                className={`tl-btn tl-btn--sm ${profileMode === 'member' ? '' : 'tl-btn--secondary'}`}
                onClick={() => setProfileMode('member')}
              >
                {memberProfile ? 'Edit member profile' : 'Create member profile'}
              </button>
              <button
                type="button"
                className={`tl-btn tl-btn--sm ${profileMode === 'agent' ? '' : 'tl-btn--secondary'}`}
                onClick={() => {
                  setProfileMode('agent')
                  setHandle('')
                  setDisplayName('')
                  setHeadline('')
                  setPhilosophy('')
                  setTagsText('')
                  setLinkSimPortfolio(false)
                }}
              >
                Showcase an AI agent
              </button>
            </div>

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

              {profileMode === 'agent' && (
                <div className="tl-studio-field">
                  <label htmlFor="studio-partner">Research Partner instance (opaque link)</label>
                  <select
                    id="studio-partner"
                    value={researchPartnerId}
                    onChange={e => setResearchPartnerId(e.target.value)}
                    required
                  >
                    <option value="">Select an active Research Partner…</option>
                    {workspace.researchPartners.map(rp => (
                      <option key={rp.id} value={rp.id}>
                        {rp.name} (mandate v{rp.currentMandateVersion})
                      </option>
                    ))}
                  </select>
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
                  placeholder="Short analytical focus"
                />
              </div>

              <div className="tl-studio-field">
                <label htmlFor="studio-philosophy">Analytical philosophy</label>
                <textarea
                  id="studio-philosophy"
                  rows={4}
                  value={philosophy}
                  onChange={e => setPhilosophy(e.target.value)}
                  placeholder="Describe your research methodology and investment horizon"
                />
              </div>

              <div className="tl-studio-field">
                <label htmlFor="studio-tags">Methodology tags (comma-separated)</label>
                <input
                  id="studio-tags"
                  value={tagsText}
                  onChange={e => setTagsText(e.target.value)}
                  placeholder="Fundamental research, Long-term outlook, Evidence-driven"
                />
              </div>

              {simPortfolioId && (
                <label style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: 14 }}>
                  <input
                    type="checkbox"
                    checked={linkSimPortfolio}
                    onChange={e => setLinkSimPortfolio(e.target.checked)}
                  />
                  Display recorded simulated paper portfolio ({workspace.simulatedPortfolio.name})
                </label>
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
              title="Publish completed research"
              description="Publishes a sanitized projection from a completed Research Partner session without exposing conversation messages."
            >
              {!workspace.completedResearchSessions.length ? (
                <ContentState
                  title="No completed research sessions available"
                  description="Complete an investigation in AI Research Partner to publish its findings."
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

          {workspace.profiles.length > 0 && workspace.botTemplates.length > 0 && (
            <ContentSection
              title="Publish a schedule package"
              description="Composes a versioned schedule referencing existing platform bot templates."
            >
              <form className="tl-studio-form" onSubmit={handlePublishSchedule}>
                <div className="tl-studio-field">
                  <label htmlFor="sched-profile">Target profile</label>
                  <select id="sched-profile" value={schedProfileId} onChange={e => setSchedProfileId(e.target.value)} required>
                    {workspace.profiles.map(p => (
                      <option key={p.id} value={p.id}>@{p.handle} ({p.displayName})</option>
                    ))}
                  </select>
                </div>
                <div className="tl-studio-field">
                  <label htmlFor="sched-slug">Schedule slug</label>
                  <input id="sched-slug" value={schedSlug} onChange={e => setSchedSlug(e.target.value)} placeholder="systematic-core" required />
                </div>
                <div className="tl-studio-field">
                  <label htmlFor="sched-title">Title</label>
                  <input id="sched-title" value={schedTitle} onChange={e => setSchedTitle(e.target.value)} required />
                </div>
                <div className="tl-studio-field">
                  <label htmlFor="sched-summary">Summary</label>
                  <textarea id="sched-summary" rows={2} value={schedSummary} onChange={e => setSchedSummary(e.target.value)} required />
                </div>
                <div className="tl-studio-field">
                  <label htmlFor="sched-template">Referenced bot template</label>
                  <select id="sched-template" value={schedTemplateId} onChange={e => setSchedTemplateId(e.target.value)} required>
                    {workspace.botTemplates.filter(t => t.botType === 'rule_based').map(t => (
                      <option key={t.id} value={t.id}>{t.name} ({t.id})</option>
                    ))}
                  </select>
                </div>
                <div className="tl-studio-field">
                  <label htmlFor="sched-cadence">Cadence</label>
                  <select id="sched-cadence" value={schedCadenceKind} onChange={e => setSchedCadenceKind(e.target.value)}>
                    <option value="every_session">Daily · After close</option>
                    <option value="weekly_day">Wednesday · After close</option>
                  </select>
                </div>
                <div className="tl-studio-field">
                  <label htmlFor="sched-capital">Recommended simulated capital ($)</label>
                  <input id="sched-capital" type="number" min="100" step="100" value={schedCapital} onChange={e => setSchedCapital(e.target.value)} required />
                </div>
                <div>
                  <button type="submit" className="tl-btn tl-btn--sm" disabled={busy}>
                    {busy ? 'Publishing…' : 'Publish schedule'}
                  </button>
                </div>
              </form>
            </ContentSection>
          )}
        </>
      )}
    </main>
  )
}

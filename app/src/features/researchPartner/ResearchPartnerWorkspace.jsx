import { useCallback, useEffect, useState } from 'react'
import {
  approveMandate, createResearchPartner, createResearchSession, getResearchPartner,
  reviseAgentConfiguration, getConfigurationSchema, proposeAgentConfiguration,
  listResearchPartners, listResearchSessions, listResearchPaperStrategies, runResearchSession,
  getResearchSession, addResearchFeedback, createFollowUpResearch, interpretResearchMessage,
  listConversationDrafts, answerResearchClarification, closeConversationDraft
} from './researchPartnerApi'
import MandateDialoguePanel from './MandateDialoguePanel'
import PartnerResearchRecord from './PartnerResearchRecord'
import ThesisHistory from './ThesisHistory'
import PaperStrategyStudio from './PaperStrategyStudio'
import ResearchMonitorPanel from './ResearchMonitorPanel'
import ResearchActivityTimeline from './ResearchActivityTimeline'
import { AGENT_STATES, researchAgentStatus } from '../../ui/agents/agentExperience'
import { resolveResearchIntent } from './researchIntent'
import AgentConfigurationFields from './AgentConfigurationFields'
import { SectionHead } from '../../ui/research/kit'
import './researchPartnerWorkspace.css'

const message = error => error?.serverMessage || error?.message || 'Request failed'

const ASSESSMENT = Object.freeze({ supported: 'Supported', partially_supported: 'Partly supported', unsupported: 'Not supported', contradicted: 'Contradicted', inconclusive: 'Inconclusive' })
const STATUS = Object.freeze({ queued: 'Saved, not yet run', running: 'Running', completed: 'Completed', failed: 'Could not complete' })

/** One investigation, set as a short research paper: the question, what was found, the cited sources, what is uncertain. */
function Report({ session, onFeedback, onFollowUp, onRun, onCreateStrategy, busy }) {
  const report = session?.report
  const [feedback, setFeedback] = useState('')
  const [category, setCategory] = useState('challenge')
  const [followUp, setFollowUp] = useState('')
  const sourceNumber = id => (report?.evidence ?? []).findIndex(e => e.id === id) + 1
  return <article className="rk-ws__report" aria-label="Research report">
    <p className="rk-kicker">Investigation · {STATUS[session.status] ?? session.status}</p>
    <h2 className="rk-display-m">{session.question}</h2>
    {!report && <p className="rk-meta">{session.status === 'queued'
      ? 'Saved, not yet run. A run uses your research budget, and AI research may be switched off for now.'
      : session.status === 'failed' ? 'Research could not be completed. The question remains in history.'
      : 'No research report available yet.'}</p>}
    {!report && session.status === 'queued' && <button className="rk-btn rk-btn--primary" type="button"
      disabled={busy} onClick={onRun}>Run research</button>}
    {report && <>
      <p className="rk-dek">{report.summary}</p>
      {report.findings?.length > 0 && <ol className="rk-ws__findings">
        {report.findings.map((finding, i) => <li key={i}>
          <p className="rk-label">{ASSESSMENT[finding.assessment] ?? finding.assessment}</p>
          <h3 className="rk-display-s">{finding.claim}</h3>
          <div className="rk-prose"><p>{finding.reasoning}</p></div>
          {finding.evidenceIds?.length > 0 && <p className="rk-meta">Sources {finding.evidenceIds.map(id =>
            <a key={id} href={'#rp-source-' + encodeURIComponent(id)} className="rp-evidence-link" title={report.evidence?.find(e => e.id === id)?.title || id}>
              [{sourceNumber(id) || '?'}]
            </a>)}</p>}
        </li>)}
      </ol>}
      {report.evidence?.length > 0 && <section className="rk-article__block">
        <h3>Sources consulted</h3>
        <ol className="rk-citations">{report.evidence.map(e => <li key={e.id} id={'rp-source-' + encodeURIComponent(e.id)}>
          <div>
            <p className="rk-cite__title">{e.url ? <a href={e.url} target="_blank" rel="noopener noreferrer">{e.title || e.source}</a> : (e.title || e.source)}</p>
            <p className="rk-meta">{[e.quality, e.publishedAt].filter(Boolean).join(' · ')}</p>
          </div>
        </li>)}</ol>
      </section>}
      {(report.limitations?.length > 0 || report.uncertainties?.length > 0 || report.unavailableSources?.length > 0) && <section className="rk-article__block">
        <h3>What it does not show</h3>
        <div className="rk-prose"><ul>
          {(report.limitations ?? []).map((item, i) => <li key={'l' + i}>{item}</li>)}
          {(report.uncertainties ?? []).map((item, i) => <li key={'u' + i}>{item}</li>)}
          {report.unavailableSources?.length > 0 && <li>Unavailable sources: {report.unavailableSources.map(e => e.sourceId).join(', ')}.</li>}
        </ul></div>
      </section>}
      {report.followUpQuestions?.length > 0 && <section className="rk-article__block">
        <h3>Questions it raises</h3>
        <div className="rk-prose"><ul>{report.followUpQuestions.map((item, i) => <li key={i}>{item}</li>)}</ul></div>
      </section>}

      {report.findings?.length > 0 && <section className="rk-article__block rp-research-to-strategy">
        <h3>Test it as a paper strategy</h3>
        <p className="rk-meta">Turn these findings into rules you can test on paper. No trades are placed.</p>
        <button type="button" className="rk-btn" disabled={busy} onClick={onCreateStrategy}>Review paper strategy ideas</button>
      </section>}
      <section className="rk-article__block rk-ws__respond">
        <h3>Respond</h3>
        {session.messages?.filter(m => m.sources?.kind === 'feedback').map(m =>
          <p key={m.id} className="rk-meta">{m.sources.category}: {m.content}</p>)}
        <form className="rp-form" onSubmit={async event => {
          event.preventDefault()
          if (await onFeedback({ text: feedback, category })) setFeedback('')
        }}>
          <label htmlFor="rp-feedback-type">Feedback type</label>
          <select id="rp-feedback-type" value={category} onChange={e => setCategory(e.target.value)}>
            <option value="challenge">Challenge conclusion</option>
            <option value="clarification">Request clarification</option>
            <option value="correction">Suggest a correction</option>
            <option value="additional_evidence">Add a research lead</option>
          </select>
          <label htmlFor="rp-feedback-text">Your feedback</label>
          <textarea id="rp-feedback-text" required maxLength={2000} rows={3}
            value={feedback} onChange={e => setFeedback(e.target.value)}/>
          <button className="rk-btn" disabled={busy} type="submit">Save feedback</button>
        </form>
        <form className="rp-form" onSubmit={async event => {
          event.preventDefault()
          if (await onFollowUp(followUp)) setFollowUp('')
        }}>
          <label htmlFor="rp-follow-up-question">Ask a follow-up</label>
          <textarea id="rp-follow-up-question" required maxLength={6000} rows={2}
            value={followUp} onChange={e => setFollowUp(e.target.value)}/>
          <button className="rk-btn" disabled={busy} type="submit">Save follow-up</button>
        </form>
      </section>
    </>}
  </article>
}

// The question desk comes first; deeper tools and settings are secondary.
const VIEWS = Object.freeze([['research', 'Desk'], ['investigations', 'Investigations'], ['strategies', 'Paper strategies']])
const MORE_VIEWS = Object.freeze([
  ['theses', 'Hypotheses'], ['record', 'Research record'], ['monitoring', 'Monitoring'], ['activity', 'Activity'], ['settings', 'Settings']
])

/** Stated before anyone invests time: whether reports can run today. */
function Availability({ schema }) {
  if (!schema || schema.aiAvailable !== false) return null
  return <p className="rk-ws__availability" role="note" data-testid="rp-availability">
    <strong>AI research is paused.</strong> You can set up a partner and save questions now; reports run once AI research is turned on.
  </p>
}

function InvestigationList({ sessions, onOpen, limit = null, selectedId = null }) {
  const list = limit ? sessions.slice(0, limit) : sessions
  if (!sessions.length) return <p className="rk-empty">No investigations yet. Ask a question to start one.</p>
  return <ul className="rk-ws__list">{list.map(s => <li key={s.id}>
    <button type="button" onClick={() => onOpen(s)} aria-current={s.id === selectedId ? 'true' : undefined}>
      <span className="rk-ws__q">{s.question}</span>
      <span className="rk-meta">{s.report?.summary || STATUS[s.status] || s.status}</span>
    </button>
  </li>)}</ul>
}

export default function ResearchPartnerWorkspace() {
  const [partners, setPartners] = useState([])
  const [partner, setPartner] = useState(null)
  const [sessions, setSessions] = useState([])
  const [selected, setSelected] = useState(null)
  const [name, setName] = useState('')
  const [objective, setObjective] = useState('')
  const [schema, setSchema] = useState(null)
  const [draft, setDraft] = useState(null)
  const [configProposal, setConfigProposal] = useState(null)
  const [creating, setCreating] = useState(false)
  const [strategies, setStrategies] = useState([])
  const [question, setQuestion] = useState('')
  const [directionSeed, setDirectionSeed] = useState('')
  const [interpretWithAI, setInterpretWithAI] = useState(false)
  const [proposedIntent, setProposedIntent] = useState(null)
  const [clarificationAnswer, setClarificationAnswer] = useState('')
  const [focus, setFocus] = useState('research')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const load = useCallback(async () => {
    const items = await listResearchPartners()
    setPartners(items)
    if (items.length) {
      const full = await getResearchPartner(items[0].id)
      setPartner(full)
      setSessions(await listResearchSessions(full.id))
      setStrategies(await listResearchPaperStrategies(full.id))
      const drafts = await listConversationDrafts(full.id)
      setProposedIntent(drafts.find(d => d.status === 'pending') || null)
    }
  }, [])
  useEffect(() => { let live = true
    load().catch(e => { if (live) setError(message(e)) })
    return () => { live = false }
  }, [load])
  useEffect(() => {
    let live = true
    Promise.resolve().then(() => getConfigurationSchema()).then(data => {
      if (live) setSchema(data)
    }).catch(() => {})
    return () => { live = false }
  }, [])
  useEffect(() => {
    if (partner?.configuration?.content) setDraft(partner.configuration.content)
    else if (!partner && schema?.presets?.balanced) setDraft(schema.presets.balanced)
  }, [partner, schema])
  async function action(fn) {
    setBusy(true); setError(''); setNotice('')
    try { return await fn() } catch (e) { setError(message(e)); return null }
    finally { setBusy(false) }
  }
  const onSaveConfiguration = async event => {
    event.preventDefault()
    await action(async () => {
      await reviseAgentConfiguration(partner.id, {
        expectedVersion: partner.configuration.version, configuration: draft
      })
      setPartner(await getResearchPartner(partner.id))
      setNotice('Configuration version saved. Existing conversations stay on this partner.')
    })
  }
  const onApproveConfiguration = () => action(async () => {
    await reviseAgentConfiguration(partner.id, {
      expectedVersion: configProposal.expectedVersion,
      configuration: configProposal.configuration
    })
    setConfigProposal(null)
    setPartner(await getResearchPartner(partner.id))
    setNotice('Approved configuration saved. Existing conversations stay on this partner.')
  })
  const onCreate = async event => {
    event.preventDefault()
    await action(async () => {
      const created = await createResearchPartner(draft
        ? { name, objective, configuration: draft }
        : { name, objective, preset: 'balanced' })
      const full = await getResearchPartner(created.id)
      setPartner(full); setPartners(old => [created, ...old]); setSessions([]); setStrategies([])
      setCreating(false)
      setName(''); setObjective(''); setSelected(null); setFocus('research'); setDirectionSeed(''); setProposedIntent(null); setClarificationAnswer('')
    })
  }
  const onSelect = async id => {
    await action(async () => {
      setPartner(await getResearchPartner(id))
      setSessions(await listResearchSessions(id))
      setStrategies(await listResearchPaperStrategies(id))
      setCreating(false)
      setSelected(null)
      setFocus('research'); setDirectionSeed(''); setClarificationAnswer('')
      const drafts = await listConversationDrafts(id)
      setProposedIntent(drafts.find(d => d.status === 'pending') || null)
    })
  }
  const onFeedback = async input => action(async () => {
    await addResearchFeedback(partner.id, selected.id, input)
    setSelected(await getResearchSession(partner.id, selected.id))
    setNotice('Feedback saved without changing the original report.')
    return true
  })
  const onFollowUp = async text => action(async () => {
    const created = await createFollowUpResearch(partner.id, selected.id, text)
    setSessions(old => [created, ...old])
    setSelected(created)
    setNotice('New investigation saved with a link to the earlier report.')
    return true
  })
  const onSelectSession = async session => action(async () => {
    setSelected(await getResearchSession(partner.id, session.id))
    setProposedIntent(null)
    setFocus('research')
  })

  const executeResearchIntent = async intent => {
    if (intent.type === 'mandate_proposal') {
      if (intent.text.length > 700) {
        setError('Research direction proposals must be 700 characters or fewer.')
        return false
      }
      // Stage the governed dialogue. Approval is a separate user action.
      setDirectionSeed(intent.text)
      setFocus('settings')
      setQuestion('')
      setNotice('Review the direction proposal below. Your mandate will not change without approval.')
      return true
    }
    const result = await action(async () => {
      const followUpEligible = intent.type === 'follow_up' && intent.parentSessionId
      const created = followUpEligible
        ? await createFollowUpResearch(partner.id, intent.parentSessionId, intent.text)
        : await createResearchSession(partner.id, intent.text)
      setQuestion('')
      setSessions(old => [created, ...old])
      setSelected(created)
      setNotice(followUpEligible
        ? 'Follow-up saved and linked to the earlier investigation. Run it when you’re ready.'
        : 'Question saved. Run it when you’re ready.')
      return true
    })
    return result === true
  }
  const onResearch = async event => {
    event.preventDefault()
    if (busy) return
    const text = question.trim()
    if (!text) return
    const intent = resolveResearchIntent(text, selected?.status === 'completed')
    if (intent.type === 'configuration_proposal') {
      await action(async () => {
        setConfigProposal(await proposeAgentConfiguration(partner.id, text))
        setNotice('Review the configuration change. Approval writes the next version.')
      })
      return
    }
    if (!interpretWithAI) {
      const result = await executeResearchIntent({ ...resolveResearchIntent(text, selected?.status === 'completed'),
        parentSessionId: selected?.status === 'completed' ? selected.id : null })
      if (result) setProposedIntent(null)
      return
    }
    await action(async () => {
      const draft = await interpretResearchMessage(
        partner.id, text, selected?.status === 'completed' ? selected.id : null
      )
      setProposedIntent(draft)
      setClarificationAnswer('')
      if (draft.proposal.type === 'clarify') {
        setNotice('The Research Partner needs one clarification before saving a request.')
      } else {
        setNotice('Review the proposed action. Nothing has been saved or executed.')
      }
    })
  }
  const onAnswerClarification = async event => {
    event.preventDefault()
    if (!proposedIntent || busy || !clarificationAnswer.trim()) return
    await action(async () => {
      const next = await answerResearchClarification(
        partner.id, proposedIntent.id, clarificationAnswer, proposedIntent.revision
      )
      setProposedIntent(next)
      setClarificationAnswer('')
      setNotice(next.proposal.type === 'clarify'
        ? 'More information is needed. Start a new interpretation if necessary.'
        : 'Review the proposed action before confirming.')
    })
  }
  const onConfirmInterpretation = async () => {
    if (!proposedIntent || proposedIntent.proposal.type === 'clarify' || busy) return
    // Bind to the persisted source session, not whatever the user happened to select later.
    const text = proposedIntent.answerText
      ? proposedIntent.requestText + ' Clarification: ' + proposedIntent.answerText
      : proposedIntent.requestText
    const success = await executeResearchIntent({
      type: proposedIntent.proposal.type, text, parentSessionId: proposedIntent.sessionId
    })
    if (!success) return
    try {
      await closeConversationDraft(partner.id, proposedIntent.id, proposedIntent.revision, 'confirmed')
      setProposedIntent(null)
    } catch (error) {
      setError('Action saved, but the conversation record could not be closed: ' + message(error))
      // Prevent duplicate creation from a stale confirmation.
      setProposedIntent(null)
    }
  }
  const onDismissInterpretation = async () => {
    if (!proposedIntent || busy) return
    await action(async () => {
      await closeConversationDraft(partner.id, proposedIntent.id, proposedIntent.revision, 'dismissed')
      setProposedIntent(null)
    })
  }
  const onRun = async () => {
    await action(async () => {
      const report = await runResearchSession(partner.id, selected.id)
      const completed = await getResearchSession(partner.id, selected.id)
      setSelected({ ...completed, report })
      setSessions(old => old.map(s => s.id === selected.id ? completed : s))
    })
  }
  const status = AGENT_STATES[researchAgentStatus({ partner, selected, busy, error })] ?? AGENT_STATES.unavailable
  const aiAvailable = schema?.aiAvailable !== false
  const viewButton = ([id, label]) => <button key={id} type="button" aria-current={focus === id ? 'page' : undefined} onClick={() => setFocus(id)}>
    {label}{id === 'investigations' && sessions.length ? <span className="rk-num">{sessions.length}</span> : null}
  </button>
  return <main className="rk-page rk-ws" data-testid="research-partner-workspace">
    <div className="rk-ws__frame">
      <aside className="rk-ws__rail" aria-label="Research workspace">
        <p className="rk-kicker">Private workspace</p>
        <h1 className="rk-display-s">Research Partner</h1>
        {!!partners.length && <ul className="rk-ws__roster" aria-label="Your research partners">
          {partners.map(agent => <li key={agent.id}><button type="button" disabled={busy}
            aria-current={agent.id === partner?.id && !creating ? 'true' : undefined} onClick={() => onSelect(agent.id)}>
            <span className="rk-ws__dot" aria-hidden="true" />{agent.name}</button></li>)}
        </ul>}
        {!!partners.length && <button className="rk-btn rk-ws__new" type="button" disabled={busy} onClick={() => setCreating(true)}>New partner</button>}
        {partner && !creating && <nav className="rk-ws__views" aria-label={`${partner.name} workspace`}>
          {VIEWS.map(viewButton)}
          <p className="rk-kicker rk-ws__more">More</p>
          {MORE_VIEWS.map(viewButton)}
        </nav>}
        <p className="rk-meta rk-ws__safety">Private to you. Research only. No trade orders or brokerage connection. AI runs start only when you ask and use your research budget.</p>
      </aside>

      <div className="rk-ws__main">
        <Availability schema={schema} />
        {error && <div role="alert" className="tl-notice tl-notice--error">{error}</div>}
        {notice && <p role="status" className="rk-ws__notice">{notice}</p>}

        {(!partner || creating) && <section aria-labelledby="rp-create-title">
          <h2 id="rp-create-title" className="rk-display-m">{partner ? 'New research partner' : 'Create a research partner'}</h2>
          <p className="rk-dek">Give it a name and a question to pursue. It keeps its own agenda, cites its evidence and never trades.</p>
          <form className="rp-form" onSubmit={onCreate}>
            <label htmlFor="rp-name">Name</label>
            <input id="rp-name" value={name} onChange={e => setName(e.target.value)}
              maxLength={120} required placeholder="AI infrastructure researcher" />
            <label htmlFor="rp-objective">What should it investigate?</label>
            <textarea id="rp-objective" value={objective} onChange={e => setObjective(e.target.value)}
              rows={4} maxLength={2000} required placeholder="Investigate businesses building data center infrastructure..." />
            <details className="rk-ws__optional">
              <summary>Personality and sources (optional)</summary>
              <AgentConfigurationFields schema={schema} value={draft} onChange={setDraft} disabled={busy} />
            </details>
            <div className="rk-ws__actions">
              <button className="rk-btn rk-btn--primary" type="submit" disabled={busy}>Create research partner</button>
              {partner && <button className="rk-btn" type="button" disabled={busy} onClick={() => setCreating(false)}>Cancel</button>}
            </div>
          </form>
        </section>}

        {partner && !creating && <div key={partner.id}>
          <header className="rk-ws__head">
            <p className="rk-kicker">{partner.name} · <span className={`rk-ws__status rk-ws__status--${status[2]}`}>{status[0]}</span></p>
            <p className="rk-ws__mandate">{partner.mandate?.content?.objective}</p>
          </header>

          {focus === 'research' && <div className="rk-ws__desk">
            <div>
              <section className="rk-ws__compose" aria-label="Ask">
                {configProposal && <section className="rp-intent-proposal" aria-label="Proposed configuration change">
                  <h3>Review configuration change</h3>
                  <p>Approval writes the next configuration version. Existing conversations stay on this partner.</p>
                  <ul>{configProposal.changes.map((change, index) =>
                    <li key={index}>{change.label}: {String(change.from)} to {String(change.to)}</li>)}</ul>
                  <button className="rk-btn rk-btn--primary" type="button" disabled={busy || configProposal.expectedVersion == null}
                    onClick={onApproveConfiguration}>Approve and save</button>
                  <button className="rk-btn" type="button" disabled={busy} onClick={() => setConfigProposal(null)}>Dismiss</button>
                </section>}
                <form className="rp-form" onSubmit={onResearch}>
                  <label htmlFor="rp-question">Ask your Research Partner</label>
                  <textarea id="rp-question" value={question}
                    onChange={e => { setQuestion(e.target.value); setProposedIntent(null) }}
                    rows={3} maxLength={interpretWithAI ? 2000 : 6000} required
                    placeholder="Ask a question, request a follow-up, or change your research direction…" />
                  <div className="rk-ws__actions">
                    {aiAvailable && <label className="rp-ai-optin">
                      <input type="checkbox" checked={interpretWithAI} disabled={busy}
                        onChange={e => { setInterpretWithAI(e.target.checked); setProposedIntent(null) }} />
                      Use AI to read my request (uses your research budget)
                    </label>}
                    <button className="rk-btn rk-btn--primary" type="submit" disabled={busy}>
                      {interpretWithAI ? 'Interpret request' : 'Continue'}
                    </button>
                  </div>
                </form>
                {proposedIntent && <section className="rp-intent-proposal" aria-label="Proposed research action">
                  <h3>{proposedIntent.proposal.type === 'clarify' ? 'Clarification needed' : 'Review proposed action'}</h3>
                  <p>{proposedIntent.proposal.type === 'clarify'
                    ? proposedIntent.proposal.clarification : proposedIntent.proposal.explanation}</p>
                  <p className="rk-meta">Original request: {proposedIntent.requestText}</p>
                  {proposedIntent.answerText && <p className="rk-meta">Your clarification: {proposedIntent.answerText}</p>}
                  {proposedIntent.proposal.type === 'clarify' && !proposedIntent.answerText && <form className="rp-form"
                    onSubmit={onAnswerClarification}>
                    <label htmlFor="rp-clarification-answer">Your answer</label>
                    <textarea id="rp-clarification-answer" required maxLength={700} rows={2}
                      value={clarificationAnswer} onChange={e => setClarificationAnswer(e.target.value)} />
                    <button type="submit" className="rk-btn rk-btn--primary" disabled={busy}>Continue interpretation</button>
                  </form>}
                  {proposedIntent.proposal.type !== 'clarify' && <>
                    <p className="rk-meta">{
                      proposedIntent.proposal.type === 'mandate_proposal' ? 'Propose research direction' :
                        proposedIntent.proposal.type === 'follow_up' ? 'Save a linked follow-up' :
                          'Save a new investigation'
                    } · No automatic model run, mandate approval, or trade.</p>
                    <button type="button" className="rk-btn rk-btn--primary"
                      disabled={busy} onClick={onConfirmInterpretation}>Confirm proposed action</button>
                  </>}
                  <button type="button" className="rk-btn"
                    disabled={busy} onClick={onDismissInterpretation}>Dismiss proposal</button>
                </section>}
              </section>
              {selected
                ? <Report key={selected.id} session={selected} onFeedback={onFeedback}
                  onFollowUp={onFollowUp} onRun={onRun} onCreateStrategy={() => setFocus('strategies')} busy={busy}/>
                : null}
            </div>
            <aside className="rk-ws__side">
              <SectionHead title="Recent investigations" action={sessions.length > 5 ? <button type="button" className="rk-link" onClick={() => setFocus('investigations')}>All {sessions.length}</button> : null} />
              <InvestigationList sessions={sessions} onOpen={onSelectSession} limit={5} selectedId={selected?.id} />
              <SectionHead title="Paper strategies" action={<button type="button" className="rk-link" onClick={() => setFocus('strategies')}>Open</button>} />
              {!strategies.length ? <p className="rk-meta">No paper strategies yet.</p> : <ul className="rk-ws__list rk-ws__list--plain">
                {strategies.map(st => <li key={st.id}><span className="rk-ws__q">{st.name}</span><span className="rk-meta">{st.status === 'draft' ? 'Draft' : st.status === 'approved' ? 'Approved' : st.status}</span></li>)}
              </ul>}
            </aside>
          </div>}

          {focus === 'investigations' && <section aria-label="Investigations">
            <SectionHead title="Investigations" />
            <InvestigationList sessions={sessions} onOpen={onSelectSession} selectedId={selected?.id} />
          </section>}
          {focus === 'strategies' && <PaperStrategyStudio key={'studio-'+partner.id}
            partnerId={partner.id} session={selected}/>}
          {focus === 'activity' && <ResearchActivityTimeline key={'activity-'+partner.id}
            partnerId={partner.id}
            onOpenSession={async sessionId => {
              await action(async () => {
                setSelected(await getResearchSession(partner.id, sessionId))
                setFocus('research')
              })
            }}
            onOpenStrategy={() => setFocus('strategies')}/>}
          {focus === 'monitoring' && <ResearchMonitorPanel key={'monitor-'+partner.id}
            partnerId={partner.id} watchlist={partner.mandate?.content?.watchlist || []}/>}
          {focus === 'theses' && <ThesisHistory key={partner.id} partnerId={partner.id} session={selected}/>}
          {focus === 'record' && <PartnerResearchRecord key={'record-'+partner.id} partnerId={partner.id}/>}
          {focus === 'settings' && <section aria-label="Settings" className="rk-ws__settings">
            <section className="rk-section" aria-labelledby="rp-direction">
              <SectionHead id="rp-direction" title="Research direction" />
              <p className="rk-meta">Research goals are hypotheses, not verified claims. Changes need your approval. Now on version {partner.currentMandateVersion}{partner.configuration ? `; settings version ${partner.configuration.version}` : ''}.</p>
              <MandateDialoguePanel key={directionSeed || partner.id} partner={partner} initialMessage={directionSeed} aiAvailable={aiAvailable}
                onApproved={async () => {
                  setPartner(await getResearchPartner(partner.id))
                  setDirectionSeed('')
                  setNotice('Your approved research mandate is saved as a new version.')
                }} />
            </section>
            {partner.configuration && <section className="rk-section" aria-labelledby="rp-personality">
              <SectionHead id="rp-personality" title="Personality and research" />
              <form className="rp-form" onSubmit={onSaveConfiguration}>
                <AgentConfigurationFields schema={schema} value={draft} onChange={setDraft} disabled={busy} />
                <button className="rk-btn" type="submit" disabled={busy || !draft}>Save configuration</button>
                <p className="rk-meta">Saving writes the next configuration version. Existing conversations stay with this partner. The research objective stays unchanged.</p>
              </form>
            </section>}
          </section>}
        </div>}
      </div>
    </div>
  </main>
}

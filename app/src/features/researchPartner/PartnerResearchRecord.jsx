import { useCallback, useEffect, useState } from 'react'
import { sessionDate } from '../../ui/format'
import { Corrections, ExpectationResult, HorizonOutlook, Investigation, SelfEvaluation } from '../../ui/research/ResearchRecord'
import { HistoryRecord } from '../community/profile/ResearchHistory'
import { getPartnerResearchLedger, runPartnerLedgerSession } from './researchPartnerApi'

/**
 * The partner's longitudinal research: the same workflow the AI personalities run (agenda,
 * investigation, horizon outlooks, expectations graded by Alpha Engine, corrections,
 * self-evaluation and history), driven by this partner's mandate. Private to the owner.
 */
export default function PartnerResearchRecord({ partnerId }) {
  const [state, setState] = useState({ status: 'loading', data: null, error: null })
  const [running, setRunning] = useState(false)
  const load = useCallback(() => Promise.resolve().then(() => getPartnerResearchLedger(partnerId))
    .then(data => setState({ status: 'ready', data, error: null }))
    .catch(e => setState({ status: 'error', data: null, error: e?.message ?? 'Unavailable' })), [partnerId])
  useEffect(() => { load() }, [load])

  const run = async () => {
    setRunning(true)
    try {
      await runPartnerLedgerSession(partnerId)
      await load()
    } catch (e) {
      setState(s => ({ ...s, error: e?.message ?? 'The session could not run' }))
    } finally { setRunning(false) }
  }

  if (state.status === 'loading') return <p className="tl-small tl-muted" role="status">Loading research record…</p>
  if (state.status === 'error' && !state.data) return <p className="tl-small tl-muted">Research record is unavailable: {state.error}</p>
  const d = state.data
  const last = d.sessions?.[0] ?? null
  const ranToday = last && last.session === d.asOfSession && last.status === 'completed'
  return (
    <section className="tl-section" aria-label="Research record" data-testid="partner-research-record">
      <h2 className="tl-section-title">Research record</h2>
      <p className="tl-section-note">
        Your partner keeps a running research agenda from its mandate: it investigates one question per session with Alpha Engine
        evidence, writes outlooks for its horizons, sets expectations Alpha Engine grades, corrects itself and evaluates its own record.
        Private to you; research only, paper simulation only. Each session uses your Research Partner budget.
      </p>
      <p>
        <button type="button" className="tl-btn tl-btn--primary" onClick={run} disabled={running || ranToday || !d.enabled}>
          {running ? 'Researching…' : ranToday ? 'Today\'s session is done' : 'Run today\'s research session'}
        </button>
        {!d.enabled && <span className="tl-small tl-muted"> Research Partner AI is not enabled.</span>}
      </p>
      {state.error && <p className="tl-small" role="alert">{state.error}</p>}

      {last && (
        <div data-testid="partner-last-session">
          <h3 className="tl-research-panel__title">Last session · {sessionDate(last.session)} · {last.status.replace('_', ' ')}</h3>
          {last.investigation && <Investigation item={last.investigation} />}
          {last.summary && <p className="tl-small">{last.summary}</p>}
          {last.noFindingReason && <p className="tl-small tl-muted">No finding: {last.noFindingReason}</p>}
        </div>
      )}

      {d.horizonOutlooks?.length > 0 && (
        <div data-testid="partner-outlooks">
          <h3 className="tl-research-panel__title">Outlooks by horizon</h3>
          {d.horizonOutlooks.map(h => <HorizonOutlook key={h.horizon} item={h} />)}
        </div>
      )}

      <div className="tl-research-grid">
        <div>
          <h3 className="tl-research-panel__title">Findings <span className="tl-count">{d.findings?.length ?? 0}</span></h3>
          {(d.findings ?? []).length === 0
            ? <p className="tl-small tl-muted">No findings yet. Findings must cite evidence and state their limits.</p>
            : <ul className="tl-research-findings__list">{d.findings.map(f => (
              <li key={f.id} className="tl-research-finding">
                <p className="tl-small tl-muted">{sessionDate(f.openedSession)}{f.symbol ? ` · ${f.symbol}` : ''}</p>
                <Corrections corrections={f.body.corrections} />
                <p className="tl-research-finding__claim">{f.body.claim}</p>
                {f.body.limitations?.length > 0 && <p className="tl-small tl-muted">Limits: {f.body.limitations.join(' ')}</p>}
              </li>))}</ul>}
        </div>
        <div>
          <h3 className="tl-research-panel__title">Agenda</h3>
          <ul className="tl-home-pulse__list" data-testid="partner-agenda">
            {(d.theses ?? []).map(t => <li key={t.id} className="tl-small"><strong>Thesis [{t.status}]</strong> {t.title}</li>)}
            {(d.questions ?? []).map(q => <li key={q.id} className="tl-small"><strong>Question [{q.status}]</strong> {q.body.question ?? q.title}</li>)}
            {(d.upcoming ?? []).map(w => <li key={w.id} className="tl-small"><strong>{sessionDate(w.eventDate)}{w.eventDateBasis === 'estimated' ? ' (estimated)' : ''}</strong> {w.title}</li>)}
            {!(d.theses?.length || d.questions?.length || d.upcoming?.length) && <li className="tl-small tl-muted">Nothing open yet.</li>}
          </ul>
        </div>
      </div>

      {d.expectations?.length > 0 && (
        <div>
          <h3 className="tl-research-panel__title">Expectations and how they turned out</h3>
          {d.expectations.map(x => <ExpectationResult key={x.id} item={x} />)}
        </div>
      )}
      {d.latestEvaluation && <SelfEvaluation item={d.latestEvaluation} />}
      {d.history && <HistoryRecord history={d.history} />}
    </section>
  )
}

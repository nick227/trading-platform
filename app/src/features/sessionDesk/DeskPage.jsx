import { useEffect, useState } from 'react'
import { get, post } from '../../api/client'
import DeskChart from './DeskChart'
import JournalForm from './JournalForm'
import { LIFECYCLE_LABEL, PLAYBOOK_LABEL, STAND_DOWN_LABEL } from './labels'
import './sessionDesk.css'

const GATES = [
  ['regime', 'Regime'],
  ['location', 'Location'],
  ['participation', 'Participation'],
  ['flow', 'Flow']
]

export default function DeskPage() {
  const [boot, setBoot] = useState(null)
  const [snapshot, setSnapshot] = useState(null)
  const [audit, setAudit] = useState(null)
  const [view, setView] = useState('brief')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  useEffect(() => { get('/session-desk/bootstrap').then(setBoot).catch(err => setError(err.serverMessage || err.message)) }, [])

  const run = async (work) => {
    setBusy(true)
    setError('')
    try {
      const next = await work()
      setSnapshot(next)
      return next
    } catch (err) {
      setError(err.serverMessage || err.message)
      return null
    } finally {
      setBusy(false)
    }
  }

  const showAudit = async () => {
    if (!snapshot) return
    setView('audit')
    setAudit(await get(`/session-desk/sessions/${snapshot.sessionId}/audit`))
  }

  const stoodDown = snapshot?.lifecycleState === 'STAND_DOWN'

  return (
    <main className="desk-page">
      <h1 className="tl-title">Session desk</h1>
      <div className="desk-switch" role="tablist" aria-label="Session desk views">
        <button type="button" className="tl-btn tl-btn--secondary tl-btn--sm" onClick={() => setView('brief')}>Morning Brief</button>
        <button type="button" className="tl-btn tl-btn--secondary tl-btn--sm" onClick={() => setView('desk')}>Live Desk</button>
        <button type="button" className="tl-btn tl-btn--secondary tl-btn--sm" onClick={showAudit}>Post-Session Audit</button>
      </div>
      {error && <p role="alert">{error}</p>}
      {!snapshot && boot && (
        <div className="desk-switch">
          {boot.packs.map(pack => (
            <button key={pack.id} type="button" className="tl-btn" disabled={busy || !boot.budgets[0]} onClick={() => run(() => post('/session-desk/sessions', { budgetProfileId: boot.budgets[0].id, replayPackId: pack.id }))}>{pack.title}</button>
          ))}
        </div>
      )}
      {snapshot && (
        <>
          <div className="desk-strip">
            <strong>{LIFECYCLE_LABEL[snapshot.lifecycleState]}</strong>
            <span>{PLAYBOOK_LABEL[snapshot.context.activePlaybookId]}</span>
            <span>Losses {snapshot.guardrails.consecutiveLosses}/{snapshot.guardrails.maxConsecutiveLosses}</span>
            <span>{Math.max(0, snapshot.guardrails.sessionWindowMinutes - snapshot.guardrails.elapsedMinutes)}m left</span>
            <span>Floor {snapshot.guardrails.minFiveMinVolume}</span>
            <span className="desk-badge">{snapshot.provenance.isReplay ? 'REPLAY' : 'LIVE'}</span>
            {snapshot.provenance.isProxy && <span className="desk-badge">PROXY</span>}
          </div>
          {view !== 'audit' && snapshot.chart && <DeskChart chart={snapshot.chart} provenance={snapshot.provenance} />}
          {view === 'brief' && (
            <section>
              <p>{snapshot.context.structureState} · {snapshot.context.volatilityState} · {PLAYBOOK_LABEL[snapshot.context.activePlaybookId]}</p>
              <ul className="desk-gates">
                {snapshot.context.playbookRouting.map(item => (
                  <li key={item.playbookId}><span>{PLAYBOOK_LABEL[item.playbookId]}</span><span>{item.status}</span></li>
                ))}
              </ul>
              {snapshot.lifecycleState === 'PRE_MARKET_LOCK' && (
                <button type="button" className="tl-btn tl-btn--primary" disabled={busy} onClick={async () => {
                  const next = await run(() => post(`/session-desk/sessions/${snapshot.sessionId}/lock-plan`, {}))
                  if (next) setView('desk')
                }}>Lock plan and open Live Desk</button>
              )}
            </section>
          )}
          {view === 'desk' && (
            <section>
              {snapshot.context.hourlyDriftNote && <p>{snapshot.context.hourlyDriftNote}</p>}
              <ol className="desk-gates">
                {GATES.map(([key, label], index) => (
                  <li key={key}>
                    <span>{index + 1}. {label}</span>
                    <span>{snapshot.fourGates.barTimestamp == null ? '—' : snapshot.fourGates[key] ? 'Pass' : 'Blocked'}</span>
                  </li>
                ))}
              </ol>
              {snapshot.fourGates.blockedByGate && <p>Stored block: {snapshot.fourGates.blockedByGate}</p>}
              {stoodDown && (
                <div className="desk-stand">
                  <p>{STAND_DOWN_LABEL[snapshot.standDownReason]}</p>
                  <button type="button" className="tl-btn tl-btn--primary" onClick={async () => { await run(() => post(`/session-desk/sessions/${snapshot.sessionId}/stand-down`, { action: 'audit' })); await showAudit() }}>Open post-session audit</button>
                </div>
              )}
              <button type="button" className="tl-btn" disabled={busy || snapshot.lifecycleState === 'PRE_MARKET_LOCK' || snapshot.lifecycleState === 'AUDITED'} onClick={() => run(() => post(`/session-desk/sessions/${snapshot.sessionId}/step-bar`, {}))}>Step bar</button>
              {!stoodDown && snapshot.lifecycleState !== 'AUDITED' && snapshot.lifecycleState !== 'PRE_MARKET_LOCK' && (
                <button type="button" className="tl-btn tl-btn--primary" disabled={busy} onClick={async () => {
                  const next = await run(() => post(`/session-desk/sessions/${snapshot.sessionId}/stand-down`, { action: 'audit' }))
                  if (!next) return
                  setView('audit')
                  setAudit(await get(`/session-desk/sessions/${snapshot.sessionId}/audit`))
                }}>Record post-session audit</button>
              )}
              {!stoodDown && snapshot.lifecycleState !== 'AUDITED' && (
                <button type="button" className="tl-btn tl-btn--quiet" disabled={busy || snapshot.lifecycleState === 'PRE_MARKET_LOCK'} onClick={() => run(() => post(`/session-desk/sessions/${snapshot.sessionId}/stand-down`, { action: 'manual' }))}>Stand down</button>
              )}
              <JournalForm snapshot={snapshot} busy={busy} onSubmit={body => {
                if (body.tradeId) return run(() => post(`/session-desk/sessions/${snapshot.sessionId}/journal-trades/${body.tradeId}/close`, body))
                return run(() => post(`/session-desk/sessions/${snapshot.sessionId}/journal-trades`, body))
              }} />
            </section>
          )}
          {view === 'audit' && audit && (
            <section>
              <p>Locked playbook {PLAYBOOK_LABEL[snapshot.context.activePlaybookId]}</p>
              {snapshot.context.hourlyDriftNote && <p>{snapshot.context.hourlyDriftNote}</p>}
              <h2 className="tl-section-title">Process and rule violations</h2>
              {audit.journal.length === 0 && <p>No journal trades.</p>}
              <ul className="desk-gates">
                {audit.journal.filter(trade => trade.outcomeCategory !== 'RULE_VIOLATION').map(trade => (
                  <li key={trade.id}><span>{trade.direction} {trade.outcomeCategory ?? 'Open'}</span><span>{trade.realizedR == null ? 'Open' : `${trade.realizedR}R`}</span></li>
                ))}
              </ul>
              <h2 className="tl-section-title">Rule violations</h2>
              <ul className="desk-gates">
                {audit.journal.filter(trade => trade.outcomeCategory === 'RULE_VIOLATION').map(trade => (
                  <li key={trade.id}><span>{trade.direction} {trade.violationTag}</span><span>{trade.realizedR}R</span></li>
                ))}
              </ul>
              <h2 className="tl-section-title">Skipped setups</h2>
              <ul className="desk-gates">
                {audit.skipped.map(skip => (
                  <li key={`${skip.candidatePlaybook}-${skip.blockedByGate}`}><span>{PLAYBOOK_LABEL[skip.candidatePlaybook]} · {skip.blockedByGate}</span><span className="desk-badge">Hypothetical</span><span>{skip.hypotheticalR == null ? '—' : Number(skip.hypotheticalR).toFixed(4)}</span></li>
                ))}
              </ul>
            </section>
          )}
        </>
      )}
    </main>
  )
}

import { useEffect, useState } from 'react'
import { get, post } from '../../api/client'
import DeskChart from './DeskChart'
import DeskSetup from './DeskSetup'
import DeskSummary from './DeskSummary'
import { STAGE, price } from './copy.js'
import './sessionDesk.css'

export default function DeskPage() {
  const [boot, setBoot] = useState(null)
  const [budgetId, setBudgetId] = useState('')
  const [snapshot, setSnapshot] = useState(null)
  const [audit, setAudit] = useState(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    get('/session-desk/bootstrap').then(data => {
      setBoot(data)
      setBudgetId(current => current || data.budgets[0]?.id || '')
    }).catch(err => setError(err.serverMessage || err.message))
  }, [])

  useEffect(() => {
    if (!snapshot) { setAudit(null); return undefined }
    let cancel = false
    get(`/session-desk/sessions/${snapshot.sessionId}/audit`).then(data => { if (!cancel) setAudit(data) }).catch(() => { if (!cancel) setAudit(null) })
    return () => { cancel = true }
  }, [snapshot])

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

  const stage = snapshot ? STAGE[snapshot.lifecycleState] : null
  const pack = boot?.packs.find(item => item.slug === snapshot?.packSlug)
  const budget = boot?.budgets.find(item => item.id === budgetId)
  const reviewed = snapshot?.lifecycleState === 'AUDITED'
  const guard = snapshot?.guardrails
  const postTrade = body => {
    if (body.tradeId) return run(() => post(`/session-desk/sessions/${snapshot.sessionId}/journal-trades/${body.tradeId}/close`, body))
    return run(() => post(`/session-desk/sessions/${snapshot.sessionId}/journal-trades`, body))
  }

  return (
    <main className="tl-page">
      <header className="tl-header">
        <div>
          <h1 className="tl-title">Session desk</h1>
          <p className="tl-lede">{stage ? stage.help : 'Pick a replay pack. The plan, the checks, and the review stay on this page.'}</p>
          {stage && <p className={`tl-status${stage.tone ? ` tl-status--${stage.tone}` : ''}`}>{stage.label}</p>}
          {snapshot && (
            <div className="desk-pills">
              <span className="desk-pill" title="This session replays a recorded pack.">{snapshot.provenance.isReplay ? 'Replay' : 'Live'}</span>
              {snapshot.provenance.isProxy && <span className="desk-pill" title="Prices stand in for the live contract.">Proxy</span>}
              <span className="desk-pill" title="Gamma levels are a simple estimate, not live dealer positioning.">Gamma is approximate</span>
            </div>
          )}
        </div>
        {snapshot && <button type="button" className="tl-btn tl-btn--quiet" onClick={() => setSnapshot(null)}>Start another session</button>}
      </header>
      {error && <p role="alert">{error}</p>}
      {!snapshot && boot && (
        <section className="tl-section">
          <div className="tl-section-head"><h2 className="tl-section-title">Start a session</h2></div>
          {boot.budgets.length > 1 && (
            <label className="tl-field"><span className="tl-label">Session limits</span>
              <select className="tl-input" value={budgetId} onChange={event => setBudgetId(event.target.value)}>
                {boot.budgets.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
              </select>
            </label>
          )}
          <div className="tl-action-row">
            {boot.packs.map(item => (
              <button key={item.id} type="button" className="tl-btn tl-btn--secondary" disabled={busy || !budgetId} onClick={() => run(() => post('/session-desk/sessions', { budgetProfileId: budgetId, replayPackId: item.id }))}>{item.title}</button>
            ))}
          </div>
        </section>
      )}
      {snapshot && guard && (
        <dl className="tl-stats">
          <div className="tl-stat"><dt>Pack</dt><dd>{pack?.title ?? 'Replay'}<small>{budget?.name}</small></dd></div>
          <div className="tl-stat"><dt>Losses</dt><dd>{guard.consecutiveLosses} / {guard.maxConsecutiveLosses}<small>in a row</small></dd></div>
          <div className="tl-stat"><dt>Time left</dt><dd>{Math.max(0, guard.sessionWindowMinutes - guard.elapsedMinutes)} min<small>of {guard.sessionWindowMinutes}</small></dd></div>
          <div className="tl-stat"><dt>Volume floor</dt><dd>{price(guard.minFiveMinVolume)}<small>{guard.isMicroHabitMode ? 'Micro-habit session' : 'Per five-minute bar'}</small></dd></div>
        </dl>
      )}
      {snapshot && !reviewed && (
        <div className="desk-stage">
          <section className="tl-card-shell" aria-label="Price and levels">
            <DeskChart chart={snapshot.chart} gate={snapshot.fourGates} />
          </section>
          <DeskSetup
            snapshot={snapshot}
            busy={busy}
            onLock={() => run(() => post(`/session-desk/sessions/${snapshot.sessionId}/lock-plan`, {}))}
            onStep={() => run(() => post(`/session-desk/sessions/${snapshot.sessionId}/step-bar`, {}))}
            onStandDown={() => run(() => post(`/session-desk/sessions/${snapshot.sessionId}/stand-down`, { action: 'manual' }))}
            onReview={() => run(() => post(`/session-desk/sessions/${snapshot.sessionId}/stand-down`, { action: 'audit' }))}
            onTrade={postTrade}
          />
        </div>
      )}
      {snapshot && <DeskSummary snapshot={snapshot} audit={audit} />}
    </main>
  )
}

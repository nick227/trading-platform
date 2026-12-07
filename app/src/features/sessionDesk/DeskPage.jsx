import { useEffect, useState } from 'react'
import { get, post } from '../../api/client'
import DeskBrief from './DeskBrief'
import DeskChart from './DeskChart'
import DeskDigest from './DeskDigest'
import DeskSummary from './DeskSummary'
import PaperPulse from './PaperPulse'
import { nightlyNote } from './briefing.js'
import { dayHelperLines } from './dayHelper.js'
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

  const reviewed = snapshot?.lifecycleState === 'AUDITED'
  const closed = reviewed || snapshot?.lifecycleState === 'STAND_DOWN'
  const postTrade = body => {
    if (body.tradeId) return run(() => post(`/session-desk/sessions/${snapshot.sessionId}/journal-trades/${body.tradeId}/close`, body))
    return run(() => post(`/session-desk/sessions/${snapshot.sessionId}/journal-trades`, body))
  }

  const note = snapshot ? nightlyNote(snapshot) : null

  return (
    <main className="tl-page desk-page">
      <header className="tl-header">
        <h1 className="tl-title">Dashboard</h1>
        {snapshot && <button type="button" className="tl-btn tl-btn--quiet" onClick={() => setSnapshot(null)}>Another session</button>}
      </header>
      {error && <p role="alert">{error}</p>}
      {!snapshot && boot && (
        <section className="tl-section">
          <p className="tl-lede">Pick a recorded session. The note gives you where value sits, the one plan, and the line that kills it.</p>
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
      {snapshot && (
        <div className={reviewed ? 'desk-stage desk-stage--note' : 'desk-stage'}>
          <DeskBrief
            note={note}
            lines={dayHelperLines(snapshot, audit?.gates)}
            snapshot={snapshot}
            busy={busy}
            onLock={() => run(() => post(`/session-desk/sessions/${snapshot.sessionId}/lock-plan`, {}))}
            onStep={() => run(() => post(`/session-desk/sessions/${snapshot.sessionId}/step-bar`, {}))}
            onStandDown={() => run(() => post(`/session-desk/sessions/${snapshot.sessionId}/stand-down`, { action: 'manual' }))}
            onReview={() => run(() => post(`/session-desk/sessions/${snapshot.sessionId}/stand-down`, { action: 'audit' }))}
            onTrade={postTrade}
          />
          {!reviewed && (
            <section className="tl-card-shell" aria-label="Price and levels">
              <DeskChart chart={snapshot.chart} provenance={snapshot.provenance} />
            </section>
          )}
        </div>
      )}
      {snapshot && closed && <DeskSummary snapshot={snapshot} audit={audit} />}
      {(!snapshot || !closed) && <PaperPulse />}
      <DeskDigest />
    </main>
  )
}

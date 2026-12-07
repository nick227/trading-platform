import { useEffect, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { get, post } from '../../api/client'
import { chooseSession } from './chooseSession.js'
import DeskBrief from './DeskBrief'
import DeskChart from './DeskChart'
import DeskDigest from './DeskDigest'
import DeskSummary from './DeskSummary'
import { nightlyNote } from './briefing.js'
import { dayHelperLines } from './dayHelper.js'
import './sessionDesk.css'

export default function DeskPage() {
  const [searchParams] = useSearchParams()
  const packQuery = searchParams.get('pack')
  const [snapshot, setSnapshot] = useState(null)
  const [audit, setAudit] = useState(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    let cancel = false
    setSnapshot(null)
    setError('')
    get('/session-desk/bootstrap').then(async data => {
      const choice = chooseSession(data, packQuery)
      if (choice.error) throw Object.assign(new Error(choice.error), { serverMessage: choice.error })
      const next = choice.sessionId
        ? await get(`/session-desk/sessions/${choice.sessionId}`)
        : await post('/session-desk/sessions', choice.create)
      if (!cancel) setSnapshot(next)
    }).catch(err => { if (!cancel) setError(err.serverMessage || err.message) })
    return () => { cancel = true }
  }, [packQuery])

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
      {error && <p role="alert">{error}</p>}
      {snapshot && note && (
        <header className="desk-identity">
          <h1 className="desk-instrument">{note.instrument}</h1>
          <p className="desk-session-line">{note.sessionLine}</p>
        </header>
      )}
      {snapshot && !reviewed && (
        <section className="tl-card-shell desk-chart-card" aria-label="Price and levels">
          <DeskChart chart={snapshot.chart} provenance={snapshot.provenance} strategy={note.strategy} />
        </section>
      )}
      {snapshot && (
        <section className="tl-card-shell desk-brief-card" aria-label="Morning note">
          <DeskBrief
            note={note}
            lines={dayHelperLines(snapshot, audit?.gates)}
            snapshot={snapshot}
            busy={busy}
            onStep={() => run(() => post(`/session-desk/sessions/${snapshot.sessionId}/step-bar`, {}))}
            onStandDown={() => run(() => post(`/session-desk/sessions/${snapshot.sessionId}/stand-down`, { action: 'manual' }))}
            onReview={() => run(() => post(`/session-desk/sessions/${snapshot.sessionId}/stand-down`, { action: 'audit' }))}
            onTrade={postTrade}
          />
        </section>
      )}
      {snapshot && closed && <DeskSummary snapshot={snapshot} audit={audit} />}
      <DeskDigest />
    </main>
  )
}

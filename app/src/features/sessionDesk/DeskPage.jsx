import { useEffect, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { get, post } from '../../api/client'
import { chooseSession } from './chooseSession.js'
import DeskBrief from './DeskBrief'
import DeskChart from './DeskChart'
import DeskDigest from './DeskDigest'
import DeskSummary from './DeskSummary'
import PlaybookSwitcher from './PlaybookSwitcher'
import { formatSessionDay } from './briefing.js'
import { INSTRUMENTS, instrumentLabel } from './instruments.js'
import { DEFAULT_PLAYBOOK } from './playbooks.js'
import { readRiskBudgetUsd, writeRiskBudgetUsd } from './riskBudget.js'
import './sessionDesk.css'

export default function DeskPage() {
  const [searchParams, setSearchParams] = useSearchParams()
  const packQuery = searchParams.get('pack')
  const symbol = (searchParams.get('symbol') || 'MNQ').toUpperCase()
  const [snapshot, setSnapshot] = useState(null)
  const [audit, setAudit] = useState(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [playbookId, setPlaybookId] = useState(DEFAULT_PLAYBOOK)
  const [riskBudgetUsd, setRiskBudgetUsd] = useState(() => readRiskBudgetUsd())

  useEffect(() => {
    let cancel = false
    setSnapshot(null)
    setError('')
    get('/session-desk/bootstrap').then(async data => {
      const choice = chooseSession(data, { packQuery, symbol })
      if (choice.error) throw Object.assign(new Error(choice.error), { serverMessage: choice.error })
      const next = choice.sessionId
        ? await get(`/session-desk/sessions/${choice.sessionId}`)
        : await post('/session-desk/sessions', choice.create)
      if (!cancel) setSnapshot(next)
    }).catch(err => { if (!cancel) setError(err.serverMessage || err.message) })
    return () => { cancel = true }
  }, [packQuery, symbol])

  useEffect(() => {
    if (!snapshot) { setAudit(null); return undefined }
    setPlaybookId(snapshot.context?.activePlaybookId || DEFAULT_PLAYBOOK)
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
  const sessionLine = snapshot ? formatSessionDay(snapshot.sessionDate) : null

  return (
    <main className="tl-page desk-page">
      {error && <p role="alert">{error}</p>}
      <header className="desk-identity">
        <div className="desk-identity-row">
          <h1 className="desk-instrument">{instrumentLabel(symbol)}</h1>
          <div className="desk-asset-pill" role="group" aria-label="Asset">
            {INSTRUMENTS.map(item => (
              <button
                key={item.symbol}
                type="button"
                className={`desk-asset-pill-btn${symbol === item.symbol ? ' is-active' : ''}`}
                aria-pressed={symbol === item.symbol}
                onClick={() => setSearchParams({ symbol: item.symbol })}
              >
                {item.symbol}
              </button>
            ))}
          </div>
        </div>
        {sessionLine && <p className="desk-session-line">{sessionLine}</p>}
        {snapshot && (
          <div className="desk-playbook-row">
            <PlaybookSwitcher value={playbookId} onChange={setPlaybookId} />
          </div>
        )}
      </header>
      {snapshot && (
        <section className="tl-card-shell desk-chart-card" aria-label="Live market chart">
          <DeskChart
            symbol={symbol}
            chart={snapshot.chart}
            isReplay={Boolean(snapshot.provenance?.isReplay)}
            playbookId={playbookId}
          />
        </section>
      )}
      {snapshot && (
        <section className="desk-log-panel" aria-label="Session messages">
          <DeskBrief
            snapshot={snapshot}
            gates={audit?.gates}
            skipped={audit?.skipped}
            playbookId={playbookId}
            riskBudgetUsd={riskBudgetUsd}
            onRiskBudgetChange={value => setRiskBudgetUsd(writeRiskBudgetUsd(value))}
            busy={busy}
            onStep={() => run(() => post(`/session-desk/sessions/${snapshot.sessionId}/step-bar`, {}))}
            onStandDown={() => run(() => post(`/session-desk/sessions/${snapshot.sessionId}/stand-down`, { action: 'manual' }))}
            onReview={() => run(() => post(`/session-desk/sessions/${snapshot.sessionId}/stand-down`, { action: 'audit' }))}
            onTrade={postTrade}
            onAdherence={status => run(() => post(`/session-desk/sessions/${snapshot.sessionId}/adherence`, { status }))}
          />
        </section>
      )}
      {snapshot && closed && <DeskSummary snapshot={snapshot} audit={audit} />}
      <DeskDigest />
    </main>
  )
}

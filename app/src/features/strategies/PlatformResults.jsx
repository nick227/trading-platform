import { useEffect, useState } from 'react'
import { loadPlatformResults } from '../bots/botsApi'
import { listJoin, money, plural, ratioPct, sessionDate, signedMoney } from '../../ui/format'

// Below these, results are an anecdote, not evidence.
export const MIN_CLOSED_TRADES = 5
export const MIN_SESSIONS = 5

/** Whether a template's results are enough to judge. Never a performance claim otherwise. */
export function resultsMaturity(r) {
  if (!r || r.fills === 0) return 'none'
  const sessions = r.firstSession && r.lastSession ? Math.round((Date.parse(r.lastSession) - Date.parse(r.firstSession)) / 86_400_000) + 1 : 1
  return r.closedTrades >= MIN_CLOSED_TRADES && sessions >= MIN_SESSIONS ? 'judgeable' : 'early'
}

function period(r) {
  if (!r.firstSession) return ''
  return r.firstSession === r.lastSession ? `on ${sessionDate(r.firstSession)}` : `${sessionDate(r.firstSession)} – ${sessionDate(r.lastSession)}`
}

function Research({ research }) {
  const h = research.holdout
  const gap = h?.hitRate != null && h?.baselineRate != null ? (h.hitRate - h.baselineRate) * 100 : null
  return (
    <div data-testid="platform-research">
      <h3 className="tl-section-title">Research evidence</h3>
      <p className="tl-small m0">
        <strong>{research.model ?? 'Alpha Engine'}</strong>
        {research.horizon ? `, ${research.horizon} horizon` : ''}{research.observedAt ? `, ${sessionDate(research.observedAt, { year: true })}` : ''}.
      </p>
      {gap !== null && (
        <p className="tl-small" style={{ margin: '6px 0 0' }}>
          Correct predictions in a later test {ratioPct(h.hitRate)} vs {ratioPct(h.baselineRate)} always-predict-up comparison <span className={gap >= 0 ? 'tl-pos' : 'tl-neg'}>({gap >= 0 ? '+' : '−'}{Math.abs(gap).toFixed(1)} pts)</span>
        </p>
      )}
      <p className="tl-small" style={{ margin: '6px 0 0' }}>
        {research.edgeOverBaseline === true ? <span className="tl-verdict tl-verdict--edge">Above baseline</span>
          : research.edgeOverBaseline === false ? <span className="tl-verdict tl-verdict--noedge">Did not beat baseline</span> : null}
      </p>
      <p className="tl-small tl-muted" style={{ margin: '6px 0 0' }}>
        {h?.samples ? `${h.samples.toLocaleString()} later-test samples` : 'Later-test sample count unavailable'}
        {h?.start && h?.end ? `, ${sessionDate(h.start, { year: true })} – ${sessionDate(h.end, { year: true })}` : ''}.
        {research.genuineOutOfSample === false ? ' Test separation is not independently verified.' : ''}
        {research.mode === 'historical_replay' ? ' Historical replay research, separate from the results above.' : ''}
        {research.verified ? ' Evidence is digest-verified.' : ''} Research is an input you can test, not a recommendation.
      </p>
    </div>
  )
}

function SimulatedResults({ r }) {
  const m = resultsMaturity(r)
  if (m === 'none') return <p className="tl-small tl-muted m0">No simulated trades yet{r.runningBots ? ` — ${plural(r.runningBots, 'bot')} running` : ''}.</p>
  if (m === 'early') {
    return (
      <p className="tl-small m0" data-testid="platform-results">
        <strong>Too early to judge.</strong> {plural(r.fills, 'simulated fill')} from {plural(r.bots, 'bot')} {period(r)}, {plural(r.closedTrades, 'closed trade')}
        {r.totalPnl !== null ? ` (${signedMoney(r.totalPnl)} at the ${sessionDate(r.pricesAsOf)} close)` : ''}. At least {MIN_CLOSED_TRADES} closed trades across {MIN_SESSIONS} sessions required.
      </p>
    )
  }
  return (
    <>
      <dl className="tl-facts" data-testid="platform-results">
        <dt>P&amp;L at latest close</dt><dd>{signedMoney(r.totalPnl)}</dd>
        <dt>Realized</dt><dd>{signedMoney(r.realizedPnl)}</dd>
        <dt>Closed trades · win rate</dt><dd>{r.closedTrades} · {r.winRate !== null ? `${r.winRate.toFixed(0)}%` : '—'}</dd>
        <dt>Capital in use</dt><dd>{money(r.capitalInUse)}</dd>
        <dt>Bots</dt><dd>{r.bots}</dd>
        <dt>Traded</dt><dd>{listJoin(r.symbols, 4) || '—'}</dd>
      </dl>
      <p className="tl-small tl-muted" style={{ margin: '8px 0 0' }}>Simulated fills · {period(r)}. Results vary by bot settings.</p>
    </>
  )
}

/** Site-wide results from TradeLoom users' simulated bots (never a backtest), plus any research evidence. */
export default function PlatformResults({ templateId }) {
  const [state, setState] = useState({ status: 'loading', row: null })
  useEffect(() => {
    let active = true
    loadPlatformResults(templateId)
      .then((row) => { if (active) setState({ status: 'done', row }) })
      .catch(() => { if (active) setState({ status: 'error', row: null }) })
    return () => { active = false }
  }, [templateId])

  if (state.status === 'loading') return null
  const row = state.row
  return (
    <section className="tl-section" aria-labelledby="platform-results-title" data-testid="platform-results-section">
      <div className="tl-section-head">
        <h2 className="tl-section-title" id="platform-results-title">Results from simulated bot trades</h2>
      </div>
      <p className="tl-content-help">Paper trades from TradeLoom users’ bots running this strategy.</p>
      {state.status === 'error' || !row?.results
        ? <p className="tl-small tl-muted m0">Results are unavailable right now.</p>
        : <SimulatedResults r={row.results} />}
      {row?.research && <div style={{ marginTop: 20 }}><Research research={row.research} /></div>}
    </section>
  )
}

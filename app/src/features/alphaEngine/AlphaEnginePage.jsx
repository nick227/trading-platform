import { useConsoleSection } from './useConsoleSection'
import staticData from './consoleStatic.json'
import whatWeTested from '../alphaEnginePublic/researchLedger.json'
import { VERDICT } from '../alphaEnginePublic/data'
import '../alphaEnginePublic/alphaEnginePublic.css'
import './console.css'

/**
 * Admin engine console (/admin/alpha-engine): three panels only.
 *   1. Pipeline health   console summary.lifecycle + market (latest bar) + foundation (price freshness)
 *   2. Range coverage    console summary.price_range_forecasts; by move size and the live check are static until an
 *                        engine endpoint serves them (consoleStatic.json, dated)
 *   3. Research ledger   the same static list as the public page's "What we tested"
 * Reads existing endpoints only. Each panel loads on its own; a failed read shows a short note, never the raw error.
 */
const pct = (x, d = 1) => (typeof x === 'number' ? `${(x * 100).toFixed(d)}%` : '—')
const utc = (iso) => (iso ? new Date(iso).toISOString().replace('T', ' ').slice(0, 16) + ' UTC' : '—')
const STAGE_ORDER = ['market_data', 'discovery', 'predictions', 'ranges', 'evaluation']
const STAGE_LABEL = { market_data: 'Market data', discovery: 'Discovery', predictions: 'Predictions', ranges: 'Ranges',
  evaluation: 'Evaluation' }

function Panel({ title, note, state, children }) {
  return (
    <section className="card card-pad-md aec-panel" aria-label={title}>
      <header className="aec-panel__head">
        <h2 className="aec-panel__title">{title}</h2>
        {note ? <span className="tl-small tl-muted">{note}</span> : null}
      </header>
      {state?.loading && !state?.data ? <p className="tl-muted">Loading…</p> : null}
      {state?.error ? <p className="tl-muted">Not available from the engine right now.</p> : null}
      {!state || state.data ? children(state?.data) : null}
    </section>
  )
}

export function PipelineHealth() {
  const summary = useConsoleSection('summary', {})
  const market = useConsoleSection('market', { limit: 1 })
  const foundation = useConsoleSection('foundation', {})
  return (
    <Panel title="Pipeline health" state={summary}
           note={summary.data?.lifecycle?.market_session ? `Session ${summary.data.lifecycle.market_session}` : null}>
      {(s) => {
        const life = s.lifecycle ?? {}
        const stages = STAGE_ORDER.filter((k) => life.stages?.[k]).map((k) => [k, life.stages[k]])
        const finished = stages.map(([, v]) => v.last_finished_at).filter(Boolean).sort()
        const prices = foundation.data?.health?.prices
        const latestBar = market.data?.prices?.as_of
        return (
          <>
            <p className="aec-status">
              <span className={`aec-dot aec-dot--${life.complete ? 'ok' : 'warn'}`} aria-hidden="true" />
              {life.complete ? 'Last nightly run complete' : 'Last nightly run incomplete'}
              {finished.length ? <span className="tl-muted"> · finished {utc(finished[finished.length - 1])}</span> : null}
            </p>
            <table className="aep-table aec-table">
              <thead><tr><th>Stage</th><th>State</th><th>Attempts</th><th>Finished</th></tr></thead>
              <tbody>
                {stages.map(([k, v]) => (
                  <tr key={k}>
                    <td>{STAGE_LABEL[k] ?? k}</td>
                    <td>{v.last_state ?? (v.attempts ? '—' : 'run by the scheduler')}</td>
                    <td className="tl-num">{v.attempts}</td>
                    <td className="tl-num">{utc(v.last_finished_at)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <dl className="aec-facts">
              <div><dt>Latest stored bar</dt><dd>{latestBar ? latestBar.slice(0, 10) : '—'}</dd></div>
              <div><dt>Prices fresh</dt><dd className="tl-num">{prices ? `${prices.fresh} of ${prices.expected} (${pct(prices.ratio)})` : '—'}</dd></div>
              <div><dt>Summary computed</dt><dd>{utc(s.computed_at)}</dd></div>
            </dl>
            <p className="tl-small tl-muted">Stage durations aren't exposed by the engine's console; finish times are.</p>
          </>
        )
      }}
    </Panel>
  )
}

export function RangeCoverage() {
  const summary = useConsoleSection('summary', {})
  const band = staticData.coverageByMoveSize
  const live = staticData.liveCheck
  return (
    <Panel title="Range coverage" state={summary} note="Target 80%">
      {(s) => {
        const hist = s.price_range_forecasts?.historical_simulation ?? []
        const fwd = s.price_range_forecasts?.forward ?? []
        return (
          <>
            <table className="aep-table aec-table">
              <thead><tr><th>Horizon</th><th>Evidence</th><th>Held</th><th>95% range</th><th>Forecasts</th><th>Status</th></tr></thead>
              <tbody>
                {[...hist, ...fwd].map((c) => (
                  <tr key={`${c.evidence}-${c.horizon_sessions}`}>
                    <td>{c.horizon_sessions} sessions</td>
                    <td>{c.evidence === 'forward' ? 'Live (matured)' : 'Backtest, last year'}</td>
                    <td className="tl-num">{pct(c.coverage80)}</td>
                    <td className="tl-num">{c.coverage80_ci95 ? `${pct(c.coverage80_ci95[0])}–${pct(c.coverage80_ci95[1])}` : '—'}</td>
                    <td className="tl-num">{(c.forecasts ?? 0).toLocaleString()}</td>
                    <td>{String(c.status ?? '').replace(/_/g, ' ')}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {fwd.length === 0 ? <p className="tl-small tl-muted">No live coverage yet: too few forecasts have matured.</p> : null}

            <h3 className="aec-h3">By how much the stock moved that day</h3>
            <table className="aep-table aec-table">
              <thead><tr><th>Move that day</th><th>Standard range</th><th>Band-adjusted</th><th>Stock-weeks</th></tr></thead>
              <tbody>
                {band.rows.map((r) => (
                  <tr key={r.band}>
                    <td>{r.band}</td><td className="tl-num">{pct(r.v2)}</td><td className="tl-num">{pct(r.adjusted)}</td>
                    <td className="tl-num">{r.n.toLocaleString()}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="tl-small tl-muted">Measured {band.measured}: {band.source}.</p>

            <h3 className="aec-h3">Live check</h3>
            <p><span className={`aep-verdict aep-verdict--${live.status === 'not_started' ? 'did_not_help' : 'testing'}`}>
              {live.status === 'not_started' ? 'Not started' : live.status}</span> {live.detail}</p>
            <p className="tl-small tl-muted">{live.rule} Due: {live.due}.</p>
          </>
        )
      }}
    </Panel>
  )
}

function ResearchLedger() {
  const ideas = [...(whatWeTested.ideas ?? [])].sort((a, b) => String(b.date).localeCompare(String(a.date)))
  return (
    <Panel title="Research ledger" note={`${ideas.length} tests`}>
      {() => (
        <table className="aep-table aec-table aec-ledger">
          <thead><tr><th>Test</th><th>Claim</th><th>Verdict</th><th>Date</th></tr></thead>
          <tbody>
            {ideas.map((i) => (
              <tr key={i.name}>
                <td className="aec-ledger__name">{i.name}</td>
                <td>{i.claim}</td>
                <td><span className={`aep-verdict aep-verdict--${i.verdict}`}>{VERDICT[i.verdict] ?? i.verdict}</span></td>
                <td className="tl-nowrap">{i.date}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </Panel>
  )
}

export default function AlphaEnginePage() {
  return (
    <main className="tl-page aec-page" data-testid="alpha-engine-console">
      <header className="aec-header">
        <h1 className="tl-title">Engine console</h1>
        <p className="tl-lede">Is the nightly run healthy, are the ranges keeping their promise, and what have we tested.</p>
      </header>
      <PipelineHealth />
      <RangeCoverage />
      <ResearchLedger />
    </main>
  )
}

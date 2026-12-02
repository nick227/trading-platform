import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { get } from '../../api/client'
import { useConsoleSection } from '../alphaEngine/useConsoleSection'
import { pct } from './rules'
import { Chip, Section } from './parts'

/**
 * Admin monitor: what the engine did, step by step, and everything it stores. Live console data only
 * (GET /api/alpha-engine/console/*). Each block hides when its read fails.
 */

const STAGES = [
  { id: 'market_data', name: 'Prices', does: 'Downloads the day\'s closing prices for every tracked stock, ETF and index, plus FRED macro series.', makes: 'Price bars' },
  { id: 'discovery', name: 'Discovery', does: 'Runs the stock-screening strategies over the new prices.', makes: 'Candidate lists' },
  { id: 'predictions', name: 'Predictions', does: 'Records each strategy\'s picks so they can be scored later.', makes: 'Predictions' },
  { id: 'ranges', name: 'Ranges', does: 'Computes each stock\'s weekly and monthly price range. TradeLoom\'s stop prices and sizes come from these.', makes: 'Price ranges' },
  { id: 'evaluation', name: 'Scoring', does: 'Checks earlier ranges and picks against what actually happened.', makes: 'Accuracy scores' },
]

const JOB_INFO = {
  market_data: 'Nightly prices (stage 1)',
  discovery: 'Stock screens (stage 2)',
  predictions: 'Records picks (stage 3)',
  ranges: 'Price ranges (stage 4)',
  evaluation: 'Scores results (stage 5)',
  research_publisher: 'Publishes the research feed TradeLoom reads',
  live_bars: 'Refreshes the latest daily bars',
  daily_pipeline: 'Old combined pipeline, replaced by stages 1–5',
  live: 'Old intraday loop, not used by TradeLoom',
  replay: 'Old replay loop, not used by TradeLoom',
  optimizer: 'Old optimizer loop, not used by TradeLoom',
}

/** Datasets per console section, with a one-line description. Unknown datasets still list, without one. */
const SECTIONS = ['market', 'forecasts', 'discovery', 'predictions', 'strategies', 'consensus', 'ml', 'foundation', 'brief']
const DATASET_INFO = {
  'market.prices': 'Latest close for every tracked symbol',
  'market.bars': 'Daily price history',
  'market.timeframes': 'Intraday timeframes (unused)',
  'forecasts.latest': 'Weekly and monthly ranges published last night',
  'discovery.candidates': 'Stocks each screen picked, every day',
  'discovery.outcomes': 'What those picks did afterwards',
  'discovery.stats': 'Hit rates per screen',
  'discovery.strategies': 'Screen definitions',
  'predictions.records': 'Recorded picks with their scores',
  'predictions.runs': 'Prediction runs',
  'predictions.scores': 'Older prediction scores',
  'predictions.series': 'Predicted vs actual series',
  'strategies.definitions': 'Strategy definitions',
  'strategies.forward_performance': 'Live results of each strategy',
  'strategies.performance': 'Older backtest results',
  'strategies.regimes': 'Results by market regime',
  'strategies.stability': 'Result stability',
  'strategies.evolution': 'Strategy versions',
  'consensus.signals': 'Combined signals',
  'consensus.rankings': 'Combined rankings',
  'consensus.recommendations': 'Combined recommendations',
  'ml.models': 'Trained ML models (none are served)',
  'foundation.heartbeats': 'Job heartbeats',
  'foundation.coverage': 'Price coverage by month',
  'brief.publication': 'Latest research publication',
  'brief.discovery': 'Discovery brief',
  'brief.strategies': 'Strategy brief',
  'brief.scores': 'Score brief',
}
const STATUS_TONE = { current: 'pos', stale: 'warn', empty: 'muted', inactive: 'muted', missing: 'neg' }

const hhmm = (iso) => (iso ? new Date(iso).toISOString().slice(11, 16) : '—')
const day = (iso) => (iso ? String(iso).slice(0, 10) : '—')
function took(a, b) {
  if (!a || !b) return '—'
  const s = Math.max(0, Math.round((new Date(b) - new Date(a)) / 1000))
  return s >= 60 ? `${Math.floor(s / 60)}m ${s % 60}s` : `${s}s`
}
const ok = (state) => state === 'succeeded' || state === 'HEALTHY' || state === 'ok' || state === 'completed'
const asState = (s) => (s.error ? { status: 'hidden' } : s.loading && !s.data ? { status: 'loading' } : { status: 'ready', data: s.data })

/** Latest run row for each stage (GET console/tasks/:id). */
function useStageRuns() {
  const [runs, setRuns] = useState(null)
  useEffect(() => {
    let live = true
    Promise.all(STAGES.map((st) => get(`/alpha-engine/console/tasks/${st.id}`, { limit: 1 })
      .then((d) => [st.id, { row: d?.runs?.rows?.[0] ?? null, status: d?.status_file ?? null }])
      .catch(() => [st.id, null])))
      .then((pairs) => { if (live) setRuns(Object.fromEntries(pairs)) })
    return () => { live = false }
  }, [])
  return runs
}

function datasetsOf(section, payload) {
  const rows = []
  for (const [key, v] of Object.entries(payload ?? {})) {
    if (!v || typeof v !== 'object' || Array.isArray(v)) continue
    if (!('dataset_status' in v) && !('total' in v)) continue
    rows.push({ id: `${section}.${key}`, section, key, status: v.dataset_status ?? 'unknown', asOf: v.as_of ?? null,
      total: typeof v.total === 'number' ? v.total : Array.isArray(v.rows) && !('total' in v) ? null : null })
  }
  if (section === 'forecasts' && payload?.dataset_status && !rows.length) rows.push({ id: 'forecasts', section, key: 'forecasts', status: payload.dataset_status })
  return rows
}

function AtAGlance({ summary, market, foundation, forecasts, runs }) {
  const life = summary.data?.lifecycle
  // A stage counts as succeeded from its own run history, else from the lifecycle record (market data is
  // started by the scheduler, so its lifecycle entry can be empty while its run succeeded).
  const stages = life ? STAGES.map((st) => {
    const r = runs?.[st.id]?.row
    const l = life.stages?.[st.id]
    return { state: r?.state ?? l?.last_state ?? null, finished: r?.finished_at ?? l?.last_finished_at ?? null }
  }) : []
  const done = stages.filter((s) => s.state === 'succeeded').length
  const finished = stages.map((s) => s.finished).filter(Boolean).sort().pop()
  const prices = foundation.data?.health?.prices
  const week = (summary.data?.price_range_forecasts?.historical_simulation ?? []).find((c) => c.horizon_sessions === 5)
  const ranges = forecasts.data?.latest?.total
  const run1 = runs?.market_data?.row
  const tiles = [
    finished ? [hhmm(finished) + ' UTC', `Last run finished · session ${life.market_session}`] : null,
    life ? [`${done} of ${stages.length}`, 'nightly stages succeeded', done < stages.length ? 'warn' : null] : null,
    market.data?.prices?.total ? [market.data.prices.total.toLocaleString('en-US'), `symbols priced · as of ${day(market.data.prices.as_of)}`] : null,
    prices ? [`${prices.fresh} of ${prices.expected}`, 'core price series fresh', prices.fresh < prices.expected ? 'warn' : null] : null,
    typeof ranges === 'number' ? [ranges.toLocaleString('en-US'), 'price ranges published last night'] : null,
    week ? [pct(week.coverage80, 1), 'weekly ranges held in testing · target 80%'] : null,
    run1 ? [took(run1.started_at, run1.finished_at), 'to download prices'] : null,
  ].filter(Boolean)
  if (!tiles.length) return null
  return (
    <Section id="glance" title="Last night at a glance">
      {() => (
        <div className="aep-stats aep-stats--grid">
          {tiles.map(([n, l, tone]) => (
            <div key={l} className="aep-stat"><span className={`aep-stat__n${tone ? ` aep-${tone}` : ''}`}>{n}</span><span className="aep-stat__l">{l}</span></div>
          ))}
        </div>
      )}
    </Section>
  )
}

function Flow({ runs, summary }) {
  const life = summary.data?.lifecycle?.stages ?? {}
  if (!runs && !summary.data) return null
  return (
    <Section id="flow" title="The nightly run, step by step"
             lede="Runs after the US close. Each step feeds the next. Times are UTC.">
      {() => (
        <ol className="aep-flow">
          {STAGES.map((st, i) => {
            const r = runs?.[st.id]?.row
            const state = r?.state ?? life[st.id]?.last_state ?? null
            const errors = runs?.[st.id]?.status?.errors
            const bad = state && !ok(state)
            const scheduled = !r && !life[st.id]?.attempts
            return (
              <li key={st.id} className={`aep-flow__step${bad ? ' is-bad' : ''}`}>
                <span className="aep-flow__n">{i + 1}</span>
                <div className="aep-flow__body">
                  <div className="aep-flow__head">
                    <strong>{st.name}</strong>
                    {state ? <Chip tone={bad ? 'neg' : 'pos'}>{state}</Chip> : scheduled ? <Chip tone="muted">run by the scheduler</Chip> : null}
                    <span className="aep-flow__time tl-num">
                      {r ? `${hhmm(r.started_at)} → ${hhmm(r.finished_at)} · ${took(r.started_at, r.finished_at)}` : life[st.id]?.last_finished_at ? `finished ${hhmm(life[st.id].last_finished_at)}` : ''}
                    </span>
                  </div>
                  <p className="aep-flow__does">{st.does}</p>
                  <p className="aep-flow__makes">Produces: {st.makes}{r?.market_session ? ` · session ${r.market_session}` : ''}{r?.attempt > 1 ? ` · attempt ${r.attempt}` : ''}</p>
                  {r?.reason ? <p className="aep-flow__err">{r.reason}</p> : null}
                  {Array.isArray(errors) && errors.length ? <p className="aep-flow__err">{errors.length} errors: {errors.slice(0, 3).map((e) => (typeof e === 'string' ? e : e?.symbol ?? e?.message ?? JSON.stringify(e))).join(' · ')}</p> : null}
                </div>
              </li>
            )
          })}
        </ol>
      )}
    </Section>
  )
}

function Jobs() {
  const tasks = useConsoleSection('tasks', {})
  return (
    <Section id="jobs" title="All scheduled jobs" state={asState(tasks)} lede="Every job the engine runs, including old ones that no longer feed TradeLoom.">
      {(d) => (
        <div className="aep-scroll">
          <table className="aep-table">
            <thead><tr><th>Job</th><th>What it does</th><th>Schedule</th><th>Last run (UTC)</th><th>Result</th><th className="tl-num">Runs</th><th>Data</th><th>On</th></tr></thead>
            <tbody>
              {(d.tasks ?? []).map((t) => {
                const bad = t.last_result && !ok(t.last_result)
                return (
                  <tr key={t.id} className={bad ? 'is-bad' : ''}>
                    <td className="aep-table__sym">{t.id}</td>
                    <td className="tl-muted">{JOB_INFO[t.id] ?? '—'}</td>
                    <td className="aep-nowrap">{t.schedule ?? '—'}</td>
                    <td className="tl-num aep-nowrap">{t.last_run ? `${day(t.last_run)} ${hhmm(t.last_run)}` : '—'}</td>
                    <td>{t.last_result ? <Chip tone={bad ? 'neg' : 'pos'}>{t.last_result}</Chip> : '—'}</td>
                    <td className="tl-num">{t.total_runs ?? '—'}</td>
                    <td>{t.dataset_status ? <Chip tone={STATUS_TONE[t.dataset_status] ?? 'muted'}>{t.dataset_status}</Chip> : '—'}</td>
                    <td>{t.enabled ? 'Yes' : 'No'}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}
    </Section>
  )
}

function Inventory({ reads }) {
  const rows = SECTIONS.flatMap((s) => datasetsOf(s, reads[s]?.data))
  if (!rows.length) return null
  const count = (k) => rows.filter((r) => r.status === k).length
  return (
    <Section id="inventory" title="Everything the engine stores" lede="Each dataset, how fresh it is, and how many rows it holds.">
      {() => (
        <>
          <div className="aep-stats">
            <div className="aep-stat"><span className="aep-stat__n">{rows.length}</span><span className="aep-stat__l">datasets</span></div>
            <div className="aep-stat"><span className="aep-stat__n aep-pos">{count('current')}</span><span className="aep-stat__l">current</span></div>
            <div className="aep-stat"><span className="aep-stat__n aep-warn">{count('stale')}</span><span className="aep-stat__l">stale</span></div>
            <div className="aep-stat"><span className="aep-stat__n">{rows.length - count('current') - count('stale')}</span><span className="aep-stat__l">empty or other</span></div>
          </div>
          <div className="aep-scroll">
            <table className="aep-table">
              <thead><tr><th>Area</th><th>Dataset</th><th>What it is</th><th>Status</th><th>As of</th><th className="tl-num">Rows</th></tr></thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.id}>
                    <td className="tl-muted">{r.section}</td>
                    <td className="aep-table__sym">{r.key}</td>
                    <td className="tl-muted">{DATASET_INFO[r.id] ?? '—'}</td>
                    <td><Chip tone={STATUS_TONE[r.status] ?? 'muted'}>{r.status}</Chip></td>
                    <td className="tl-num aep-nowrap">{day(r.asOf)}</td>
                    <td className="tl-num">{r.total == null ? '—' : r.total.toLocaleString('en-US')}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </Section>
  )
}

export default function AdminTab() {
  const reads = Object.fromEntries(SECTIONS.map((s) => [s, null]))
  /* eslint-disable react-hooks/rules-of-hooks */
  for (const s of SECTIONS) reads[s] = useConsoleSection(s, { limit: 1 })
  /* eslint-enable react-hooks/rules-of-hooks */
  const summary = useConsoleSection('summary', {})
  const runs = useStageRuns()
  return (
    <>
      <AtAGlance summary={summary} market={reads.market} foundation={reads.foundation} forecasts={reads.forecasts} runs={runs} />
      <Flow runs={runs} summary={summary} />
      <Jobs />
      <Inventory reads={reads} />
      <p className="tl-small tl-muted">Detailed engine console: <Link to="/admin/alpha-engine">/admin/alpha-engine</Link> · job controls: <Link to="/admin/tasks">/admin/tasks</Link></p>
    </>
  )
}

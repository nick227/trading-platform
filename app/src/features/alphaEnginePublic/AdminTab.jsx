import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { get } from '../../api/client'
import { useConsoleSection } from '../alphaEngine/useConsoleSection'
import { pct } from './rules'
import { Chip, Section, Stats } from './parts'

/**
 * Admin monitor, from the existing console proxy (GET /api/alpha-engine/console/*), live data only.
 * Status comes from the engine's own cycle record, never from a count computed here.
 */

const STEPS = [
  { id: 'market_data', name: 'Prices', does: 'Downloads closing prices for every tracked stock, ETF and index, plus US economic data (FRED).', makes: 'Price bars' },
  { id: 'live_bars', name: 'Latest closes', does: 'Fills in the latest session\'s closing prices.', makes: 'Price bars', helper: true },
  { id: 'discovery', name: 'Stock screens', does: 'Runs the stock-screening strategies over the new prices.', makes: 'Screen picks' },
  { id: 'predictions', name: 'Picks', does: 'Records each strategy\'s picks so they can be scored later.', makes: 'Recorded picks' },
  { id: 'ranges', name: 'Ranges', does: 'Computes each stock\'s 80% and 50% weekly and monthly ranges. TradeLoom\'s stop prices and share counts come from these.', makes: 'Price ranges' },
  { id: 'evaluation', name: 'Scoring', does: 'Scores earlier ranges and picks against what happened.', makes: 'Scores' },
]
const CORE = new Set(['market_data', 'discovery', 'predictions', 'ranges', 'evaluation', 'research_publisher', 'live_bars'])
const JOB_NAME = {
  market_data: 'Prices', live_bars: 'Latest closes', discovery: 'Stock screens', predictions: 'Picks', ranges: 'Ranges',
  evaluation: 'Scoring', research_publisher: 'Research feed to TradeLoom', daily_pipeline: 'Old combined pipeline',
  live: 'Old intraday loop', replay: 'Old replay loop', optimizer: 'Old optimizer loop',
}

const SECTIONS = ['market', 'forecasts', 'discovery', 'predictions', 'strategies', 'consensus', 'ml', 'foundation', 'brief']
const USED = {
  'market.prices': 'Latest close for every tracked symbol',
  'market.bars': 'Daily price history',
  'forecasts.latest': 'Ranges published last night',
  'discovery.candidates': 'Screen picks, every day',
  'discovery.outcomes': 'What screen picks did afterwards',
  'predictions.records': 'Recorded picks with scores',
  'strategies.forward_performance': 'Live strategy results',
  'brief.publication': 'Research publication TradeLoom reads',
}
const STATUS_WORD = { succeeded: 'OK', HEALTHY: 'OK', ok: 'OK', completed: 'OK', current: 'Current', stale: 'Stale', empty: 'Empty',
  inactive: 'Off', partial: 'Partial', failed: 'Failed' }
const word = (s) => STATUS_WORD[s] ?? (s ? String(s) : '—')
const good = (s) => ['succeeded', 'HEALTHY', 'ok', 'completed'].includes(s)

const hhmm = (iso) => (iso ? new Date(iso).toISOString().slice(11, 16) : '—')
const day = (iso) => (iso ? String(iso).slice(0, 10) : '—')
function took(a, b) {
  if (!a || !b) return null
  const s = Math.max(0, Math.round((new Date(b) - new Date(a)) / 1000))
  return s >= 60 ? `${Math.floor(s / 60)}m ${s % 60}s` : `${s}s`
}
const asState = (s) => (s.error ? { status: 'hidden' } : s.loading && !s.data ? { status: 'loading' } : { status: 'ready', data: s.data })

function useStepRuns() {
  const [runs, setRuns] = useState(null)
  useEffect(() => {
    let live = true
    Promise.all(STEPS.map((st) => get(`/alpha-engine/console/tasks/${st.id}`, { limit: 1 })
      .then((d) => [st.id, { row: d?.runs?.rows?.[0] ?? null, file: d?.status_file ?? null, task: d?.task ?? null }])
      .catch(() => [st.id, null])))
      .then((pairs) => { if (live) setRuns(Object.fromEntries(pairs)) })
    return () => { live = false }
  }, [])
  return runs
}

function StatusLine({ summary, runs }) {
  const life = summary.data?.lifecycle
  if (!life) return null
  const prices = runs?.market_data?.row
  const behind = prices?.market_session && prices.market_session !== life.market_session
  const finished = Object.values(life.stages ?? {}).map((s) => s.last_finished_at).filter(Boolean).sort().pop()
  const tone = life.complete ? 'success' : 'warn'
  return (
    <div className={`tl-notice tl-notice--${tone} aep-status`} role="status">
      <strong>{life.complete ? `Session ${life.market_session}: cycle complete` : `Session ${life.market_session}: cycle incomplete`}</strong>
      {finished ? <span> · last stage finished {hhmm(finished)} UTC</span> : null}
      {behind ? <div>Prices loaded session {prices.market_session}. Session {life.market_session} closes came from Latest closes{runs?.live_bars?.task?.last_run ? ` at ${hhmm(runs.live_bars.task.last_run)} UTC` : ''}.</div> : null}
      {runs?.market_data?.file?.state && runs.market_data.file.state !== 'succeeded' ? <div>Prices status file: {word(runs.market_data.file.state)}.</div> : null}
    </div>
  )
}

function Health({ summary, market, foundation, forecasts, runs }) {
  const md = runs?.market_data?.row?.summary
  const tiers = md?.freshness?.tiers
  const budget = md?.budget
  const ranges = runs?.ranges?.file
  const preds = runs?.predictions?.file
  const week = (summary.data?.price_range_forecasts?.historical_simulation ?? []).find((c) => c.horizon_sessions === 5)
  const prices = foundation.data?.health?.prices
  const skipped = Array.isArray(preds?.skipped_strategies) ? preds.skipped_strategies.length : null
  const totalStrat = typeof preds?.strategies === 'number' ? preds.strategies : Array.isArray(preds?.strategies) ? preds.strategies.length : null
  return (
    <Section id="health" title="Engine health">
      {() => (
        <Stats cols={4} items={[
          market.data?.prices?.total ? ['Symbols priced', market.data.prices.total.toLocaleString('en-US'), `through ${day(market.data.prices.as_of)}`] : null,
          prices ? ['Key price series up to date', `${prices.fresh} of ${prices.expected}`, null, prices.fresh < prices.expected ? 'warn' : null] : null,
          tiers ? ['Price coverage by tier', `active ${pct(tiers.active?.coverage ?? 0, 1)}`, `broad ${pct(tiers.broad?.coverage ?? 0, 1)} · macro ${pct(tiers.macro?.coverage ?? 0)}`] : null,
          typeof forecasts.data?.latest?.total === 'number' ? ['Ranges published', forecasts.data.latest.total.toLocaleString('en-US'), `${Array.isArray(ranges?.tickers) ? ranges.tickers.length : typeof ranges?.tickers === 'number' ? ranges.tickers : '—'} stocks × weekly + monthly`] : null,
          ranges?.evaluated ? ['Live ranges waiting to be scored', ranges.evaluated.pending.toLocaleString('en-US'), `${ranges.evaluated.evaluated} scored so far`] : null,
          week ? ['Weekly ranges held (backtest)', pct(week.coverage80, 1), `target 80% · ${week.test_dates} test dates`] : null,
          budget ? ['Disk room above the floor', `${Math.round(budget.allowed_growth_mb).toLocaleString('en-US')} MB`, `${budget.free_mb.toLocaleString('en-US')} MB free, floor ${budget.floor_mb.toLocaleString('en-US')} MB`, budget.allowed_growth_mb < 1024 ? 'warn' : null] : null,
          skipped != null ? ['Pick strategies skipped', `${skipped}${totalStrat ? ` of ${totalStrat + skipped}` : ''}`, preds.skipped_strategies[0]?.reason ?? null] : null,
        ]} />
      )}
    </Section>
  )
}

function Flow({ runs, summary }) {
  const life = summary.data?.lifecycle
  if (!runs && !life) return null
  return (
    <Section id="flow" title="The nightly run, step by step" lede="Runs after the US close. Each step feeds the next. Times are UTC.">
      {() => (
        <ol className="aep-flow">
          {STEPS.map((st) => {
            const r = runs?.[st.id]?.row
            const file = runs?.[st.id]?.file
            const task = runs?.[st.id]?.task
            const state = file?.state ?? r?.state ?? task?.last_result ?? life?.stages?.[st.id]?.last_state ?? null
            const session = r?.market_session ?? null
            const off = session && life?.market_session && session !== life.market_session
            const errors = Array.isArray(file?.errors) ? file.errors : []
            const tone = !state ? 'muted' : good(state) ? 'pos' : state === 'partial' ? 'warn' : 'neg'
            const when = r ? `${hhmm(r.started_at)} → ${hhmm(r.finished_at)}${took(r.started_at, r.finished_at) ? ` · ${took(r.started_at, r.finished_at)}` : ''}`
              : task?.last_run ? `${hhmm(task.last_run)}` : ''
            return (
              <li key={st.id} className={`aep-flow__step${tone === 'neg' ? ' is-bad' : ''}`}>
                <span className="aep-flow__n">{st.helper ? '+' : STEPS.filter((s) => !s.helper).indexOf(st) + 1}</span>
                <div className="aep-flow__body">
                  <div className="aep-flow__head">
                    <strong>{st.name}</strong>
                    <Chip tone={tone}>{state ? word(state) : 'Not run'}</Chip>
                    {session ? <span className={`aep-flow__session${off ? ' aep-warn' : ''}`}>session {session}{off ? ' (behind)' : ''}</span> : null}
                    <span className="aep-flow__time tl-num">{when}</span>
                  </div>
                  <p className="aep-flow__does">{st.does}</p>
                  <p className="aep-flow__makes">Produces: {st.makes}{r?.attempt > 1 ? ` · attempt ${r.attempt}` : ''}</p>
                  {r?.reason ? <p className="aep-flow__err">{r.reason}</p> : null}
                  {errors.length ? <p className="aep-flow__note">{errors.length} errors: {errors.slice(0, 3).map((e) => (typeof e === 'string' ? e : e?.symbol ?? e?.message ?? JSON.stringify(e))).join(' · ')}</p> : null}
                </div>
              </li>
            )
          })}
        </ol>
      )}
    </Section>
  )
}

function JobTable({ tasks }) {
  return (
    <div className="aep-scroll">
      <table className="tl-table">
        <thead><tr><th scope="col">Job</th><th scope="col">Schedule</th><th scope="col">Last run (UTC)</th><th scope="col">Result</th><th scope="col" className="r">Runs</th><th scope="col">Data</th><th scope="col">Enabled</th></tr></thead>
        <tbody>
          {tasks.map((t) => {
            const legacy = !CORE.has(t.id)
            const bad = t.last_result && !good(t.last_result)
            return (
              <tr key={t.id}>
                <th scope="row">{JOB_NAME[t.id] ?? t.id}<small className="aep-id">{t.id}</small></th>
                <td className="aep-nowrap">{t.schedule ?? '—'}</td>
                <td className="tl-num aep-nowrap">{t.last_run ? `${day(t.last_run)} ${hhmm(t.last_run)}` : '—'}</td>
                <td>{t.last_result ? <Chip tone={bad ? (legacy ? 'muted' : 'neg') : 'pos'}>{word(t.last_result)}</Chip> : '—'}</td>
                <td className="r">{t.total_runs ?? '—'}</td>
                <td>{t.dataset_status ? <Chip tone={t.dataset_status === 'current' ? 'pos' : legacy ? 'muted' : 'warn'}>{word(t.dataset_status)}</Chip> : '—'}</td>
                <td>{t.enabled ? 'Yes' : 'No'}</td>
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}

function Jobs() {
  const tasks = useConsoleSection('tasks', {})
  return (
    <Section id="jobs" title="Scheduled jobs" state={asState(tasks)}>
      {(d) => {
        const all = d.tasks ?? []
        const core = all.filter((t) => CORE.has(t.id))
        const old = all.filter((t) => !CORE.has(t.id))
        return (
          <>
            <JobTable tasks={core} />
            {old.length ? (
              <details className="aep-legacy">
                <summary>Old jobs, not used by TradeLoom ({old.length}){old.some((t) => t.enabled) ? ` · ${old.filter((t) => t.enabled).length} still enabled` : ''}</summary>
                <JobTable tasks={old} />
              </details>
            ) : null}
          </>
        )
      }}
    </Section>
  )
}

function datasetsOf(section, payload) {
  return Object.entries(payload ?? {})
    .filter(([, v]) => v && typeof v === 'object' && !Array.isArray(v) && ('dataset_status' in v || 'total' in v))
    .map(([key, v]) => ({ id: `${section}.${key}`, section, key, status: v.dataset_status ?? 'unknown', asOf: v.as_of ?? null,
      total: typeof v.total === 'number' ? v.total : null }))
}

function DataTable({ rows, describe }) {
  return (
    <div className="aep-scroll">
      <table className="tl-table">
        <thead><tr><th scope="col">Dataset</th>{describe ? <th scope="col">What it is</th> : null}<th scope="col">Status</th><th scope="col">As of</th><th scope="col" className="r">Rows</th></tr></thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.id}>
              <th scope="row">{r.key}<small className="aep-id">{r.section}</small></th>
              {describe ? <td className="tl-muted">{USED[r.id] ?? '—'}</td> : null}
              <td><Chip tone={r.status === 'current' ? 'pos' : describe ? 'warn' : 'muted'}>{word(r.status)}</Chip></td>
              <td className="tl-num aep-nowrap">{day(r.asOf)}</td>
              <td className="r">{r.total == null ? '—' : r.total.toLocaleString('en-US')}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

function Inventory({ reads }) {
  const rows = SECTIONS.flatMap((s) => datasetsOf(s, reads[s]?.data))
  if (!rows.length) return null
  const used = rows.filter((r) => USED[r.id])
  const other = rows.filter((r) => !USED[r.id])
  return (
    <Section id="inventory" title="What the engine stores" lede={`${rows.length} datasets. ${used.length} feed TradeLoom; the rest are older or internal.`}>
      {() => (
        <>
          <DataTable rows={used} describe />
          <details className="aep-legacy">
            <summary>Other datasets ({other.length}) · {other.filter((r) => r.status === 'stale').length} stale</summary>
            <DataTable rows={other} />
          </details>
        </>
      )}
    </Section>
  )
}

export default function AdminTab() {
  const reads = {}
  /* eslint-disable react-hooks/rules-of-hooks */
  for (const s of SECTIONS) reads[s] = useConsoleSection(s, { limit: 1 })
  /* eslint-enable react-hooks/rules-of-hooks */
  const summary = useConsoleSection('summary', {})
  const runs = useStepRuns()
  return (
    <>
      <StatusLine summary={summary} runs={runs} />
      <Health summary={summary} market={reads.market} foundation={reads.foundation} forecasts={reads.forecasts} runs={runs} />
      <Flow runs={runs} summary={summary} />
      <Jobs />
      <Inventory reads={reads} />
      <p className="tl-section-note">Full engine console: <Link to="/admin/alpha-engine">open</Link> · Job controls: <Link to="/admin/tasks">open</Link></p>
    </>
  )
}

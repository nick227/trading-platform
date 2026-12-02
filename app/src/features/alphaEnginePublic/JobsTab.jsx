import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { get } from '../../api/client'
import { useConsoleSection } from '../alphaEngine/useConsoleSection'
import { pct } from './rules'
import { Chip, Section, Stats } from './parts'

/**
 * Jobs tab (admins): how the nightly run went, from the existing console proxy (GET /api/alpha-engine/console/*), live data only.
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

const JOB_DOES = {
  market_data: 'Downloads closing prices and US economic data (FRED) for the tracked universe.',
  live_bars: 'Fills in the latest session\'s closing prices.',
  discovery: 'Runs the stock screens over the new prices.',
  predictions: 'Records each strategy\'s picks for later scoring.',
  ranges: 'Computes 80% and 50% weekly and monthly ranges.',
  evaluation: 'Scores earlier ranges and picks against what happened.',
  research_publisher: 'Publishes the research feed TradeLoom reads.',
  daily_pipeline: 'Old combined pipeline, replaced by the stages above.',
  live: 'Old intraday loop. Not used by TradeLoom.',
  replay: 'Old replay loop. Not used by TradeLoom.',
  optimizer: 'Old optimizer loop. Not used by TradeLoom.',
}
const humanKey = (k) => String(k).replace(/_/g, ' ')
const scalar = (v) => v == null || ['string', 'number', 'boolean'].includes(typeof v)
const fmt = (v) => (typeof v === 'number' ? (Number.isInteger(v) ? v.toLocaleString('en-US') : v.toFixed(3)) : typeof v === 'boolean' ? (v ? 'yes' : 'no') : v == null ? '—' : String(v))

/** The job's status file, flattened one level: scalars, small objects as "k: v", lists as counts. */
function StatusFacts({ file }) {
  if (!file || typeof file !== 'object') return null
  const rows = []
  for (const [k, v] of Object.entries(file)) {
    if (scalar(v)) rows.push([humanKey(k), fmt(v)])
    else if (Array.isArray(v)) {
      const sample = v.slice(0, 4).map((x) => (scalar(x) ? fmt(x) : x?.id ?? x?.symbol ?? x?.ticker ?? x?.name ?? null)).filter(Boolean)
      rows.push([humanKey(k), `${v.length.toLocaleString('en-US')}${sample.length ? ` · ${sample.join(', ')}${v.length > sample.length ? ' …' : ''}` : ''}`])
    } else {
      const inner = Object.entries(v).filter(([, x]) => scalar(x)).slice(0, 6).map(([a, x]) => `${humanKey(a)} ${fmt(x)}`)
      const nested = Object.keys(v).length - inner.length
      rows.push([humanKey(k), inner.length ? `${inner.join(' · ')}${nested > 0 ? ` · +${nested} more` : ''}` : `${Object.keys(v).length} items`])
    }
  }
  return (
    <dl className="aep-kv">
      {rows.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}
    </dl>
  )
}

function JobDetail({ id }) {
  const [state, setState] = useState({ loading: true, data: null })
  useEffect(() => {
    let live = true
    get(`/alpha-engine/console/tasks/${id}`, { limit: 10 })
      .then((d) => live && setState({ loading: false, data: d }))
      .catch(() => live && setState({ loading: false, data: null }))
    return () => { live = false }
  }, [id])
  if (state.loading) return <div className="aep-skeleton" aria-hidden="true" />
  const d = state.data
  if (!d) return <p className="tl-section-note">No run detail from the engine for this job.</p>
  const runs = d.runs?.rows ?? []
  const secs = runs.map((r) => (r.started_at && r.finished_at ? (new Date(r.finished_at) - new Date(r.started_at)) / 1000 : null))
  const max = Math.max(1, ...secs.filter((x) => x != null))
  return (
    <div className="aep-job__detail">
      {runs.length ? (
        <>
          <h4 className="aep-h4">Last {runs.length} runs{typeof d.runs?.total === 'number' ? ` of ${d.runs.total.toLocaleString('en-US')}` : ''}</h4>
          <div className="aep-scroll">
            <table className="tl-table aep-runs">
              <thead><tr><th scope="col">Session</th><th scope="col">Started (UTC)</th><th scope="col">Finished</th><th scope="col" className="r">Took</th><th scope="col">Result</th><th scope="col" className="r">Attempt</th><th scope="col">Reason</th></tr></thead>
              <tbody>
                {runs.map((r, i) => (
                  <tr key={r.id ?? i}>
                    <td className="tl-num">{r.market_session ?? '—'}</td>
                    <td className="tl-num aep-nowrap">{day(r.started_at)} {hhmm(r.started_at)}</td>
                    <td className="tl-num">{hhmm(r.finished_at)}</td>
                    <td className="r aep-nowrap">
                      <span className="aep-dur"><span style={{ width: `${secs[i] == null ? 0 : Math.max(4, (secs[i] / max) * 100)}%` }} /></span>
                      {took(r.started_at, r.finished_at) ?? '—'}
                    </td>
                    <td><Chip tone={good(r.state) ? 'pos' : r.state === 'partial' ? 'warn' : 'neg'}>{word(r.state)}</Chip></td>
                    <td className="r">{r.attempt ?? '—'}</td>
                    <td className="tl-muted">{r.reason ?? ''}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      ) : <p className="tl-section-note">This job keeps no run history.</p>}
      {d.status_file ? (<><h4 className="aep-h4">Latest status file{d.status_file.finished_at ? ` · ${day(d.status_file.finished_at)} ${hhmm(d.status_file.finished_at)} UTC` : ''}</h4><StatusFacts file={d.status_file} /></>) : null}
      {Array.isArray(d.task?.results) && d.task.results.length ? <p className="tl-section-note">Writes: {d.task.results.map((r) => r.dataset).join(', ')}</p> : null}
    </div>
  )
}

function JobCard({ t }) {
  const [open, setOpen] = useState(false)
  const legacy = !CORE.has(t.id)
  const bad = t.last_result && !good(t.last_result)
  return (
    <details className={`aep-job${legacy ? ' is-legacy' : ''}`} onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary>
        <span className="aep-job__name"><strong>{JOB_NAME[t.id] ?? t.id}</strong><small className="aep-id">{t.id}</small></span>
        <span className="aep-job__does tl-muted">{JOB_DOES[t.id] ?? ''}</span>
        <span className="aep-job__meta tl-num">{t.schedule ?? '—'}</span>
        <span className="aep-job__meta tl-num">{t.last_run ? `${day(t.last_run)} ${hhmm(t.last_run)}` : 'never'}</span>
        <span>{t.last_result ? <Chip tone={bad ? (legacy ? 'muted' : 'neg') : 'pos'}>{word(t.last_result)}</Chip> : <Chip tone="muted">—</Chip>}</span>
        <span className="aep-job__meta tl-num">{t.total_runs ?? '—'} runs</span>
        <span>{t.dataset_status ? <Chip tone={t.dataset_status === 'current' ? 'pos' : legacy ? 'muted' : 'warn'}>{word(t.dataset_status)}</Chip> : null}</span>
        <span className="aep-job__meta">{t.enabled ? 'Enabled' : 'Off'}</span>
      </summary>
      {open ? <JobDetail id={t.id} /> : null}
    </details>
  )
}

function Jobs() {
  const tasks = useConsoleSection('tasks', {})
  return (
    <Section id="jobs" title="Scheduled jobs" state={asState(tasks)} lede="Open a job for its last 10 runs, run times and latest status file.">
      {(d) => {
        const all = d.tasks ?? []
        const core = all.filter((t) => CORE.has(t.id))
        const old = all.filter((t) => !CORE.has(t.id))
        return (
          <>
            <div className="aep-jobs">{core.map((t) => <JobCard key={t.id} t={t} />)}</div>
            {old.length ? (
              <details className="aep-legacy">
                <summary>Old jobs, not used by TradeLoom ({old.length}){old.some((t) => t.enabled) ? ` · ${old.filter((t) => t.enabled).length} still enabled` : ''}</summary>
                <div className="aep-jobs">{old.map((t) => <JobCard key={t.id} t={t} />)}</div>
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

export default function JobsTab() {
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

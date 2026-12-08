import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { get } from '../../api/client'
import { useConsoleSection } from './useConsoleSection'
import { pct } from '../alphaEnginePublic/rules'
import { Chip, Details, Section, Stats, shortDate } from '../alphaEnginePublic/parts'

/**
 * Admin Alpha Engine, Jobs section: engine health and every job with its run history. Live console data only
 * (GET /api/alpha-engine/console/*). Whether last night's run worked is the Sessions section (the session record).
 */

const STEPS = [
  { id: 'market_data', name: 'Download prices', does: 'Gets closing prices for every tracked stock, fund and index.' },
  { id: 'live_bars', name: 'Fill in latest prices', does: 'Adds the most recent closing prices if step 1 missed them.' },
  { id: 'discovery', name: 'Run stock screens', does: 'Runs the stock screens on the new prices.' },
  { id: 'predictions', name: 'Record picks', does: 'Saves each strategy\'s picks so they can be checked later.' },
  { id: 'ranges', name: 'Make weekly ranges', does: 'Sets each stock\'s weekly and monthly range. Stop prices use these.' },
  { id: 'evaluation', name: 'Check old results', does: 'Compares earlier ranges and picks with what really happened.' },
]
const CORE = new Set(['market_data', 'discovery', 'predictions', 'ranges', 'evaluation', 'research_publisher', 'live_bars'])
const JOB = {
  market_data: ['Download prices', 'Gets closing prices for every tracked stock, fund and index.'],
  live_bars: ['Fill in latest prices', 'Adds the most recent closing prices.'],
  discovery: ['Run stock screens', 'Runs the stock screens on the new prices.'],
  predictions: ['Record picks', 'Saves each strategy\'s picks for later checking.'],
  ranges: ['Make weekly ranges', 'Sets each stock\'s weekly and monthly range.'],
  evaluation: ['Check old results', 'Compares earlier ranges and picks with what happened.'],
  research_publisher: ['Send research to TradeLoom', 'Sends the research feed every 30 minutes.'],
  daily_pipeline: ['Old daily run', 'Replaced by the steps above.'],
  live: ['Old intraday loop', 'Not used by TradeLoom.'],
  replay: ['Old replay loop', 'Not used by TradeLoom.'],
  optimizer: ['Old optimizer', 'Not used by TradeLoom.'],
}
const WORD = { succeeded: 'Done', HEALTHY: 'Done', ok: 'Done', completed: 'Done', partial: 'Partly done', failed: 'Failed',
  current: 'Up to date', stale: 'Out of date', empty: 'Empty', inactive: 'Off' }
const word = (s) => WORD[s] ?? (s ? String(s) : 'Not run')
const good = (s) => ['succeeded', 'HEALTHY', 'ok', 'completed'].includes(s)
const tone = (s) => (!s ? 'muted' : good(s) ? 'pos' : s === 'partial' ? 'warn' : 'neg')

const hhmm = (iso) => (iso ? new Date(iso).toISOString().slice(11, 16) : '—')
const when = (iso) => (iso ? `${shortDate(iso)}, ${hhmm(iso)} UTC` : 'never')
function took(a, b) {
  if (!a || !b) return null
  const s = Math.max(0, Math.round((new Date(b) - new Date(a)) / 1000))
  return s >= 60 ? `${Math.floor(s / 60)} min ${s % 60} s` : `${s} s`
}

function useStepRuns(limit = 1) {
  const [runs, setRuns] = useState(null)
  useEffect(() => {
    let live = true
    Promise.all(STEPS.map((st) => get(`/alpha-engine/console/tasks/${st.id}`, { limit })
      .then((d) => [st.id, { row: d?.runs?.rows?.[0] ?? null, file: d?.status_file ?? null, task: d?.task ?? null }])
      .catch(() => [st.id, null])))
      .then((pairs) => { if (live) setRuns(Object.fromEntries(pairs)) })
    return () => { live = false }
  }, [limit])
  return runs
}

/* ── Sections ─────────────────────────────────────────────────────── */
function Health({ market, foundation, forecasts, runs }) {
  const md = runs?.market_data?.row?.summary
  const budget = md?.budget
  const ranges = runs?.ranges?.file
  const preds = runs?.predictions?.file
  const prices = foundation.data?.health?.prices
  const skipped = Array.isArray(preds?.skipped_strategies) ? preds.skipped_strategies.length : null
  return (
    <Section id="health" title="Engine health" lede="Whether the engine has the data and the disk space it needs.">
      {() => (
        <Stats cols={3} items={[
          market.data?.prices?.total ? ['Stocks and funds priced', market.data.prices.total.toLocaleString('en-US'), `prices up to ${shortDate(market.data.prices.as_of)}`] : null,
          prices ? ['Key stocks up to date', `${prices.fresh} of ${prices.expected}`, null, prices.fresh < prices.expected ? 'warn' : null] : null,
          typeof forecasts.data?.latest?.total === 'number' ? ['Ranges made last night', forecasts.data.latest.total.toLocaleString('en-US'), 'weekly and monthly, per stock'] : null,
          ranges?.evaluated ? ['Ranges waiting for their week to end', ranges.evaluated.pending.toLocaleString('en-US'), `${ranges.evaluated.evaluated} checked so far`] : null,
          budget ? ['Disk space left', `${Math.round(budget.allowed_growth_mb).toLocaleString('en-US')} MB`, 'before price downloads stop', budget.allowed_growth_mb < 1024 ? 'warn' : null] : null,
          skipped != null ? ['Strategies skipped', String(skipped), 'they need data we don\'t collect'] : null,
        ]} />
      )}
    </Section>
  )
}

const asState = (s) => (s.error ? { status: 'hidden' } : s.loading && !s.data ? { status: 'loading' } : { status: 'ready', data: s.data })

function RunHistory({ id }) {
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
  const runs = d?.runs?.rows ?? []
  const secs = runs.map((r) => (r.started_at && r.finished_at ? (new Date(r.finished_at) - new Date(r.started_at)) / 1000 : null))
  const max = Math.max(1, ...secs.filter((x) => x != null))
  const errors = Array.isArray(d?.status_file?.errors) ? d.status_file.errors : []
  return (
    <div className="aep-job__detail">
      {runs.length ? (
        <div className="aep-scroll">
          <table className="tl-table aep-runs">
            <caption className="aep-h4">Recent runs ({runs.length})</caption>
            <thead><tr><th scope="col">Prices for</th><th scope="col">Started</th><th scope="col" className="r">Took</th><th scope="col">Result</th><th scope="col">Note</th></tr></thead>
            <tbody>
              {runs.map((r, i) => (
                <tr key={r.id ?? i}>
                  <td>{shortDate(r.market_session)}</td>
                  <td className="tl-num aep-nowrap">{when(r.started_at)}</td>
                  <td className="r aep-nowrap"><span className="aep-dur"><span style={{ width: `${secs[i] == null ? 0 : Math.max(4, (secs[i] / max) * 100)}%` }} /></span>{took(r.started_at, r.finished_at) ?? '—'}</td>
                  <td><Chip tone={tone(r.state)}>{word(r.state)}</Chip></td>
                  <td className="tl-muted">{r.reason ?? (r.attempt > 1 ? `try ${r.attempt}` : '')}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : <p className="tl-section-note">This job keeps no run history.</p>}
      {errors.length ? <p className="tl-section-note">Problems in the last report: {errors.slice(0, 8).map((e) => (typeof e === 'string' ? e : e?.symbol ?? e?.message ?? '?')).join(', ')}{errors.length > 8 ? ` and ${errors.length - 8} more` : ''}.</p> : null}
    </div>
  )
}

function JobCard({ t }) {
  const [open, setOpen] = useState(false)
  const [name, does] = JOB[t.id] ?? [t.id, '']
  const legacy = !CORE.has(t.id)
  const bad = t.last_result && !good(t.last_result)
  return (
    <details className={`aep-job${legacy ? ' is-legacy' : ''}`} onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary>
        <span className="aep-job__name"><strong>{name}</strong></span>
        <span className="aep-job__does tl-muted">{does}</span>
        <span className="aep-job__meta tl-num">{when(t.last_run)}</span>
        <span>{t.last_result ? <Chip tone={bad ? (legacy ? 'muted' : 'neg') : 'pos'}>{word(t.last_result)}</Chip> : <Chip tone="muted">Not run</Chip>}</span>
        <span className="aep-job__meta">{t.schedule ?? ''}</span>
        <span className="aep-job__meta">{t.enabled ? 'On' : 'Off'}</span>
      </summary>
      {open ? <RunHistory id={t.id} /> : null}
    </details>
  )
}

function Jobs() {
  const tasks = useConsoleSection('tasks', {})
  return (
    <Section id="jobs" title="Every job" state={asState(tasks)} lede="Open a job to see its last 10 runs and any problems.">
      {(d) => {
        const all = d.tasks ?? []
        const core = all.filter((t) => CORE.has(t.id))
        const old = all.filter((t) => !CORE.has(t.id))
        return (
          <>
            <div className="aep-jobs">{core.map((t) => <JobCard key={t.id} t={t} />)}</div>
            {old.length ? (
              <details className="aep-legacy">
                <summary>Old jobs TradeLoom no longer uses ({old.length}){old.some((t) => t.enabled) ? `, ${old.filter((t) => t.enabled).length} still switched on` : ''}</summary>
                <div className="aep-jobs">{old.map((t) => <JobCard key={t.id} t={t} />)}</div>
              </details>
            ) : null}
          </>
        )
      }}
    </Section>
  )
}

/* ── 3. Technical details ────────────────────────────────────────────── */
const SECTIONS = ['market', 'forecasts', 'discovery', 'predictions', 'strategies', 'consensus', 'ml', 'foundation', 'brief']
function datasetsOf(section, payload) {
  return Object.entries(payload ?? {})
    .filter(([, v]) => v && typeof v === 'object' && !Array.isArray(v) && ('dataset_status' in v || 'total' in v))
    .map(([key, v]) => ({ id: `${section}.${key}`, status: v.dataset_status ?? 'unknown', asOf: v.as_of ?? null, total: typeof v.total === 'number' ? v.total : null }))
}

function Technical({ reads, runs, summary }) {
  const rows = SECTIONS.flatMap((s) => datasetsOf(s, reads[s]?.data))
  const md = runs?.market_data?.row?.summary
  const tiers = md?.freshness?.tiers
  const week = (summary.data?.price_range_forecasts?.historical_simulation ?? []).find((c) => c.horizon_sessions === 5)
  return (
    <Details>
      <Stats cols={4} items={[
        summary.data?.lifecycle ? ['Run record', summary.data.lifecycle.complete ? 'complete' : 'incomplete', `market_session ${summary.data.lifecycle.market_session}`] : null,
        tiers ? ['Coverage by tier', `active ${pct(tiers.active?.coverage ?? 0, 1)}`, `broad ${pct(tiers.broad?.coverage ?? 0, 1)} · macro ${pct(tiers.macro?.coverage ?? 0)}`] : null,
        md?.budget ? ['Disk budget', `${md.budget.free_mb} MB free`, `floor ${md.budget.floor_mb} MB · max new bars ${md.budget.max_new_bars?.toLocaleString('en-US')}`] : null,
        week ? ['Weekly coverage (backtest)', pct(week.coverage80, 1), `${week.test_dates} test dates`] : null,
      ]} />
      {rows.length ? (
        <div className="aep-scroll">
          <table className="tl-table">
            <caption className="aep-h4">Stored data ({rows.length} datasets)</caption>
            <thead><tr><th scope="col">Dataset</th><th scope="col">Status</th><th scope="col">As of</th><th scope="col" className="r">Rows</th></tr></thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id}>
                  <td><code>{r.id}</code></td>
                  <td>{r.status}</td>
                  <td className="tl-num">{r.asOf ? String(r.asOf).slice(0, 10) : '—'}</td>
                  <td className="r">{r.total == null ? '—' : r.total.toLocaleString('en-US')}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}
      <p className="tl-section-note">Job controls: <Link to="/admin/tasks">open</Link></p>
    </Details>
  )
}

export default function EngineJobs() {
  const reads = {}
  /* eslint-disable react-hooks/rules-of-hooks */
  for (const s of SECTIONS) reads[s] = useConsoleSection(s, { limit: 1 })
  /* eslint-enable react-hooks/rules-of-hooks */
  const summary = useConsoleSection('summary', {})
  const runs = useStepRuns()
  return (
    <>
      <Health market={reads.market} foundation={reads.foundation} forecasts={reads.forecasts} runs={runs} />
      <Jobs />
      <Technical reads={reads} runs={runs} summary={summary} />
    </>
  )
}

import { useEffect, useState } from 'react'
import { get } from '../../api/client'
import { Chip, Details, Section, Stats, shortDate } from '../alphaEnginePublic/parts'
import EngineJobs from './EngineJobs'
import ForwardPicks from './ForwardPicks'
import '../alphaEnginePublic/alphaEnginePublic.css'
import './console.css'

/**
 * Admin Alpha Engine (/admin/alpha-engine): the one place for engine operations.
 *   Sessions       the session record (GET /alpha-engine/public/sessions, P1): what ran each night
 *   Schedule       TradeLoom's jobs, readiness and the regime timing comparison (/schedule, P4)
 *   Evidence usage what Trading Platform offered, cited, declared and read (/usage, P3/P4)
 *   Jobs           engine health and every job's run history (console)
 *   Forward picks  unevaluated forward results (console); admin-only by decision
 * Research itself (findings, experiments, validation) is public under /alpha-engine.
 */

const SECTIONS = [['sessions', 'Sessions'], ['schedule', 'Schedule'], ['usage', 'Evidence usage'], ['engine-jobs', 'Jobs'],
  ['forward-picks', 'Forward picks']]
const STATUS_TONE = { complete: 'pos', succeeded: 'pos', completed: 'pos', ready: 'pos', partial: 'warn', running: 'warn',
  initializing: 'warn', skipped: 'muted', not_run: 'muted', no_new_data: 'muted', failed: 'neg', blocked: 'neg' }
const tone = (s) => STATUS_TONE[s] ?? 'muted'
const label = (s) => (s ? String(s).replace(/_/g, ' ') : 'not recorded')
const secs = (n) => (typeof n === 'number' ? (n >= 60 ? `${Math.floor(n / 60)} min ${Math.round(n % 60)} s` : `${Math.round(n)} s`) : '—')
const utc = (iso) => (iso ? `${String(iso).slice(0, 16).replace('T', ' ')} UTC` : '—')
const n = (v) => (typeof v === 'number' ? v.toLocaleString('en-US') : '—')

function useRead(path, params) {
  const key = JSON.stringify(params ?? {})
  const [state, setState] = useState({ status: 'loading' })
  useEffect(() => {
    let live = true
    setState({ status: 'loading' })
    get(path, JSON.parse(key))
      .then((data) => live && setState({ status: 'ready', data }))
      .catch(() => live && setState({ status: 'error' }))
    return () => { live = false }
  }, [path, key])
  return state
}

function Unavailable({ state }) {
  return state.status === 'error' ? <p className="tl-section-note">Not available right now.</p> : null
}

/* ── Sessions ──────────────────────────────────────────────────────────── */

function SessionDetail({ session }) {
  const s = useRead(`/alpha-engine/public/sessions/${session}`)
  if (s.status === 'loading') return <div className="aep-skeleton" aria-hidden="true" />
  if (s.status !== 'ready') return <Unavailable state={s} />
  const d = s.data
  const fresh = d.freshness ?? {}
  return (
    <div>
      <div className="aep-scroll">
        <table className="tl-table">
          <caption className="aep-h4">Stages</caption>
          <thead><tr><th scope="col">Stage</th><th scope="col">Result</th><th scope="col" className="r">Took</th><th scope="col" className="r">Attempts</th><th scope="col">Failure</th></tr></thead>
          <tbody>
            {(d.stages ?? []).map((st) => (
              <tr key={st.stage}>
                <td>{label(st.stage)}</td>
                <td><Chip tone={tone(st.state)}>{label(st.state)}</Chip></td>
                <td className="r tl-num">{secs(st.duration_seconds)}</td>
                <td className="r tl-num">{n(st.attempts)}</td>
                <td className="tl-muted">{st.reason ?? (st.failures?.length ? st.failures.map((f) => f.reason ?? f).join('; ') : '')}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {(d.calculations ?? []).length ? (
        <div className="aep-scroll">
          <table className="tl-table">
            <caption className="aep-h4">Calculations</caption>
            <thead><tr><th scope="col">Output</th><th scope="col">Status</th><th scope="col">Method</th><th scope="col" className="r">Securities</th><th scope="col">Counts</th></tr></thead>
            <tbody>
              {d.calculations.map((c) => (
                <tr key={`${c.output_id}-${c.stage}`}>
                  <td>{c.title ?? c.output_id}</td>
                  <td>{label(c.status)}</td>
                  <td className="tl-muted">{c.method ?? '—'}</td>
                  <td className="r tl-num">{n(c.processed_securities)}</td>
                  <td className="tl-muted">{Object.entries(c.counts ?? {}).filter(([, v]) => typeof v === 'number').map(([k, v]) => `${label(k)} ${n(v)}`).join(' · ') || 'not recorded'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}
      <p className="tl-section-note">
        {(d.run_days ?? []).map((r) => `${r.utc_day}: ${r.new_session ? 'new market data' : r.weekend ? 'weekend run, no new market data' : 'no new market data'}`).join(' · ')}
        {fresh.latest_market_session ? ` · latest market session ${shortDate(fresh.latest_market_session)}${fresh.is_latest ? '' : `, ${fresh.sessions_behind_market} behind`}` : ''}
      </p>
    </div>
  )
}

function Sessions() {
  const [before, setBefore] = useState(null)
  const [picked, setPicked] = useState(null)
  const s = useRead('/alpha-engine/public/sessions', before ? { limit: 10, before } : { limit: 10 })
  const d = s.data
  const service = d?.service
  const rows = d?.sessions ?? []
  const shown = picked ?? rows[0]?.session ?? null
  return (
    <Section id="sessions" title="Sessions" lede="Each nightly run of the engine, from its session record. Choose a session for its stages, calculations and freshness."
             state={s.status === 'loading' ? { status: 'loading' } : { status: 'ready', data: d }}>
      {() => (s.status === 'error' ? <Unavailable state={s} /> : (
        <>
          {service ? (
            <Stats cols={3} items={[
              ['Service', label(service.state), service.ready_at ? `ready ${utc(service.ready_at)}` : null, service.state === 'ready' ? null : 'warn'],
              ['Start-up check', secs(service.initialization_seconds), service.last_failed_start ? `last failed start ${utc(service.last_failed_start.at ?? service.last_failed_start)}` : 'no failed starts kept'],
              ['Latest session', d.latest_session ? shortDate(d.latest_session) : '—', null],
            ]} />
          ) : null}
          <div className="aep-scroll">
            <table className="tl-table">
              <thead><tr><th scope="col">Session</th><th scope="col">Result</th><th scope="col" className="r">Stages</th><th scope="col" className="r">Ranges</th><th scope="col" className="r">Scored</th><th scope="col" className="r">Took</th></tr></thead>
              <tbody>
                {rows.map((x) => {
                  const stages = Object.values(x.stages ?? {})
                  return (
                    <tr key={x.session} aria-current={x.session === shown ? 'true' : undefined}>
                      <td><button type="button" className="tl-link-btn" onClick={() => setPicked(x.session)}>{shortDate(x.session)}</button></td>
                      <td><Chip tone={tone(x.status)}>{label(x.status)}</Chip>{(x.reasons ?? []).length ? <span className="tl-muted"> {x.reasons.map(label).join('; ')}</span> : null}</td>
                      <td className="r tl-num">{stages.filter((v) => v === 'succeeded').length} of {stages.length}</td>
                      <td className="r tl-num">{n(x.headline?.range_forecasts)}</td>
                      <td className="r tl-num">{n(x.headline?.outcomes_scored)}</td>
                      <td className="r tl-num">{secs(x.duration_seconds)}</td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
          <p className="tl-section-note">
            {before ? <button type="button" className="tl-link-btn" onClick={() => { setBefore(null); setPicked(null) }}>Latest sessions</button> : null}
            {before && d.next_before ? ' · ' : null}
            {d.next_before ? <button type="button" className="tl-link-btn" onClick={() => { setBefore(d.next_before); setPicked(null) }}>Older sessions</button> : null}
          </p>
          {shown ? <><h3 className="aep-h4">Session {shortDate(shown)}</h3><SessionDetail session={shown} /></> : null}
        </>
      ))}
    </Section>
  )
}

/* ── Schedule ──────────────────────────────────────────────────────────── */

function Schedule() {
  const s = useRead('/alpha-engine/public/schedule')
  return (
    <Section id="schedule" title="Schedule" lede="TradeLoom's scheduled jobs, what each needs from Alpha Engine, and its recent runs."
             state={s.status === 'loading' ? { status: 'loading' } : { status: 'ready', data: s.data }}>
      {(d) => (s.status === 'error' ? <Unavailable state={s} /> : (
        <>
          <Stats cols={3} items={[
            ['Alpha Engine', d.freshness?.alphaEngine?.current ? 'Current' : 'Behind', `latest ${shortDate(d.freshness?.alphaEngine?.latestSession)}, expected ${shortDate(d.freshness?.alphaEngine?.expectedSession)}`, d.freshness?.alphaEngine?.current ? null : 'warn'],
            ['Regime snapshot', d.freshness?.regimeSnapshot?.asOf ? shortDate(d.freshness.regimeSnapshot.asOf) : '—', d.freshness?.regimeSnapshot?.behindExpected ? 'behind the expected session; read by the trend_filter rule' : 'current', d.freshness?.regimeSnapshot?.behindExpected ? 'warn' : null],
            ['Original-source research', label(d.freshness?.originalSource?.status), d.freshness?.originalSource?.lastRun ? `last run ${utc(d.freshness.originalSource.lastRun)}` : null],
          ]} />
          <div className="aep-scroll">
            <table className="tl-table">
              <thead><tr><th scope="col">Job</th><th scope="col">When</th><th scope="col">Needs</th><th scope="col">Ready</th><th scope="col">Last run</th></tr></thead>
              <tbody>
                {Object.entries(d.jobs ?? {}).map(([id, j]) => {
                  const ready = d.readiness?.[id]
                  const last = (j.recentRuns ?? [])[0]
                  return (
                    <tr key={id}>
                      <td>{j.title ?? label(id)}{j.enabled === false ? <span className="tl-muted"> (off)</span> : null}</td>
                      <td className="tl-num">{[j.cron ?? j.trigger ?? '—'].flat().join(', ')}</td>
                      <td className="tl-muted">{[...(j.requires?.alphaEngine ?? []), ...(j.requires?.sources ?? []).map((x) => x?.id ?? x)].map(label).join(', ') || 'nothing'}</td>
                      <td>{ready ? <Chip tone={ready.ready ? 'pos' : 'warn'}>{ready.ready ? 'Ready' : `Missing ${ready.missing?.map(label).join(', ')}`}</Chip> : <span className="tl-muted">no gate</span>}</td>
                      <td className="tl-muted">{last ? `${last.session ? shortDate(last.session) : utc(last.startedAt)} · ${label(last.status)}${last.reason ? ` · ${label(last.reason)}` : ''}` : 'none recorded'}</td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
          {(d.regimeTiming?.comparisons ?? []).length ? (
            <div className="aep-scroll">
              <table className="tl-table">
                <caption className="aep-h4">Regime timing ({d.regimeTiming.note})</caption>
                <thead><tr><th scope="col">Session</th><th scope="col">Snapshot read</th><th scope="col">After Alpha Engine</th><th scope="col">Same regime</th></tr></thead>
                <tbody>
                  {d.regimeTiming.comparisons.map((c) => (
                    <tr key={c.session}>
                      <td>{shortDate(c.session)}</td>
                      <td className="tl-num">{label(c.clockSnapshot?.regime)} · as of {shortDate(c.clockSnapshot?.asOf)}</td>
                      <td className="tl-num">{label(c.afterEngine?.regime)} · as of {shortDate(c.afterEngine?.asOf)}</td>
                      <td>{c.sameRegime ? 'Yes' : 'No'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : null}
        </>
      ))}
    </Section>
  )
}

/* ── Evidence usage ────────────────────────────────────────────────────── */

function Usage() {
  const s = useRead('/alpha-engine/public/usage')
  return (
    <Section id="usage" title="Evidence usage" lede="How Trading Platform used each Alpha Engine output: offered to analysts, cited in research, declared as a decision input, and actually read."
             state={s.status === 'loading' ? { status: 'loading' } : { status: 'ready', data: s.data }}>
      {(d) => {
        if (s.status === 'error') return <Unavailable state={s} />
        const day = (d.observed?.days ?? [])[0]
        const all = Object.entries(d.outputs ?? {})
        const used = all.filter(([, o]) => o.offered || o.cited || o.declared || o.observed)
        const unused = all.filter(([, o]) => !(o.offered || o.cited || o.declared || o.observed))
        return (
          <>
            <div className="aep-scroll">
              <table className="tl-table">
                <thead><tr><th scope="col">Output</th><th scope="col">Status</th><th scope="col" className="r">Offered</th><th scope="col" className="r">Cited</th><th scope="col" className="r">Declared</th><th scope="col" className="r">Read</th><th scope="col">Last cited</th></tr></thead>
                <tbody>
                  {used.map(([id, o]) => (
                    <tr key={id}>
                      <td>{label(id)}</td>
                      <td className="tl-muted">{label(o.status)}</td>
                      <td className="r tl-num">{n(o.offered)}</td>
                      <td className="r tl-num">{n(o.cited)}</td>
                      <td className="r tl-num">{n(o.declared)}</td>
                      <td className="r tl-num">{n(o.observed)}</td>
                      <td className="tl-num">{o.lastCited ? shortDate(o.lastCited) : '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {unused.length ? <p className="tl-section-note">Not used in this window: {unused.map(([id]) => label(id)).join(', ')}.</p> : null}
            <Details>
              {Object.entries(d.definitions ?? {}).map(([k, v]) => <p key={k} className="tl-section-note"><strong>{label(k)}</strong>: {v}</p>)}
              {day ? (
                <div className="aep-scroll">
                  <table className="tl-table">
                    <caption className="aep-h4">Alpha Engine reads on {shortDate(day.day)} (UTC): {n(day.reads)} reads, {n(day.errors)} errors</caption>
                    <thead><tr><th scope="col">Method</th><th scope="col" className="r">Reads</th><th scope="col" className="r">Not found</th><th scope="col" className="r">Errors</th></tr></thead>
                    <tbody>
                      {Object.entries(day.byMethod ?? {}).sort((a, b) => b[1].reads - a[1].reads).map(([m, v]) => (
                        <tr key={m}><td><code>{m}</code></td><td className="r tl-num">{n(v.reads)}</td><td className="r tl-num">{n(v.notFound)}</td><td className="r tl-num">{n(v.errors)}</td></tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : null}
            </Details>
          </>
        )
      }}
    </Section>
  )
}

export default function AlphaEnginePage() {
  return (
    <main className="tl-page aec-page" data-testid="alpha-engine-console">
      <header className="aec-header">
        <h1 className="tl-title">Alpha Engine</h1>
        <p className="tl-lede">Engine operations. The research itself is on the public Alpha Engine tab.</p>
        <nav className="aec-jump tl-small" aria-label="Alpha Engine sections">
          {SECTIONS.map(([id, text], i) => <span key={id}>{i ? ' · ' : ''}<a href={`#${id}`}>{text}</a></span>)}
        </nav>
      </header>
      <Sessions />
      <Schedule />
      <Usage />
      <section id="engine-jobs" className="aec-group" aria-label="Jobs"><EngineJobs /></section>
      <section id="forward-picks" className="aec-group" aria-label="Forward picks"><ForwardPicks /></section>
    </main>
  )
}

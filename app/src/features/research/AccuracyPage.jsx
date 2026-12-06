import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import pageTitleService from '../../services/pageTitleService'
import { sessionDate } from '../../ui/format'
import { AnalystMark, RangeBand, SectionHead, profilePath } from '../../ui/research/kit'
import { loadAccuracy } from '../alphaEnginePublic/data'
import { getAccuracy } from './researchApi'

/**
 * Research accuracy, made legible: how often Alpha Engine's 80% ranges (the ranges the analysts
 * cite) actually held, what each analyst has put on the record that can be checked, and what
 * has been corrected. Grades come only from Alpha Engine; analysts never grade themselves.
 */
const HORIZON = Object.freeze({ 5: 'Week ahead', 21: 'Month ahead', 63: 'Quarter ahead' })
const pct = (v, d = 1) => `${(v * 100).toFixed(d)}%`
const num = v => Number(v).toLocaleString('en-US')
const LO = 0.6
const HI = 1

function CalibrationRow({ row, kind }) {
  const x = v => `${((Math.min(HI, Math.max(LO, v)) - LO) / (HI - LO)) * 100}%`
  const early = kind === 'live' && /insufficient/.test(row.status ?? '')
  const [lo, hi] = Array.isArray(row.ci95) ? row.ci95 : [row.coverage80, row.coverage80]
  const label = `${HORIZON[row.horizonSessions] ?? `${row.horizonSessions} sessions`}, ${kind}: ${pct(row.coverage80)} of ${num(row.forecasts)} ranges held${lo !== hi ? ` (95% interval ${pct(lo)} to ${pct(hi)})` : ''}, target 80%`
  return (
    <li className={`rk-calib__row${early ? ' is-early' : ''}`} data-testid={`calib-${kind}-${row.horizonSessions}`}>
      <p className="rk-calib__name">
        <strong>{HORIZON[row.horizonSessions] ?? `${row.horizonSessions} sessions`}</strong>
        <span className="rk-meta">{kind === 'live' ? 'Live forecasts' : 'Backtest'}</span>
      </p>
      <div className="rk-calib__track" role="img" aria-label={label}>
        <span className="rk-calib__target" style={{ left: x(0.8) }} />
        {lo !== hi ? <span className="rk-calib__ci" style={{ left: x(lo), width: `calc(${x(hi)} - ${x(lo)})` }} /> : null}
        <span className="rk-calib__point" style={{ left: x(row.coverage80) }} />
      </div>
      <p className="rk-calib__value">
        <span className="rk-num">{pct(row.coverage80)}</span>
        <span className="rk-meta">{num(row.forecasts)} ranges{row.testWindow ? ` · ${sessionDate(row.testWindow[0], { year: true })} to ${sessionDate(row.testWindow[1], { year: true })}` : ''}</span>
        {early ? <span className="rk-meta">Too early to judge: live history is still building.</span> : null}
      </p>
    </li>
  )
}

function Calibration({ ae }) {
  if (!ae) return <p className="rk-empty">Alpha Engine’s range accuracy is unavailable right now.</p>
  const rows = [...(ae.backtest ?? []).map(r => ({ r, kind: 'backtest' })), ...(ae.live ?? []).map(r => ({ r, kind: 'live' }))]
    .filter(({ r }) => typeof r.coverage80 === 'number')
  const week = (ae.backtest ?? []).find(r => r.horizonSessions === 5)
  return (
    <>
      {week ? (
        <p className="rk-dek rk-calib__lede">
          Of <span className="rk-num">{num(week.forecasts)}</span> week-ahead 80% ranges tested out of sample, <strong className="rk-num">{pct(week.coverage80)}</strong> held, against a target of 80%.
          {typeof week.meanWidth80Pct === 'number' ? <> A typical range spans <span className="rk-num">{pct(week.meanWidth80Pct)}</span> of the price.</> : null}
        </p>
      ) : null}
      <ul className="rk-calib" aria-label="Range coverage against the 80% target">
        <li className="rk-calib__axis" aria-hidden="true">
          <span /><span className="rk-calib__ticks">{[60, 70, 80, 90, 100].map(t => <span key={t} style={{ left: `${((t / 100 - LO) / (HI - LO)) * 100}%` }}>{t}%</span>)}</span><span />
        </li>
        {rows.map(({ r, kind }) => <CalibrationRow key={`${kind}${r.horizonSessions}`} row={r} kind={kind} />)}
      </ul>
      <p className="rk-meta rk-calib__key"><span className="rk-calib__keyci" /> 95% interval <span className="rk-calib__keytarget" /> 80% target{ae.liveScoring ? ` · Live: ${num(ae.liveScoring.scored)} ranges scored, ${num(ae.liveScoring.waiting)} still open` : ''}{ae.session ? ` · as of ${sessionDate(ae.session, { year: true })}` : ''}</p>
    </>
  )
}

function Tally({ a }) {
  const marks = [...Array(a.passed).fill('pass'), ...Array(a.missed).fill('fail'), ...Array(a.awaiting).fill('wait')]
  return (
    <span className="rk-tally" aria-label={`${a.passed} passed, ${a.missed} missed, ${a.awaiting} awaiting a grade`}>
      {marks.length ? marks.map((m, i) => <span key={i} className={`rk-tally__mark rk-tally__mark--${m}`} />) : <span className="rk-meta">None yet</span>}
    </span>
  )
}

export default function AccuracyPage() {
  const [ours, setOurs] = useState({ status: 'loading', data: null })
  const [ae, setAe] = useState({ status: 'loading', data: null })

  useEffect(() => {
    pageTitleService.setTitle('Analyst track record')
    let live = true
    Promise.resolve().then(() => getAccuracy()).then(data => { if (live) setOurs({ status: 'ready', data }) }).catch(() => { if (live) setOurs({ status: 'error', data: null }) })
    Promise.resolve().then(() => loadAccuracy()).then(data => { if (live) setAe({ status: 'ready', data }) }).catch(() => { if (live) setAe({ status: 'error', data: null }) })
    return () => { live = false }
  }, [])

  const r = ours.data
  return (
    <main className="rk-page rk-acc" data-testid="research-accuracy">
      <Link className="rk-back" to="/research">← Research</Link>
      <header className="rk-index-head">
        <h1 className="rk-display-l">Analyst track record</h1>
        <p className="rk-dek">How often the ranges hold, what each analyst has put on the record that can be checked, and what has been corrected. Grades come only from Alpha Engine.</p>
      </header>

      <section className="rk-section" aria-labelledby="acc-ranges">
        <SectionHead id="acc-ranges" title="Do the 80% ranges hold?" action={<Link to="/alpha-engine/accuracy">How Alpha Engine measures this</Link>} />
        {ae.status === 'loading' ? <p className="rk-meta" role="status">Loading Alpha Engine’s accuracy…</p> : <Calibration ae={ae.data} />}
      </section>

      <section className="rk-section" aria-labelledby="acc-analysts">
        <SectionHead id="acc-analysts" title="Each analyst’s record" />
        {ours.status === 'loading' ? <p className="rk-meta" role="status">Loading the record…</p> : null}
        {ours.status === 'error' ? <p className="rk-empty">The analysts’ record could not load.</p> : null}
        {r && (
          <>
            <div className="rk-acc__tablewrap">
              <table className="rk-acc__table">
                <thead>
                  <tr>
                    <th scope="col">Analyst</th>
                    <th scope="col">Graded expectations</th>
                    <th scope="col" className="rk-num">Not checkable</th>
                    <th scope="col" className="rk-num">Publications</th>
                    <th scope="col" className="rk-num">Corrections</th>
                    <th scope="col" className="rk-num">Theses proven wrong</th>
                  </tr>
                </thead>
                <tbody>
                  {r.analysts.map(a => (
                    <tr key={a.handle}>
                      <th scope="row"><Link className="rk-byline" to={profilePath(a.handle)}><AnalystMark handle={a.handle} name={a.name} size="sm" /><span>{a.name}</span></Link></th>
                      <td><Tally a={a} /></td>
                      <td className="rk-num">{a.unchecked || '—'}</td>
                      <td className="rk-num">{a.findings || '—'}</td>
                      <td className={`rk-num${a.corrections + a.retractions ? ' rk-amended' : ''}`}>{a.corrections + a.retractions || '—'}</td>
                      <td className={`rk-num${a.invalidated ? ' rk-amended' : ''}`}>{a.invalidated || '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="rk-meta rk-acc__note">
              <span className="rk-tally__mark rk-tally__mark--pass" /> passed <span className="rk-tally__mark rk-tally__mark--fail" /> missed <span className="rk-tally__mark rk-tally__mark--wait" /> awaiting Alpha Engine’s grade.
              {' '}“Not checkable” expectations were written without a price range Alpha Engine can grade; they are never scored.
            </p>
          </>
        )}
      </section>

      {r && (
        <section className="rk-section" aria-labelledby="acc-queue">
          <SectionHead id="acc-queue" title={r.totals.checked ? 'Graded and pending expectations' : 'Expectations awaiting a grade'} action={<Link to="/research/calendar?type=expectation">In upcoming research</Link>} />
          {r.expectations.length === 0 ? (
            <p className="rk-empty">No analyst has published a range that Alpha Engine can grade yet. When one does, it appears here and is graded when its period closes.</p>
          ) : (
            <ul className="rk-acc__queue">
              {r.expectations.map(x => (
                <li key={x.id}>
                  <p className="rk-meta"><strong>{x.symbol}</strong> · {x.author?.name} · {x.grade ? (x.grade.result === 'pass' ? 'Passed' : x.grade.result === 'fail' ? 'Missed' : 'Void') : `Closes after ${sessionDate(x.closes)}`}</p>
                  <p>{x.expectation}</p>
                  <RangeBand lower={x.check.lower} upper={x.check.upper} observed={x.grade?.observedClose ?? null} result={x.grade?.result ?? null} label={`${x.author?.name}'s expectation for ${x.symbol}`} />
                </li>
              ))}
            </ul>
          )}
        </section>
      )}
    </main>
  )
}

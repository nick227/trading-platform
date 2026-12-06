import { Link } from 'react-router-dom'
import { SectionHead, tidyNumbers } from '../../ui/research/kit'
import { useSection } from './useSection'
import { cleanScientificCopy, formatHorizonPlain, humanizeRecordId, loadAccuracy, loadEvaluation } from './data'
import { pct } from './rules'
import { shortDate } from './parts'
import staticData from '../alphaEngine/consoleStatic.json'

const LO = 0.5

function Meter({ value, target }) {
  const at = (v) => `${Math.max(0, Math.min(100, ((v - LO) / (1 - LO)) * 100))}%`
  return (
    <div className="aep-meter" role="img" aria-label={`${pct(value, 1)} of weeks, target ${pct(target)}`}>
      <div className="aep-meter__track">
        <span className="aep-meter__fill" style={{ width: at(value) }} />
        <span className="aep-meter__target" style={{ left: at(target) }} />
      </div>
      <div className="aep-meter__scale rk-num">
        <span>50%</span>
        <span style={{ left: at(target) }}>target {pct(target)}</span>
        <span>100%</span>
      </div>
    </div>
  )
}

const gap = (v, t) => `${Math.abs((v - t) * 100).toFixed(1)} points ${v < t ? 'below' : 'above'} target`

/**
 * Consolidated Accuracy & Reliability Surface (/alpha-engine/accuracy) — Boldly Simple, Mobile First.
 * Unifies live track-record calibration, benchmark comparisons, and deterministic expectation grading.
 */
export default function AccuracyTab() {
  const res = useSection(
    () => Promise.all([loadAccuracy().catch(() => null), loadEvaluation().catch(() => null)]),
    [],
  )
  if (res.status === 'loading') return <div className="aep-skeleton" aria-hidden="true" />

  const band = staticData.coverageByMoveSize
  const d = res.data?.[0] ?? null
  const ev = res.data?.[1] ?? null
  const week = d?.backtest?.find((c) => c.horizonSessions === 5)
  const month = d?.backtest?.find((c) => c.horizonSessions === 21)
  const rubric = ev?.check_grading_rubric ?? []
  const mh = ev?.multi_horizon_calibration ?? []
  const labBench = (ev?.lab_benchmark_comparisons ?? []).filter(
    (b) => typeof b.candidate_interval_score === 'number' && typeof b.baseline_interval_score === 'number',
  )

  return (
    <div className="aep-ed" data-testid="alpha-engine-accuracy">
      {week ? (
        <header className="aep-ed-lead">
          <p className="rk-kicker">How often are the ranges right?</p>
          <h2 className="rk-display-xl rk-num">{pct(week.coverage80)}</h2>
          <p className="rk-dek">
            of weeks, the price ended inside the weekly range. Target: {pct(d.target)}. Checked on {week.testDates} weeks from the past year.
          </p>
        </header>
      ) : null}

      {week ? (
        <section className="aep-ed-section" id="past-year" aria-labelledby="acc-past-head">
          <SectionHead id="acc-past-head" title="Past year replay" />
          <Meter value={week.coverage80} target={d.target} />
          <ul className="aep-ed-list">
            <li className="aep-ed-row">
              <div className="aep-ed-row__main">
                <p className="aep-ed-row__title">Weekly range held</p>
                <p className="aep-ed-row__body">{gap(week.coverage80, d.target)}</p>
              </div>
              <span className="aep-ed-status rk-num">{pct(week.coverage80, 1)}</span>
            </li>
            {month ? (
              <li className="aep-ed-row">
                <div className="aep-ed-row__main">
                  <p className="aep-ed-row__title">Monthly range held</p>
                  <p className="aep-ed-row__body">{gap(month.coverage80, d.target)}</p>
                </div>
                <span className="aep-ed-status rk-num">{pct(month.coverage80, 1)}</span>
              </li>
            ) : null}
            {week.meanWidth80Pct != null ? (
              <li className="aep-ed-row">
                <div className="aep-ed-row__main">
                  <p className="aep-ed-row__title">Typical weekly range width</p>
                  <p className="aep-ed-row__body">Expected span around current stock price</p>
                </div>
                <span className="aep-ed-status rk-num">&plusmn;{pct(week.meanWidth80Pct / 2, 1)}</span>
              </li>
            ) : null}
          </ul>
        </section>
      ) : null}

      {d ? (
        <section className="aep-ed-section" id="since-launch" aria-labelledby="acc-live-head">
          <SectionHead id="acc-live-head" title="Since launch" />
          {d.live?.length ? (
            <ul className="aep-ed-list">
              {d.live.map((c) => (
                <li key={c.horizonSessions} className="aep-ed-row">
                  <div className="aep-ed-row__main">
                    <p className="aep-ed-row__title">
                      {c.horizonSessions === 5 ? 'Weekly range held' : 'Monthly range held'}
                    </p>
                    <p className="aep-ed-row__body">{c.testDates ?? '—'} weeks checked live</p>
                  </div>
                  <span className="aep-ed-status rk-num">{pct(c.coverage80, 1)}</span>
                </li>
              ))}
            </ul>
          ) : (
            <ul className="aep-ed-list">
              <li className="aep-ed-row">
                <div className="aep-ed-row__main">
                  <p className="aep-ed-row__title">Ranges checked</p>
                  <p className="aep-ed-row__body">Scored once each week finishes</p>
                </div>
                <span className="aep-ed-status rk-num">{(d.liveScoring?.scored ?? 0).toLocaleString('en-US')}</span>
              </li>
              {d.liveScoring ? (
                <li className="aep-ed-row">
                  <div className="aep-ed-row__main">
                    <p className="aep-ed-row__title">Ranges waiting</p>
                    <p className="aep-ed-row__body">Pending completion of active windows</p>
                  </div>
                  <span className="aep-ed-status rk-num">{d.liveScoring.waiting.toLocaleString('en-US')}</span>
                </li>
              ) : null}
            </ul>
          )}
        </section>
      ) : null}

      <section className="aep-ed-section" id="big-moves" aria-labelledby="acc-big-head">
        <SectionHead
          id="acc-big-head"
          title="After big moves"
          action={<Link to="/research/accuracy">Analyst track record →</Link>}
        />
        <p className="rk-prose">
          The current range misses slightly more often right after an unusually large single-day move; the updated volatility cluster model closes that gap.
        </p>
        <div className="aep-scroll">
          <table className="tl-table">
            <thead>
              <tr>
                <th scope="col">Prior day move size</th>
                <th scope="col" className="r">Current range held</th>
                <th scope="col" className="r">Next version held</th>
              </tr>
            </thead>
            <tbody>
              {band.rows.map((r) => {
                const better = Math.abs(r.adjusted - 0.8) < Math.abs(r.v2 - 0.8)
                return (
                  <tr key={r.band}>
                    <td>{r.band}</td>
                    <td className={`r rk-num${better ? '' : ' aep-strong'}`}>{pct(r.v2, 1)}</td>
                    <td className={`r rk-num${better ? ' aep-strong' : ''}`}>{pct(r.adjusted, 1)}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      </section>

      {ev ? (
        <section className="aep-ed-section" id="eval-summary" aria-labelledby="acc-eval-head">
          <SectionHead
            id="acc-eval-head"
            title="Independent benchmarks & expectation grading"
            action={<Link to="/alpha-engine/evaluation">Detailed benchmarks →</Link>}
          />
          <ul className="aep-ed-list">
            {mh.map((h) => (
              <li key={h.horizon_sessions} className="aep-ed-row">
                <div className="aep-ed-row__main">
                  <p className="aep-ed-row__title">{formatHorizonPlain(h.horizon_sessions)} 80% calibration</p>
                  <p className="aep-ed-row__body">Walk-forward evaluation across long macro history</p>
                </div>
                <span className="aep-ed-status rk-num">
                  {h.mean_wf_coverage80 != null ? pct(h.mean_wf_coverage80, 1) : '—'}
                </span>
              </li>
            ))}
            {labBench.slice(0, 3).map((b) => (
              <li key={b.run_id || b.scenario_id} className="aep-ed-row">
                <div className="aep-ed-row__main">
                  <p className="aep-ed-row__title">{cleanScientificCopy(b.title || humanizeRecordId(b.scenario_id))}</p>
                  <p className="aep-ed-row__body">
                    Compared against {b.baseline_label || 'the current baseline'} (interval score {b.candidate_interval_score.toFixed(4)} vs {b.baseline_interval_score.toFixed(4)})
                  </p>
                </div>
                <span className={b.candidate_interval_score < b.baseline_interval_score ? 'aep-ed-status aep-ed-status--pos' : 'aep-ed-status'}>
                  {b.candidate_interval_score < b.baseline_interval_score ? 'Beat baseline' : 'Did not beat'}
                </span>
              </li>
            ))}
            {rubric.map((item) => (
              <li key={item.metric} className="aep-ed-row">
                <div className="aep-ed-row__main">
                  <p className="aep-ed-row__meta">{item.category}</p>
                  <p className="aep-ed-row__title">{cleanScientificCopy(item.scoring)}</p>
                  <p className="aep-ed-row__body">Baseline: {cleanScientificCopy(item.baseline)}</p>
                </div>
                <span className="aep-ed-status">{humanizeRecordId(item.metric)}</span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <footer className="aep-ed-foot">
        <details className="aep-ed-details">
          <summary>Confidence intervals, methodology &amp; window details</summary>
          {week ? (
            <ul className="aep-ed-bullets">
              <li className="rk-meta">
                Weekly 95% interval: {week.ci95 ? `${pct(week.ci95[0], 1)} – ${pct(week.ci95[1], 1)}` : '—'} ({week.forecasts?.toLocaleString('en-US')} forecasts)
              </li>
              {week.coverage50 != null ? (
                <li className="rk-meta">50% range coverage: {pct(week.coverage50, 1)} (target 50%)</li>
              ) : null}
              {month ? (
                <li className="rk-meta">
                  Monthly 95% interval: {month.ci95 ? `${pct(month.ci95[0], 1)} – ${pct(month.ci95[1], 1)}` : '—'} ({month.testDates} dates)
                </li>
              ) : null}
              {week.testWindow ? (
                <li className="rk-meta">
                  Backtest window: {shortDate(week.testWindow[0])} – {shortDate(week.testWindow[1])} (historical simulation)
                </li>
              ) : null}
            </ul>
          ) : null}
          <p className="rk-meta">
            &ldquo;After big moves&rdquo;: pre-declared holdout test, measured {band.measured};{' '}
            {band.rows.reduce((s, r) => s + r.n, 0).toLocaleString('en-US')} stock-weeks; current = price_range/v2, next = price_range/v2-cluster/v1.
          </p>
        </details>
      </footer>
    </div>
  )
}

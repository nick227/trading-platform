import { useState } from 'react'
import { Link } from 'react-router-dom'
import { SectionHead, tidyNumbers } from '../../ui/research/kit'
import { useSection } from './useSection'
import { cleanScientificCopy, formatHorizonPlain, humanizeRecordId, loadAccuracy, loadEvaluation, loadEvidence, loadMethods } from './data'
import { MetricComparisonChart, MultiSeriesLineChart } from './SciCharts'
import { pct } from './rules'
import { shortDate } from './parts'
import staticData from '../alphaEngine/consoleStatic.json'

const LO = 0.5
const fmtNum = (x, d = 4) => (typeof x === 'number' && Number.isFinite(x) ? x.toFixed(d) : '—')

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

/** Inventory status in public words (CONTENT.md: "being tested", not "shadow"). */
const METHOD_STATUS = { production: 'In use', shadow: 'Being tested', experimental: 'Experimental' }
const USE = { application: 'Simulated trading', research: 'Analyst research', display: 'Pages' }
/** Lab family names in plain words; the family id stays searchable in Research. */
const FAMILY = {
  base_rates: 'Historical base rates', market_vol_scale: 'Market jitters (VIX) for single stocks', vol_estimators: 'Other volatility formulas',
  calibration: 'Re-tuning ranges', attention: 'Wikipedia attention', state_v2: 'Wider after big moves', fm_zero_shot: 'AI time-series model',
  knn_conformal: 'Nearest past situations', combine: 'Combining methods', price_reversal: 'Price reversal',
}

function Row({ title, body, meta, status, tone }) {
  return (
    <li className="aep-ed-row">
      <div className="aep-ed-row__main">
        {meta ? <p className="aep-ed-row__meta">{meta}</p> : null}
        <p className="aep-ed-row__title">{title}</p>
        {body ? <p className="aep-ed-row__body">{body}</p> : null}
      </div>
      {status != null ? <span className={`aep-ed-status${tone ? ` aep-ed-status--${tone}` : ''} rk-num`}>{status}</span> : null}
    </li>
  )
}

/**
 * Validation (/alpha-engine/accuracy): how far Alpha Engine's methods can be trusted. One page for the methods in
 * use and being tested (live inventory), how the price ranges hold up, benchmarks against baselines, the approaches
 * tested, and how expectations are graded. Replaces the separate Evaluation and Potions pages (P8).
 */
export default function AccuracyTab() {
  const [verH, setVerH] = useState(null)
  const res = useSection(
    () => Promise.all([
      loadAccuracy().catch(() => null), loadEvaluation().catch(() => null),
      loadMethods().catch(() => null), loadEvidence().catch(() => null),
    ]),
    [],
  )
  if (res.status === 'loading') return <div className="aep-skeleton" aria-hidden="true" />

  const [d, ev, inv, evidence] = res.data ?? []
  const band = staticData.coverageByMoveSize
  const live = staticData.liveCheck
  const week = d?.backtest?.find((c) => c.horizonSessions === 5)
  const month = d?.backtest?.find((c) => c.horizonSessions === 21)
  const methods = inv?.methods ?? []
  const mh = (ev?.multi_horizon_calibration ?? []).filter((h) => typeof h.mean_wf_coverage80 === 'number')
  const labBench = (ev?.lab_benchmark_comparisons ?? []).filter(
    (b) => typeof b.candidate_interval_score === 'number' && typeof b.baseline_interval_score === 'number',
  )
  const verKeys = Object.keys(ev?.version_benchmarks ?? {})
  const activeKey = verKeys.includes(verH) ? verH : verKeys[0]
  const verRows = ev?.version_benchmarks?.[activeKey] ?? []
  const rubric = ev?.check_grading_rubric ?? []
  const portfolioVers = ev?.portfolio_range_benchmarks ?? []
  const families = evidence?.familyTrials ?? []
  const closed = Object.fromEntries((evidence?.closedPaths ?? []).map((c) => [c.family, c]))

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

      {methods.length ? (
        <section className="aep-ed-section" id="methods" aria-labelledby="val-methods-head">
          <SectionHead id="val-methods-head" title="Methods" />
          <div className="aep-scroll">
            <table className="tl-table">
              <thead>
                <tr>
                  <th scope="col">Method</th>
                  <th scope="col">Version</th>
                  <th scope="col">Status</th>
                  <th scope="col">TradeLoom uses it for</th>
                </tr>
              </thead>
              <tbody>
                {methods.map((m) => {
                  const uses = m.usedFor.map((u) => USE[u]).filter(Boolean)
                  return (
                    <tr key={m.id}>
                      <td title={m.produces ?? undefined}>{m.title}</td>
                      <td className="rk-num">{m.method ?? '—'}</td>
                      <td>{METHOD_STATUS[m.status] ?? m.status}</td>
                      <td>{uses.length ? uses.join(', ') : 'Not used yet'}</td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        </section>
      ) : null}

      {week ? (
        <section className="aep-ed-section" id="past-year" aria-labelledby="acc-past-head">
          <SectionHead id="acc-past-head" title="Past year replay" />
          <Meter value={week.coverage80} target={d.target} />
          <ul className="aep-ed-list">
            <Row title="Weekly range held" body={gap(week.coverage80, d.target)} status={pct(week.coverage80, 1)} />
            {month ? <Row title="Monthly range held" body={gap(month.coverage80, d.target)} status={pct(month.coverage80, 1)} /> : null}
            {week.meanWidth80Pct != null ? (
              <Row title="Typical weekly range width" body="Expected span around the current price" status={`±${pct(week.meanWidth80Pct / 2, 1)}`} />
            ) : null}
          </ul>
        </section>
      ) : null}

      {d ? (
        <section className="aep-ed-section" id="since-launch" aria-labelledby="acc-live-head">
          <SectionHead id="acc-live-head" title="Since launch" />
          <ul className="aep-ed-list">
            {d.live?.length ? d.live.map((c) => (
              <Row key={c.horizonSessions} title={c.horizonSessions === 5 ? 'Weekly range held' : 'Monthly range held'}
                   body={`${c.testDates ?? '—'} weeks checked live`} status={pct(c.coverage80, 1)} />
            )) : (
              <>
                <Row title="Ranges checked" body="Scored once each week finishes" status={(d.liveScoring?.scored ?? 0).toLocaleString('en-US')} />
                {d.liveScoring ? <Row title="Ranges waiting" body="Their week hasn't finished yet" status={d.liveScoring.waiting.toLocaleString('en-US')} /> : null}
              </>
            )}
          </ul>
        </section>
      ) : null}

      <section className="aep-ed-section" id="big-moves" aria-labelledby="acc-big-head">
        <SectionHead id="acc-big-head" title="After big moves" action={<Link to="/research/accuracy">Analyst track record →</Link>} />
        <p className="rk-prose">
          The current range misses more often right after an unusually large one-day move. The next version widens the range after big moves.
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
        <p className="rk-meta">Live check: {live.status === 'not_started' ? 'not started' : live.status}. {live.detail} {live.rule} Due {live.due}.</p>
      </section>

      {mh.length ? (
        <section className="aep-ed-section" id="horizons" aria-labelledby="val-horizons-head">
          <SectionHead id="val-horizons-head" title="Across horizons" />
          <MultiSeriesLineChart
            xLabels={mh.map((h) => formatHorizonPlain(h.horizon_sessions))}
            series={[{ name: '80% range hit rate', values: mh.map((h) => h.mean_wf_coverage80 * 100) }]}
            referenceY={80}
            referenceLabel="Target 80%"
            formatY={(v) => `${v.toFixed(1)}%`}
            ariaLabel="Walk-forward 80% range calibration across horizons"
          />
          <p className="rk-meta">Walk-forward test on long index and macro history.</p>
        </section>
      ) : null}

      {labBench.length || verKeys.length ? (
        <section className="aep-ed-section" id="benchmarks" aria-labelledby="val-bench-head">
          <SectionHead id="val-bench-head" title="Against the baseline" />
          {labBench[0] ? (
            <MetricComparisonChart
              pairs={[
                { label: 'Interval score (lower is better)', candidate: labBench[0].candidate_interval_score, baseline: labBench[0].baseline_interval_score, format: (v) => v.toFixed(4) },
                ...(typeof labBench[0].candidate_coverage80 === 'number' && typeof labBench[0].baseline_coverage80 === 'number'
                  ? [{ label: '80% coverage', candidate: labBench[0].candidate_coverage80, baseline: labBench[0].baseline_coverage80, format: (v) => pct(v, 1) }]
                  : []),
              ]}
              candidateLabel={cleanScientificCopy(labBench[0].title || humanizeRecordId(labBench[0].scenario_id))}
              baselineLabel={labBench[0].baseline_label || 'Current baseline'}
            />
          ) : null}
          {labBench.length ? (
            <ul className="aep-ed-list">
              {labBench.slice(0, 5).map((b) => {
                const beat = b.candidate_interval_score < b.baseline_interval_score
                return (
                  <Row key={b.run_id || b.scenario_id} title={cleanScientificCopy(b.title || humanizeRecordId(b.scenario_id))}
                       body={`Interval score ${b.candidate_interval_score.toFixed(4)} vs ${b.baseline_interval_score.toFixed(4)} for ${b.baseline_label || 'the current baseline'}`}
                       status={beat ? 'Beat baseline' : 'Did not beat'} tone={beat ? 'pos' : null} />
                )
              })}
            </ul>
          ) : null}
          {verKeys.length ? (
            <>
              <div className="aep-ed-switch" role="group" aria-label="Benchmark horizon">
                {verKeys.map((k) => (
                  <button key={k} type="button" aria-pressed={activeKey === k}
                          className={`aep-ed-switch__btn${activeKey === k ? ' is-active' : ''}`} onClick={() => setVerH(k)}>{k}</button>
                ))}
              </div>
              <div className="aep-scroll">
                <table className="tl-table">
                  <thead>
                    <tr>
                      <th scope="col">Version</th>
                      <th scope="col" className="r">Forecasts</th>
                      <th scope="col" className="r">80% coverage</th>
                      <th scope="col" className="r">Median width</th>
                      <th scope="col" className="r">Interval score</th>
                    </tr>
                  </thead>
                  <tbody>
                    {verRows.map((v) => (
                      <tr key={v.version}>
                        <td>{v.version}</td>
                        <td className="r rk-num">{v.forecasts?.toLocaleString('en-US') ?? '—'}</td>
                        <td className="r rk-num">{v.coverage80 != null ? pct(v.coverage80, 1) : '—'}</td>
                        <td className="r rk-num">{v.median_width != null ? pct(v.median_width, 2) : '—'}</td>
                        <td className="r rk-num">{fmtNum(v.interval_score)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          ) : null}
        </section>
      ) : null}

      {families.length ? (
        <section className="aep-ed-section" id="approaches" aria-labelledby="val-approaches-head">
          <SectionHead id="val-approaches-head" title="Approaches tested" action={<Link to="/alpha-engine/library">All research →</Link>} />
          <ul className="aep-ed-list">
            {families.map((f) => (
              <Row key={f.family}
                   title={<Link to={`/alpha-engine/library?q=${encodeURIComponent(f.family)}`}>{FAMILY[f.family] ?? humanizeRecordId(f.family)}</Link>}
                   body={closed[f.family] ? `Closed: ${cleanScientificCopy(closed[f.family].reason)}` : null}
                   status={`${f.trials.toLocaleString('en-US')} trials`} />
            ))}
          </ul>
        </section>
      ) : null}

      {rubric.length ? (
        <section className="aep-ed-section" id="grading" aria-labelledby="val-rubric-head">
          <SectionHead id="val-rubric-head" title="How expectations are graded" />
          <ul className="aep-ed-list">
            {rubric.map((item) => (
              <Row key={item.metric} meta={item.category} title={tidyNumbers(cleanScientificCopy(item.scoring))}
                   body={`Baseline: ${cleanScientificCopy(item.baseline)}${item.void_rule ? ` · Void when: ${cleanScientificCopy(item.void_rule)}` : ''}`}
                   status={humanizeRecordId(item.metric)} />
            ))}
          </ul>
        </section>
      ) : null}

      <footer className="aep-ed-foot">
        <details className="aep-ed-details">
          <summary>Confidence intervals, test windows and contracts</summary>
          <ul className="aep-ed-bullets">
            {week ? <li className="rk-meta">Weekly 95% interval: {week.ci95 ? `${pct(week.ci95[0], 1)} – ${pct(week.ci95[1], 1)}` : '—'} ({week.forecasts?.toLocaleString('en-US')} forecasts)</li> : null}
            {week?.coverage50 != null ? <li className="rk-meta">50% range coverage: {pct(week.coverage50, 1)} (target 50%)</li> : null}
            {month ? <li className="rk-meta">Monthly 95% interval: {month.ci95 ? `${pct(month.ci95[0], 1)} – ${pct(month.ci95[1], 1)}` : '—'} ({month.testDates} dates)</li> : null}
            {week?.testWindow ? <li className="rk-meta">Backtest window: {shortDate(week.testWindow[0])} – {shortDate(week.testWindow[1])}</li> : null}
            <li className="rk-meta">After big moves: pre-declared test on unseen data, measured {band.measured}; {band.rows.reduce((s, r) => s + r.n, 0).toLocaleString('en-US')} stock-weeks; current price_range/v2, next price_range/v2-cluster/v1.</li>
            {ev ? <li className="rk-meta">Contracts: {ev.contract} · {ev.grading_contract?.contract ?? 'alpha-engine-check-grades/v1'} · calendar {ev.grading_contract?.calendar_version ?? 'xnys_2020_2028_v1'}</li> : null}
          </ul>
          {portfolioVers.length ? (
            <div className="aep-scroll">
              <table className="tl-table">
                <caption className="aep-h4">Portfolio range versions</caption>
                <thead>
                  <tr>
                    <th scope="col">Version</th>
                    <th scope="col" className="r">80% coverage</th>
                    <th scope="col" className="r">After big moves</th>
                    <th scope="col" className="r">Median width</th>
                    <th scope="col" className="r">Interval score</th>
                  </tr>
                </thead>
                <tbody>
                  {portfolioVers.map((pv) => (
                    <tr key={pv.version}>
                      <td>{pv.version}</td>
                      <td className="r rk-num">{pv.coverage80 != null ? pct(pv.coverage80, 1) : '—'}</td>
                      <td className="r rk-num">{pv.big_move != null ? pct(pv.big_move, 1) : '—'}</td>
                      <td className="r rk-num">{pv.median_width != null ? pct(pv.median_width, 2) : '—'}</td>
                      <td className="r rk-num">{fmtNum(pv.interval_score)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : null}
        </details>
      </footer>
    </div>
  )
}

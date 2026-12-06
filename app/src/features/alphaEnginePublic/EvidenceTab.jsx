import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { useSection } from './useSection'
import { loadEvidence } from './data'
import { pct } from './rules'
import { Chip, Details, Section, Stats, TabIntro, shortDate } from './parts'

const CATEGORIES = [
  ['all', 'All'],
  ['directional_hypothesis', 'Directional tests'],
  ['price_range', 'Price ranges'],
  ['base_rates', 'Base rates'],
  ['lab_experiment', 'Lab experiments'],
  ['closed_path', 'Closed paths'],
  ['forward_strategy', 'Forward strategies'],
]

const STATUSES = [
  ['all', 'All statuses'],
  ['calibration', 'Calibration'],
  ['unsupported', 'Unsupported'],
  ['experimental', 'Experimental'],
  ['closed', 'Closed'],
  ['supported', 'Supported'],
]

const STATUS_TONE = {
  supported: 'pos',
  calibration: 'accent',
  experimental: 'warn',
  unsupported: 'muted',
  closed: 'muted',
}

const STATUS_LABEL = {
  supported: 'Supported',
  calibration: 'Calibration',
  experimental: 'Experimental',
  unsupported: 'No edge',
  closed: 'Closed',
}

const EVIDENCE_LABEL = {
  forward: 'Forward',
  historical_simulation: 'Historical simulation',
  market: 'Market data',
  evaluation: 'Evaluation',
}

const num = (x, d = 3) => (typeof x === 'number' && Number.isFinite(x) ? x.toFixed(d) : '—')

function metricSummary(item) {
  const m = item.metrics || {}
  const parts = []
  if (typeof m.coverage80 === 'number') parts.push(`80% coverage ${pct(m.coverage80, 1)}`)
  if (typeof m.rank_ic === 'number') parts.push(`Rank IC ${m.rank_ic >= 0 ? '+' : ''}${num(m.rank_ic)}`)
  if (typeof m.p_holm === 'number') parts.push(`Holm p=${num(m.p_holm, 2)}`)
  if (typeof m.interval_score === 'number') parts.push(`Interval score ${num(m.interval_score, 4)}`)
  if (typeof m.cells_std_spread_differs === 'number') parts.push(`${m.cells_std_spread_differs} std dispersion cells`)
  if (typeof m.hit_rate === 'number') parts.push(`Hit ${pct(m.hit_rate, 1)}`)
  if (item.sample?.n) parts.push(`n=${Number(item.sample.n).toLocaleString('en-US')}`)
  else if (item.sample?.forecasts) parts.push(`${Number(item.sample.forecasts).toLocaleString('en-US')} forecasts`)
  else if (item.sample?.nonoverlapping_dates) parts.push(`${item.sample.nonoverlapping_dates} test periods`)
  else if (item.sample?.folds) parts.push(`${item.sample.folds} folds`)
  return parts.join(' · ')
}

export default function EvidenceTab() {
  const res = useSection(loadEvidence, [])
  const [category, setCategory] = useState('all')
  const [status, setStatus] = useState('all')

  const data = res.data
  const findings = data?.findings ?? []

  const filtered = useMemo(
    () =>
      findings.filter(
        (f) => (category === 'all' || f.category === category) && (status === 'all' || f.status === status),
      ),
    [findings, category, status],
  )

  if (res.status === 'loading') return <div className="aep-skeleton" aria-hidden="true" />
  if (res.status !== 'ready' || !data) return null

  const summary = data.summary || {}
  const directionalTested = summary.directional_hypotheses_tested ?? 0
  const directionalSupported = summary.directional_hypotheses_supported ?? 0
  const sim5 = data.calibratedRanges?.out_of_universe_simulation?.['5 sessions']
  const prod5 = (data.calibratedRanges?.production_calibration?.historical_simulation || []).find(
    (r) => r.horizon_sessions === 5,
  )
  const range5 = sim5 || prod5
  const baseRates = data.baseRates
  const notableCells = baseRates?.notable_dispersion_cells || []
  const closedPaths = data.closedPaths || []
  const holdout = data.holdoutGovernance
  const familyTrials = data.familyTrials || []
  const hypotheses = findings.filter((f) => f.category === 'directional_hypothesis')
  const q = data.dataQuality

  const introStats = [
    ['Directional tests', `${directionalSupported} / ${directionalTested}`, 'supported (Holm-adjusted)'],
    range5
      ? ['5-session 80% range', pct(range5.coverage80, 1), `${(range5.n ?? range5.forecasts ?? 0).toLocaleString('en-US')} evaluated`]
      : null,
    baseRates
      ? ['Condition cells', String(baseRates.cells ?? 0), `${baseRates.cells_std_spread_differs ?? 0} dispersion differences`]
      : null,
    data.marketState?.vixClose != null || data.regime?.regime
      ? [
          'Market regime',
          data.regime?.regime ? String(data.regime.regime).replace(/_/g, ' ') : '—',
          data.marketState?.vixClose != null ? `VIX ${data.marketState.vixClose.toFixed(1)}` : null,
        ]
      : null,
  ]

  return (
    <div className="aep-ed">
      <nav className="aep-breadcrumb" aria-label="Evidence breadcrumb">
        <Link to="/alpha-engine/library">Browse in consolidated Library →</Link>
      </nav>
      <TabIntro
        question="What does Alpha Engine's quantitative evidence actually establish?"
        value={`${directionalSupported} / ${directionalTested}`}
        answer="pre-registered directional hypotheses passed. Uncertainty ranges and dispersion base rates carry the strongest empirical support."
      >
        {data.session ? <span>Evidence through {shortDate(data.session)}</span> : null}
        <span>Contract: <code>{data.contract}</code></span>
      </TabIntro>

      <Stats items={introStats} cols={4} />

      <Section
        id="evidence-explorer"
        title="Evidence Explorer"
        lede="Filter every pre-registered test, calibrated range, base-rate summary, lab run, and closed research path."
      >
        {() => (
          <>
            <div className="aep-filters" role="group" aria-label="Filter evidence">
              <div className="aep-filter-row">
                {CATEGORIES.map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    className={`aep-filter-pill${category === key ? ' is-active' : ''}`}
                    onClick={() => setCategory(key)}
                    aria-pressed={category === key}
                  >
                    {label}
                  </button>
                ))}
              </div>
              <div className="aep-filter-row">
                {STATUSES.map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    className={`aep-filter-pill${status === key ? ' is-active' : ''}`}
                    onClick={() => setStatus(key)}
                    aria-pressed={status === key}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            {filtered.length ? (
              <ul className="aep-plainlist">
                {filtered.slice(0, 30).map((item) => (
                  <li key={item.id}>
                    <span className="aep-plainlist__name">
                      {item.title}
                      <span className="aep-id">{EVIDENCE_LABEL[item.evidence_kind] || item.evidence_kind}</span>
                    </span>
                    <span>
                      <Chip tone={STATUS_TONE[item.status] || 'muted'}>
                        {STATUS_LABEL[item.status] || item.status}
                      </Chip>
                    </span>
                    <span className="aep-plainlist__why">
                      {metricSummary(item)}
                      {item.limitations?.[0] ? ` — ${item.limitations[0]}` : ''}
                    </span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="tl-section-note">No evidence entries match the selected filters.</p>
            )}
          </>
        )}
      </Section>

      {baseRates ? (
        <Section
          id="base-rates"
          title="Historical base rates"
          lede={`Pooled across ${baseRates.cells} market and stock condition cells (${baseRates.dataset || 'pit_v4'} through ${shortDate(baseRates.table_as_of)}).`}
        >
          {() => (
            <>
              <Stats
                cols={3}
                items={[
                  ['Cells with >= 30 episodes', String(baseRates.cells_with_enough_episodes ?? 0), `of ${baseRates.cells} cells`],
                  ['Reliable mean differences', String(baseRates.cells_differ_from_normal ?? 0), 'across both split halves'],
                  ['Normalized dispersion diffs', String(baseRates.cells_std_spread_differs ?? 0), 'after scaling by expected vol'],
                ]}
              />
              {notableCells.length ? (
                <div className="aep-scroll">
                  <table className="tl-table">
                    <caption className="aep-h4">Notable volatility-normalized dispersion cells</caption>
                    <thead>
                      <tr>
                        <th scope="col">Condition cell</th>
                        <th scope="col" className="r">Horizon</th>
                        <th scope="col" className="r">Episodes</th>
                        <th scope="col" className="r">Std spread ratio</th>
                        <th scope="col">Finding</th>
                      </tr>
                    </thead>
                    <tbody>
                      {notableCells.slice(0, 8).map((c) => (
                        <tr key={`${c.view}:${c.cell}:${c.horizon}`}>
                          <td><code>{c.cell}</code></td>
                          <td className="r">{c.horizon}d</td>
                          <td className="r">{c.episodes}</td>
                          <td className="r">{num(c.std_spread_ratio, 2)}x</td>
                          <td>{c.std_spread_label}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : null}
            </>
          )}
        </Section>
      ) : null}

      {holdout || closedPaths.length ? (
        <Section
          id="lab-governance"
          title="Laboratory governance and closed paths"
          lede="Holdout periods are locked against repeated searching. Approaches that fail on the survivorship-free stock panel are closed."
        >
          {() => (
            <>
              {closedPaths.length ? (
                <ul className="aep-plainlist">
                  {closedPaths.map((cp) => (
                    <li key={cp.id}>
                      <span className="aep-plainlist__name">{cp.id}</span>
                      <span><Chip tone="muted">Closed</Chip></span>
                      <span className="aep-plainlist__why">{cp.reason}</span>
                    </li>
                  ))}
                </ul>
              ) : null}
              {holdout ? (
                <dl className="aep-kv">
                  <div>
                    <dt>Holdout policy</dt>
                    <dd>{holdout.policy} (lock from {holdout.lock_from})</dd>
                  </div>
                  <div>
                    <dt>Agent holdout access</dt>
                    <dd>{holdout.agent_holdout_access}</dd>
                  </div>
                  <div>
                    <dt>Spent holdout periods</dt>
                    <dd>
                      {(holdout.spent_periods || []).length
                        ? holdout.spent_periods.map((p) => `${p.period} (${p.scenario_id})`).join(', ')
                        : 'None'}
                    </dd>
                  </div>
                  {familyTrials.length ? (
                    <div>
                      <dt>Family trials recorded</dt>
                      <dd>{familyTrials.map((f) => `${f.family}: ${f.trials}`).join(' · ')}</dd>
                    </div>
                  ) : null}
                </dl>
              ) : null}
            </>
          )}
        </Section>
      ) : null}

      <Details>
        {hypotheses.length ? (
          <div className="aep-scroll">
            <table className="tl-table">
              <caption className="aep-h4">Pre-registered directional hypotheses (Holm-Bonferroni adjusted)</caption>
              <thead>
                <tr>
                  <th scope="col">Hypothesis</th>
                  <th scope="col" className="r">Horizon</th>
                  <th scope="col" className="r">Periods</th>
                  <th scope="col" className="r">Rank IC</th>
                  <th scope="col" className="r">Min detectable IC</th>
                  <th scope="col" className="r">p (Holm)</th>
                </tr>
              </thead>
              <tbody>
                {hypotheses.map((h) => (
                  <tr key={h.id}>
                    <td>{h.title}</td>
                    <td className="r">{h.horizon_sessions}d</td>
                    <td className="r">{h.sample?.nonoverlapping_dates ?? '—'}</td>
                    <td className="r">{num(h.metrics?.rank_ic)}</td>
                    <td className="r">{num(h.metrics?.min_detectable_ic_80pct_power)}</td>
                    <td className="r">{num(h.metrics?.p_holm, 2)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : null}
        {q ? (
          <p className="tl-section-note">
            Research data quality: {q.source}; {q.sessions} sessions ({q.first} – {q.last});{' '}
            {q.missing_sessions_vs_independent_calendar} missing sessions; {q.delisted_in_window} delisted stocks retained.
          </p>
        ) : null}
        {(data.limitations || []).map((line) => (
          <p key={line} className="tl-section-note">{line}</p>
        ))}
      </Details>
    </div>
  )
}

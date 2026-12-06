import { useConsoleSection } from '../alphaEngine/useConsoleSection'
import { pct } from './rules'
import { Chip, Details, Section, Stats, TabIntro, shortDate } from './parts'

/**
 * Findings (admins): has the engine found anything reliable? Live console summary. Layout: CONTENT.md.
 * Nothing is presented as proven unless the engine marks it verified; unproven results carry the engine's reason.
 */
const num = (x, d = 3) => (typeof x === 'number' ? x.toFixed(d) : '—')

/** "insufficient_independent_periods (1 < 15)" → "Needs 15 test periods, has 1" */
function why(validation) {
  const v = String(validation ?? '')
  const m = v.match(/insufficient_independent_periods \((\d+) < (\d+)\)/)
  if (m) return `Needs ${m[2]} test periods, has ${m[1]}`
  if (/hit_rate_not_above_baseline/.test(v)) return 'Not better than always guessing "up"'
  return v.replace(/_/g, ' ')
}
/** Plain names for the pre-registered tests (engine names stay in Technical details). */
const IDEA = {
  'short-term reversal (5d)': "Last week's losers bounce back",
  '1-day reversal': "Yesterday's losers bounce back",
  '1-month reversal': "Last month's losers bounce back",
  '12-1 momentum': "Last year's winners keep winning",
  '6-month momentum': "Last 6 months' winners keep winning",
  'low volatility': 'Steadier stocks do better',
  'low idiosyncratic volatility': 'Stocks that move less on their own do better',
  'lottery (MAX) effect': 'Stocks with one huge recent day do worse',
  'low beta': 'Stocks that move less with the market do better',
  'RSI(14) mean reversion': 'Oversold stocks bounce back',
  'proximity to 126-day high': 'Stocks near a 6-month high keep rising',
  'defensive + reversal composite': 'Steady stocks plus bounce-backs, combined',
  'ridge on within-date ranks': 'A simple model combining all of the above',
  'gradient boosting on within-date ranks': 'A machine-learning model combining all of the above',
}
const ahead = (n) => (n <= 5 ? '1 week ahead' : n <= 21 ? '1 month ahead' : `${n} trading days ahead`)
/** "discovery:balance_sheet_survivor 1s" → "Stock screen: balance sheet survivor, 1 day" */
function plainName(label) {
  let s = String(label).replace(/^discovery:/, 'Stock screen: ').replace(/_/g, ' ').replace(/-v\d+/g, '').replace(/^technical-/, 'Technical signal: ').replace(/^ml-/, 'Machine learning: ')
  s = s.replace(/ (\d+)s$/, (m, n) => `, ${n} day${n === '1' ? '' : 's'}`).replace(/ (\d+) sessions$/, (m, n) => `, ${n} days`)
    .replace(/ (\d+)m$/, (m, n) => `, ${n} minutes`).replace(/ (\d+)d$/, (m, n) => `, ${n} days`)
  return s
}
const NOT_YET = {
  verified_headline: ['Proven results', "Nothing has passed the engine's checks yet."],
  forward_forecast_error: ['Size of predicted moves', 'No live strategy predicts how far a stock will move yet.'],
  ml_out_of_sample_validation: ['Machine-learning checks', 'These run in the research lab, not on the live engine.'],
  legacy_prediction_excess_vs_spy: ['Old picks vs the market', 'Old picks never stored how they did against the market.'],
  consensus_and_recommendation_performance: ['Combined recommendations', 'There are no proven strategies to combine yet.'],
}

function Answer({ s }) {
  const verified = (s.headline?.items ?? []).length
  const tests = s.research_lab?.tests ?? (s.research_lab?.hypotheses ?? []).length
  return (
    <TabIntro question="Has the engine found anything reliable?" value={String(verified)}
              answer={`proven ways to pick winning stocks. ${tests} ideas tested so far.`}>
      <span>The engine's price ranges are tested separately; see Statistical validation.</span>
    </TabIntro>
  )
}

function Ideas({ s }) {
  const rows = s.research_lab?.hypotheses ?? []
  if (!rows.length) return null
  const sorted = [...rows].sort((a, b) => (a.p_holm ?? 1) - (b.p_holm ?? 1))
  return (
    <Section id="ideas" title="Ideas tested" lede={`Each idea was written down before testing, then checked on ${s.research_lab?.panel?.dates ?? 'past'} trading days.`}>
      {() => (
        <ul className="aep-plainlist">
          {sorted.map((h) => (
            <li key={h.id}>
              <span className="aep-plainlist__name">{IDEA[h.name] ?? h.name}</span>
              <span><Chip tone={h.supported ? 'pos' : 'muted'}>{h.supported ? 'Works' : 'No edge'}</Chip></span>
              <span className="aep-plainlist__why">Checked {ahead(h.horizon_sessions)}.</span>
            </li>
          ))}
        </ul>
      )}
    </Section>
  )
}

function Feed({ s }) {
  const p = s.research_publication
  if (!p) return null
  return (
    <Section id="feed" title="The research feed" lede="The picks TradeLoom receives, scored on data the engine never saw.">
      {() => (
        <Stats cols={3} items={[
          ['Picks that went up', pct(p.holdout_hit_rate, 1), `${p.holdout_signals?.toLocaleString('en-US')} picks`],
          ['Always guessing "up"', pct(p.baseline_always_up, 1), 'the bar to beat'],
          ['Result', p.verdict === 'no_proven_edge' ? 'No edge' : String(p.verdict).replace(/_/g, ' '), null, p.verdict === 'no_proven_edge' ? 'warn' : null],
        ]} />
      )}
    </Section>
  )
}

function Closest({ s }) {
  // Only results that beat always guessing "up"; pre-registered tests are covered by "Ideas tested".
  const rows = (s.strongest_experimental ?? []).filter((r) => (r.edge_vs_baseline ?? 0) > 0 && !/^H\d\d /.test(r.label) && /insufficient_independent_periods/.test(r.validation ?? '')).slice(0, 5)
  if (!rows.length) return null
  return (
    <Section id="closest" title="Closest to proven" lede="Promising results that need more time before anyone can rely on them.">
      {() => (
        <ul className="aep-plainlist">
          {rows.map((r) => (
            <li key={r.label}>
              <span className="aep-plainlist__name">{plainName(r.label)}</span>
              <span className="tl-num">Right {pct(r.hit_rate)} of {r.n?.toLocaleString('en-US')} picks</span>
              <span className="aep-plainlist__why">{why(r.validation)}. Always guessing "up": {pct(r.baseline_always_up)}.</span>
            </li>
          ))}
        </ul>
      )}
    </Section>
  )
}

function NotYet({ s }) {
  const rows = s.unavailable ?? []
  if (!rows.length) return null
  const cap = (t) => t[0].toUpperCase() + t.slice(1)
  return (
    <Section id="not-yet" title="Not measured yet" lede="What the engine can't report yet, and why.">
      {() => (
        <ul className="aep-plainlist aep-plainlist--two">
          {rows.map((u) => {
            const [name, reason] = NOT_YET[u.metric] ?? [cap(String(u.metric).replace(/_/g, ' ')), `${cap(u.reason)}.`]
            return <li key={u.metric}><span className="aep-plainlist__name">{name}</span><span className="aep-plainlist__why">{reason}</span></li>
          })}
        </ul>
      )}
    </Section>
  )
}

function Technical({ s }) {
  const lab = s.research_lab
  const q = lab?.data_quality
  return (
    <Details>
      {s.headline?.rule ? <p className="tl-section-note">Validation rule: {s.headline.rule}.</p> : null}
      {lab?.hypotheses?.length ? (
        <div className="aep-scroll">
          <table className="tl-table">
            <caption className="aep-h4">Pre-registered tests (registered {lab.registered}; p-values Holm-adjusted)</caption>
            <thead><tr><th scope="col">ID</th><th scope="col">Test</th><th scope="col" className="r">Horizon</th><th scope="col" className="r">Non-overlapping dates</th><th scope="col" className="r">Rank IC</th><th scope="col" className="r">Min detectable IC</th><th scope="col" className="r">p (Holm)</th></tr></thead>
            <tbody>
              {lab.hypotheses.map((h) => (
                <tr key={h.id}><td>{h.id}</td><td>{h.name}</td><td className="r">{h.horizon_sessions}</td><td className="r">{h.nonoverlapping_dates ?? '—'}</td>
                  <td className="r">{num(h.rank_ic)}</td><td className="r">{num(h.min_detectable_ic_80pct_power)}</td><td className="r">{num(h.p_holm, 2)}</td></tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}
      {s.research_publication ? <p className="tl-section-note">Publication: {s.research_publication.strategy}, holdout {s.research_publication.holdout_window?.join(' – ')}, {s.research_publication.evidence}.</p> : null}
      {(s.latest_findings ?? []).length ? (
        <ul className="aep-plainlist aep-plainlist--two">
          {s.latest_findings.map((f, i) => <li key={i}><span className="aep-plainlist__name">{f.kind} · {f.as_of ? shortDate(f.as_of) : '—'}</span><span className="aep-plainlist__why">{f.finding}</span></li>)}
        </ul>
      ) : null}
      {(s.strongest_experimental ?? []).length ? (
        <ul className="aep-plainlist aep-plainlist--two">
          {s.strongest_experimental.map((r) => <li key={r.label}><span className="aep-plainlist__name"><code>{r.label}</code></span><span className="aep-plainlist__why">{r.family} · {r.evidence} · n {r.n} · hit {pct(r.hit_rate, 1)} vs always-up {pct(r.baseline_always_up, 1)} · {r.validation}</span></li>)}
        </ul>
      ) : null}
      {(s.unavailable ?? []).map((u) => <p key={u.metric} className="tl-section-note"><code>{u.metric}</code>: {u.reason}</p>)}
      {q ? <p className="tl-section-note">Research data: {q.source}; {q.sessions} sessions {q.first} – {q.last}; {q.missing_sessions_vs_independent_calendar} missing sessions; {q.delisted_in_window} delisted stocks kept.</p> : null}
    </Details>
  )
}

export default function FindingsTab() {
  const summary = useConsoleSection('summary', {})
  if (summary.loading && !summary.data) return <div className="aep-skeleton" aria-hidden="true" />
  if (!summary.data) return null
  const s = summary.data
  return (
    <>
      <Answer s={s} />
      <Ideas s={s} />
      <Feed s={s} />
      <Closest s={s} />
      <NotYet s={s} />
      <Technical s={s} />
    </>
  )
}

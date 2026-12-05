import { useState } from 'react'
import { useSection } from './useSection'
import { loadEvidence, loadSymbolEvidence } from './data'
import { IDEA, ahead, money, pct } from './rules'
import { Chip, Details, Section, Stats, TabIntro, shortDate } from './parts'

/**
 * Evidence (everyone): what may TradeLoom's agents cite from the engine? Served by the research
 * evidence gateway, the same items agents store in their research ledgers. Layout: CONTENT.md.
 * Nothing here is a forecast of direction: the engine has none that passed, and the tab says so.
 */
const CLASS = {
  validated: ['pos', 'Proven'], supported: ['accent', 'Passed once'], rejected: ['muted', 'No edge'],
  measured: ['accent', 'Measured'], descriptive: ['muted', 'Current state'], absent: ['warn', 'None proven'],
}
const fixed = (x, d) => (typeof x === 'number' ? x.toFixed(d) : '—')
const trend = (r) => ({ risk_on: 'Rising', risk_off: 'Falling' }[r] ?? String(r ?? '').replace(/_/g, ' '))

function Ideas({ e }) {
  if (!e.hypotheses.length) return null
  const rows = [...e.hypotheses].sort((a, b) => (a.data.pHolm ?? 1) - (b.data.pHolm ?? 1))
  return (
    <Section id="ev-ideas" title="Ideas tested" lede="Written down before testing; agents cite these instead of guessing again.">
      {() => (
        <ul className="aep-plainlist" data-testid="evidence-ideas">
          {rows.map((h) => (
            <li key={h.id}>
              <span className="aep-plainlist__name">{IDEA[h.data.name] ?? h.data.name}</span>
              <span><Chip tone={CLASS[h.evidenceClass][0]}>{CLASS[h.evidenceClass][1]}</Chip></span>
              <span className="aep-plainlist__why">Checked {ahead(h.horizonSessions)}.</span>
            </li>
          ))}
        </ul>
      )}
    </Section>
  )
}

function Measured({ e }) {
  const row = (track, h) => e.rangeReliability.find((r) => r.data.track === track && r.horizonSessions === h)?.data
  const items = [
    row('historical_simulation', 5) && ['Weekly range, past year', pct(row('historical_simulation', 5).coverage80, 1), 'target 80%'],
    row('historical_simulation', 21) && ['Monthly range, past year', pct(row('historical_simulation', 21).coverage80, 1), 'target 80%'],
    row('forward', 5) && ['Weekly range, live', pct(row('forward', 5).coverage80, 1), row('forward', 5).status?.startsWith('insufficient') ? 'too early to judge' : 'target 80%'],
  ]
  if (!items.some(Boolean)) return null
  return (
    <Section id="ev-measured" title="What it measures" lede="How often the price ended inside the range the engine gave.">
      {() => <Stats items={items} cols={3} />}
    </Section>
  )
}

function Lookup() {
  const [ticker, setTicker] = useState('')
  const [state, setState] = useState({ status: 'idle', data: null })
  const submit = (ev) => {
    ev.preventDefault()
    const t = ticker.trim().toUpperCase()
    if (!/^[A-Z][A-Z0-9.-]{0,9}$/.test(t)) return
    setState({ status: 'loading', data: null })
    loadSymbolEvidence(t).then((data) => setState({ status: data ? 'ready' : 'none', data, t }))
      .catch(() => setState({ status: 'none', data: null, t }))
  }
  const d = state.data
  const of = (k) => d?.items.filter((i) => i.kind === k) ?? []
  const range = (h) => of('calibrated_range').find((i) => i.horizonSessions === h)?.data
  const base = of('base_rate').find((i) => i.data.view !== 'full') ?? of('base_rate')[0]
  const week = base?.data.horizons.find((h) => h.horizonSessions === 5)
  return (
    <Section id="ev-lookup" title="One stock" lede="The evidence an agent would get for one stock today.">
      {() => (
        <>
          <form className="aep-lookup" onSubmit={submit} role="search">
            <label htmlFor="ev-ticker" className="aep-visually-hidden">Ticker</label>
            <input id="ev-ticker" className="tl-input" placeholder="Ticker, e.g. AAPL" value={ticker}
                   onChange={(ev) => setTicker(ev.target.value)} maxLength={10} autoComplete="off" />
            <button type="submit" className="tl-btn tl-btn--secondary">Show evidence</button>
          </form>
          {state.status === 'loading' ? <div className="aep-skeleton" aria-hidden="true" /> : null}
          {state.status === 'none' ? <p className="tl-section-note">The engine has no evidence for {state.t} today.</p> : null}
          {state.status === 'ready' ? (
            <div data-testid="evidence-symbol">
              <Stats cols={4} items={[
                range(5) && ['Weekly range', `${money(range(5).lower80)} – ${money(range(5).upper80)}`, 'ends inside 8 weeks in 10'],
                range(21) && ['Monthly range', `${money(range(21).lower80)} – ${money(range(21).upper80)}`],
                of('regime')[0] && ['Trend', trend(of('regime')[0].data.regime)],
                ['Direction', of('directional_status')[0]?.evidenceClass === 'absent' ? 'No proven signal' : 'Proven signal', null,
                  of('directional_status')[0]?.evidenceClass === 'absent' ? 'warn' : undefined],
              ]} />
              {week && week.label && week.label !== 'too few episodes' ? (
                <p className="tl-section-note">
                  In {week.episodes} similar past situations, stocks rose over the next week {pct(week.pctUp)} of the time: {week.label}.
                </p>
              ) : null}
              <p className="tl-section-note">Prices up to {shortDate(d.asOfSession)}.</p>
            </div>
          ) : null}
        </>
      )}
    </Section>
  )
}

export default function EvidenceTab() {
  const s = useSection(loadEvidence, [])
  if (s.status === 'loading') return <div className="aep-skeleton" aria-hidden="true" />
  if (s.status !== 'ready') return null
  const e = s.data
  const proven = e.validated.length
  const rejected = e.hypotheses.filter((h) => h.evidenceClass === 'rejected').length
  return (
    <>
      <TabIntro question="What can agents rely on?" value={`${proven} proven`} tone={proven ? 'pos' : undefined}
                answer={proven ? 'Proven direction signals agents may act on.' : `No direction signal has passed; ${rejected} tested ideas showed no edge.`}>
        <span>Agents cite these items in their research, with the date and source attached.</span>
      </TabIntro>
      <Measured e={e} />
      <Ideas e={e} />
      <Lookup />
      <Details>
        {e.experiment ? (
          <p>
            Experiment: {e.experiment.data.tests} hypotheses registered {e.experiment.data.registered}; panel {e.experiment.data.panel?.first} to {e.experiment.data.panel?.last},
            about {e.experiment.data.panel?.names_per_date} names per date. {e.experiment.data.note}. Source: {e.experiment.provenance.dataset}.
            Holdout use is controlled inside Alpha Engine and not exposed here.
          </p>
        ) : null}
        <table className="aep-table">
          <thead><tr><th>ID</th><th>Engine name</th><th>Horizon</th><th>Rank IC</th><th>t (NW)</th><th>p (Holm)</th><th>Min. detectable IC</th><th>Class</th></tr></thead>
          <tbody>
            {e.hypotheses.map((h) => (
              <tr key={h.id}>
                <td>{h.data.hypothesisId}</td><td>{h.data.name}</td><td>{h.horizonSessions}</td><td>{fixed(h.data.rankIc, 3)}</td>
                <td>{fixed(h.data.tStat, 2)}</td><td>{fixed(h.data.pHolm, 3)}</td><td>{fixed(h.data.minDetectableIc, 3)}</td><td>{h.evidenceClass}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {e.gaps.length ? <p>Not measured: {e.gaps.map((g) => `${g.metric} (${g.reason})`).join('; ')}.</p> : null}
        <p>Contract {e.contract}; engine session {e.asOfSession}. Validation rule: {e.directional?.data.rule ?? '—'}.</p>
      </Details>
    </>
  )
}

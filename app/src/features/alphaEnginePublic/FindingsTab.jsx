import { useConsoleSection } from '../alphaEngine/useConsoleSection'
import { pct } from './rules'
import { Chip, Hero, Section, Stats } from './parts'

/**
 * Findings tab (admins): what the engine has and hasn't shown, from console summary (live).
 * Nothing here is a validated directional result unless the engine marks it verified; unverified results
 * always carry the engine's own validation reason.
 */
const KIND = { lifecycle: 'Run', research_publication: 'Publication', forward_evidence: 'Live picks', ml: 'ML', price_range: 'Ranges' }
const num = (x, d = 3) => (typeof x === 'number' ? x.toFixed(d) : '—')

function Headline({ s }) {
  const h = s.headline ?? {}
  const verified = (h.items ?? []).length
  const findings = s.latest_findings ?? []
  return (
    <Section id="headline" title="Verified results">
      {() => (
        <>
          <Hero label="Results that passed the engine's validation rule" value={verified.toLocaleString('en-US')}>
            <span className="tl-muted">{h.status === 'no_verified_result' ? 'No result has passed yet.' : h.status}</span>
          </Hero>
          {h.rule ? <p className="tl-section-note">Rule: {h.rule}.</p> : null}
          <ul className="aep-findings">
            {findings.map((f, i) => (
              <li key={i}>
                <Chip tone={f.verified ? 'pos' : 'muted'}>{KIND[f.kind] ?? f.kind}</Chip>
                <span className="aep-findings__text">{f.finding}</span>
                <span className="aep-findings__meta tl-num">{f.as_of ? String(f.as_of).slice(0, 10) : ''}{f.evidence ? ` · ${f.evidence.replace(/_/g, ' ')}` : ''}</span>
              </li>
            ))}
          </ul>
        </>
      )}
    </Section>
  )
}

function Register({ s }) {
  const lab = s.research_lab
  if (!lab?.hypotheses?.length) return null
  const rows = [...lab.hypotheses].sort((a, b) => (a.p_holm ?? 1) - (b.p_holm ?? 1))
  const supported = (lab.supported ?? []).length
  return (
    <Section id="register" title="Pre-registered research tests"
             lede={`Registered ${lab.registered}. ${lab.note ? `${lab.note[0].toUpperCase()}${lab.note.slice(1)}.` : ''}`}>
      {() => (
        <>
          <Stats cols={4} items={[
            ['Tests', String(lab.tests ?? rows.length)],
            ['Supported', String(supported), 'after adjusting p-values', supported ? 'pos' : null],
            lab.panel ? ['Panel', `${lab.panel.dates?.toLocaleString('en-US')} dates × ${Math.round(lab.panel.names_per_date ?? 0).toLocaleString('en-US')} stocks`, `${lab.panel.first} – ${lab.panel.last}`] : null,
            lab.panel?.later_delisted_share != null ? ['Includes later-delisted stocks', pct(lab.panel.later_delisted_share, 1), 'no survivorship bias'] : null,
          ]} />
          <div className="aep-scroll">
            <table className="tl-table">
              <thead><tr><th scope="col">Test</th><th scope="col" className="r">Days</th><th scope="col" className="r">Independent dates</th><th scope="col" className="r">Rank IC</th><th scope="col" className="r">Smallest IC it could detect</th><th scope="col" className="r">Adjusted p</th><th scope="col">Result</th></tr></thead>
              <tbody>
                {rows.map((h) => (
                  <tr key={h.id}>
                    <th scope="row">{h.name}<small className="aep-id">{h.id}</small></th>
                    <td className="r">{h.horizon_sessions}</td>
                    <td className="r">{h.nonoverlapping_dates ?? '—'}</td>
                    <td className="r">{num(h.rank_ic)}</td>
                    <td className="r">{num(h.min_detectable_ic_80pct_power)}</td>
                    <td className="r">{num(h.p_holm, 2)}</td>
                    <td><Chip tone={h.supported ? 'pos' : 'muted'}>{h.supported ? 'Supported' : 'Not supported'}</Chip></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </Section>
  )
}

function Publication({ s }) {
  const p = s.research_publication
  if (!p) return null
  return (
    <Section id="publication" title="Research publication vs its baseline" lede="The research feed TradeLoom reads, scored on a holdout it never saw.">
      {() => (
        <Stats cols={4} items={[
          ['Holdout hit rate', pct(p.holdout_hit_rate, 1), `${p.holdout_signals?.toLocaleString('en-US')} signals`],
          ['Always-up baseline', pct(p.baseline_always_up, 1), 'same windows'],
          ['Verdict', String(p.verdict ?? '—').replace(/_/g, ' '), p.strategy, p.verdict === 'no_proven_edge' ? 'warn' : null],
          p.holdout_window ? ['Holdout', `${p.holdout_window[0]} – ${p.holdout_window[1]}`, p.evidence?.replace(/_/g, ' ')] : null,
        ]} />
      )}
    </Section>
  )
}

function Experimental({ s }) {
  const rows = s.strongest_experimental ?? []
  if (!rows.length) return null
  return (
    <Section id="experimental" title="Strongest unvalidated results" lede="Shown for monitoring only. None has passed validation; the reason is next to each.">
      {() => (
        <div className="aep-scroll">
          <table className="tl-table">
            <thead><tr><th scope="col">Result</th><th scope="col" className="r">n</th><th scope="col" className="r">Hit rate</th><th scope="col" className="r">Always-up</th><th scope="col">Evidence</th><th scope="col">Why it isn't validated</th></tr></thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.label}>
                  <th scope="row">{r.label}</th>
                  <td className="r">{r.n?.toLocaleString('en-US')}</td>
                  <td className="r">{pct(r.hit_rate, 1)}{r.hit_rate_ci95 ? <small className="aep-id">{pct(r.hit_rate_ci95[0])}–{pct(r.hit_rate_ci95[1])}</small> : null}</td>
                  <td className="r">{pct(r.baseline_always_up, 1)}</td>
                  <td>{String(r.evidence ?? '').replace(/_/g, ' ')}</td>
                  <td className="aep-warn">{String(r.validation ?? '').replace(/_/g, ' ')}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Section>
  )
}

function NotMeasured({ s }) {
  const rows = s.unavailable ?? []
  if (!rows.length) return null
  return (
    <Section id="unmeasured" title="Not measured yet">
      {() => (
        <dl className="aep-kv aep-kv--wide">
          {rows.map((u) => <div key={u.metric}><dt>{humanize(u.metric)}</dt><dd>{u.reason}</dd></div>)}
        </dl>
      )}
    </Section>
  )
}
const humanize = (k) => { const t = String(k).replace(/_/g, ' '); return t[0].toUpperCase() + t.slice(1) }

function DataQuality({ s }) {
  const q = s.research_lab?.data_quality
  if (!q) return null
  return (
    <Section id="data-quality" title="Research data quality">
      {() => (
        <Stats cols={4} items={[
          ['Source', q.source],
          ['Sessions', q.sessions?.toLocaleString('en-US'), `${q.first} – ${q.last}`],
          ['Missing sessions', String(q.missing_sessions_vs_independent_calendar ?? '—'), 'vs an independent calendar'],
          ['Delisted stocks kept', q.delisted_in_window?.toLocaleString('en-US'), `${q.delisted_with_bars?.toLocaleString('en-US')} with prices`],
        ]} />
      )}
    </Section>
  )
}

export default function FindingsTab() {
  const summary = useConsoleSection('summary', {})
  if (summary.loading && !summary.data) return <div className="aep-skeleton" aria-hidden="true" />
  if (!summary.data) return null
  const s = summary.data
  return (
    <>
      <Headline s={s} />
      <Register s={s} />
      <Publication s={s} />
      <Experimental s={s} />
      <NotMeasured s={s} />
      <DataQuality s={s} />
    </>
  )
}

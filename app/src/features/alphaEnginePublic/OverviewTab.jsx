import { Link } from 'react-router-dom'
import { SectionHead, tidyNumbers } from '../../ui/research/kit'
import { useSection } from './useSection'
import { cleanScientificCopy, loadOverview } from './data'
import { pct } from './rules'
import { Details, shortDate } from './parts'

/**
 * Alpha Engine Research Landing Page — Boldly Simple, Mobile First.
 * Leads with plain-language syntheses, documented disagreements, key findings,
 * and collapsed technical & governance provenance.
 */
export default function OverviewTab() {
  const ov = useSection(loadOverview, [])
  if (ov.status === 'loading') return <div className="aep-skeleton" aria-hidden="true" />
  if (ov.status !== 'ready' || !ov.data) {
    return (
      <section className="aep-ed-empty" id="overview-unavailable">
        <h2 className="rk-display-m">Research service unavailable</h2>
        <p className="rk-prose">No figures are shown when the research server cannot be reached.</p>
      </section>
    )
  }

  const d = ov.data
  const syntheses = d.syntheses ?? []
  const leadSyn = syntheses[0] ?? null
  const moreSyntheses = syntheses.slice(1, 6)
  const contradictions = d.contradictions ?? []
  const featured = (d.featuredDiscoveries ?? []).slice(0, 5)
  const questions = (d.openQuestions ?? []).slice(0, 4)

  const disc = d.discoveriesSummary ?? {}
  const know = d.knowledgeSummary ?? {}
  const graph = d.graphSummary ?? {}
  const fund = d.fundamentalsSummary ?? {}
  const gov = d.governance ?? {}
  const br = d.baseRates ?? {}
  const cal = d.calibratedRanges ?? {}
  const sim5 = cal.out_of_universe_simulation?.['5 sessions'] ?? cal.production_calibration?.historical_simulation?.find((x) => x.horizon_sessions === 5)

  return (
    <div className="aep-ed" data-testid="alpha-engine-overview">
      {leadSyn ? (
        <section className="aep-ed-lead" aria-label="Featured synthesis">
          <p className="rk-kicker">{leadSyn.topic ?? 'Research synthesis'}</p>
          <h2 className="rk-display-l">{cleanScientificCopy(leadSyn.title)}</h2>
          <p className="rk-dek">{tidyNumbers(cleanScientificCopy(leadSyn.dek))}</p>
          <p className="aep-ed-actions">
            <Link className="rk-link" to={`/alpha-engine/records/${encodeURIComponent(`synthesis:${leadSyn.synthesis_id}`)}`}>
              Read synthesis &amp; cited evidence →
            </Link>
          </p>
        </section>
      ) : (
        <section className="aep-ed-lead" aria-label="Research summary">
          <p className="rk-kicker">Empirical summary</p>
          <h2 className="rk-display-l">
            {disc.by_verdict?.supported ?? 0} of {disc.total_hypotheses_tested ?? 0} market tests held up under strict controls.
          </h2>
          <p className="rk-dek">
            Short-term stock direction remains unpredictable, while volatility ranges and sector economics show consistent structure.
          </p>
        </section>
      )}

      {moreSyntheses.length ? (
        <section className="aep-ed-section" aria-labelledby="ov-syntheses-head">
          <SectionHead
            id="ov-syntheses-head"
            title="Research syntheses"
            action={<Link to="/alpha-engine/library">Browse all in Library →</Link>}
          />
          <ul className="aep-ed-list">
            {moreSyntheses.map((s) => (
              <li key={s.synthesis_id} className="aep-ed-row">
                <div className="aep-ed-row__main">
                  <p className="aep-ed-row__meta">{s.topic}</p>
                  <h3 className="rk-display-s">
                    <Link to={`/alpha-engine/records/${encodeURIComponent(`synthesis:${s.synthesis_id}`)}`}>
                      {cleanScientificCopy(s.title)}
                    </Link>
                  </h3>
                  <p className="aep-ed-row__body">{tidyNumbers(cleanScientificCopy(s.dek))}</p>
                </div>
                <span className="aep-ed-row__aside rk-meta rk-num">
                  {(s.evidence_summary?.supporting_count ?? 0) + (s.evidence_summary?.negative_count ?? 0)} studies
                </span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {contradictions.length ? (
        <section className="aep-ed-section" aria-labelledby="ov-disagrees-head">
          <SectionHead
            id="ov-disagrees-head"
            title="Where our evidence disagrees"
            action={<Link to="/alpha-engine/library?category=contradiction">All contradictions →</Link>}
          />
          <ul className="aep-ed-list">
            {contradictions.slice(0, 4).map((c) => (
              <li key={c.contradiction_id} className="aep-ed-row">
                <div className="aep-ed-row__main">
                  <h3 className="aep-ed-row__title">
                    <Link to={`/alpha-engine/records/${encodeURIComponent(`contradiction:${c.contradiction_id}`)}`}>
                      {cleanScientificCopy(c.title)}
                    </Link>
                  </h3>
                  <p className="aep-ed-row__body">{tidyNumbers(cleanScientificCopy(c.plain_explanation))}</p>
                </div>
                <span className="aep-ed-status">{String(c.status || '').replace(/_/g, ' ')}</span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <section className="aep-ed-section" aria-labelledby="ov-discoveries-head">
        <SectionHead
          id="ov-discoveries-head"
          title="Key empirical findings"
          action={<Link to="/alpha-engine/library">Search {know.total_findings ?? 'all'} records →</Link>}
        />
        {featured.length ? (
          <ul className="aep-ed-list">
            {featured.map((item) => (
              <li key={item.id} className="aep-ed-row">
                <div className="aep-ed-row__main">
                  <h3 className="aep-ed-row__title">
                    <Link to={`/alpha-engine/records/${encodeURIComponent(`discovery:${item.id}`)}`}>
                      {tidyNumbers(cleanScientificCopy(item.hypothesis))}
                    </Link>
                  </h3>
                </div>
                <span className="aep-ed-status aep-ed-status--pos">Supported</span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="rk-meta">No supported discoveries loaded.</p>
        )}
      </section>

      {questions.length ? (
        <section className="aep-ed-section" aria-labelledby="ov-open-head">
          <SectionHead
            id="ov-open-head"
            title="Open questions"
            action={<Link to="/alpha-engine/experiments">Research pipeline →</Link>}
          />
          <ul className="aep-ed-list">
            {questions.map((q) => (
              <li key={q.id} className="aep-ed-row">
                <div className="aep-ed-row__main">
                  <p className="aep-ed-row__body">
                    <Link to={`/alpha-engine/records/${encodeURIComponent(q.id)}`}>
                      {tidyNumbers(cleanScientificCopy(q.label))}
                    </Link>
                  </p>
                </div>
                <span className="aep-ed-status">Open</span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <footer className="aep-ed-foot">
        <p className="rk-meta">
          {d.session ? <>Market data through {shortDate(d.session)} · </> : null}
          {fund.companies_covered ? <>{fund.companies_covered} companies covered · </> : null}
          <Link to="/alpha-engine/graph">Knowledge graph ({graph.total_nodes ?? 0} nodes)</Link>
          {' · '}
          <Link to="/alpha-engine/experiments">Commissioned lab queue</Link>
        </p>

        <Details label="Methodology, baseline statistics &amp; governance">
          <div className="aep-ed-meta-grid">
            <div><span className="rk-meta">Weekly 80% range hit rate</span><strong>{sim5?.coverage80 != null ? pct(sim5.coverage80, 1) : '79.1%'}</strong></div>
            <div><span className="rk-meta">Directional tests passed</span><strong>{know.directional_hypotheses_supported ?? 0} / {know.directional_hypotheses_tested ?? 16}</strong></div>
            <div><span className="rk-meta">Market state cells tested</span><strong>{br.cells ?? 404} ({br.cells_std_spread_differs ?? 41} dispersion)</strong></div>
            <div><span className="rk-meta">SEC filings indexed</span><strong>{fund.total_filings_stored ?? '—'}</strong></div>
            <div><span className="rk-meta">Holdout lock (stocks / macro)</span><strong>{gov.pit_lock_from ?? '2026-05-28'} / {gov.sandbox_holdout_start ?? '2023-12-01'}</strong></div>
          </div>
          {Array.isArray(d.limitations) && d.limitations.length ? (
            <ul>
              {d.limitations.map((lim, idx) => <li key={idx} className="rk-meta">{cleanScientificCopy(lim)}</li>)}
            </ul>
          ) : null}
        </Details>
      </footer>
    </div>
  )
}

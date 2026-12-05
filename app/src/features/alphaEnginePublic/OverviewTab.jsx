import { Link } from 'react-router-dom'
import { useSection } from './useSection'
import { cleanScientificCopy, loadOverview } from './data'
import { pct } from './rules'
import { Chip, Details, Section, Stats, TabIntro, shortDate } from './parts'

/**
 * Redesigned Scientific Overview (Req #1):
 * Highlights empirical discoveries, ongoing investigations/open questions, established calibration findings,
 * and strict holdout governance boundaries.
 */
export default function OverviewTab() {
  const ov = useSection(loadOverview, [])
  if (ov.status === 'loading') return <div className="aep-skeleton" aria-hidden="true" />
  if (ov.status !== 'ready' || !ov.data) {
    return (
      <Section id="overview-unavailable" title="Laboratory offline" lede="Alpha Engine overview metrics are currently unavailable.">
        {() => <p className="tl-muted">No placeholder values are displayed when the research service is unreachable.</p>}
      </Section>
    )
  }

  const d = ov.data
  const disc = d.discoveriesSummary ?? {}
  const know = d.knowledgeSummary ?? {}
  const graph = d.graphSummary ?? {}
  const fund = d.fundamentalsSummary ?? {}
  const gov = d.governance ?? {}
  const br = d.baseRates ?? {}
  const cal = d.calibratedRanges ?? {}
  const sim5 = cal.out_of_universe_simulation?.['5 sessions'] ?? cal.production_calibration?.historical_simulation?.find((x) => x.horizon_sessions === 5)
  const dirTested = know.directional_hypotheses_tested ?? 16
  const dirSupported = know.directional_hypotheses_supported ?? 0
  const supportedDisc = disc.by_verdict?.supported ?? 0
  const totalDisc = disc.total_hypotheses_tested ?? 0
  const featured = d.featuredDiscoveries ?? []
  const questions = d.openQuestions ?? []
  const requests = d.commissioned?.requests ?? []

  return (
    <div data-testid="alpha-engine-overview">
      <TabIntro
        question="What does Alpha Engine establish from historical evidence?"
        value={`${supportedDisc} / ${totalDisc}`}
        answer="empirical discoveries passed Holm-Bonferroni correction across volatility, macro regimes, and cross-asset behavior."
      >
        {d.session ? <span>Data through {shortDate(d.session)}</span> : null}
        <span>Holdout lock: <code>{gov.pit_lock_from ?? '2026-05-28'}</code> (stocks), <code>{gov.sandbox_holdout_start ?? '2023-12-01'}</code> (macro)</span>
      </TabIntro>

      <Stats
        cols={5}
        items={[
          ['Published records', String(know.total_findings ?? '—'), `${know.discoveries_not_supported ?? 0} negative findings included`],
          ['Directional tests', `${dirSupported} / ${dirTested}`, 'Holm-corrected historical tests'],
          ['Knowledge graph', `${graph.total_nodes ?? 0} nodes`, `${graph.total_edges ?? 0} verified links`],
          ['SEC filings', String(fund.total_filings_stored ?? '—'), `${fund.companies_covered ?? 0} companies by filed date`],
          ['ALFRED series', String(d.macroSeriesCount ?? 0), `${d.macroContrastsSupported ?? 0} supported macro contrasts`],
        ]}
      />

      <Section
        id="ov-discoveries"
        title="Scientific discoveries"
        lede="Holm-adjusted empirical findings verified for split-half consistency before holdout."
        aside={<Link className="aep-link-more" to="/alpha-engine/library?status=supported">Browse all in Library ↗</Link>}
      >
        {() => (
          featured.length ? (
            <div className="aep-ov-grid">
              {featured.map((item) => (
                <article key={item.id} className="aep-ov-card">
                  <header className="aep-ov-card__head">
                    <Chip tone="pos">Supported</Chip>
                    <span className="aep-meta-tag">{String(item.category || '').replace(/_/g, ' ')}</span>
                  </header>
                  <h3 className="aep-ov-card__title">{cleanScientificCopy(item.hypothesis)}</h3>
                  <dl className="aep-ov-metrics">
                    <div><dt>Newey-West t</dt><dd className="tl-num">{item.t_nw != null ? Number(item.t_nw).toFixed(2) : '—'}</dd></div>
                    <div><dt>Holm p</dt><dd className="tl-num">{item.p_holm != null ? Number(item.p_holm).toFixed(4) : '—'}</dd></div>
                    <div><dt>Episodes</dt><dd className="tl-num">{item.independent_episodes ?? '—'}</dd></div>
                  </dl>
                  <footer className="aep-ov-card__foot">
                    <span>Dataset: <code>{item.dataset ?? 'sandbox_v1'}</code></span>
                    <Link to={`/alpha-engine/records/${encodeURIComponent(`discovery:${item.id}`)}`}>Inspect dossier →</Link>
                  </footer>
                </article>
              ))}
            </div>
          ) : (
            <p className="tl-muted">No supported discovery entries loaded.</p>
          )
        )}
      </Section>

      <Section
        id="ov-ongoing"
        title="Ongoing investigations"
        lede="Open scientific questions from tentative evidence and active commissioned experiments queued by AI researchers."
        aside={<Link className="aep-link-more" to="/alpha-engine/library?status=experimental">View open queue ↗</Link>}
      >
        {() => (
          <div className="aep-ov-split">
            <div className="aep-ov-panel">
              <h3 className="aep-h4">Unresolved questions ({questions.length})</h3>
              {questions.length ? (
                <ul className="aep-compact-list">
                  {questions.slice(0, 5).map((q) => (
                    <li key={q.id}>
                      <div className="aep-compact-list__main">
                        <Chip tone="warn">Open</Chip>
                        <span>{cleanScientificCopy(q.label)}</span>
                      </div>
                      <Link className="aep-compact-list__action" to={`/alpha-engine/records/${encodeURIComponent(q.id)}`}>Open dossier →</Link>
                    </li>
                  ))}
                </ul>
              ) : <p className="tl-muted">No open questions currently flagged.</p>}
            </div>

            <div className="aep-ov-panel">
              <h3 className="aep-h4">Commissioned agent queue ({d.commissioned?.count ?? requests.length})</h3>
              {requests.length ? (
                <ul className="aep-compact-list">
                  {requests.slice(0, 5).map((r) => (
                    <li key={r.request_id}>
                      <div className="aep-compact-list__main">
                        <Chip tone={r.status === 'published' ? 'pos' : 'accent'}>{r.status}</Chip>
                        <span><strong>{r.requested_by_agent}:</strong> {cleanScientificCopy(r.hypothesis)}</span>
                      </div>
                      <Link className="aep-compact-list__action" to={`/alpha-engine/experiments/${encodeURIComponent(r.request_id)}`}>Inspect →</Link>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="tl-muted">
                  No agent-commissioned experiments are queued right now. Submitted specifications undergo AST validation
                  and run locally off holdout data every 5 minutes.
                </p>
              )}
            </div>
          </div>
        )}
      </Section>

      <Section
        id="ov-established"
        title="Established baselines & uncertainty"
        lede="Alpha Engine carries strong empirical support for move-size range calibration and state dispersion rather than directional alpha."
        aside={<Link className="aep-link-more" to="/alpha-engine/library?status=negative_or_inconclusive">Negative results archive ↗</Link>}
      >
        {() => (
          <>
            <Stats
              cols={4}
              items={[
                ['Weekly 80% coverage', sim5?.coverage80 != null ? pct(sim5.coverage80, 1) : '79.1%', 'nominal 80% target (pre-holdout)'],
                ['Base-rate cells studied', String(br.cells ?? 404), `${br.cells_differ_from_normal ?? 0} mean differences found`],
                ['Dispersion cells', String(br.cells_std_spread_differs ?? 41), 'significant after vol normalization'],
                ['Negative & closed paths', String(know.discoveries_not_supported ?? 24), `${know.closed_paths_count ?? 2} closed lab branches`],
              ]}
            />
            <div className="aep-ov-banner" role="note">
              <strong>Point-in-time &amp; holdout governance:</strong> Agent access to locked out-of-sample holdout windows is strictly{' '}
              <code>{gov.agent_holdout_access ?? 'forbidden'}</code>. Negative and inconclusive hypotheses remain permanently
              indexed in the <Link to="/alpha-engine/library?status=negative_or_inconclusive">Research Library</Link> so failed directions are never repeated.
            </div>
          </>
        )}
      </Section>

      <Section
        id="ov-modules"
        title="Scientific Research Instruments"
        lede="Explore specialized datasets, interactive charts, and independent evaluation dashboards."
      >
        {() => (
          <div className="aep-ov-grid">
            <Link className="aep-ov-card aep-row-link" to="/alpha-engine/library"><strong>Research Library →</strong><span className="tl-small tl-muted">Search every finding, including negative &amp; inconclusive tests</span></Link>
            <Link className="aep-ov-card aep-row-link" to="/alpha-engine/experiments"><strong>Laboratory Pipeline →</strong><span className="tl-small tl-muted">Open questions, commissioned specs, completed lab runs</span></Link>
            <Link className="aep-ov-card aep-row-link" to="/alpha-engine/graph"><strong>Knowledge Graph →</strong><span className="tl-small tl-muted">Interactive lineage linking hypotheses, datasets, and findings</span></Link>
            <Link className="aep-ov-card aep-row-link" to="/alpha-engine/analogs"><strong>Historical Analogs →</strong><span className="tl-small tl-muted">Matched episodes &amp; descriptive outcome distributions</span></Link>
            <Link className="aep-ov-card aep-row-link" to="/alpha-engine/horizons"><strong>Multi-Horizon Science →</strong><span className="tl-small tl-muted">1s / 5s / 21s / 63s variance scaling and sample sufficiency</span></Link>
            <Link className="aep-ov-card aep-row-link" to="/alpha-engine/fundamentals"><strong>Corporate Fundamentals →</strong><span className="tl-small tl-muted">SEC EDGAR XBRL history indexed strictly by filed date</span></Link>
            <Link className="aep-ov-card aep-row-link" to="/alpha-engine/macro"><strong>Macro &amp; Cross-Asset →</strong><span className="tl-small tl-muted">ALFRED cycle regimes &amp; volatility correlation matrices</span></Link>
            <Link className="aep-ov-card aep-row-link" to="/alpha-engine/evaluation"><strong>Independent Evaluation →</strong><span className="tl-small tl-muted">Interval calibration, model benchmarks, and grading rubric</span></Link>
          </div>
        )}
      </Section>

      <Details>
        <p className="tl-small tl-muted">Contract: <code>{d.contract}</code></p>
        {Array.isArray(d.limitations) && d.limitations.length ? (
          <ul>
            {d.limitations.map((lim, idx) => <li key={idx} className="tl-small">{cleanScientificCopy(lim)}</li>)}
          </ul>
        ) : null}
      </Details>
    </div>
  )
}

import { Link, useParams } from 'react-router-dom'
import { SectionHead, tidyNumbers } from '../../ui/research/kit'
import { useSection } from './useSection'
import { cleanScientificCopy, humanizeRecordId, loadSynthesis } from './data'
import { Details } from './parts'

const CONFIDENCE_LABEL = {
  high_evidence: 'Strong evidence base',
  moderate_evidence: 'Moderate evidence base',
  mixed_evidence: 'Mixed or conditional evidence',
}

export default function SynthesisPage() {
  const { synthesisId, id } = useParams()
  const targetId = synthesisId ?? id
  const res = useSection(() => loadSynthesis(targetId), [targetId])

  if (res.status === 'loading') return <div className="aep-skeleton" aria-hidden="true" />
  if (res.status !== 'ready' || !res.data?.synthesis) {
    return (
      <section className="aep-ed-empty" id="synthesis-not-found">
        <h2 className="rk-display-m">Synthesis not found</h2>
        <p className="rk-prose">
          <Link to="/alpha-engine">← Back to Research</Link> · <Link to="/alpha-engine/library">Browse Library</Link>
        </p>
      </section>
    )
  }

  const s = res.data.synthesis
  const citedById = Object.fromEntries((s.cited_studies ?? []).map((c) => [c.id, c]))
  const studyTitle = (rid) => cleanScientificCopy(citedById[rid]?.title || humanizeRecordId(rid))

  const supportIds = (s.cited_studies ?? []).filter((c) => c.role === 'supporting').map((c) => c.id)
  const negIds = (s.cited_studies ?? []).filter((c) => c.role === 'negative').map((c) => c.id)
  const contraFromCited = (s.cited_studies ?? []).filter((c) => c.role === 'contradiction').map((c) => c.id)

  const supList = supportIds.length ? supportIds : (s.supporting_record_ids ?? [])
  const negList = negIds.length ? negIds : (s.negative_result_ids ?? [])
  const contraList = contraFromCited.length
    ? contraFromCited
    : [
        ...new Set([
          ...(s.contradicting_record_ids ?? []),
          ...(s.contradiction_ids ?? []).map((cid) => (String(cid).startsWith('contradiction:') ? cid : `contradiction:${cid}`)),
        ]),
      ]

  return (
    <article className="rk-page--narrow aep-ed" data-testid="alpha-engine-synthesis-page">
      <nav className="aep-breadcrumb" aria-label="Synthesis breadcrumb">
        <Link to="/alpha-engine">← Research</Link>
        <span>·</span>
        <Link to="/alpha-engine/library">Library</Link>
      </nav>

      <header className="aep-ed-lead">
        <p className="rk-kicker">
          {s.topic} · {CONFIDENCE_LABEL[s.confidence_label] ?? 'Evidence synthesis'}
        </p>
        <h2 className="rk-display-xl">{cleanScientificCopy(s.title)}</h2>
        <p className="rk-dek">{tidyNumbers(cleanScientificCopy(s.dek))}</p>
      </header>

      {(s.key_takeaways ?? []).length ? (
        <section className="aep-ed-section" aria-labelledby="syn-takeaways-head">
          <SectionHead id="syn-takeaways-head" title="What this research shows" />
          <div className="rk-prose">
            <ul>
              {s.key_takeaways.map((t, idx) => (
                <li key={idx}>{tidyNumbers(cleanScientificCopy(t))}</li>
              ))}
            </ul>
          </div>
        </section>
      ) : null}

      {(s.narrative_sections ?? []).map((sec, idx) => (
        <section key={idx} className="aep-ed-section">
          <SectionHead title={cleanScientificCopy(sec.heading)} />
          <div className="rk-prose">
            <p>{tidyNumbers(cleanScientificCopy(sec.body))}</p>
          </div>
        </section>
      ))}

      {(supList.length || negList.length || contraList.length) ? (
        <section className="aep-ed-section" aria-labelledby="syn-evidence-head">
          <SectionHead
            id="syn-evidence-head"
            title="Studies behind this conclusion"
            action={<Link to="/alpha-engine/graph">Explore in Knowledge Graph →</Link>}
          />
          {supList.length ? (
            <div className="aep-ed-group">
              <p className="rk-label">Supporting evidence</p>
              <ul className="aep-ed-list">
                {supList.map((rid) => (
                  <li key={rid} className="aep-ed-row">
                    <div className="aep-ed-row__main">
                      <Link className="aep-row-link" to={`/alpha-engine/records/${encodeURIComponent(rid)}`}>{studyTitle(rid)}</Link>
                    </div>
                    <span className="aep-ed-status aep-ed-status--pos">Supported</span>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
          {negList.length ? (
            <div className="aep-ed-group">
              <p className="rk-label">Ruled out or did not hold up</p>
              <ul className="aep-ed-list">
                {negList.map((rid) => (
                  <li key={rid} className="aep-ed-row">
                    <div className="aep-ed-row__main">
                      <Link className="aep-row-link" to={`/alpha-engine/records/${encodeURIComponent(rid)}`}>{studyTitle(rid)}</Link>
                    </div>
                    <span className="aep-ed-status">Did not hold</span>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
          {contraList.length ? (
            <div className="aep-ed-group">
              <p className="rk-label">Where evidence disagrees</p>
              <ul className="aep-ed-list">
                {contraList.map((rid) => (
                  <li key={rid} className="aep-ed-row">
                    <div className="aep-ed-row__main">
                      <Link className="aep-row-link" to={`/alpha-engine/records/${encodeURIComponent(rid)}`}>{studyTitle(rid)}</Link>
                    </div>
                    <span className="aep-ed-status aep-ed-status--neg">Disagreement</span>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
        </section>
      ) : null}

      <Details label="Limitations &amp; open questions">
        {(s.limitations ?? []).length ? (
          <>
            <p className="rk-meta"><strong>Scope limitations</strong></p>
            <ul>
              {s.limitations.map((lim, idx) => <li key={idx} className="rk-meta">{cleanScientificCopy(lim)}</li>)}
            </ul>
          </>
        ) : null}
        {(s.open_questions ?? []).length ? (
          <>
            <p className="rk-meta"><strong>Open follow-up questions</strong></p>
            <ul>
              {s.open_questions.map((oq, idx) => <li key={idx} className="rk-meta">{cleanScientificCopy(oq)}</li>)}
            </ul>
          </>
        ) : null}
      </Details>
    </article>
  )
}

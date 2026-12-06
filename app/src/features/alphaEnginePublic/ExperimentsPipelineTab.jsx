import { useState } from 'react'
import { Link } from 'react-router-dom'
import { SectionHead, tidyNumbers } from '../../ui/research/kit'
import { useSection } from './useSection'
import { cleanScientificCopy, loadPipeline } from './data'
import { Details } from './parts'

const STATUS_LABEL = {
  supported: 'Supported',
  published: 'Published',
  queued: 'Queued',
  running: 'Running',
  experimental: 'Open',
  open: 'Open',
  unsupported: 'Did not hold',
  not_supported: 'Did not hold',
  failed: 'Failed',
  cancelled: 'Cancelled',
}

export default function ExperimentsPipelineTab() {
  const res = useSection(loadPipeline, [])
  const [stage, setStage] = useState('all')

  if (res.status === 'loading') return <div className="aep-skeleton" aria-hidden="true" />
  if (res.status !== 'ready' || !res.data) {
    return (
      <section className="aep-ed-empty" id="pipeline-offline">
        <h2 className="rk-display-m">Laboratory queue unavailable</h2>
        <p className="rk-prose">Commissioned laboratory state is temporarily unreachable.</p>
      </section>
    )
  }

  const d = res.data
  const openQuestions = d.openQuestions ?? []
  const reqs = d.commissioned?.requests ?? []
  const quotas = d.commissioned?.quotas ?? {}
  const gov = d.commissioned?.governance ?? {}
  const labRuns = d.completedLabRuns ?? []

  const queuedRunning = reqs.filter((r) => r.status === 'queued' || r.status === 'running')
  const completedComm = reqs.filter((r) => ['published', 'failed', 'cancelled'].includes(r.status))
  const completedAll = [
    ...completedComm.map((r) => ({
      id: r.request_id,
      title: `${r.requested_by_agent}: ${r.hypothesis}`,
      dataset: r.dataset,
      status: r.result?.verdict ?? r.status,
    })),
    ...labRuns.map((l) => ({
      id: l.id,
      title: l.title,
      dataset: l.dataset,
      status: l.status,
    })),
  ]

  const stages = [
    { id: 'all', label: `All (${openQuestions.length + queuedRunning.length + completedAll.length})` },
    { id: 'questions', label: `Open questions (${openQuestions.length})` },
    { id: 'active', label: `Queued & running (${queuedRunning.length})` },
    { id: 'completed', label: `Completed (${completedAll.length})` },
  ]

  return (
    <div className="aep-ed" data-testid="alpha-engine-pipeline">
      <header className="aep-ed-lead">
        <h2 className="rk-display-l">Research Pipeline</h2>
        <p className="rk-dek">
          {queuedRunning.length} queued, {openQuestions.length} open questions, and {completedAll.length} completed investigations run strictly off holdout data.
        </p>
      </header>

      <div className="aep-ed-switch" role="tablist" aria-label="Pipeline stage filter">
        {stages.map((s) => (
          <button
            key={s.id}
            type="button"
            role="tab"
            aria-selected={stage === s.id}
            className={`aep-ed-switch__btn${stage === s.id ? ' is-active' : ''}`}
            onClick={() => setStage(s.id)}
          >
            {s.label}
          </button>
        ))}
      </div>

      {(stage === 'all' || stage === 'active') ? (
        <section className="aep-ed-section" aria-labelledby="pipe-active-head">
          <SectionHead id="pipe-active-head" title="Queued &amp; running studies" />
          {queuedRunning.length ? (
            <ul className="aep-ed-list">
              {queuedRunning.map((r) => (
                <li key={r.request_id} className="aep-ed-row">
                  <div className="aep-ed-row__main">
                    <p className="aep-ed-row__meta">Requested by {r.requested_by_agent}</p>
                    <h3 className="aep-ed-row__title">
                      <Link to={`/alpha-engine/experiments/${encodeURIComponent(r.request_id)}`}>
                        {tidyNumbers(cleanScientificCopy(r.hypothesis))}
                      </Link>
                    </h3>
                  </div>
                  <span className="aep-ed-status">{STATUS_LABEL[r.status] ?? r.status}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="rk-meta">No studies queued right now. Submitted specifications run locally off holdout data every 5 minutes.</p>
          )}
        </section>
      ) : null}

      {(stage === 'all' || stage === 'questions') && openQuestions.length ? (
        <section className="aep-ed-section" aria-labelledby="pipe-questions-head">
          <SectionHead id="pipe-questions-head" title="Open questions motivating new tests" />
          <ul className="aep-ed-list">
            {openQuestions.map((q) => (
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

      {(stage === 'all' || stage === 'completed') && completedAll.length ? (
        <section className="aep-ed-section" aria-labelledby="pipe-completed-head">
          <SectionHead id="pipe-completed-head" title="Completed investigations" />
          <ul className="aep-ed-list">
            {completedAll.slice(0, 35).map((item) => (
              <li key={item.id} className="aep-ed-row">
                <div className="aep-ed-row__main">
                  <h3 className="aep-ed-row__title">
                    <Link to={`/alpha-engine/experiments/${encodeURIComponent(item.id)}`}>
                      {tidyNumbers(cleanScientificCopy(item.title))}
                    </Link>
                  </h3>
                </div>
                <span className={`aep-ed-status${item.status === 'supported' || item.status === 'published' ? ' aep-ed-status--pos' : ''}`}>
                  {STATUS_LABEL[item.status] ?? item.status}
                </span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <Details label="Worker quotas &amp; governance">
        <div className="aep-ed-meta-grid">
          <div><span className="rk-meta">Queue capacity</span><strong>{reqs.length} / {quotas.max_active_requests ?? 25}</strong></div>
          <div><span className="rk-meta">Per-agent 24h cap</span><strong>{quotas.max_agent_requests_24h ?? 10}</strong></div>
          <div><span className="rk-meta">Per-family 7d cap</span><strong>{quotas.max_family_requests_7d ?? 20}</strong></div>
          <div><span className="rk-meta">Holdout access</span><strong>Forbidden (lock {gov.holdout_lock_from ?? '2026-05-28'})</strong></div>
        </div>
      </Details>
    </div>
  )
}

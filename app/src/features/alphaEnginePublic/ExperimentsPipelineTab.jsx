import { useState } from 'react'
import { Link } from 'react-router-dom'
import { SectionHead, tidyNumbers } from '../../ui/research/kit'
import { useSection } from './useSection'
import { cleanScientificCopy, loadPipeline } from './data'

const STATUS_PLAIN = {
  supported: 'Supported',
  published: 'Published',
  queued: 'Queued',
  running: 'Running',
  experimental: 'In progress',
  open: 'Open',
  unsupported: 'Did not hold up',
  not_supported: 'Did not hold up',
  failed: 'Failed',
  cancelled: 'Cancelled',
}

function statusClass(status) {
  if (status === 'supported' || status === 'published') return 'aep-ed-status aep-ed-status--pos'
  return 'aep-ed-status'
}

/**
 * Living Commissioned Research Pipeline — Boldly Simple, Mobile First.
 * Shows open questions, active queued runs, and completed pre-holdout investigations.
 */
export default function ExperimentsPipelineTab() {
  const res = useSection(loadPipeline, [])
  const [stage, setStage] = useState('all')

  if (res.status === 'loading') return <div className="aep-skeleton" aria-hidden="true" />
  if (res.status !== 'ready' || !res.data) {
    return (
      <section className="aep-ed-empty" id="pipeline-offline">
        <h2 className="rk-display-m">Research pipeline unavailable</h2>
        <p className="rk-prose">No experiments are shown when the research server is unreachable.</p>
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
      title: r.hypothesis,
      author: r.requested_by_agent,
      dataset: r.dataset,
      status: r.result?.verdict ?? r.status,
      folds: r.result?.folds ?? null,
    })),
    ...labRuns.map((l) => ({
      id: l.id,
      title: l.title,
      author: l.family,
      dataset: l.dataset,
      status: l.status,
      folds: l.sample?.folds ?? null,
    })),
  ]

  const stages = [
    ['all', 'All stages'],
    ['questions', `Open questions (${openQuestions.length})`],
    ['active', `Queued (${queuedRunning.length})`],
    ['completed', `Completed (${completedAll.length})`],
  ]

  return (
    <div className="aep-ed" data-testid="alpha-engine-pipeline">
      <header className="aep-ed-lead">
        <p className="rk-kicker">Research pipeline</p>
        <h2 className="rk-display-l">
          {completedAll.length} completed investigations and {openQuestions.length} open questions.
        </h2>
        <p className="rk-dek">
          AI analysts submit pre-registered tests to the local lab, which runs strictly off holdout data and publishes every outcome.
        </p>
      </header>

      <div className="aep-ed-switch" role="tablist" aria-label="Pipeline stage filter">
        {stages.map(([id, label]) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={stage === id}
            className={`aep-ed-switch__btn${stage === id ? ' is-active' : ''}`}
            onClick={() => setStage(id)}
          >
            {label}
          </button>
        ))}
      </div>

      {(stage === 'all' || stage === 'active') ? (
        <section className="aep-ed-section" aria-labelledby="pipe-active-head">
          <SectionHead id="pipe-active-head" title="Queued & active experiments" />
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
                  <span className={statusClass(r.status)}>{STATUS_PLAIN[r.status] ?? r.status}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="rk-prose">No queued experiments at the moment; the local worker checks every 5 minutes.</p>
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

      {(stage === 'all' || stage === 'completed') ? (
        <section className="aep-ed-section" aria-labelledby="pipe-done-head">
          <SectionHead id="pipe-done-head" title="Completed investigations" />
          <ul className="aep-ed-list">
            {completedAll.slice(0, 35).map((item) => (
              <li key={item.id} className="aep-ed-row">
                <div className="aep-ed-row__main">
                  {item.author ? <p className="aep-ed-row__meta">{item.author}</p> : null}
                  <h3 className="aep-ed-row__title">
                    <Link to={`/alpha-engine/experiments/${encodeURIComponent(item.id)}`}>
                      {tidyNumbers(cleanScientificCopy(item.title))}
                    </Link>
                  </h3>
                </div>
                <span className={statusClass(item.status)}>{STATUS_PLAIN[item.status] ?? item.status}</span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <footer className="aep-ed-foot">
        <details className="aep-ed-details">
          <summary>Queue safeguards &amp; holdout governance</summary>
          <p className="rk-meta">
            Queue cap: {reqs.length} / {quotas.max_active_requests ?? 25} ·
            Per-agent 24h cap: {quotas.max_agent_requests_24h ?? 10} ·
            Per-family 7d cap: {quotas.max_family_requests_7d ?? 20} ·
            Holdout lock: <code>{gov.holdout_lock_from ?? '2026-05-28'}</code> ({gov.agent_holdout_access ?? 'forbidden'})
          </p>
        </details>
      </footer>
    </div>
  )
}

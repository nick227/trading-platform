import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useSection } from './useSection'
import { cleanScientificCopy, loadPipeline } from './data'
import { PipelineFlowChart } from './SciCharts'
import { Chip, Details, Section, Stats, TabIntro } from './parts'

const STATUS_TONE = {
  supported: 'pos',
  published: 'pos',
  queued: 'accent',
  running: 'accent',
  experimental: 'warn',
  open: 'warn',
  unsupported: 'muted',
  not_supported: 'muted',
  failed: 'muted',
  cancelled: 'muted',
}

/**
 * Living Commissioned Laboratory Pipeline (Req #10):
 * Shows open research questions -> queued/running experiments -> completed lab investigations -> published results.
 */
export default function ExperimentsPipelineTab() {
  const res = useSection(loadPipeline, [])
  const [stage, setStage] = useState('all')
  const [dataset, setDataset] = useState('all')

  if (res.status === 'loading') return <div className="aep-skeleton" aria-hidden="true" />
  if (res.status !== 'ready' || !res.data) {
    return (
      <Section id="pipeline-offline" title="Laboratory queue unavailable" lede="Commissioned laboratory state is temporarily unreachable.">
        {() => <p className="tl-muted">No placeholder experiments are displayed when the queue is offline.</p>}
      </Section>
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
      title: `[${r.requested_by_agent}] ${r.hypothesis}`,
      dataset: r.dataset,
      target: r.target,
      method: r.method,
      stage: r.stage,
      status: r.result?.verdict ?? r.status,
      folds: r.result?.folds ?? null,
      created_at: r.created_at,
      kind: 'commissioned',
    })),
    ...labRuns.map((l) => ({
      id: l.id,
      title: l.title,
      dataset: l.dataset,
      target: l.target,
      method: l.family,
      stage: l.stage,
      status: l.status,
      folds: l.sample?.folds ?? null,
      created_at: l.created_at,
      kind: 'lab',
    })),
  ].filter((x) => dataset === 'all' || x.dataset === dataset)

  const publishedResults = completedAll.filter((x) => x.stage === 'full' || x.kind === 'commissioned' && x.status === 'supported')
  const stagesMeta = [
    { id: 'all', label: 'All stages', count: openQuestions.length + queuedRunning.length + completedAll.length, sub: 'Full lifecycle' },
    { id: 'questions', label: 'Questions', count: openQuestions.length, sub: 'Graph open questions' },
    { id: 'active', label: 'Queued & Running', count: queuedRunning.length, sub: 'Local cron worker' },
    { id: 'completed', label: 'Investigated', count: completedAll.length, sub: 'Pre-holdout runs' },
    { id: 'published', label: 'Published', count: publishedResults.length, sub: 'Registry promoted' },
  ]

  const filteredQuestions = openQuestions.filter((q) => dataset === 'all' || (q.id.includes('pit') ? 'pit_v4' : 'sandbox_v1') === dataset)
  const filteredQueued = queuedRunning.filter((r) => dataset === 'all' || r.dataset === dataset)

  return (
    <div data-testid="alpha-engine-pipeline">
      <TabIntro
        question="How do questions become published laboratory findings?"
        value={`${queuedRunning.length} active`}
        answer={`${openQuestions.length} open questions, ${completedAll.length} pre-holdout investigations logged off-holdout.`}
      >
        <span>Worker schedule: every 5 min (local warehouse)</span>
        <span>Agent holdout access: <code>{gov.agent_holdout_access ?? 'forbidden'}</code></span>
      </TabIntro>

      <Stats
        cols={4}
        items={[
          ['Queue capacity', `${reqs.length} / ${quotas.max_active_requests ?? 25}`, 'bounded active cap'],
          ['Per-agent 24h cap', String(quotas.max_agent_requests_24h ?? 10), 'AST-validated specs only'],
          ['Per-family 7d cap', String(quotas.max_family_requests_7d ?? 20), 'anti-data-mining limit'],
          ['Holdout stage', 'Forbidden', `locked from ${gov.holdout_lock_from ?? '2026-05-28'}`],
        ]}
      />

      <Section
        id="pipeline-stages"
        title="Living Research Pipeline"
        lede="Select a pipeline stage or inspect any experiment dossier for methodology, metrics, and graph lineage."
        aside={
          <select aria-label="Filter pipeline by dataset" className="aep-lib-select" value={dataset} onChange={(e) => setDataset(e.target.value)}>
            <option value="all">All datasets</option>
            <option value="pit_v4">pit_v4 (stocks)</option>
            <option value="sandbox_v1">sandbox_v1 (macro)</option>
          </select>
        }
      >
        {() => (
          <>
            <PipelineFlowChart stages={stagesMeta} activeStage={stage} onSelectStage={setStage} />

            {(stage === 'all' || stage === 'questions') ? (
              <div className="aep-pipe-block">
                <h3 className="aep-h4">1. Research Questions Motivating Studies ({filteredQuestions.length})</h3>
                <ul className="aep-compact-list">
                  {filteredQuestions.map((q) => (
                    <li key={q.id}>
                      <div className="aep-compact-list__main">
                        <Chip tone="warn">Open question</Chip>
                        <span>{cleanScientificCopy(q.label)}</span>
                      </div>
                      <Link className="aep-compact-list__action" to={`/alpha-engine/records/${encodeURIComponent(q.id)}`}>Open dossier →</Link>
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}

            {(stage === 'all' || stage === 'active') ? (
              <div className="aep-pipe-block">
                <h3 className="aep-h4">2. Queued &amp; Running Commissioned Specs ({filteredQueued.length})</h3>
                {filteredQueued.length ? (
                  <div className="aep-ov-grid">
                    {filteredQueued.map((r) => (
                      <article key={r.request_id} className="aep-ov-card">
                        <header className="aep-ov-card__head">
                          <Chip tone="accent">{r.status}</Chip>
                          <code>{r.dataset}</code>
                        </header>
                        <h4 className="aep-ov-card__title">{cleanScientificCopy(r.hypothesis)}</h4>
                        <p className="tl-small tl-muted">
                          By <strong>{r.requested_by_agent}</strong> · <code>{r.target}</code> via <code>{r.method}</code>
                          {r.preregistration_hash ? ` · #${String(r.preregistration_hash).slice(0, 10)}` : ''}
                        </p>
                        <footer className="aep-ov-card__foot">
                          <span>Inputs: {(r.inputs || []).join(', ')}</span>
                          <Link to={`/alpha-engine/experiments/${encodeURIComponent(r.request_id)}`}>Dossier →</Link>
                        </footer>
                      </article>
                    ))}
                  </div>
                ) : (
                  <p className="tl-muted tl-small">
                    Queue is currently drained. Agents submit bounded specs via pre-registration; local cron worker claims and executes every 5 minutes.
                  </p>
                )}
              </div>
            ) : null}

            {(stage === 'all' || stage === 'completed' || stage === 'published') ? (
              <div className="aep-pipe-block">
                <h3 className="aep-h4">
                  {stage === 'published' ? `4. Published Investigations (${publishedResults.length})` : `3. Completed Investigations (${completedAll.length})`}
                </h3>
                <div className="aep-scroll">
                  <table className="tl-table">
                    <thead>
                      <tr>
                        <th>Experiment / Hypothesis</th>
                        <th>Dataset</th>
                        <th>Target</th>
                        <th>Stage</th>
                        <th>Folds</th>
                        <th>Outcome</th>
                        <th className="r">Dossier</th>
                      </tr>
                    </thead>
                    <tbody>
                      {(stage === 'published' ? publishedResults : completedAll).slice(0, 35).map((item) => (
                        <tr key={item.id}>
                          <td>
                            <Link to={`/alpha-engine/experiments/${encodeURIComponent(item.id)}`} className="aep-row-link">
                              {cleanScientificCopy(item.title)}
                            </Link>
                          </td>
                          <td><code>{item.dataset}</code></td>
                          <td><code>{item.target ?? '—'}</code></td>
                          <td>{item.stage}</td>
                          <td className="tl-num">{item.folds ?? '—'}</td>
                          <td><Chip tone={STATUS_TONE[item.status] || 'muted'}>{item.status}</Chip></td>
                          <td className="r"><Link to={`/alpha-engine/experiments/${encodeURIComponent(item.id)}`}>Inspect →</Link></td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            ) : null}
          </>
        )}
      </Section>

      <Details>
        <p className="tl-small tl-muted">Contract: <code>{d.contract}</code> · Holdout used: <code>false</code></p>
      </Details>
    </div>
  )
}

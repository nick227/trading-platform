import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'

vi.mock('react-router-dom', async () => vi.importActual('react-router-dom'))

let period = null
const getMock = vi.fn(async (path) => {
  if (String(path || '').startsWith('/alpha-engine/public/records/')) {
    return {
      contract: 'alpha-engine-research-record/v1',
      governance: { holdout_used: false, holdout_lock_from: '2026-05-28' },
      record: {
        id: 'lab:run_001',
        category: 'lab_experiment',
        title: 'knn_conformal_v1 (range_5s, full)',
        hypothesis: 'kNN quantile conformal intervals vs price_range_v2 across pit_v4.',
        status: 'unsupported',
        dataset: 'pit_v4',
        lane: 'stock',
        family: 'knn_conformal',
        target: 'range_5s',
        method: 'knn',
        stage: 'full',
        horizon_sessions: 5,
        methodology: 'Walk-forward pre-holdout lab run comparing interval score vs baseline.',
        sample: { folds: 19, dates: 436, independent_dates: 88 },
        metrics: { interval_score: 0.1095, coverage80: 0.785 },
        baseline: { name: 'price_range_v2', interval_score: 0.1072, coverage80: 0.791 },
        vs_baseline: { diff: 0.0023, t: 2.11, better: false },
        limitations: ['Underperforms price_range_v2 on survivorship-free stock panel (+2.2% worse).'],
        source_ref: 'alpha-engine:lab-run:run_001',
        study_period: period,
      },
      graph_context: {
        incoming_edges: [{ edge_type: 'tested_by', source: 'hypothesis:knn', node_label: 'kNN stock hypothesis', record_id: 'pit:H01' }],
        outgoing_edges: [{ edge_type: 'uses_dataset', target: 'dataset:pit_v4', node_label: 'pit_v4 panel', record_id: 'dataset:pit_v4' }],
        neighbors: [{ id: 'hypothesis:knn' }, { id: 'dataset:pit_v4' }],
      },
    }
  }
  return {}
})

vi.mock('../../../api/client', () => ({ get: (...args) => getMock(...args) }))

const { default: ExperimentDetailPage } = await import('../ExperimentDetailPage')

describe('ExperimentDetailPage', () => {
  beforeEach(() => { getMock.mockClear(); period = null })

  it('renders full dossier with benchmark comparison chart, limitations, and graph links', async () => {
    const { container } = render(
      <MemoryRouter initialEntries={['/alpha-engine/experiments/lab%3Arun_001']}>
        <Routes>
          <Route path="/alpha-engine/experiments/:id" element={<ExperimentDetailPage />} />
        </Routes>
      </MemoryRouter>,
    )
    expect(await screen.findByText('knn_conformal_v1 (range_5s, full)')).toBeInTheDocument()
    expect(screen.getByText('Measured comparison vs baseline')).toBeInTheDocument()
    expect(screen.getAllByText('Interval Score').length).toBeGreaterThanOrEqual(2)
    expect(screen.getByText('Connected research')).toBeInTheDocument()
    expect(screen.getByText('kNN stock hypothesis')).toBeInTheDocument()
    expect(container.textContent).not.toMatch(/sample data|\b(calm|quiet day|elevated|stressed)\b/i)
  })

  const renderIt = () => render(
    <MemoryRouter initialEntries={['/alpha-engine/records/pit%3AH01']}>
      <Routes><Route path="/alpha-engine/records/:id" element={<ExperimentDetailPage />} /></Routes>
    </MemoryRouter>,
  )

  it('shows the study period when the record carries one (P8.0)', async () => {
    period = { first: '2025-02-27', last: '2026-11-27', source: 'pit_findings.json panel' }
    const { container } = renderIt()
    expect(await screen.findByText('Studied over 2025-02-27 – 2026-11-27')).toBeInTheDocument()
    expect(container.textContent).not.toMatch(/\[object Object\]/)
  })

  it('shows no study period when the record has none, rather than a guess', async () => {
    const { container } = renderIt()
    await screen.findByText('knn_conformal_v1 (range_5s, full)')
    expect(container.textContent).not.toMatch(/Studied over|Study period/)
  })
})

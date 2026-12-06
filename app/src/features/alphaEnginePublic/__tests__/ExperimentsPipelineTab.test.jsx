import { describe, it, expect, vi, beforeEach } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'

vi.mock('react-router-dom', async () => vi.importActual('react-router-dom'))

const getMock = vi.fn(async (path) => {
  if (path === '/alpha-engine/public/pipeline') {
    return {
      contract: 'tradeloom-commissioned-pipeline/v1',
      openQuestions: [{ id: 'open_question:pit_63s', label: 'Accumulate more quarters for 63s stock inference' }],
      commissioned: {
        count: 2,
        quotas: { max_active_requests: 25, max_agent_requests_24h: 10, max_family_requests_7d: 20 },
        governance: { holdout_lock_from: '2026-05-28', agent_holdout_access: 'forbidden' },
        requests: [
          { request_id: 'req_q1', requested_by_agent: 'julian', dataset: 'pit_v4', target: 'range_5s', method: 'ridge', stage: 'screen', status: 'queued', inputs: ['vol21'], hypothesis: 'Volume trend dispersion in pit_v4', preregistration_hash: 'abcdef123456' },
          { request_id: 'req_p1', requested_by_agent: 'maya', dataset: 'sandbox_v1', target: 'range_21s', method: 'scale', stage: 'screen', status: 'published', inputs: ['vol21'], hypothesis: 'VIX slope scaling', result: { verdict: 'supported', folds: 42 } },
        ],
      },
      completedLabRuns: [
        { id: 'lab:run_001', title: 'knn_conformal_v1 (range_5s, full)', dataset: 'pit_v4', target: 'range_5s', stage: 'full', status: 'unsupported', sample: { folds: 19 } },
      ],
    }
  }
  return {}
})

vi.mock('../../../api/client', () => ({ get: (...args) => getMock(...args) }))

const { default: ExperimentsPipelineTab } = await import('../ExperimentsPipelineTab')

describe('ExperimentsPipelineTab', () => {
  beforeEach(() => getMock.mockClear())

  it('renders clean hairline pipeline stages and switches views cleanly', async () => {
    const { container } = render(
      <MemoryRouter initialEntries={['/alpha-engine/experiments']}>
        <Routes>
          <Route path="/alpha-engine/experiments" element={<ExperimentsPipelineTab />} />
        </Routes>
      </MemoryRouter>,
    )
    expect(await screen.findByText('Queued & active experiments')).toBeInTheDocument()
    expect(screen.getByText('Volume trend dispersion in pit_v4')).toBeInTheDocument()
    expect(screen.getByText('knn_conformal_v1 (range_5s, full)')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('tab', { name: /Queued/ }))
    expect(screen.getByText('Volume trend dispersion in pit_v4')).toBeInTheDocument()
    expect(screen.queryByText('Completed investigations')).toBeNull()
    expect(container.textContent).not.toMatch(/sample data|\b(calm|quiet day|elevated|stressed)\b/i)
  })
})

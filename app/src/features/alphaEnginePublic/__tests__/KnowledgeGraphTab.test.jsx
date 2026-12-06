import { describe, it, expect, vi, beforeEach } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'

vi.mock('react-router-dom', async () => vi.importActual('react-router-dom'))

const GRAPH = {
  contract: 'alpha-engine-scientific-knowledge-graph/v1',
  summary: { total_nodes: 4, total_edges: 2 },
  nodes: [
    { id: 'dataset:pit_v4', node_type: 'dataset', label: 'pit_v4 stock panel', family: 'stock', status: 'active' },
    { id: 'hypothesis:H01', node_type: 'hypothesis', label: 'Short-term 5d reversal', family: 'reversal', status: 'not_supported' },
    { id: 'finding:horizon:63s', node_type: 'finding', label: 'Multi-horizon 63s scaling', family: 'multi_horizon', status: 'informative' },
    { id: 'open_question:pit_horizon_63s_sample', node_type: 'open_question', label: 'Accumulate more pre-holdout quarters for 63s inference', family: 'multi_horizon', status: 'open' },
  ],
  edges: [
    { source: 'hypothesis:H01', target: 'dataset:pit_v4', edge_type: 'uses_dataset' },
    { source: 'finding:horizon:63s', target: 'open_question:pit_horizon_63s_sample', edge_type: 'motivates' },
  ],
}

const getMock = vi.fn(async (path) => {
  if (String(path || '').startsWith('/alpha-engine/public/graph')) return GRAPH
  return {}
})

vi.mock('../../../api/client', () => ({ get: (...args) => getMock(...args) }))

const { default: KnowledgeGraphTab } = await import('../KnowledgeGraphTab')

describe('KnowledgeGraphTab', () => {
  beforeEach(() => getMock.mockClear())

  it('focuses selected study, traverses connected neighbors, and links to dossier without banned words', async () => {
    const { container } = render(
      <MemoryRouter initialEntries={['/alpha-engine/graph']}>
        <Routes>
          <Route path="/alpha-engine/graph" element={<KnowledgeGraphTab />} />
        </Routes>
      </MemoryRouter>,
    )
    expect(await screen.findByText('Explore connections')).toBeInTheDocument()
    expect(screen.getByText('Open full study →')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: /Motivates.*Multi-horizon 63s scaling/i }))
    expect(screen.getByRole('heading', { name: 'Multi-horizon 63s scaling' })).toBeInTheDocument()
    expect(container.textContent).not.toMatch(/sample data|\b(calm|quiet day|elevated|stressed)\b/i)
  })
})

import { describe, it, expect, vi, beforeEach } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'

vi.mock('react-router-dom', async () => vi.importActual('react-router-dom'))

const ALL_ITEMS = [
  { id: 'pit:H01', category: 'directional_hypothesis', title: 'H01: short-term reversal (5d)', hypothesis: 'Prior 5d losers outperform.', status: 'unsupported', dataset: 'pit_v4', horizon_sessions: 5, metrics: { rank_ic: 0.0181, p_holm: 1.0 }, limitations: ['Failed Holm gate.'], source_ref: 'alpha-engine:pit-findings:H01', methodology: 'Walk-forward rank IC.' },
  { id: 'discovery:vol_vix25', category: 'empirical_discovery', title: 'High VIX sessions precede wider 5-session moves.', hypothesis: 'High VIX sessions precede wider 5-session moves.', status: 'supported', dataset: 'sandbox_v1', horizon_sessions: 5, metrics: { t_nw: 7.63, p_holm: 0.0001 }, limitations: ['Macro sandbox only.'], source_ref: 'alpha-engine:discovery:vol_vix25', methodology: 'Newey-West test.' },
]

const getMock = vi.fn(async (path) => {
  const p = String(path || '')
  if (p.startsWith('/alpha-engine/public/library')) {
    const qs = new URLSearchParams(p.split('?')[1] || '')
    const st = qs.get('status')
    const q = (qs.get('q') || '').toLowerCase()
    const items = ALL_ITEMS.filter((i) => (!st || (st === 'negative_or_inconclusive' ? i.status === 'unsupported' : i.status === st)) && (!q || i.title.toLowerCase().includes(q)))
    return {
      contract: 'alpha-engine-research-library/v1',
      universe_total: ALL_ITEMS.length,
      total: items.length,
      facets: { negative_or_inconclusive: 1, by_status: { supported: 1, unsupported: 1 }, by_category: { directional_hypothesis: 1, empirical_discovery: 1 } },
      governance: { holdout_used: false },
      items,
    }
  }
  if (p === '/alpha-engine/public/evidence') {
    return {
      contract: 'alpha-engine-evidence/v1', session: '2026-12-07', limitations: ['Six months of stock data are locked.'],
      holdoutGovernance: { lock_from: '2026-05-28', policy: 'rolling_monthly_single_use', agent_holdout_access: 'forbidden', spent_periods: [] },
      findings: [{ id: 'pit:H01', category: 'directional_hypothesis', title: 'H01 short-term reversal', horizon_sessions: 5, sample: { nonoverlapping_dates: 88 }, metrics: { rank_ic: 0.018, min_detectable_ic_80pct_power: 0.054, p_holm: 1 } }],
    }
  }
  return {}
})

vi.mock('../../../api/client', () => ({ get: (...args) => getMock(...args) }))

const { default: LibraryTab } = await import('../LibraryTab')

describe('LibraryTab', () => {
  beforeEach(() => getMock.mockClear())

  it('searches records, supports negative/inconclusive filter, and expands methodology drawer', async () => {
    const { container } = render(
      <MemoryRouter initialEntries={['/alpha-engine/library']}>
        <Routes>
          <Route path="/alpha-engine/library" element={<LibraryTab />} />
        </Routes>
      </MemoryRouter>,
    )
    expect(await screen.findByRole('heading', { name: 'Research' })).toBeInTheDocument()
    // topic counts come from the facets; no links to the retired graph or pipeline pages
    expect(screen.getByRole('option', { name: 'Directional tests (1)' })).toBeInTheDocument()
    expect(container.querySelector('a[href="/alpha-engine/graph"], a[href="/alpha-engine/experiments"]')).toBeNull()
    // lab rules and the directional-test table moved here from Evidence
    expect(await screen.findByText('Lab rules, directional tests and data quality')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'H01 short-term reversal' })).toHaveAttribute('href', '/alpha-engine/records/pit%3AH01')
    expect(screen.getByText(/Unseen-data lock from 2026-05-28/)).toBeInTheDocument()
    expect(screen.getByText('H01: short-term reversal (5d)')).toBeInTheDocument()
    expect(screen.getByText('High VIX sessions precede wider 5-session moves.')).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: /Negative & Inconclusive/ }))
    expect(await screen.findByText('H01: short-term reversal (5d)')).toBeInTheDocument()
    expect(screen.queryByText('High VIX sessions precede wider 5-session moves.')).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: 'Method & limits' }))
    expect(screen.getByText('Walk-forward rank IC.')).toBeInTheDocument()
    expect(container.textContent).not.toMatch(/sample data|\b(calm|quiet day|elevated|stressed)\b/i)
  })
})

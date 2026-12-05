import { describe, it, expect, vi, beforeEach } from 'vitest'
import { fireEvent, render, screen, within } from '@testing-library/react'
import { MemoryRouter, Routes, Route } from 'react-router-dom'

vi.mock('react-router-dom', async () => vi.importActual('react-router-dom'))
vi.mock('../../../app/AuthProvider', () => ({ useAuth: () => ({ user: null }) }))

const api = { fail: new Set() }
vi.mock('../../../api/client', () => ({ get: vi.fn((path) => respond(path)) }))

const ACC = { session: '2026-12-04', target: 0.8, live: [], backtest: [] }
const EVIDENCE = {
  contract: 'alpha-engine-research-knowledge/v1',
  session: '2026-12-04',
  fallback: null,
  summary: {
    total_findings: 3,
    directional_hypotheses_tested: 16,
    directional_hypotheses_supported: 0,
    base_rate_cells: 404,
    base_rate_std_dispersion_differences: 41,
  },
  findings: [
    {
      id: 'pit:H01',
      category: 'directional_hypothesis',
      title: 'H01: short-term reversal (5d)',
      status: 'unsupported',
      evidence_kind: 'historical_simulation',
      horizon_sessions: 5,
      sample: { nonoverlapping_dates: 88 },
      metrics: { rank_ic: 0.018, min_detectable_ic_80pct_power: 0.054, p_holm: 1.0 },
      limitations: ['Failed Holm-Bonferroni gate.'],
    },
    {
      id: 'range:pit_5s',
      category: 'price_range',
      title: 'Out-of-universe 5-session 80% price range calibration',
      status: 'calibration',
      evidence_kind: 'historical_simulation',
      horizon_sessions: 5,
      sample: { n: 73914, dates: 74 },
      metrics: { coverage80: 0.791 },
      limitations: ['Measures move-size uncertainty calibration, not directional edge.'],
    },
    {
      id: 'closed:fm_zero_shot:closed',
      category: 'closed_path',
      title: 'Closed path: fm_zero_shot:closed',
      status: 'closed',
      evidence_kind: 'historical_simulation',
      sample: { family: 'fm_zero_shot', lane: 'any' },
      metrics: {},
      limitations: ['Chronos-Bolt zero-shot worse than price_range/v2.'],
    },
  ],
  calibratedRanges: {
    out_of_universe_simulation: { '5 sessions': { coverage80: 0.791, n: 73914 } },
  },
  baseRates: {
    table_as_of: '2026-05-27',
    dataset: 'pit_v4',
    cells: 404,
    cells_with_enough_episodes: 80,
    cells_differ_from_normal: 0,
    cells_std_spread_differs: 41,
    notable_dispersion_cells: [
      {
        view: 'full',
        cell: 'move1=-1..1|volst=low|dhigh=>=0.95|mkt=<15',
        horizon: 5,
        episodes: 62,
        std_spread_ratio: 0.81,
        std_spread_label: 'less than its usual range',
      },
    ],
  },
  regime: { regime: 'risk_off' },
  marketState: { vixClose: 21.7 },
  closedPaths: [
    { id: 'fm_zero_shot:closed', reason: 'Chronos-Bolt zero-shot worse than price_range/v2.' },
  ],
  holdoutGovernance: {
    policy: 'rolling_monthly_single_use',
    lock_from: '2026-05-28',
    agent_holdout_access: 'forbidden',
    spent_periods: [{ period: '2026-05-28..2026-11-30', scenario_id: 'state_cluster_range5' }],
  },
  familyTrials: [{ family: 'base_rates', trials: 1616 }],
  dataQuality: { source: 'Polygon grouped daily', sessions: 500, first: '2024-11-29', last: '2026-11-27', missing_sessions_vs_independent_calendar: 0, delisted_in_window: 1133 },
  limitations: ['Directional edge is currently unsupported.'],
}

function respond(path) {
  const key = path.split('?')[0]
  if (api.fail.has(key)) return Promise.reject(Object.assign(new Error('HTTP 503'), { status: 503 }))
  if (key === '/alpha-engine/public/accuracy') return Promise.resolve(ACC)
  if (key === '/alpha-engine/public/evidence') return Promise.resolve(EVIDENCE)
  return Promise.reject(Object.assign(new Error('HTTP 404'), { status: 404 }))
}

const { default: Layout } = await import('../AlphaEngineLayout')
const { default: EvidenceTab } = await import('../EvidenceTab')

function renderEvidence() {
  return render(
    <MemoryRouter initialEntries={['/alpha-engine/evidence']}>
      <Routes>
        <Route path="/alpha-engine" element={<Layout />}>
          <Route path="evidence" element={<EvidenceTab />} />
        </Route>
      </Routes>
    </MemoryRouter>,
  )
}

beforeEach(() => {
  api.fail = new Set()
})

describe('EvidenceTab', () => {
  it('renders quantitative evidence, base rates, holdout governance, and filters cleanly', async () => {
    const { container } = renderEvidence()
    expect(await screen.findByText("What does Alpha Engine's quantitative evidence actually establish?")).toBeInTheDocument()
    expect(screen.getAllByText('0 / 16').length).toBeGreaterThanOrEqual(1)
    expect(screen.getByText('79.1%')).toBeInTheDocument()
    expect(screen.getByText('404')).toBeInTheDocument()
    expect(screen.getByText('VIX 21.7')).toBeInTheDocument()
    const explorer = container.querySelector('#evidence-explorer')
    expect(within(explorer).getByText('H01: short-term reversal (5d)')).toBeInTheDocument()
    expect(within(explorer).getByText('Out-of-universe 5-session 80% price range calibration')).toBeInTheDocument()
    expect(screen.getByText(/state_cluster_range5/)).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Price ranges' }))
    expect(within(explorer).getByText('Out-of-universe 5-session 80% price range calibration')).toBeInTheDocument()
    expect(within(explorer).queryByText('H01: short-term reversal (5d)')).toBeNull()

    expect(container.textContent).not.toMatch(/sample data|\b(calm|quiet day|elevated|stressed)\b/i)
  })

  it('hides cleanly when /api/alpha-engine/public/evidence fails', async () => {
    api.fail.add('/alpha-engine/public/evidence')
    const { container } = renderEvidence()
    await screen.findByText('Prices up to Dec 4')
    expect(container.querySelector('#evidence-explorer')).toBeNull()
  })
})

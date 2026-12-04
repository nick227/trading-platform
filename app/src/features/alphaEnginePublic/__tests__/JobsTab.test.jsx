import { describe, it, expect, vi } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'

vi.mock('react-router-dom', async () => vi.importActual('react-router-dom'))

const SUMMARY = {
  lifecycle: { market_session: '2026-12-01', complete: false, stages: {
    market_data: { attempts: 0, last_state: null, last_finished_at: null },
    ranges: { attempts: 1, last_state: 'succeeded', last_finished_at: '2026-12-01T22:13:36Z' } } },
  price_range_forecasts: { historical_simulation: [{ horizon_sessions: 5, coverage80: 0.792, test_dates: 51 }] },
}
const TASKS = { tasks: [
  { id: 'market_data', schedule: 'daily after 22:00 UTC', last_run: '2026-12-01T22:03:21Z', last_result: 'succeeded', total_runs: 5, dataset_status: 'current', enabled: true },
  { id: 'optimizer', schedule: 'every 5s', last_run: '2026-04-09T17:36:33Z', last_result: 'failed', total_runs: 36, dataset_status: 'stale', enabled: true },
] }
const RUN = {
  market_data: { runs: { rows: [{ market_session: '2026-11-30', state: 'succeeded', started_at: '2026-12-01T22:00:39Z', finished_at: '2026-12-01T22:03:21Z',
    summary: { budget: { free_mb: 3718, floor_mb: 3328, allowed_growth_mb: 390 }, freshness: { tiers: { active: { coverage: 0.9929 }, broad: { coverage: 0.9673 }, macro: { coverage: 1 } } } } }] },
    status_file: { state: 'partial', errors: ['MMC'] } },
  live_bars: { task: { last_run: '2026-12-01T22:05:40Z', last_result: 'succeeded' }, runs: { rows: [] } },
  ranges: { runs: { rows: [{ market_session: '2026-12-01', state: 'succeeded', started_at: '2026-12-01T22:13:33Z', finished_at: '2026-12-01T22:13:36Z' }] },
    status_file: { state: 'succeeded', evaluated: { evaluated: 0, pending: 1112 }, tickers: 139 } },
}
vi.mock('../../../api/client', () => ({
  get: vi.fn((path) => {
    const m = path.match(/^\/alpha-engine\/console\/tasks\/(.+)$/)
    if (m) return RUN[m[1]] ? Promise.resolve(RUN[m[1]]) : Promise.reject(new Error('404'))
    if (path.endsWith('/summary')) return Promise.resolve(SUMMARY)
    if (path.endsWith('/tasks')) return Promise.resolve(TASKS)
    if (path.endsWith('/market')) return Promise.resolve({ prices: { dataset_status: 'current', as_of: '2026-12-01', total: 4879 } })
    return Promise.resolve({})
  }),
}))

const { default: JobsTab } = await import('../JobsTab')

describe('Jobs tab', () => {
  it('reports the engine cycle status, a Prices session behind, disk room, and groups old jobs', async () => {
    render(<MemoryRouter><JobsTab /></MemoryRouter>)
    expect(await screen.findByText('Did last night\'s run work?')).toBeInTheDocument()
    expect(await screen.findByText('Partly')).toBeInTheDocument()
    expect(await screen.findByText(/Prices downloaded were for Nov 30/)).toBeInTheDocument()
    expect(screen.getByText(/one trading day behind/)).toBeInTheDocument()
    expect(screen.getByText('390 MB')).toBeInTheDocument()
    expect(await screen.findByText(/Old jobs TradeLoom no longer uses \(1\), 1 still switched on/)).toBeInTheDocument()
    expect(screen.queryByText(/5 of 5/)).toBeNull()
  })
})

describe('Jobs tab: job detail', () => {
  it('opening a job loads its run history and status file', async () => {
    const { container } = render(<MemoryRouter><JobsTab /></MemoryRouter>)
    await screen.findByText(/Old jobs TradeLoom no longer uses/)
    const card = container.querySelector('.aep-job')
    card.open = true
    fireEvent(card, new Event('toggle'))
    expect(await screen.findByText('Recent runs (1)')).toBeInTheDocument()
    expect(screen.getByText(/Problems in the last report: MMC/)).toBeInTheDocument()
    expect(screen.getAllByText(/2 min 42 s/).length).toBeGreaterThan(0)
  })
})

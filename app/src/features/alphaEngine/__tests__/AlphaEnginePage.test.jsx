import { describe, expect, it, vi, beforeEach } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import AlphaEnginePage from '../AlphaEnginePage'

vi.mock('react-router-dom', async () => vi.importActual('react-router-dom'))
vi.mock('../../../api/client', () => ({ get: vi.fn() }))

import { get } from '../../../api/client'

const SUMMARY = {
  computed_at: '2026-12-02T01:20:00+00:00',
  lifecycle: {
    market_session: '2026-12-01', complete: true,
    stages: {
      market_data: { succeeded: false, attempts: 0, last_state: null, last_finished_at: null },
      discovery: { succeeded: true, attempts: 1, last_state: 'succeeded', last_finished_at: '2026-12-01T22:13:30+00:00' },
      ranges: { succeeded: true, attempts: 1, last_state: 'succeeded', last_finished_at: '2026-12-01T22:13:36+00:00' },
      evaluation: { succeeded: true, attempts: 1, last_state: 'succeeded', last_finished_at: '2026-12-01T22:13:37+00:00' },
    },
  },
  price_range_forecasts: {
    historical_simulation: [{ horizon_sessions: 5, evidence: 'historical_simulation', coverage80: 0.792, coverage80_ci95: [0.705, 0.806], forecasts: 6295, status: 'calibrated' }],
    forward: [],
  },
  // fields the console must no longer show
  strategy_effectiveness: { rows: [{ label: 'should not render' }] },
  prediction_accuracy: { rows: [{ label: 'should not render' }] },
  ml: { models: [{ name: 'should not render' }] },
}

function reply(path) {
  if (path.endsWith('/summary')) return Promise.resolve(SUMMARY)
  if (path.endsWith('/market')) return Promise.resolve({ prices: { as_of: '2026-12-01T00:00:00+00:00' } })
  if (path.endsWith('/foundation')) return Promise.resolve({ health: { prices: { fresh: 153, expected: 154, ratio: 0.9935 } } })
  return Promise.reject(new Error('unexpected ' + path))
}

const renderConsole = () => render(<MemoryRouter><AlphaEnginePage /></MemoryRouter>)

describe('admin engine console', () => {
  beforeEach(() => { get.mockReset() })

  it('shows exactly three panels: pipeline health, range coverage, research ledger', async () => {
    get.mockImplementation(reply)
    renderConsole()
    const panels = await screen.findAllByRole('region')
    expect(panels.map((p) => p.getAttribute('aria-label'))).toEqual(['Pipeline health', 'Range coverage', 'Research ledger'])
    expect(await screen.findByText('Last nightly run complete')).toBeInTheDocument()
    expect(screen.getByText('run by the scheduler')).toBeInTheDocument()
    expect(screen.getByText('153 of 154 (99.4%)')).toBeInTheDocument()
    const coverage = screen.getByRole('region', { name: 'Range coverage' })
    expect(within(coverage).getByText('79.2%')).toBeInTheDocument()
    expect(within(coverage).getByText(/No live coverage yet/)).toBeInTheDocument()
    expect(within(coverage).getByText('Big move (2.5× usual or more)')).toBeInTheDocument()
    expect(within(coverage).getByText('Not started')).toBeInTheDocument()
    const ledger = screen.getByRole('region', { name: 'Research ledger' })
    expect(within(ledger).getByText('Wider ranges after big moves')).toBeInTheDocument()
    expect(within(ledger).getAllByText('Passed').length).toBe(1)
  })

  it('no longer renders strategy accuracy, effectiveness, discovery, calibration tables or the ML inventory', async () => {
    get.mockImplementation(reply)
    renderConsole()
    await screen.findByText('Last nightly run complete')
    expect(screen.queryByText('should not render')).toBeNull()
    for (const gone of [/strategy effectiveness/i, /discovery group/i, /stored accuracy/i, /model inventory/i, /score rows/i]) {
      expect(screen.queryByText(gone)).toBeNull()
    }
    expect(get.mock.calls.map(([p]) => p).sort()).toEqual(
      ['/alpha-engine/console/foundation', '/alpha-engine/console/market', '/alpha-engine/console/summary', '/alpha-engine/console/summary'])
  })

  it('keeps each panel independent when a read fails', async () => {
    get.mockImplementation((path) => (path.endsWith('/summary') ? Promise.reject(new Error('down')) : reply(path)))
    renderConsole()
    expect((await screen.findAllByText('Not available from the engine right now.')).length).toBe(2)
    expect(screen.getByRole('region', { name: 'Research ledger' })).toHaveTextContent('Wider ranges after big moves')
  })
})

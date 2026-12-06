import { describe, it, expect, vi, afterEach } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import * as api from '../researchApi'
import * as ae from '../../alphaEnginePublic/data'
import AccuracyPage from '../AccuracyPage'

vi.mock('react-router-dom', async () => vi.importActual('react-router-dom'))
afterEach(() => vi.restoreAllMocks())
const AE = {
  session: '2026-12-04', target: 0.8, liveScoring: { scored: 278, waiting: 1824 },
  backtest: [{ horizonSessions: 5, coverage80: 0.8015, ci95: [0.7701, 0.8345], forecasts: 6892, testWindow: ['2025-12-02', '2026-12-03'], meanWidth80Pct: 0.1222, status: 'calibrated' }],
  live: [{ horizonSessions: 5, coverage80: 0.8633, ci95: [0.8633, 0.8633], forecasts: 139, testWindow: null, status: 'insufficient_forward_history (1 < 20 forecast dates)' }]
}
const blank = { checked: 0, awaiting: 0, passed: 0, missed: 0, ungradeable: 0, unchecked: 0, corrections: 0, retractions: 0, invalidated: 0, findings: 0 }
const OURS = {
  gradingAvailable: false, totals: { checked: 2, passed: 1, missed: 0, awaiting: 1 },
  analysts: [{ handle: 'victor', name: 'Victor', ...blank, checked: 2, passed: 1, awaiting: 1, unchecked: 2, corrections: 1, findings: 1 }, { handle: 'maya', name: 'Maya', ...blank }],
  expectations: [{ id: 'x1', author: { handle: 'victor', name: 'Victor' }, symbol: 'QQQ', closes: '2026-12-11', expectation: 'QQQ closes inside 500–540.', check: { symbol: 'QQQ', lower: 500, upper: 540 }, grade: { result: 'pass', observedClose: 520 } }]
}

describe('AccuracyPage', () => {
  it('shows range calibration against the target and each analyst’s graded record', async () => {
    vi.spyOn(api, 'getAccuracy').mockResolvedValue(OURS)
    vi.spyOn(ae, 'loadAccuracy').mockResolvedValue(AE)
    render(<MemoryRouter><AccuracyPage /></MemoryRouter>)
    expect(await screen.findByText(/week-ahead 80% ranges tested out of sample/)).toBeTruthy()
    expect(screen.getByRole('img', { name: 'Week ahead, backtest: 80.2% of 6,892 ranges held (95% interval 77.0% to 83.5%), target 80%' })).toBeTruthy()
    expect(within(screen.getByTestId('calib-live-5')).getByText(/Too early to judge/)).toBeTruthy()
    expect(screen.getByText(/278 ranges scored, 1,824 still open/)).toBeTruthy()

    expect(await screen.findByLabelText('1 passed, 0 missed, 1 awaiting a grade')).toBeTruthy()
    const maya = screen.getByRole('row', { name: /Maya/ })
    expect(within(maya).getByText('None yet')).toBeTruthy()
    expect(screen.getByRole('img', { name: /Victor's expectation for QQQ: 80% range 500.0 to 540.0, closed at 520.0 \(inside\)/ })).toBeTruthy()
  })

  it('says so when Alpha Engine is unavailable', async () => {
    vi.spyOn(api, 'getAccuracy').mockResolvedValue({ ...OURS, expectations: [], totals: { checked: 0, passed: 0, missed: 0, awaiting: 0 } })
    vi.spyOn(ae, 'loadAccuracy').mockRejectedValue(new Error('down'))
    render(<MemoryRouter><AccuracyPage /></MemoryRouter>)
    expect(await screen.findByText('Alpha Engine’s range accuracy is unavailable right now.')).toBeTruthy()
    expect(await screen.findByText(/No analyst has published a range that Alpha Engine can grade yet/)).toBeTruthy()
  })
})

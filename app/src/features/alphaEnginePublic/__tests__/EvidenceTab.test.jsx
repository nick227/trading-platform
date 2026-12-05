import { describe, it, expect, vi } from 'vitest'
import { render, screen, fireEvent, within } from '@testing-library/react'

vi.mock('../../../app/AuthProvider', () => ({ useAuth: () => ({ user: null }) }))
const prov = { source: 'alpha_engine', contract: 'pit_findings' }
const ENGINE = {
  asOfSession: '2026-12-04', contract: 'research-console-summary/v1', gaps: [{ metric: 'verified_headline', reason: 'none passed' }],
  directional: { kind: 'directional_status', evidenceClass: 'absent', data: { validated: 0, rule: 'forward evidence only' } },
  validated: [],
  experiment: { kind: 'experiment', evidenceClass: 'rejected', provenance: { ...prov, dataset: 'Polygon grouped daily' },
    data: { tests: 2, supported: 0, registered: '2026-11-29', panel: { first: '2025-02-27', last: '2026-11-27', names_per_date: 1000 }, note: 'every test is reported' } },
  hypotheses: [
    { id: 'a', kind: 'registered_hypothesis', evidenceClass: 'rejected', horizonSessions: 5, provenance: prov,
      data: { hypothesisId: 'H01', name: 'short-term reversal (5d)', rankIc: 0.018, tStat: 0.94, pHolm: 1, minDetectableIc: 0.054 } },
    { id: 'b', kind: 'registered_hypothesis', evidenceClass: 'rejected', horizonSessions: 21, provenance: prov,
      data: { hypothesisId: 'H04', name: '12-1 momentum', rankIc: -0.01, tStat: -0.3, pHolm: 1, minDetectableIc: 0.09 } },
  ],
  rangeReliability: [
    { kind: 'range_reliability', evidenceClass: 'measured', horizonSessions: 5, data: { track: 'historical_simulation', coverage80: 0.8015 } },
    { kind: 'range_reliability', evidenceClass: 'measured', horizonSessions: 5, data: { track: 'forward', coverage80: 0.863, status: 'insufficient_forward_history (1 < 20 forecast dates)' } },
  ],
  counts: { absent: 1, rejected: 3, measured: 2 },
}
const AAPL = { symbol: 'AAPL', asOfSession: '2026-12-04', items: [
  { kind: 'calibrated_range', horizonSessions: 5, evidenceClass: 'measured', data: { lower80: 329.69, upper80: 363.92 } },
  { kind: 'regime', evidenceClass: 'descriptive', data: { regime: 'risk_on' } },
  { kind: 'directional_status', evidenceClass: 'absent', data: { status: 'none_validated' } },
  { kind: 'base_rate', evidenceClass: 'measured', data: { view: 'move1', horizons: [{ horizonSessions: 5, episodes: 61, label: 'no reliable difference', pctUp: 0.528 }] } },
] }
vi.mock('../../../api/client', () => ({
  get: vi.fn((path) => {
    if (path === '/research-evidence/engine') return Promise.resolve(ENGINE)
    if (path === '/research-evidence/symbol/AAPL') return Promise.resolve(AAPL)
    return Promise.reject(Object.assign(new Error('HTTP 404'), { status: 404 }))
  })
}))
const { default: EvidenceTab } = await import('../EvidenceTab')
const { tabsFor } = await import('../AlphaEngineLayout')

describe('Alpha Engine evidence tab', () => {
  it('leads with the absence of a proven direction signal and lists every tested idea', async () => {
    render(<EvidenceTab />)
    expect(await screen.findByText('0 proven')).toBeTruthy()
    expect(screen.getByText(/No direction signal has passed; 2 tested ideas showed no edge/)).toBeTruthy()
    const ideas = screen.getByTestId('evidence-ideas')
    expect(within(ideas).getByText("Last week's losers bounce back")).toBeTruthy()
    expect(within(ideas).getAllByText('No edge')).toHaveLength(2)
    expect(screen.getByText('80.2%')).toBeTruthy()
    expect(screen.getByText('too early to judge')).toBeTruthy()
  })

  it('looks up one stock and says when the engine has nothing', async () => {
    render(<EvidenceTab />)
    const input = await screen.findByPlaceholderText(/Ticker/)
    fireEvent.change(input, { target: { value: 'aapl' } })
    fireEvent.click(screen.getByText('Show evidence'))
    const box = await screen.findByTestId('evidence-symbol')
    expect(within(box).getByText('$329.69 – $363.92')).toBeTruthy()
    expect(within(box).getByText('No proven signal')).toBeTruthy()
    expect(within(box).getByText(/61 similar past situations/)).toBeTruthy()
    fireEvent.change(input, { target: { value: 'ZZZ' } })
    fireEvent.click(screen.getByText('Show evidence'))
    expect(await screen.findByText(/no evidence for ZZZ/)).toBeTruthy()
  })

  it('is a public tab', () => {
    expect(tabsFor(null).map((t) => t.label)).toContain('Evidence')
  })
})

import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import { MemoryRouter, Routes, Route } from 'react-router-dom'

vi.mock('react-router-dom', async () => vi.importActual('react-router-dom'))
let auth = { user: null }
vi.mock('../../../app/AuthProvider', () => ({ useAuth: () => auth }))
const api = { fail: new Set() }
vi.mock('../../../api/client', () => ({ get: vi.fn((path) => respond(path)) }))

const ACC = { session: '2026-12-01', target: 0.8, live: [], liveScoring: { scored: 0, waiting: 1112 }, backtest: [
  { horizonSessions: 5, coverage80: 0.792, ci95: [0.705, 0.806], testDates: 51, forecasts: 6295, coverage50: 0.49, meanWidth80Pct: 0.124, testWindow: ['2025-11-26', '2026-11-30'] },
  { horizonSessions: 21, coverage80: 0.748, ci95: [0.59, 0.80], testDates: 12, forecasts: 1264 }] }
const SUMMARY = {
  headline: { status: 'no_verified_result', items: [], rule: 'forward evidence only: n >= 30' },
  latest_findings: [{ kind: 'lifecycle', as_of: '2026-12-01', verified: null, finding: 'research cycle for 2026-12-01 incomplete' }],
  research_lab: { registered: '2026-11-29', tests: 2, supported: [], note: 'every registered test is reported, pass or fail',
    hypotheses: [{ id: 'H01', name: 'short-term reversal (5d)', horizon_sessions: 5, nonoverlapping_dates: 88, rank_ic: 0.018, min_detectable_ic_80pct_power: 0.054, p_holm: 1, supported: false }] },
  research_publication: { strategy: 'trend_momentum_v1', verdict: 'no_proven_edge', holdout_hit_rate: 0.479, baseline_always_up: 0.494, holdout_signals: 595 },
  strongest_experimental: [{ label: 'discovery:balance_sheet_survivor 1s', n: 50, hit_rate: 0.68, baseline_always_up: 0.43, edge_vs_baseline: 0.25, evidence: 'forward', validation: 'insufficient_independent_periods (1 < 15)' }],
  unavailable: [{ metric: 'verified_headline', reason: 'no forward result or publication has passed validation yet' }],
}

function respond(path) {
  const key = path.split('?')[0]
  if (api.fail.has(key)) return Promise.reject(Object.assign(new Error('HTTP 503'), { status: 503 }))
  if (key === '/alpha-engine/public/accuracy') return Promise.resolve(ACC)
  if (key === '/alpha-engine/console/summary') return Promise.resolve(SUMMARY)
  return Promise.reject(Object.assign(new Error('HTTP 404'), { status: 404 }))
}

const { default: Layout } = await import('../AlphaEngineLayout')
const { default: PotionsTab } = await import('../PotionsTab')
const { default: FindingsTab } = await import('../FindingsTab')
const { default: AccuracyTab } = await import('../AccuracyTab')

function renderAt(path) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/alpha-engine" element={<Layout />}>
          <Route index element={<PotionsTab />} />
          <Route path="potions" element={<PotionsTab />} />
          <Route path="findings" element={<FindingsTab />} />
          <Route path="accuracy" element={<AccuracyTab />} />
        </Route>
      </Routes>
    </MemoryRouter>,
  )
}
const tabs = () => within(screen.getByRole('navigation', { name: 'Alpha Engine' })).getAllByRole('link').map((t) => t.textContent)

beforeEach(() => { auth = { user: null }; api.fail = new Set() })

describe('/alpha-engine tabs', () => {
  it('everyone: Overview, Library, Experiments, Graph, Analogs, Horizons, Fundamentals, Macro, Evaluation, Evidence, Potions, and Accuracy', () => {
    renderAt('/alpha-engine')
    expect(tabs()).toEqual(['Overview', 'Library', 'Experiments', 'Graph', 'Analogs', 'Horizons', 'Fundamentals', 'Macro', 'Evaluation', 'Evidence', 'Potions', 'Accuracy'])
  })

  it('admins: Jobs, Findings, and Overview first', () => {
    auth = { user: { id: 'a', role: 'admin' } }
    renderAt('/alpha-engine/accuracy')
    expect(tabs()).toEqual(['Jobs', 'Findings', 'Overview', 'Library', 'Experiments', 'Graph', 'Analogs', 'Horizons', 'Fundamentals', 'Macro', 'Evaluation', 'Evidence', 'Potions', 'Accuracy'])
  })
})

describe('Potions', () => {
  it('shelves potions by status with ingredients and results', async () => {
    renderAt('/alpha-engine')
    expect(await screen.findByText('Which recipes does the engine use?')).toBeInTheDocument()
    expect(screen.getByText('2 in use')).toBeInTheDocument()
    expect(screen.getByText('In use', { selector: 'h2' })).toBeInTheDocument()
    expect(screen.getByText('Rejected', { selector: 'h2' })).toBeInTheDocument()
    expect(screen.getAllByText('Wikipedia attention').length).toBeGreaterThan(0)
    expect(screen.getByText('Wider after big moves', { selector: 'h3' })).toBeInTheDocument()
    expect(screen.getByText("How big today's move was")).toBeInTheDocument()
    expect(screen.queryByText('Next')).toBeNull()
  })

  it('admins also see the next step and when it is due', async () => {
    auth = { user: { id: 'a', role: 'admin' } }
    renderAt('/alpha-engine/potions')
    expect((await screen.findAllByText('Next')).length).toBeGreaterThan(0)
    expect(screen.getByText(/Due about March 2027/)).toBeInTheDocument()
  })
})

describe('Findings', () => {
  it('leads with verified results and shows every test, the publication and unvalidated results with reasons', async () => {
    auth = { user: { id: 'a', role: 'admin' } }
    renderAt('/alpha-engine/findings')
    expect(await screen.findByText('Has the engine found anything reliable?')).toBeInTheDocument()
    expect(screen.getByText(/proven ways to pick winning stocks/)).toBeInTheDocument()
    expect(screen.getAllByText('short-term reversal (5d)').length).toBeGreaterThan(0)
    expect(screen.getByText('No edge', { selector: 'dd' })).toBeInTheDocument()
    expect(screen.getByText(/Needs 15 test periods, has 1/)).toBeInTheDocument()
    expect(screen.getByText("Nothing has passed the engine's checks yet.")).toBeInTheDocument()
  })

  it('renders nothing when the engine is down', async () => {
    auth = { user: { id: 'a', role: 'admin' } }
    api.fail.add('/alpha-engine/console/summary')
    const { container } = renderAt('/alpha-engine/findings')
    await screen.findByText('Prices up to Dec 1')
    expect(container.querySelector('#ideas')).toBeNull()
  })
})

describe('Accuracy', () => {
  it('accuracy: weekly leads with test dates; live backlog; by move size', async () => {
    renderAt('/alpha-engine/accuracy')
    expect(await screen.findByText('How often are the ranges right?')).toBeInTheDocument()
    expect(screen.getByText('79%')).toBeInTheDocument()
    expect(screen.getByText(/Checked on 51 weeks/)).toBeInTheDocument()
    expect(screen.getByText('1,112')).toBeInTheDocument()
  })

  it('accuracy hides when the engine is down', async () => {
    api.fail.add('/alpha-engine/public/accuracy')
    renderAt('/alpha-engine/accuracy')
    expect(await screen.findByText('After big moves')).toBeInTheDocument()
    expect(screen.queryByText('How often are the ranges right?')).toBeNull()
  })


  it('no sample data and no judgement labels', async () => {
    const { container } = renderAt('/alpha-engine')
    await screen.findByText('2 in use')
    expect(container.textContent).not.toMatch(/sample data|\b(calm|quiet day|elevated|stressed)\b/i)
  })
})

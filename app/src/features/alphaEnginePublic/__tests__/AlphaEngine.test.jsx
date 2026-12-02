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
  strongest_experimental: [{ label: 'discovery:balance_sheet_survivor 1s', n: 50, hit_rate: 0.68, baseline_always_up: 0.43, evidence: 'forward', validation: 'insufficient_independent_periods (1 < 15)' }],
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
const { default: ResearchTab } = await import('../ResearchTab')

function renderAt(path) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/alpha-engine" element={<Layout />}>
          <Route index element={<PotionsTab />} />
          <Route path="potions" element={<PotionsTab />} />
          <Route path="findings" element={<FindingsTab />} />
          <Route path="accuracy" element={<AccuracyTab />} />
          <Route path="research" element={<ResearchTab />} />
        </Route>
      </Routes>
    </MemoryRouter>,
  )
}
const tabs = () => within(screen.getByRole('navigation', { name: 'Alpha Engine' })).getAllByRole('link').map((t) => t.textContent)

beforeEach(() => { auth = { user: null }; api.fail = new Set() })

describe('/alpha-engine tabs', () => {
  it('everyone: Potions, Accuracy, Research; no My stocks or Stock lookup', () => {
    renderAt('/alpha-engine')
    expect(tabs()).toEqual(['Potions', 'Accuracy', 'Research'])
  })

  it('admins: Jobs and Findings first', () => {
    auth = { user: { id: 'a', role: 'admin' } }
    renderAt('/alpha-engine/research')
    expect(tabs()).toEqual(['Jobs', 'Findings', 'Potions', 'Accuracy', 'Research'])
  })
})

describe('Potions', () => {
  it('shelves potions by status with ingredients and results', async () => {
    renderAt('/alpha-engine')
    expect(await screen.findByText('Potions in use')).toBeInTheDocument()
    expect(screen.getByText('On the shelf')).toBeInTheDocument()
    expect(screen.getByText('Ready to serve')).toBeInTheDocument()
    expect(screen.getByText('Wider after big moves')).toBeInTheDocument()
    expect(screen.getByText("Today's move ÷ the stock's average daily move")).toBeInTheDocument()
    expect(screen.queryByText('Next step')).toBeNull()
  })

  it('admins also see method, next step and decision due', async () => {
    auth = { user: { id: 'a', role: 'admin' } }
    renderAt('/alpha-engine/potions')
    expect((await screen.findAllByText('Next step')).length).toBeGreaterThan(0)
    expect(screen.getByText('price_range/v2-cluster/v1')).toBeInTheDocument()
    expect(screen.getByText('about March 2027')).toBeInTheDocument()
  })
})

describe('Findings', () => {
  it('leads with verified results and shows every test, the publication and unvalidated results with reasons', async () => {
    auth = { user: { id: 'a', role: 'admin' } }
    renderAt('/alpha-engine/findings')
    expect(await screen.findByText('Results that passed the engine\'s validation rule')).toBeInTheDocument()
    expect(screen.getByText('research cycle for 2026-12-01 incomplete')).toBeInTheDocument()
    expect(screen.getByText('short-term reversal (5d)')).toBeInTheDocument()
    expect(screen.getByText('no proven edge')).toBeInTheDocument()
    expect(screen.getByText('insufficient independent periods (1 < 15)')).toBeInTheDocument()
    expect(screen.getByText('no forward result or publication has passed validation yet')).toBeInTheDocument()
  })

  it('renders nothing when the engine is down', async () => {
    auth = { user: { id: 'a', role: 'admin' } }
    api.fail.add('/alpha-engine/console/summary')
    const { container } = renderAt('/alpha-engine/findings')
    await screen.findByText('Prices through 2026-12-01')
    expect(container.querySelector('#headline')).toBeNull()
  })
})

describe('Accuracy and Research', () => {
  it('accuracy: weekly leads with test dates; live backlog; by move size', async () => {
    renderAt('/alpha-engine/accuracy')
    expect(await screen.findByText('79.2%')).toBeInTheDocument()
    expect(screen.getByText(/51 test dates/)).toBeInTheDocument()
    expect(screen.getByText('1,112')).toBeInTheDocument()
  })

  it('accuracy hides when the engine is down', async () => {
    api.fail.add('/alpha-engine/public/accuracy')
    renderAt('/alpha-engine/accuracy')
    expect(await screen.findByText('Ranges held, by move size on the day made')).toBeInTheDocument()
    expect(screen.queryByText('Do the ranges hold?')).toBeNull()
  })

  it('research: passed count leads', async () => {
    renderAt('/alpha-engine/research')
    expect(await screen.findByText('Ideas that passed')).toBeInTheDocument()
  })

  it('no sample data and no judgement labels', async () => {
    const { container } = renderAt('/alpha-engine')
    await screen.findByText('Potions in use')
    expect(container.textContent).not.toMatch(/sample data|\b(calm|quiet day|elevated|stressed)\b/i)
  })
})

import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, within } from '@testing-library/react'
import { MemoryRouter, Routes, Route } from 'react-router-dom'
import aapl from './aaplContext.json'
import { holdingRows, portfolioSummary, sizePosition, stopBelowRange, range } from '../rules'

vi.mock('react-router-dom', async () => vi.importActual('react-router-dom'))
let auth = { user: null }
vi.mock('../../../app/AuthProvider', () => ({ useAuth: () => auth }))
const api = { fail: new Set() }
vi.mock('../../../api/client', () => ({ get: vi.fn((path) => respond(path)) }))

const CTX = aapl.AAPL
const ctxFor = (t, move = 0.45) => ({ ...CTX, symbol: t, baseRates: { ...CTX.baseRates, state: { ...CTX.baseRates.state, move1: { value: move } } } })
const RISK = { page: { normalWeek: { lowerDollars: -812.4, upperDollars: 812.4, halfWidthPct: 0.052 } },
  details: { portfolio: { riskContribution: [
    { ticker: 'AAPL', valueShare: 0.6, riskShare: 0.45 }, { ticker: 'NVDA', valueShare: 0.3, riskShare: 0.5 }, { ticker: 'SMCI', valueShare: 0.1, riskShare: 0.05 }] },
  reliability: { portfolioRanges: { coverage80: 0.78 } } } }
const MY = { session: '2026-12-01', holdings: [{ ticker: 'AAPL', shares: 10 }, { ticker: 'NVDA', shares: 20 }, { ticker: 'SMCI', shares: 5 }, { ticker: 'ZZZZ', shares: 1 }],
  contexts: { AAPL: ctxFor('AAPL'), NVDA: ctxFor('NVDA', 1.2), SMCI: ctxFor('SMCI', -3.1) }, portfolioRisk: RISK }
const ACC = { session: '2026-12-01', target: 0.8, live: [], backtest: [
  { horizonSessions: 5, coverage80: 0.792, ci95: [0.705, 0.806], forecasts: 6295, testWindow: ['2025-11-24', '2026-12-01'] },
  { horizonSessions: 21, coverage80: 0.748, ci95: [0.59, 0.80], forecasts: 1264 }] }

function respond(path) {
  const key = path.split('?')[0]
  if (api.fail.has(key)) return Promise.reject(Object.assign(new Error('HTTP 503'), { status: 503 }))
  if (key === '/alpha-engine/public/accuracy') return Promise.resolve(ACC)
  if (key === '/alpha-engine/public/my-stocks') return Promise.resolve(MY)
  if (key.startsWith('/alpha-engine/public/stock/')) {
    const t = key.split('/').pop()
    return t === 'ZZZZ' ? Promise.reject(Object.assign(new Error('HTTP 404'), { status: 404 })) : Promise.resolve(ctxFor(t))
  }
  return Promise.reject(Object.assign(new Error('HTTP 404'), { status: 404 }))
}

const { default: Layout } = await import('../AlphaEngineLayout')
const { default: MyStocksTab } = await import('../MyStocksTab')
const { default: LookupTab } = await import('../LookupTab')
const { default: AccuracyTab } = await import('../AccuracyTab')
const { default: ResearchTab } = await import('../ResearchTab')

function renderAt(path) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/alpha-engine" element={<Layout />}>
          <Route index element={<MyStocksTab />} />
          <Route path="lookup" element={<LookupTab />} />
          <Route path="accuracy" element={<AccuracyTab />} />
          <Route path="research" element={<ResearchTab />} />
        </Route>
      </Routes>
    </MemoryRouter>,
  )
}

beforeEach(() => { auth = { user: null }; api.fail = new Set() })

describe('rules', () => {
  it('holdings: Wait first, then Trim, else Hold; uncovered tickers listed apart', () => {
    const { rows, uncovered } = holdingRows(MY)
    expect(rows.map((r) => [r.ticker, r.action])).toEqual([['AAPL', 'Hold'], ['NVDA', 'Trim'], ['SMCI', 'Wait']])
    expect(uncovered).toEqual(['ZZZZ'])
    expect(rows[0].stop).toBe(334.5)
    expect(rows[0].lossAtStop).toBeCloseTo(10 * (351.19 - 334.5))
  })
  it('position size keeps a stopped-out loss within the budget', () => {
    const res = sizePosition(CTX, 500)
    expect(res.stop).toBe(stopBelowRange(range(CTX)))
    expect(res.lossAtStop).toBeLessThanOrEqual(500)
    expect((res.shares + 1) * (res.range.close - res.stop)).toBeGreaterThan(500)
  })
  it('portfolio summary', () => {
    expect(portfolioSummary(RISK)).toMatchObject({ badWeek: -812.4, top: { ticker: 'NVDA' }, coverage: 0.78 })
    expect(portfolioSummary({})).toBeNull()
  })
})

describe('/alpha-engine', () => {
  it('signed out: direct intro, four tabs (no Admin), sign-in in place of holdings', async () => {
    renderAt('/alpha-engine')
    const tabs = within(screen.getByRole('navigation', { name: 'Alpha Engine' })).getAllByRole('link')
    expect(tabs.map((t) => t.textContent)).toEqual(['My stocks', 'Stock lookup', 'Accuracy', 'Research'])
    expect(await screen.findByText('Prices through 2026-12-01')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Sign in' })).toBeInTheDocument()
  })

  it('admins also get the Admin tab', () => {
    auth = { user: { id: 'a', role: 'admin' } }
    renderAt('/alpha-engine/research')
    expect(within(screen.getByRole('navigation', { name: 'Alpha Engine' })).getByRole('link', { name: 'Admin' })).toBeInTheDocument()
  })

  it('signed in: portfolio numbers and one row per covered holding', async () => {
    auth = { user: { id: 'u1', role: 'user' } }
    renderAt('/alpha-engine')
    expect(await screen.findByText('−$812')).toBeInTheDocument()
    const table = screen.getByRole('table')
    expect(within(table).getAllByRole('row')).toHaveLength(1 + 3)
    expect(within(table).getAllByText('$334.50')).toHaveLength(3)
    expect(screen.getByText(/No weekly range for ZZZZ/)).toBeInTheDocument()
  })

  it('signed in but the engine is down: holdings sections hide, no error text', async () => {
    auth = { user: { id: 'u1', role: 'user' } }
    api.fail.add('/alpha-engine/public/my-stocks')
    const { container } = renderAt('/alpha-engine')
    await screen.findByText('Prices through 2026-12-01')
    expect(screen.queryByRole('table')).toBeNull()
    expect(container.textContent).not.toMatch(/503|error/i)
  })

  it('stock lookup: size, stop and engine data; a clear line when there is none', async () => {
    renderAt('/alpha-engine/lookup')
    expect(await screen.findByText('Max shares')).toBeInTheDocument()
    expect(screen.getByText('Engine data for AAPL')).toBeInTheDocument()
    expect(screen.getByText('Weekly range (80%)')).toBeInTheDocument()
    fireEvent.change(screen.getByLabelText('Ticker'), { target: { value: 'zzzz' } })
    fireEvent.click(screen.getByRole('button', { name: 'Calculate' }))
    expect(await screen.findByText(/No engine data for ZZZZ/)).toBeInTheDocument()
  })

  it('accuracy: backtest per horizon, live pending, and by move size', async () => {
    renderAt('/alpha-engine/accuracy')
    expect(await screen.findByText('79.2%')).toBeInTheDocument()
    expect(screen.getByText('74.8%')).toBeInTheDocument()
    expect(screen.getByText(/0 live ranges have finished/)).toBeInTheDocument()
    expect(screen.getByText('2.5× average or more')).toBeInTheDocument()
  })

  it('accuracy hides when the engine is down', async () => {
    api.fail.add('/alpha-engine/public/accuracy')
    renderAt('/alpha-engine/accuracy')
    expect(await screen.findByText('Accuracy by size of today\'s move')).toBeInTheDocument()
    expect(screen.queryByText('Do the ranges hold?')).toBeNull()
  })

  it('research: counts and chips', async () => {
    renderAt('/alpha-engine/research')
    expect(await screen.findByText('ideas tested')).toBeInTheDocument()
    expect(screen.getAllByText('Failed').length).toBeGreaterThan(0)
  })

  it('no sample data and no judgement labels anywhere', async () => {
    auth = { user: { id: 'u1', role: 'user' } }
    const { container } = renderAt('/alpha-engine')
    await screen.findByText('−$812')
    expect(container.textContent).not.toMatch(/sample data|\b(calm|quiet day|elevated|stressed)\b/i)
  })
})

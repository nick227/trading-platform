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
const UNUSUAL = (flag) => ({ flag, return1d: flag ? -0.031 : 0.004, band80: [-0.02, 0.021] })
const ctxFor = (t, flag = false) => ({ ...CTX, symbol: t, unusualMove: UNUSUAL(flag) })
const RISK = {
  page: { normalWeek: { lowerDollars: -812.4, upperDollars: 812.4, halfWidthPct: 0.052, halfWidthDollars: 812.4 },
    positions: [{ ticker: 'AAPL', normalWeek: { dollarMove80: 500 } }, { ticker: 'NVDA', normalWeek: { dollarMove80: 450 } }] },
  details: {
    positions: [{ ticker: 'AAPL', unusualMove: UNUSUAL(false) }, { ticker: 'NVDA', unusualMove: UNUSUAL(false) }, { ticker: 'SMCI', unusualMove: UNUSUAL(true) }],
    portfolio: { betaToSpy: 1.32, riskContribution: [
      { ticker: 'AAPL', valueShare: 0.6, riskShare: 0.45 }, { ticker: 'NVDA', valueShare: 0.3, riskShare: 0.5 }, { ticker: 'SMCI', valueShare: 0.1, riskShare: 0.05 }] },
    reliability: { portfolioRanges: { coverage80: 0.78, testDates: 187, byMarketState: { bigMoveWeeksInHindsight: 0.69, downWeeks: 0.8 } } },
  },
}
const MY = { session: '2026-12-01', holdings: [{ ticker: 'AAPL', shares: 10 }, { ticker: 'NVDA', shares: 20 }, { ticker: 'SMCI', shares: 5 }, { ticker: 'SPY', shares: 1 }],
  contexts: { AAPL: ctxFor('AAPL'), NVDA: ctxFor('NVDA'), SMCI: ctxFor('SMCI') }, portfolioRisk: RISK }
const ACC = { session: '2026-12-01', target: 0.8, live: [], liveScoring: { scored: 0, waiting: 1112 }, backtest: [
  { horizonSessions: 5, coverage80: 0.792, ci95: [0.705, 0.806], testDates: 51, forecasts: 6295, coverage50: 0.49, meanWidth80Pct: 0.124, testWindow: ['2025-11-26', '2026-11-30'] },
  { horizonSessions: 21, coverage80: 0.748, ci95: [0.59, 0.80], testDates: 12, forecasts: 1264 }] }

function respond(path) {
  const key = path.split('?')[0]
  if (api.fail.has(key)) return Promise.reject(Object.assign(new Error('HTTP 503'), { status: 503 }))
  if (key === '/alpha-engine/public/accuracy') return Promise.resolve(ACC)
  if (key === '/alpha-engine/public/my-stocks') return Promise.resolve(MY)
  if (key.startsWith('/alpha-engine/public/stock/')) {
    const t = key.split('/').pop()
    if (t === 'ZZZZ') return Promise.reject(Object.assign(new Error('HTTP 404'), { status: 404 }))
    if (t === 'SPY') return Promise.resolve({ ...CTX, symbol: 'SPY', priceRange: null })
    return Promise.resolve(ctxFor(t))
  }
  return Promise.reject(Object.assign(new Error('HTTP 404'), { status: 404 }))
}

const { default: Layout } = await import('../AlphaEngineLayout')
const { default: IndexTab } = await import('../IndexTab')
const { default: MyStocksTab } = await import('../MyStocksTab')
const { default: LookupTab } = await import('../LookupTab')
const { default: AccuracyTab } = await import('../AccuracyTab')
const { default: ResearchTab } = await import('../ResearchTab')

function renderAt(path) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/alpha-engine" element={<Layout />}>
          <Route index element={<IndexTab />} />
          <Route path="my-stocks" element={<MyStocksTab />} />
          <Route path="lookup" element={<LookupTab />} />
          <Route path="accuracy" element={<AccuracyTab />} />
          <Route path="research" element={<ResearchTab />} />
        </Route>
      </Routes>
    </MemoryRouter>,
  )
}
const tabs = () => within(screen.getByRole('navigation', { name: 'Alpha Engine' })).getAllByRole('link').map((t) => t.textContent)

beforeEach(() => { auth = { user: null }; api.fail = new Set() })

describe('rules', () => {
  it('holdings: Wait comes from the engine flag; risk ÷ value is flagged above 1.5×; uncovered listed apart', () => {
    const { rows, uncovered } = holdingRows(MY)
    expect(rows.map((r) => [r.ticker, r.wait, r.ratioFlag])).toEqual([['AAPL', false, false], ['NVDA', false, true], ['SMCI', true, false]])
    expect(uncovered).toEqual(['SPY'])
    expect(rows[0].stop).toBe(334.5)
    expect(rows[0].lossIfStopHit).toBeCloseTo(10 * (351.19 - 334.5))
  })
  it('position size keeps a stopped-out loss within the limit', () => {
    const res = sizePosition(CTX, 500)
    expect(res.stop).toBe(stopBelowRange(range(CTX)))
    expect(res.lossIfStopHit).toBeLessThanOrEqual(500)
    expect((res.shares + 1) * res.perShare).toBeGreaterThan(500)
  })
  it('portfolio summary: beta, diversification, reliability by market', () => {
    const p = portfolioSummary(RISK)
    expect(p).toMatchObject({ badWeek: -812.4, beta: 1.32, held: 0.78, top: { ticker: 'NVDA' } })
    expect(p.diversification.saved).toBeCloseTo(950 - 812.4)
    expect(portfolioSummary({})).toBeNull()
  })
})

describe('/alpha-engine', () => {
  it('guests land on Stock lookup; My stocks shows a sign-in prompt', async () => {
    renderAt('/alpha-engine')
    expect(tabs()).toEqual(['Stock lookup', 'My stocks', 'Accuracy', 'Research'])
    expect(await screen.findByText('Max shares of AAPL')).toBeInTheDocument()
    expect(await screen.findByText('Prices through 2026-12-01')).toBeInTheDocument()
  })

  it('guests on My stocks see a sign-in prompt', async () => {
    renderAt('/alpha-engine/my-stocks')
    expect(screen.getByRole('link', { name: 'Sign in' })).toBeInTheDocument()
  })

  it('signed in: My stocks first; admins also get Admin', () => {
    auth = { user: { id: 'a', role: 'admin' } }
    renderAt('/alpha-engine/research')
    expect(tabs()).toEqual(['My stocks', 'Stock lookup', 'Accuracy', 'Research', 'Admin'])
  })

  it('signed in: bad week leads; one row per covered holding with stop price first', async () => {
    auth = { user: { id: 'u1', role: 'user' } }
    renderAt('/alpha-engine')
    expect(await screen.findByText('−$812')).toBeInTheDocument()
    expect(screen.getByText('1.32')).toBeInTheDocument()
    const table = screen.getByRole('table')
    const headers = within(table).getAllByRole('columnheader').map((h) => h.textContent)
    expect(headers.slice(0, 3)).toEqual(['Stock', 'Stop price', 'Loss if stop hit'])
    expect(within(table).getAllByRole('row')).toHaveLength(1 + 3)
    expect(within(table).getAllByText('Wait')).toHaveLength(1)
    expect(screen.getByText(/SPY: no weekly range/)).toBeInTheDocument()
  })

  it('signed in but the engine is down: holdings hide, no error text', async () => {
    auth = { user: { id: 'u1', role: 'user' } }
    api.fail.add('/alpha-engine/public/my-stocks')
    const { container } = renderAt('/alpha-engine')
    await screen.findByText('Prices through 2026-12-01')
    expect(screen.queryByRole('table')).toBeNull()
    expect(container.textContent).not.toMatch(/503|error/i)
  })

  it('stock lookup: shares lead; ETFs and unknown tickers get a clear line', async () => {
    renderAt('/alpha-engine/lookup')
    expect(await screen.findByText('Max shares of AAPL')).toBeInTheDocument()
    expect(screen.getByText('80% weekly range')).toBeInTheDocument()
    expect(screen.queryByText(/days like today|up in/i)).toBeNull()
    fireEvent.change(screen.getByLabelText('Ticker'), { target: { value: 'spy' } })
    fireEvent.click(screen.getByRole('button', { name: 'Calculate' }))
    expect(await screen.findByText(/SPY: no weekly range/)).toBeInTheDocument()
    fireEvent.change(screen.getByLabelText('Ticker'), { target: { value: 'zzzz' } })
    fireEvent.click(screen.getByRole('button', { name: 'Calculate' }))
    expect(await screen.findByText(/ZZZZ: no engine data/)).toBeInTheDocument()
  })

  it('accuracy: weekly leads with test dates; live backlog; by move size', async () => {
    renderAt('/alpha-engine/accuracy')
    expect(await screen.findByText('79.2%')).toBeInTheDocument()
    expect(screen.getByText(/51 test dates/)).toBeInTheDocument()
    expect(screen.getByText('1,112')).toBeInTheDocument()
    expect(screen.getByText('2.5× average or more')).toBeInTheDocument()
  })

  it('accuracy hides when the engine is down', async () => {
    api.fail.add('/alpha-engine/public/accuracy')
    renderAt('/alpha-engine/accuracy')
    expect(await screen.findByText('Ranges held, by move size on the day made')).toBeInTheDocument()
    expect(screen.queryByText('Do the ranges hold?')).toBeNull()
  })

  it('research: passed count leads; chips', async () => {
    renderAt('/alpha-engine/research')
    expect(await screen.findByText('Ideas that passed')).toBeInTheDocument()
    expect(screen.getAllByText("Didn't help").length).toBeGreaterThan(0)
  })

  it('no sample data and no judgement labels', async () => {
    auth = { user: { id: 'u1', role: 'user' } }
    const { container } = renderAt('/alpha-engine')
    await screen.findByText('−$812')
    expect(container.textContent).not.toMatch(/sample data|\b(calm|quiet day|elevated|stressed|trim)\b/i)
  })
})

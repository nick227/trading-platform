import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, within } from '@testing-library/react'
import { MemoryRouter, Routes, Route } from 'react-router-dom'
import rangeContexts from '../fixtures/rangeContexts.json'
import today from '../fixtures/today.json'
import { checkStock, decide, todaysMoves, portfolioRisk, stopBelowRange, weekRange } from '../rules'

vi.mock('react-router-dom', async () => vi.importActual('react-router-dom'))
let auth = { user: null }
vi.mock('../../../app/AuthProvider', () => ({ useAuth: () => auth }))
const fail = { run: false, track: false, caps: false }
vi.mock('../data', async (orig) => {
  const real = await orig()
  return {
    ...real,
    loadRunLog: () => (fail.run ? Promise.reject(new Error('down')) : real.loadRunLog()),
    loadTrackRecord: () => (fail.track ? Promise.reject(new Error('down')) : real.loadTrackRecord()),
    loadCapabilities: () => (fail.caps ? Promise.reject(new Error('down')) : real.loadCapabilities()),
  }
})

const { default: Layout } = await import('../AlphaEngineLayout')
const { default: TodayTab } = await import('../TodayTab')
const { default: LastNightTab } = await import('../LastNightTab')
const { default: TrackRecordTab } = await import('../TrackRecordTab')
const { default: InventoryTab } = await import('../InventoryTab')

function renderAt(path) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/alpha-engine" element={<Layout />}>
          <Route index element={<TodayTab />} />
          <Route path="last-night" element={<LastNightTab />} />
          <Route path="track-record" element={<TrackRecordTab />} />
          <Route path="inventory" element={<InventoryTab />} />
        </Route>
      </Routes>
    </MemoryRouter>,
  )
}

beforeEach(() => {
  auth = { user: null }
  Object.assign(fail, { run: false, track: false, caps: false })
})

describe('rules', () => {
  const ctx = (sym) => rangeContexts[sym]
  const withMove = (sym, v) => ({ ...ctx(sym), baseRates: { ...ctx(sym).baseRates, state: { move1: { value: v } } } })

  it('Wait beats every other rule when today moved 2.5× usual or more', () => {
    const r = decide({ ticker: 'AAPL', held: true, stop: 345 }, withMove('AAPL', -2.6), { valueShare: 0.1, riskShare: 0.5 }, 500)
    expect(r).toMatchObject({ action: 'Wait', number: '2.6×' })
  })
  it('Stop when the existing stop sits inside the 50% range, suggesting one below the 80% range', () => {
    const r = decide({ ticker: 'AAPL', held: true, stop: 345 }, ctx('AAPL'), null, 500)
    expect(r).toMatchObject({ action: 'Stop', number: '$334.50' })
  })
  it('Trim when risk share is over 1.5× money share; Hold otherwise', () => {
    expect(decide({ ticker: 'AAPL', held: true }, ctx('AAPL'), { valueShare: 0.2, riskShare: 0.31 }, 500).action).toBe('Trim')
    expect(decide({ ticker: 'AAPL', held: true }, ctx('AAPL'), { valueShare: 0.2, riskShare: 0.29 }, 500).action).toBe('Hold')
  })
  it('reasons stay within six words', () => {
    const rows = todaysMoves({ ...today, contexts: rangeContexts })
    expect(rows.map((r) => r.action)).toEqual(['Stop', 'Trim', 'Hold', 'Hold', 'Wait', 'Size'])
    for (const r of rows) expect(r.reason.split(/\s+/).length).toBeLessThanOrEqual(6)
  })
  it('max shares keep a stopped-out loss within the budget', () => {
    const res = checkStock(ctx('AAPL'), 500)
    expect(res.stop).toBe(stopBelowRange(weekRange(ctx('AAPL'))))
    expect(res.shares * (res.range.close - res.stop)).toBeLessThanOrEqual(500)
    expect((res.shares + 1) * (res.range.close - res.stop)).toBeGreaterThan(500)
    expect(res.stop).toBeLessThan(res.range.lower80)
  })
  it('portfolio risk: bad-week dollars and the biggest risk driver', () => {
    expect(portfolioRisk(today.portfolioRisk)).toEqual({ badWeek: -2310, driver: { ticker: 'NVDA', riskShare: 0.52 } })
    expect(portfolioRisk({})).toBeNull()
  })
})

describe('/alpha-engine page', () => {
  it('signed out: intro, four tabs, sign-in prompts in place of moves and risk, and Check a stock', async () => {
    renderAt('/alpha-engine')
    expect(screen.getByRole('heading', { name: 'Alpha Engine' })).toBeInTheDocument()
    const tabs = within(screen.getByRole('navigation', { name: 'Alpha Engine' })).getAllByRole('link')
    expect(tabs.map((t) => t.textContent)).toEqual(['Today', 'Last night', 'Track record', 'Inventory'])
    expect(screen.getAllByRole('link', { name: 'Sign in' })).toHaveLength(2)
    expect(await screen.findByText('max shares')).toBeInTheDocument()
    expect(screen.queryByText('Your moves today', { selector: 'table *' })).toBeNull()
  })

  it('signed in: one row per holding and watchlist stock, and the portfolio bad week', async () => {
    auth = { user: { id: 'u1' } }
    renderAt('/alpha-engine')
    const table = await screen.findByRole('table')
    expect(within(table).getAllByRole('row')).toHaveLength(1 + 6)
    expect(await screen.findByText('−$2,310')).toBeInTheDocument()
    expect(screen.getByText('of that risk is NVDA')).toBeInTheDocument()
  })

  it('Check a stock: looks up a ticker with a budget, and says when there is no range', async () => {
    renderAt('/alpha-engine')
    await screen.findByText('max shares')
    fireEvent.change(screen.getByLabelText('Ticker'), { target: { value: 'smci' } })
    fireEvent.click(screen.getByRole('button', { name: 'Check' }))
    expect(await screen.findByText(/unusual/)).toBeInTheDocument()
    fireEvent.change(screen.getByLabelText('Ticker'), { target: { value: 'ZZZZ' } })
    fireEvent.click(screen.getByRole('button', { name: 'Check' }))
    expect(await screen.findByText('No range for ZZZZ.')).toBeInTheDocument()
  })

  it('Last night: a timeline with counts, failures marked', async () => {
    renderAt('/alpha-engine/last-night')
    expect(await screen.findByText('Ranges')).toBeInTheDocument()
    expect(screen.getByText(/^Failed · /)).toBeInTheDocument()
    expect(screen.getByText(/^37 failed · /)).toBeInTheDocument()
  })

  it('Track record: one number and the weekly chart', async () => {
    renderAt('/alpha-engine/track-record')
    expect(await screen.findByText('of weekly ranges held · target 80%')).toBeInTheDocument()
    expect(screen.getByText('Show as table')).toBeInTheDocument()
  })

  it('Inventory: capabilities from the manifest and tests with verdict chips', async () => {
    renderAt('/alpha-engine/inventory')
    expect(await screen.findByText('Weekly price range')).toBeInTheDocument()
    expect(screen.getAllByText('Failed').length).toBeGreaterThan(0)
    expect(screen.getAllByText('Passed').length).toBeGreaterThan(0)
    expect(screen.getAllByText('Testing').length).toBeGreaterThan(0)
  })

  it('sections hide themselves when their data fails, with no error text', async () => {
    Object.assign(fail, { run: true, track: true, caps: true })
    renderAt('/alpha-engine/inventory')
    expect(await screen.findByText("What's being tested")).toBeInTheDocument()
    expect(screen.queryByText('Capabilities')).toBeNull()
    expect(screen.queryByText(/down|error/i)).toBeNull()
  })

  it('has no judgement labels', async () => {
    auth = { user: { id: 'u1' } }
    const { container } = renderAt('/alpha-engine')
    await screen.findByText('−$2,310')
    expect(container.textContent).not.toMatch(/\b(calm|quiet day|elevated|stressed)\b/i)
  })
})

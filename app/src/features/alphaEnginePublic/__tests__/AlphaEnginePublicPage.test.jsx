import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import rangeContexts from '../fixtures/rangeContexts.json'

vi.mock('react-router-dom', async () => vi.importActual('react-router-dom'))

const failing = { trackRecord: false, weather: false }
vi.mock('../data', async (orig) => {
  const real = await orig()
  return {
    ...real,
    loadTrackRecord: () => (failing.trackRecord ? Promise.reject(new Error('engine down')) : real.loadTrackRecord()),
    loadMarketWeather: () => (failing.weather ? Promise.resolve(null) : real.loadMarketWeather()),
  }
})

const { default: AlphaEnginePublicPage } = await import('../AlphaEnginePublicPage')
const { default: RangeCard } = await import('../RangeCard')

const page = () => render(<MemoryRouter><AlphaEnginePublicPage /></MemoryRouter>)

describe('public Alpha Engine page', () => {
  beforeEach(() => { failing.trackRecord = false; failing.weather = false })

  it('renders every section from the fixtures, labelled as sample data', async () => {
    page()
    for (const name of ['Market weather', 'Check any stock', 'Track record', 'What we tested', 'Where it powers TradeLoom']) {
      expect(await screen.findByRole('heading', { name })).toBeInTheDocument()
    }
    expect(await screen.findByTestId('range-card')).toBeInTheDocument()
    expect(screen.getAllByText('Sample data').length).toBeGreaterThan(3)
    expect(await screen.findByTestId('aep-health')).toHaveTextContent('Engine healthy')
  })

  it('hides only the failing section and never shows an engine error', async () => {
    failing.trackRecord = true
    failing.weather = true
    page()
    expect(await screen.findByRole('heading', { name: 'What we tested' })).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Track record' })).toBeNull()
    expect(screen.queryByRole('heading', { name: 'Market weather' })).toBeNull()
    expect(screen.queryByText(/could not load|error/i)).toBeNull()
  })

  it('looks up another stock and says plainly when there is no range', async () => {
    page()
    const input = await screen.findByLabelText('Ticker')
    fireEvent.change(input, { target: { value: 'nvda' } })
    fireEvent.click(screen.getByRole('button', { name: 'Show range' }))
    const card = await screen.findByTestId('range-card')
    expect(within(card).getByRole('heading', { name: 'NVDA' })).toBeInTheDocument()
    fireEvent.change(input, { target: { value: 'ZZZZ' } })
    fireEvent.click(screen.getByRole('button', { name: 'Show range' }))
    expect(await screen.findByText(/No range for ZZZZ yet/)).toBeInTheDocument()
  })
})

describe('RangeCard', () => {
  it('shows the week in % and $, today vs usual, the market, and the measured coverage', () => {
    render(<MemoryRouter><RangeCard context={rangeContexts.AAPL} /></MemoryRouter>)
    const card = screen.getByTestId('range-card')
    expect(card).toHaveTextContent('±5.0%')
    expect(card).toHaveTextContent('$334.60')
    expect(card).toHaveTextContent('$369.67')
    expect(card).toHaveTextContent('0.5× its usual daily move')
    expect(card).toHaveTextContent('Calm (VIX 19.3)')
    expect(card).toHaveTextContent('held about 79% of weeks')
    expect(card).toHaveTextContent('not which way')
    expect(screen.getByRole('link', { name: 'Powered by Alpha Engine' })).toHaveAttribute('href', '/alpha-engine')
  })

  it('renders nothing without a 5-session range', () => {
    const { container } = render(<MemoryRouter><RangeCard context={{ symbol: 'SPY', marketState: {} }} /></MemoryRouter>)
    expect(container).toBeEmptyDOMElement()
  })
})

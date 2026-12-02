import { describe, it, expect, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import rangeContexts from '../fixtures/rangeContexts.json'
import RangeCard from '../RangeCard'

vi.mock('react-router-dom', async () => vi.importActual('react-router-dom'))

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

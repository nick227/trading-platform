import { fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import DeskChart from '../DeskChart'

vi.mock('../../../api/client', () => ({
  get: vi.fn().mockResolvedValue([])
}))

afterEach(() => {
  document.body.innerHTML = ''
})

describe('session desk integrated chart & educational overlay', () => {
  it('renders delayed TradingView chart with toggleable pattern overlay', () => {
    render(<DeskChart symbol="SPY" isToday playbookId="liquidity_sweep_fade" />)
    expect(screen.getByText('SPY · 5-minute chart (15-minute delay)')).toBeInTheDocument()
    expect(screen.getByText('Educational example')).toBeInTheDocument()
    expect(screen.getByText('Not real prices, not a forecast')).toBeInTheDocument()
    expect(screen.getByText(/learning only/)).toBeInTheDocument()
    expect(document.querySelector('iframe')).toBeTruthy()

    const overlay = document.querySelector('.desk-pattern')
    expect(overlay.classList.contains('is-on')).toBe(true)
    fireEvent.click(screen.getByRole('button', { name: 'Hide example drawing' }))
    expect(overlay.classList.contains('is-on')).toBe(false)
    expect(screen.getByRole('button', { name: 'Show example drawing' })).toBeInTheDocument()
  })

  it('never shows live TradingView chart for historical dates', () => {
    render(<DeskChart symbol="SPY" selectedDate="2026-12-04" isToday={false} />)
    expect(screen.getByText('SPY · Daily closing prices')).toBeInTheDocument()
    expect(document.querySelector('iframe')).toBeNull()
  })
})

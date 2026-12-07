import { fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import DeskChart from '../DeskChart'

afterEach(() => {
  document.body.innerHTML = ''
})

describe('session desk live chart', () => {
  it('keeps a fixed header and shows the setup pattern overlay by default', () => {
    render(<DeskChart symbol="MNQ" />)
    expect(screen.getByText('Live Market · 5m')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /setup pattern: on/i })).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByLabelText('Expected bounce path into entry zone toward target')).toBeInTheDocument()
    expect(screen.getByText('Entry Zone')).toBeInTheDocument()
    expect(screen.getByText('Target')).toBeInTheDocument()
    expect(screen.getByText('Stop')).toBeInTheDocument()
    expect(screen.getByLabelText('MNQ 5-minute market chart')).toBeInTheDocument()
    expect(screen.queryByText(/Entry zone 20|Target mid|Plan Notes|Practice session levels|Current intraday/i)).not.toBeInTheDocument()
    const script = [...document.querySelectorAll('script')].find((node) =>
      node.src.includes('embed-widget-advanced-chart.js')
    )
    expect(script?.textContent).toContain('"hide_top_toolbar":true')
  })

  it('hides the pattern by opacity without removing the chart frame', () => {
    render(<DeskChart symbol="MNQ" />)
    const overlay = document.querySelector('.desk-pattern')
    expect(overlay.classList.contains('is-on')).toBe(true)
    fireEvent.click(screen.getByRole('button', { name: /setup pattern: on/i }))
    expect(screen.getByRole('button', { name: /setup pattern: off/i })).toHaveAttribute('aria-pressed', 'false')
    expect(overlay.classList.contains('is-on')).toBe(false)
    expect(document.querySelector('.desk-pattern')).toBeTruthy()
    expect(screen.getByLabelText('MNQ 5-minute market chart')).toBeInTheDocument()
  })
})

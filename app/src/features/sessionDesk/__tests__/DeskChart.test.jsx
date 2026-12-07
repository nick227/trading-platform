import { fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import DeskChart from '../DeskChart'

afterEach(() => {
  document.body.innerHTML = ''
})

const chart = {
  valueArea: { vah: 20120, poc: 20100, val: 20080 },
  lockedZone: { low: 20090, high: 20110 },
  hardInvalidation: 20070
}

describe('session desk live chart', () => {
  it('shows a veiled setup pattern with three non-overlapping level labels', () => {
    render(<DeskChart symbol="MNQ" chart={chart} />)
    expect(screen.getByText('Live Market · 5m')).toBeInTheDocument()
    const toggle = screen.getByRole('button', { name: 'Setup Pattern' })
    expect(toggle).toHaveAttribute('aria-pressed', 'true')
    expect(toggle).toHaveTextContent('Setup Pattern')
    expect(screen.getByText('Target · 20,100')).toBeInTheDocument()
    expect(screen.getByText('Buy · 20,090–20,110')).toBeInTheDocument()
    expect(screen.getByText('Stop · 20,070')).toBeInTheDocument()
    expect(screen.queryByText(/Dip into zone|Close higher|Take profit|Buy bounce|Exit if broken/i)).not.toBeInTheDocument()
    expect(document.querySelector('.desk-pattern__svg')).toBeTruthy()
  })

  it('toggles the pattern by opacity without On/Off button copy', () => {
    render(<DeskChart symbol="MNQ" chart={chart} />)
    const overlay = document.querySelector('.desk-pattern')
    const toggle = screen.getByRole('button', { name: 'Setup Pattern' })
    expect(overlay.classList.contains('is-on')).toBe(true)
    fireEvent.click(toggle)
    expect(toggle).toHaveAttribute('aria-pressed', 'false')
    expect(overlay.classList.contains('is-on')).toBe(false)
    expect(document.querySelector('.desk-pattern')).toBeTruthy()
  })
})

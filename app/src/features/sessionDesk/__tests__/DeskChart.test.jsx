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
  it('shows Live Market ownership and a practice note when replaying', () => {
    render(<DeskChart symbol="MNQ" chart={chart} isReplay />)
    expect(screen.getByText('Live Market · 5m')).toBeInTheDocument()
    expect(
      screen.getByText('Practice session levels · live market chart shown for intraday structure.')
    ).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Setup Pattern' })).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByText('Target · 20,100')).toBeInTheDocument()
    expect(screen.getByText('Buy · 20,090–20,110')).toBeInTheDocument()
    expect(screen.getByText('Stop · 20,070')).toBeInTheDocument()
  })

  it('omits the practice note for live sessions and toggles the pattern by opacity', () => {
    render(<DeskChart symbol="MNQ" chart={chart} isReplay={false} />)
    expect(
      screen.queryByText(/Practice session levels · live market chart/i)
    ).not.toBeInTheDocument()
    const overlay = document.querySelector('.desk-pattern')
    const toggle = screen.getByRole('button', { name: 'Setup Pattern' })
    fireEvent.click(toggle)
    expect(toggle).toHaveAttribute('aria-pressed', 'false')
    expect(overlay.classList.contains('is-on')).toBe(false)
  })
})

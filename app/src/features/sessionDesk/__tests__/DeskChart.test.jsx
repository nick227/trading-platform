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
  it('shows bounce pattern labels by default', () => {
    render(<DeskChart symbol="MNQ" chart={chart} isReplay playbookId="liquidity_sweep_fade" />)
    expect(screen.getByText('Live Market · 5m')).toBeInTheDocument()
    expect(screen.getByText('Target · 20,100')).toBeInTheDocument()
    expect(screen.getByText('Buy · 20,090–20,110')).toBeInTheDocument()
    expect(screen.getByText('Stop · 20,070')).toBeInTheDocument()
  })

  it('switches failed-break overlay to Fade labels', () => {
    render(<DeskChart symbol="MNQ" chart={chart} playbookId="failed_auction_reversal" />)
    expect(screen.getByText('Fade · 20,090–20,110')).toBeInTheDocument()
    expect(screen.queryByText(/^Buy ·/)).not.toBeInTheDocument()
  })

  it('toggles the pattern by opacity', () => {
    render(<DeskChart symbol="MNQ" chart={chart} />)
    const overlay = document.querySelector('.desk-pattern')
    fireEvent.click(screen.getByRole('button', { name: 'Setup Pattern' }))
    expect(overlay.classList.contains('is-on')).toBe(false)
  })
})

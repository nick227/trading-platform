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
  it('shows a quiet TradingView frame with direct labels and plan notes', () => {
    render(
      <DeskChart
        symbol="MNQ"
        sessionDate="2026-01-08"
        isReplay
        chart={chart}
      />
    )
    expect(screen.getByText('Live Market · 5m')).toBeInTheDocument()
    expect(screen.getByText(/Current intraday price action for reference against the Morning Plan below/i)).toBeInTheDocument()
    expect(screen.getByText(/Practice session levels \(Jan 8, 2026\)/i)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /plan notes: on/i })).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByText('Entry zone')).toBeInTheDocument()
    expect(screen.getByText('20,090–20,110')).toBeInTheDocument()
    expect(screen.getByLabelText('MNQ 5-minute market chart')).toBeInTheDocument()
    const script = [...document.querySelectorAll('script')].find((node) =>
      node.src.includes('embed-widget-advanced-chart.js')
    )
    expect(script?.textContent).toContain('FOREXCOM:NAS100')
    expect(script?.textContent).toContain('"interval":"5"')
    expect(script?.textContent).toContain('"hide_top_toolbar":true')
    expect(script?.textContent).toContain('"hide_side_toolbar":true')
    expect(script?.textContent).toContain('"allow_symbol_change":false')
    expect(script?.textContent).toContain('"save_image":false')
    expect(screen.queryByText(/Why This Chart|PLAN PROPOSALS|Open .* on TradingView|lightweight/i)).not.toBeInTheDocument()
  })

  it('hides plan notes when the toggle is turned off', () => {
    render(<DeskChart symbol="MNQ" sessionDate="2026-01-08" isReplay chart={chart} />)
    fireEvent.click(screen.getByRole('button', { name: /plan notes: on/i }))
    expect(screen.getByRole('button', { name: /plan notes: off/i })).toHaveAttribute('aria-pressed', 'false')
    expect(screen.getByText(/Current intraday price action for reference against the Morning Plan below/i)).toBeInTheDocument()
    expect(screen.queryByText(/Practice session levels/i)).not.toBeInTheDocument()
    expect(screen.queryByText('Entry zone')).not.toBeInTheDocument()
    expect(screen.getByLabelText('MNQ 5-minute market chart')).toBeInTheDocument()
  })
})

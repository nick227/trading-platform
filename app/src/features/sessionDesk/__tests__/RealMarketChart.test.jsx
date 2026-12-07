import { render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import RealMarketChart from '../RealMarketChart'
import { tradingViewContract, tradingViewSymbol } from '../instruments'

afterEach(() => {
  document.body.innerHTML = ''
})

describe('TradingView chart mapping', () => {
  it('maps desk symbols to embeddable market feeds and CME contract links', () => {
    expect(tradingViewSymbol('MNQ')).toBe('FOREXCOM:NAS100')
    expect(tradingViewSymbol('MES')).toBe('FOREXCOM:SPX500')
    expect(tradingViewContract('MNQ')).toBe('CME_MINI:MNQ1!')
    expect(tradingViewContract('MES')).toBe('CME_MINI:MES1!')
  })

  it('mounts the TradingView embed host and plan proposal overlay', () => {
    const chart = {
      valueArea: { vah: 20120, poc: 20100, val: 20080 },
      lockedZone: { low: 20090, high: 20110 },
      hardInvalidation: 20070
    }
    render(<RealMarketChart symbol="MNQ" interval="5" chart={chart} />)
    expect(screen.getByLabelText('MNQ 5-minute market chart')).toBeInTheDocument()
    expect(screen.getByLabelText('Plan proposals')).toBeInTheDocument()
    expect(screen.getByText('Entry zone')).toBeInTheDocument()
    expect(screen.getByText('20,090–20,110')).toBeInTheDocument()
    expect(screen.getByText('Target mid')).toBeInTheDocument()
    expect(screen.getByText('Stop')).toBeInTheDocument()
    const script = [...document.querySelectorAll('script')].find(node =>
      node.src.includes('embed-widget-advanced-chart.js')
    )
    expect(script).toBeTruthy()
    expect(script?.textContent).toContain('FOREXCOM:NAS100')
    expect(script?.textContent).toContain('"interval":"5"')
    expect(script?.textContent).toContain('"hide_side_toolbar":true')
    expect(script?.textContent).toContain('"allow_symbol_change":false')
    expect(screen.getByRole('link', { name: /CME_MINI:MNQ1!/i })).toHaveAttribute(
      'href',
      expect.stringContaining('CME_MINI%3AMNQ1!')
    )
  })
})

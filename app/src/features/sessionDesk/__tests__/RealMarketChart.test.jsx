import { render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import RealMarketChart from '../RealMarketChart'
import { tradingViewSymbol } from '../instruments'

afterEach(() => {
  document.body.innerHTML = ''
})

describe('TradingView chart mapping', () => {
  it('maps desk symbols to embeddable live market feeds', () => {
    expect(tradingViewSymbol('MNQ')).toBe('FOREXCOM:NAS100')
    expect(tradingViewSymbol('MES')).toBe('FOREXCOM:SPX500')
  })

  it('mounts a quiet advanced-chart embed for the active symbol', () => {
    render(<RealMarketChart symbol="MES" interval="5" />)
    expect(screen.getByLabelText('MES 5-minute market chart')).toBeInTheDocument()
    const script = [...document.querySelectorAll('script')].find((node) =>
      node.src.includes('embed-widget-advanced-chart.js')
    )
    expect(script?.textContent).toContain('FOREXCOM:SPX500')
    expect(script?.textContent).toContain('"hide_top_toolbar":true')
    expect(script?.textContent).toContain('"hide_side_toolbar":true')
    expect(screen.queryByRole('link', { name: /TradingView/i })).not.toBeInTheDocument()
  })
})

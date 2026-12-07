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

  it('mounts a quiet advanced-chart iframe for the active symbol', () => {
    render(<RealMarketChart symbol="MES" interval="5" />)
    expect(screen.getByLabelText('MES 5-minute market chart')).toBeInTheDocument()
    const frame = screen.getByTitle('MES 5-minute market chart')
    expect(frame.getAttribute('src')).toContain('embed-widget/advanced-chart')
    expect(decodeURIComponent(frame.getAttribute('src'))).toContain('FOREXCOM:SPX500')
    expect(decodeURIComponent(frame.getAttribute('src'))).toContain('"hide_top_toolbar":true')
    expect(decodeURIComponent(frame.getAttribute('src'))).toContain('"hide_side_toolbar":true')
  })
})

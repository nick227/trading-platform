import { describe, it, expect, vi, beforeEach } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'

vi.mock('react-router-dom', async () => vi.importActual('react-router-dom'))

const getMock = vi.fn(async (path) => {
  const p = String(path || '')
  if (p === '/alpha-engine/public/macro') {
    return {
      contract: 'alpha-engine-macro-intelligence/v1',
      summary: { pre_holdout_sessions: 4698, pre_holdout_first: '2005-04-05', pre_holdout_last: '2023-11-30', regime_tables_count: 72, regime_contrasts_tested: 52, holm_supported_contrasts: 1, alfred_series_loaded: ['FEDFUNDS', 'DGS10'] },
      regime_contrasts: [
        { id: 'macro_wti', regime_type: 'monetary_policy', asset: 'CMD_WTI', horizon_sessions: 63, high_regime: 'hiking', low_regime: 'cutting', diff: -0.1608, t_stat: -3.68, p_holm: 0.0123, verdict: 'supported' },
      ],
      factor_sensitivities: [
        { asset: 'SPY', horizon_sessions: 21, sensitivities: { '10Y_yield_chg21': { corr: 0.18 }, '5Y_breakeven_chg21': { corr: 0.52 }, credit_spread_chg21: { corr: -0.47 }, VIX_chg21: { corr: -0.74 }, USD_ret21: { corr: -0.54 } } },
      ],
      limitations: ['Point-in-time ALFRED vintages only.'],
    }
  }
  if (p === '/alpha-engine/public/laboratory') {
    return {
      discoveries: {
        cross_asset_correlations: {
          calm_vix_lt15: { SPY: { SPY: 1, QQQ: 0.85 }, QQQ: { SPY: 0.85, QQQ: 1 } },
          stressed_vix_gt25: { SPY: { SPY: 1, QQQ: 0.94 }, QQQ: { SPY: 0.94, QQQ: 1 } },
        },
      },
    }
  }
  return {}
})

vi.mock('../../../api/client', () => ({ get: (...args) => getMock(...args) }))

const { default: MacroTab } = await import('../MacroTab')

describe('MacroTab', () => {
  beforeEach(() => getMock.mockClear())

  it('renders economic cycle contrasts, correlation heatmap modes without banned words, and ALFRED sensitivities', async () => {
    const { container } = render(
      <MemoryRouter initialEntries={['/alpha-engine/macro']}>
        <Routes>
          <Route path="/alpha-engine/macro" element={<MacroTab />} />
        </Routes>
      </MemoryRouter>,
    )
    expect(await screen.findByText('Economic Cycle Regime Contrasts')).toBeInTheDocument()
    expect(screen.getByText('CMD_WTI')).toBeInTheDocument()
    expect(screen.getByText('Cross-Asset Correlation Matrix by Volatility Regime')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Shift (High − Low VIX)' }))
    expect(screen.getAllByText('0.09')).toHaveLength(2)
    expect(container.textContent).not.toMatch(/sample data|\b(calm|quiet day|elevated|stressed)\b/i)
  })
})

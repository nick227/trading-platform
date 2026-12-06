import { describe, it, expect, vi, beforeEach } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'

vi.mock('react-router-dom', async () => vi.importActual('react-router-dom'))

const getMock = vi.fn(async (path) => {
  const p = String(path || '')
  if (p === '/alpha-engine/public/macro') {
    return {
      contract: 'alpha-engine-macro-intelligence/v1',
      summary: { pre_holdout_sessions: 4698, regime_contrasts_tested: 52, holm_supported_contrasts: 1 },
      regime_contrasts: [
        { id: 'macro_wti', regime_type: 'monetary_policy', asset: 'CMD_WTI', horizon_sessions: 63, high_regime: 'hiking', low_regime: 'cutting', diff: -0.1608, t_stat: -3.68, p_holm: 0.0123, verdict: 'supported' },
      ],
      factor_sensitivities: [
        { asset: 'SPY', horizon_sessions: 21, sensitivities: { '10Y_yield_chg21': { corr: 0.18 } } },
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

  it('renders plain-English macro takeaways, regime comparisons, and collapsed correlation matrices', async () => {
    const { container } = render(
      <MemoryRouter initialEntries={['/alpha-engine/macro']}>
        <Routes>
          <Route path="/alpha-engine/macro" element={<MacroTab />} />
        </Routes>
      </MemoryRouter>,
    )
    expect(await screen.findByText('Returns across economic regimes')).toBeInTheDocument()
    expect(screen.getAllByText(/hiking vs cutting/).length).toBeGreaterThanOrEqual(1)
    fireEvent.click(screen.getByRole('button', { name: 'Shift (High − Low VIX)' }))
    expect(screen.getAllByText('0.09')).toHaveLength(2)
    expect(container.textContent).not.toMatch(/sample data|\b(calm|quiet day|elevated|stressed)\b/i)
  })
})

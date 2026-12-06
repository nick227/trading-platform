import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'

vi.mock('react-router-dom', async () => vi.importActual('react-router-dom'))

const getMock = vi.fn(async (path) => {
  if (String(path || '').startsWith('/alpha-engine/public/syntheses/')) {
    return {
      contract: 'alpha-engine-research-syntheses/v1',
      status: 'available',
      governance: { holdout_used: false },
      synthesis: {
        synthesis_id: 'syn_volatility_and_range_calibration',
        slug: 'how-accurately-can-price-ranges-be-estimated',
        title: 'How Accurately Can Daily and Weekly Price Ranges Be Estimated?',
        dek: 'Volatility-scaled bands bracket 80% of outcomes reliably across daily and weekly windows.',
        topic: 'Uncertainty & Volatility',
        published_at: '2026-12-06T00:00:00+00:00',
        confidence_label: 'high_evidence',
        key_takeaways: ['Simple volatility scaling holds near 80% coverage across 18 years.'],
        narrative_sections: [{ heading: 'What holds up consistently', body: 'Volatility clustering remains reliable out of sample.' }],
        supporting_record_ids: ['discovery:vol_spy_vix_gt25_vs_lt15_abs_y5'],
        negative_result_ids: ['closed:fm_zero_shot:closed'],
        contradiction_ids: ['contra_knn_conformal_macro_vs_stock'],
        cited_studies: [
          {
            id: 'discovery:vol_spy_vix_gt25_vs_lt15_abs_y5',
            title: 'High VIX sessions precede wider 5-session moves on SPY',
            role: 'supporting',
            status: 'supported',
            category: 'empirical_discovery',
          },
          {
            id: 'closed:fm_zero_shot:closed',
            title: 'Zero-shot foundation forecasting closed on stock ranges',
            role: 'negative',
            status: 'closed',
            category: 'closed_path',
          },
          {
            id: 'contradiction:contra_knn_conformal_macro_vs_stock',
            title: 'Nearest-neighbor conformal ranges help macro indexes but underperform on stocks',
            role: 'contradiction',
            status: 'regime_explained',
            category: 'contradiction',
          },
        ],
        limitations: ['News shocks still cause occasional range breaks.'],
        open_questions: ['Whether sector residuals sharpen weekly tails.'],
      },
    }
  }
  return {}
})

vi.mock('../../../api/client', () => ({ get: (...args) => getMock(...args) }))

const { default: SynthesisPage } = await import('../SynthesisPage')

describe('SynthesisPage', () => {
  beforeEach(() => getMock.mockClear())

  it('renders plain-English synthesis narrative and categorized evidence links', async () => {
    const { container } = render(
      <MemoryRouter initialEntries={['/alpha-engine/syntheses/syn_volatility_and_range_calibration']}>
        <Routes>
          <Route path="/alpha-engine/syntheses/:id" element={<SynthesisPage />} />
        </Routes>
      </MemoryRouter>,
    )
    expect(await screen.findByText('How Accurately Can Daily and Weekly Price Ranges Be Estimated?')).toBeInTheDocument()
    expect(screen.getByText('What this research shows')).toBeInTheDocument()
    expect(screen.getByText('Studies behind this conclusion')).toBeInTheDocument()
    expect(screen.getByText('Supporting evidence')).toBeInTheDocument()
    expect(screen.getByText('Ruled out or did not hold up')).toBeInTheDocument()
    expect(screen.getByText('Where evidence disagrees')).toBeInTheDocument()
    expect(screen.getByText('High VIX sessions precede wider 5-session moves on SPY')).toBeInTheDocument()
    expect(screen.queryByText('discovery:vol_spy_vix_gt25_vs_lt15_abs_y5')).toBeNull()
    expect(container.textContent).not.toMatch(/sample data|\b(calm|quiet day|elevated|stressed)\b/i)
  })
})


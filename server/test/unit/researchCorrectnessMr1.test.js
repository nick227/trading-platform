import { describe, it, expect } from 'vitest'
import { normalizeReportedMetric } from '../../src/services/researchLedger/symbolResearch.js'
import { citationSourceKind, citationNote } from '../../src/services/researchLedger/publications.js'

describe('MR 1 research correctness', () => {
  it('normalizes per-share metric units and missing zero placeholders while preserving legitimate zeros', () => {
    expect(normalizeReportedMetric({
      metricKey: 'special_dividend_per_share',
      label: 'Special Cash Dividend per Share',
      value: 30,
      unit: 'USD_M',
    })).toMatchObject({ value: 30, unit: 'PER_SHARE' })

    expect(normalizeReportedMetric({
      metricKey: 'net_sales',
      label: 'Net Sales',
      value: 0,
      unit: 'USD_M',
    })).toMatchObject({ value: null, valueStatus: 'not_disclosed', unit: 'USD_M' })

    expect(normalizeReportedMetric({
      metricKey: 'azure_revenue',
      label: 'Azure Revenue',
      value: 0,
      unit: 'OTHER',
    })).toMatchObject({ value: null, valueStatus: 'not_disclosed', unit: 'OTHER' })

    expect(normalizeReportedMetric({
      metricKey: 'comparable_sales_growth',
      label: 'Comparable Sales Growth',
      value: 0,
      unit: 'PCT',
    })).toMatchObject({ value: 0, unit: 'PCT' })

    expect(normalizeReportedMetric({
      metricKey: 'long_term_debt',
      label: 'Long-term Debt',
      value: 0,
      unit: 'USD_M',
    })).toMatchObject({ value: 0, unit: 'USD_M' })

    expect(normalizeReportedMetric({
      metricKey: 'net_income',
      label: 'Net Income',
      value: 0,
      unit: 'USD_M',
    })).toMatchObject({ value: 0, unit: 'USD_M' })

    expect(normalizeReportedMetric({
      metricKey: 'gross_profit',
      label: 'Gross Profit',
      value: 0,
      unit: 'USD_M',
    })).toMatchObject({ value: 0, unit: 'USD_M' })
  })

  it('classifies macro and engine evidence accurately instead of SEC filing', () => {
    expect(citationSourceKind({ sourceKind: 'filing', sourceRef: 'fred:DGS10:2026-12-04:5.01', title: 'MACRO fred_alfred (2026-12-04)' })).toBe('macro')
    expect(citationSourceKind({ sourceKind: 'filing', sourceRef: 'bls:CUSR0000SA0:2026-M10:337.476', title: 'MACRO bls_public (2026-12-07)' })).toBe('macro')
    expect(citationSourceKind({ sourceKind: 'filing', sourceRef: 'fomc:2026-11-24:f5d9884f', url: 'https://www.federalreserve.gov/newsevents/pressreleases/monetary20261124a.htm' })).toBe('macro')
    expect(citationSourceKind({ sourceKind: 'filing', sourceRef: 'ae_contra:contra_knn_conformal:376d97ac', title: 'QUANT contradiction (2026-12-07)' })).toBe('engine')
    expect(citationSourceKind({ sourceKind: 'filing', sourceRef: '0000909832-26-000093', title: 'COST 10-K (2026-10-07)' })).toBe('filing')
  })

  it('uses each evidence item sourceRef in generic original-source citation notes', () => {
    expect(citationNote('Original-source evidence (fred:UNRATE:2026-11-01:4)', { sourceRef: 'fred:DGS10:2026-12-04:5.01' }))
      .toBe('Original-source evidence (fred:DGS10:2026-12-04:5.01)')
    expect(citationNote('Custom analyst note', { sourceRef: 'fred:DGS10:2026-12-04:5.01' }))
      .toBe('Custom analyst note')
  })
})

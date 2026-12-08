import { describe, expect, it, vi } from 'vitest'
import {
  allowDirectExternalAcquisition,
  safeFetchExternal
} from '../../src/services/researchSources/sourceSecurity.js'
import { acquireMacroReleases } from '../../src/services/researchSources/macroAcquisition.js'
import { acquireSecFilingSections } from '../../src/services/researchSources/evidenceAcquisition.js'
import { fetchSecFilingsEvidence } from '../../src/services/ai/evidence/secFilingsEvidenceFetcher.js'
import { fetchNewsEvidence } from '../../src/services/ai/evidence/newsEvidenceFetcher.js'

describe('local direct external acquisition gate', () => {
  it('allows Railway and explicit opt-in only', () => {
    expect(allowDirectExternalAcquisition({})).toBe(false)
    expect(allowDirectExternalAcquisition({ ALLOW_DIRECT_EXTERNAL_ACQUISITION: 'false' })).toBe(false)
    expect(allowDirectExternalAcquisition({ ALLOW_DIRECT_EXTERNAL_ACQUISITION: 'true' })).toBe(true)
    expect(allowDirectExternalAcquisition({ RAILWAY_ENVIRONMENT: 'staging' })).toBe(true)
    expect(allowDirectExternalAcquisition({
      RAILWAY_ENVIRONMENT: 'staging',
      ALLOW_DIRECT_EXTERNAL_ACQUISITION: 'false'
    })).toBe(false)
  })

  it('blocks safeFetchExternal outside Railway', async () => {
    const fetchImpl = vi.fn()
    await expect(safeFetchExternal('https://www.sec.gov/files/company_tickers.json', {
      fetchImpl,
      env: {}
    })).rejects.toThrow(/disabled outside Railway/)
    expect(fetchImpl).not.toHaveBeenCalled()
  })

  it('uses Alpha Engine macro only and makes zero provider requests locally', async () => {
    const fetchImpl = vi.fn()
    const engine = {
      getResearchMacro: vi.fn(async () => null),
      getResearchDataTable: vi.fn(async (_table, { series_id }) => {
        if (series_id !== 'UNRATE') return { rows: [] }
        return {
          rows: [
            { series_id: 'UNRATE', date: '2026-11-01', value: 4.2, fetched_at: '2026-12-04T13:30:00Z', source: 'fred' }
          ]
        }
      })
    }

    const macro = await acquireMacroReleases({
      asOfSession: '2026-12-06',
      engine,
      fetchImpl,
      env: {}
    })

    expect(fetchImpl).not.toHaveBeenCalled()
    expect(macro.releases.some(r => r.seriesId === 'UNRATE' && r.sourceKind === 'alpha_engine_macro')).toBe(true)
    expect(macro.errors.some(e => /Official macro fallbacks disabled/.test(e))).toBe(true)
  })

  it('returns empty SEC and news acquisition locally without network', async () => {
    const fetchImpl = vi.fn()
    const sec = await acquireSecFilingSections({
      symbol: 'AAPL',
      asOfSession: '2026-12-06',
      retrievedCutoff: '2026-12-06T23:59:59Z',
      fetchImpl,
      env: {}
    })
    expect(sec.skippedReason).toBe('external_acquisition_disabled')
    expect(fetchImpl).not.toHaveBeenCalled()

    const aiSec = await fetchSecFilingsEvidence({
      symbols: ['AAPL'],
      asOfSession: '2026-12-06',
      retrievedCutoff: '2026-12-06T23:59:59Z',
      env: { ALPACA_MARKET_DATA_KEY: 'k', ALPACA_MARKET_DATA_SECRET: 's' }
    })
    expect(aiSec).toEqual([])

    const news = await fetchNewsEvidence({
      symbols: ['AAPL'],
      asOfSession: '2026-12-06',
      retrievedCutoff: '2026-12-06T23:59:59Z',
      env: { ALPACA_MARKET_DATA_KEY: 'k', ALPACA_MARKET_DATA_SECRET: 's' }
    })
    expect(news).toEqual([])
  })
})

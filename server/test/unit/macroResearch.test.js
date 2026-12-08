import { describe, it, expect, vi } from 'vitest'
import {
  acquireMacroReleases,
  computeDeterministicDelta,
  parseBlsApiPayload,
  parseFomcRssXml,
  parseFredApiPayload,
  parseFredCsvText
} from '../../src/services/researchSources/macroAcquisition.js'
import { runVictorMacroeconomics } from '../../src/services/researchSources/eventDrivenAnalysts.js'
import { ALLOWED_SOURCE_HOSTS, assertSafeSourceUrl } from '../../src/services/researchSources/sourceSecurity.js'

describe('AD3 Victor Macroeconomics & Release-Driven Acquisition', () => {
  it('allowlists official US macro hosts and blocks unsafe URLs', () => {
    expect(ALLOWED_SOURCE_HOSTS).toContain('api.stlouisfed.org')
    expect(ALLOWED_SOURCE_HOSTS).toContain('fred.stlouisfed.org')
    expect(ALLOWED_SOURCE_HOSTS).toContain('api.bls.gov')
    expect(ALLOWED_SOURCE_HOSTS).toContain('api.fiscaldata.treasury.gov')
    expect(ALLOWED_SOURCE_HOSTS).toContain('www.federalreserve.gov')
    expect(() => assertSafeSourceUrl('http://api.bls.gov/publicAPI/v2/timeseries/data/CUSR0000SA0')).toThrow()
    expect(() => assertSafeSourceUrl('https://127.0.0.1/fred')).toThrow()
  })

  it('parses FRED CSV, ALFRED/FRED API vintages, BLS API v2, and FOMC RSS cleanly', () => {
    const csv = parseFredCsvText('observation_date,UNRATE\n2026-09-01,4.1\n2026-10-01,.\n2026-11-01,4.2\n', 'UNRATE')
    expect(csv).toHaveLength(2)
    expect(csv[1]).toMatchObject({ seriesId: 'UNRATE', observationDate: '2026-11-01', value: 4.2 })

    const api = parseFredApiPayload({
      observations: [
        { date: '2026-10-01', value: '4.1', realtime_start: '2026-11-06', realtime_end: '9999-12-31' },
        { date: '2026-11-01', value: '4.2', realtime_start: '2026-12-04', realtime_end: '9999-12-31' }
      ]
    }, 'UNRATE')
    expect(api[1]).toMatchObject({ observationDate: '2026-11-01', value: 4.2, realtimeStart: '2026-12-04' })

    const bls = parseBlsApiPayload({
      Results: {
        series: [{
          data: [
            { year: '2026', period: 'M10', value: '324.5', footnotes: [{ text: 'Preliminary' }] },
            { year: '2026', period: 'M09', value: '323.8', footnotes: [] }
          ]
        }]
      }
    }, 'CUSR0000SA0')
    expect(bls).toHaveLength(2)
    expect(bls[1]).toMatchObject({ observationDate: '2026-10-01', periodLabel: '2026-M10', value: 324.5, footnotes: ['Preliminary'] })

    const fomc = parseFomcRssXml(`
      <rss><channel>
        <item>
          <title>Federal Reserve issues FOMC statement</title>
          <link>https://www.federalreserve.gov/newsevents/pressreleases/monetary20261107a.htm</link>
          <pubDate>Thu, 07 Nov 2026 19:00:00 GMT</pubDate>
          <description>Committee decided to maintain the target range.</description>
        </item>
      </channel></rss>
    `)
    expect(fomc).toHaveLength(1)
    expect(fomc[0]).toMatchObject({ releaseDate: '2026-11-07', title: 'Federal Reserve issues FOMC statement' })
  })

  it('computes deterministic deltas and bps changes', () => {
    expect(computeDeterministicDelta({ currentValue: 4.2, priorValue: 4.0, unit: 'PCT' })).toEqual({
      deltaAbs: 0.2,
      deltaPct: 5,
      bpsChange: 20
    })
    expect(computeDeterministicDelta({ currentValue: 325.0, priorValue: 324.0, unit: 'Index 1982-84=100' })).toEqual({
      deltaAbs: 1,
      deltaPct: 0.309,
      bpsChange: null
    })
  })

  it('reuses Alpha Engine macro contracts, flags gaps, detects vintage revisions, and skips seen releases with zero LLM calls', async () => {
    const engine = {
      getResearchMacro: vi.fn(async () => ({
        contract: 'alpha-engine-macro-intelligence/v1',
        current_regimes: { monetary_policy: 'pause', yield_curve: 'steep' }
      })),
      getResearchDataTable: vi.fn(async (_table, { series_id }) => {
        if (series_id === 'UNRATE') {
          return {
            rows: [
              { series_id: 'UNRATE', date: '2026-10-01', value: 4.1, fetched_at: '2026-11-06T13:30:00Z', source: 'fred' },
              { series_id: 'UNRATE', date: '2026-11-01', value: 4.3, fetched_at: '2026-12-04T13:30:00Z', source: 'fred' }
            ]
          }
        }
        return { rows: [] }
      })
    }

    const fetchImpl = vi.fn(async (url) => {
      const s = String(url)
      if (s.includes('api.bls.gov')) {
        return new Response(JSON.stringify({
          Results: { series: [{ data: [{ year: '2026', period: 'M10', value: '324.9', footnotes: [] }] }] }
        }), { status: 200 })
      }
      if (s.includes('api.fiscaldata.treasury.gov')) {
        return new Response(JSON.stringify({
          data: [{ record_date: '2026-11-30', security_desc: 'Total Marketable', avg_interest_rate_amt: '3.350' }]
        }), { status: 200 })
      }
      if (s.includes('federalreserve.gov')) {
        return new Response('<rss><channel></channel></rss>', { status: 200 })
      }
      return new Response('observation_date,VAL\n', { status: 200 })
    })

    const modelClient = {
      completeStructured: vi.fn(async () => ({
        structured: {
          shouldPublish: true,
          evidenceAssessment: 'sufficient',
          changeRelationship: 'supplemental',
          title: 'November UNRATE Revised Higher Alongside October CPI',
          summary: 'UNRATE for 2026-11-01 revised from 4.2% to 4.3% (+0.2 PCT vs prior month), while CPI-U stands at 324.9.',
          factualContext: ['UNRATE 2026-11-01 revised from 4.2% to 4.3%'],
          verifiedFacts: ['UNRATE 4.3% PCT'],
          newQuestions: [],
          resolvedQuestions: [],
          citations: [{ ref: 'E1', support: 'UNRATE 4.3% revised from 4.2%' }],
          limitations: ['Alpha Engine macro_series lacks ALFRED realtime_end vintages.']
        },
        usage: { prompt_tokens: 400, completion_tokens: 150 }
      }))
    }

    const run1 = await runVictorMacroeconomics({
      asOfSession: '2026-12-06',
      processedAccessions: new Set(),
      companyContext: {
        dossier: {
          macroObservations: [{ seriesId: 'UNRATE', observationDate: '2026-11-01', value: 4.2 }]
        }
      },
      engine,
      fetchImpl,
      modelClient,
      env: { ALLOW_DIRECT_EXTERNAL_ACQUISITION: 'true' }
    })

    expect(run1.triggered).toBe(true)
    expect(run1.coverageGaps.length).toBeGreaterThan(0)
    expect(modelClient.completeStructured).toHaveBeenCalledTimes(1)
    const unrateObs = run1.draft.macroObservations.find(o => o.seriesId === 'UNRATE')
    expect(unrateObs).toMatchObject({
      observationDate: '2026-11-01',
      value: 4.3,
      revisionStatus: 'revised',
      priorVintageValue: 4.2,
      sourceKind: 'alpha_engine_macro'
    })

    // Second run with all releaseKeys already processed -> zero LLM calls
    const seen = new Set(run1.draft.macroObservations.map(o => o.releaseKey))
    const run2 = await acquireMacroReleases({
      asOfSession: '2026-12-06',
      processedAccessions: seen,
      engine,
      fetchImpl,
      env: { ALLOW_DIRECT_EXTERNAL_ACQUISITION: 'true' }
    })
    expect(run2.releases).toHaveLength(0)
  })
})

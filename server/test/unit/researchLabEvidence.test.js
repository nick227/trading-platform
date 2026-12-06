import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { buildEvidencePack } from '../../src/services/researchWorkflows/evidencePack.js'
import { fundamentalCheck } from '../../src/services/researchWorkflows/runner.js'
import { WORKFLOWS } from '../../src/services/researchWorkflows/workflows.js'
import { citeEngineEvidence } from '../../src/services/researchLedger/engineEvidence.js'
import { createMemoryPrisma } from '../support/memoryPrisma.js'

// Trimmed copies of real Alpha Engine responses (production, 2026-12-05).
const fixture = name => JSON.parse(readFileSync(new URL(`../fixtures/alphaEngine/${name}.json`, import.meta.url)))
// Industries is not served publicly, so this stand-in keeps only the fields the builder reads.
const industries = {
  contract: 'alpha-engine-industry-research/v1',
  sectors: [{ sector: 'Technology', benchmarks: { operating_margin: { median: 0.28 }, revenue_yoy_pct: { median: 0.09 } } }],
  companies: [
    { ticker: 'ORCL', sector: 'Technology', metrics: { operating_margin: 0.348, revenue_yoy_pct: 0.296 } },
    { ticker: 'MSFT', sector: 'Technology', metrics: { operating_margin: 0.45, revenue_yoy_pct: 0.15 } },
    { ticker: 'CSCO', sector: 'Technology', metrics: { operating_margin: 0.22, revenue_yoy_pct: 0.05 } }
  ]
}
const engine = {
  getResearchFundamentals: async () => fixture('fundamentals-orcl'),
  getResearchIndustries: async () => industries,
  getResearchAnalogs: async () => fixture('analogs-nvda'),
  getResearchHorizons: async () => fixture('horizons-qqq'),
  getResearchMacro: async () => fixture('macro-spy')
}
const pack = request => buildEvidencePack({ handle: 'eleanor', request, session: '2026-12-04', engine, prismaClient: null })

describe('Alpha Engine research in the analysts\' evidence', () => {
  it('turns fundamentals, analogs, horizons and macro tables into citable items with chart series', async () => {
    const p = await pack({ fundamentals: ['ORCL'], analogs: [{ mode: 'ticker', symbol: 'NVDA', horizon: 21 }], horizons: ['QQQ'], macro: [{ asset: 'SPY', horizon: 21 }] })
    expect(p.errors).toEqual([])
    expect(p.items.map(i => i.kind)).toEqual(['fundamentals', 'historical_analogs', 'horizon_statistics', 'macro_regimes'])
    const [f, a, h, m] = p.items

    expect(f.text).toMatch(/^ORCL \(Enterprise Software & Databases\), 10-Q for the quarter ended 2026-08-31, filed 2026-09-11: revenue \$/)
    expect(f.text).toMatch(/operating margin 34\.8% \(\+612 bps y\/y\)/)
    expect(f.text).toMatch(/Against 3 Technology companies Alpha Engine covers: revenue growth 1st of 3 \(sector median \+9\.0%\), operating margin 2nd of 3 \(median 28\.0%\)\./)
    expect(f.text).toMatch(/not supported \(p 0\.\d\d\)/)
    expect(f.text).not.toMatch(/n\/a|\."/)
    expect(f.cite.record.chart.quarters.length).toBeGreaterThanOrEqual(4)
    expect(f.cite.record.chart.peers.map(x => x.symbol)).toEqual(['ORCL', 'MSFT', 'CSCO'])

    expect(a.text).toMatch(/^Historical analogs for NVDA as of 2026-12-04/)
    expect(a.text).toMatch(/were followed over the next month by a median return of [+-]\d+\.\d%, positive \d+% of the time/)
    expect(a.text).toMatch(/not a forecast/)
    expect(a.cite.record.chart.analogs).toHaveLength(15)

    expect(h.text).toMatch(/^QQQ returns by holding period/)
    expect(h.text).toMatch(/next quarter: median \+4\.46%, 80% between -8\.0% and \+13\.5%, up 69%/)
    expect(h.cite.record.chart.rows.map(r => r.horizon)).toEqual([1, 5, 21, 63])

    expect(m.text).toMatch(/^SPY next month returns by macro regime/)
    expect(m.text).toMatch(/1 survived multiple-testing correction: WTI over 63 sessions, hiking vs cutting \(Fed policy\)/)
    expect(m.text).toMatch(/VIX 21-session change correlation -0\.74/)
    expect(m.cite.record.chart.tables.length).toBeGreaterThan(0)
    for (const i of p.items) expect(i.text.length).toBeLessThanOrEqual(1100)
  })

  it('stores the chart series with the citation, and keeps working when a source is down', async () => {
    const db = createMemoryPrisma()
    const [f] = (await pack({ fundamentals: ['ORCL'] })).items
    const { evidence } = await citeEngineEvidence({ ownerKind: 'platform_agent', ownerId: 'eleanor', record: f.cite.record, session: '2026-12-04' }, { prismaClient: db })
    expect(evidence).toMatchObject({ sourceRef: 'alpha-engine:fundamentals:ORCL:2026-09-11', evidenceClass: 'measured' })
    expect(evidence.provenance.chart.type).toBe('fundamentals')

    const down = { ...engine, getResearchAnalogs: async () => { throw Object.assign(new Error('Alpha Engine 503'), { statusCode: 503 }) }, getResearchIndustries: async () => { throw new Error('x') } }
    const p = await buildEvidencePack({ handle: 'x', request: { fundamentals: ['ORCL'], analogs: [{ mode: 'macro', symbol: 'SPY', horizon: 21 }] }, session: '2026-12-04', engine: down, prismaClient: null })
    expect(p.items.map(i => i.kind)).toEqual(['fundamentals'])
    expect(p.items[0].text).not.toMatch(/Against/)
  })

  it('grades fundamental expectations only for companies whose figures were cited', () => {
    const cited = { items: [{ kind: 'fundamentals', cite: { record: { symbol: 'ORCL' } } }] }
    expect(fundamentalCheck({ symbol: 'ORCL', fundamentalMetric: 'operating_margin', lower: 30, upper: 34 }, 'ORCL', '2026-12-09', '2026-12-04', cited))
      .toEqual({ symbol: 'ORCL', metric: 'fundamental_metric_within_range', anchorSession: '2026-12-04', horizonSessions: 63, lower: 0.3, upper: 0.34, fundamentalMetric: 'operating_margin', deadlineSession: '2027-01-23' })
    expect(fundamentalCheck({ symbol: 'NVDA', fundamentalMetric: 'operating_margin', lower: 0.3, upper: 0.4 }, 'NVDA', '2026-12-09', '2026-12-04', cited)).toBeNull()
    expect(fundamentalCheck({ symbol: 'ORCL', fundamentalMetric: 'gross_margin', lower: 0.3, upper: 0.4 }, 'ORCL', '2026-12-09', '2026-12-04', cited)).toBeNull()
  })

  it('gives each analyst the research that fits its method', () => {
    const u = ['SPY', 'QQQ', 'MSFT', 'AAPL', 'NVDA', 'ORCL']
    const req = h => WORKFLOWS[h].evidence(u, '2026-12-04')
    expect(req('eleanor').fundamentals).toHaveLength(3)
    expect(req('claire').fundamentals).toHaveLength(2)
    expect(req('maya').fundamentals).toHaveLength(2)
    expect(req('victor')).toMatchObject({ macro: [{ asset: 'SPY', horizon: 21 }], analogs: [{ mode: 'macro', symbol: 'SPY', horizon: 21 }] })
    expect(req('evelyn')).toMatchObject({ horizons: ['SPY', 'QQQ'], analogs: [{ mode: 'macro', horizon: 63 }] })
    expect(req('adrian').analogs[0]).toMatchObject({ mode: 'ticker', horizon: 21 })
    expect(req('julian').analogs).toHaveLength(1)
    expect(req('marcus').macro).toHaveLength(1)
  })
})

describe('company files, syntheses and contradictions', () => {
  const full = {
    ...engine,
    getResearchStockDossier: async t => (t === 'ORCL' ? fixture('dossier-orcl') : Promise.reject(Object.assign(new Error('nf'), { statusCode: 404 }))),
    getResearchSyntheses: async () => fixture('syntheses'),
    getResearchContradictions: async () => fixture('contradictions')
  }
  const fullPack = request => buildEvidencePack({ handle: 'marcus', request, session: '2026-12-04', engine: full, prismaClient: null })

  it('reads fundamentals as the company file where Alpha Engine has one, and plain filings otherwise', async () => {
    const p = await fullPack({ fundamentals: ['ORCL'] })
    expect(p.items.map(i => i.kind)).toEqual(['company_dossier'])
    const noFile = await buildEvidencePack({ handle: 'eleanor', request: { fundamentals: ['ORCL'] }, session: '2026-12-04', prismaClient: null,
      engine: { ...full, getResearchStockDossier: async () => { throw Object.assign(new Error('nf'), { statusCode: 404 }) } } })
    expect(noFile.items.map(i => i.kind)).toEqual(['fundamentals'])
    const [orcl] = p.items
    expect(orcl.text).toMatch(/^Oracle Corp\. \(ORCL, Enterprise Software & Databases\)\. 10-Q for the quarter ended 2026-08-31, filed 2026-09-11: revenue \$\d+\.\dB \(\+29\.6% y\/y\), operating margin 34\.8%/)
    expect(orcl.text).toMatch(/Among Technology peers it ranks above 56% on operating margin and 67% on revenue growth\./)
    expect(orcl.text).toMatch(/Alpha Engine studies that apply: "Do sector-relative revenue leaders outperform slow peers after SEC filings\?": not supported/)
    expect(orcl.cite.record).toMatchObject({ recordType: 'company_dossier', symbol: 'ORCL', chart: { type: 'fundamentals', symbol: 'ORCL' } })
    expect(orcl.cite.record.chart.quarters.length).toBeGreaterThanOrEqual(4)
    // A fundamental check may rest on a cited company file.
    expect(fundamentalCheck({ symbol: 'ORCL', fundamentalMetric: 'operating_margin', lower: 30, upper: 38 }, 'ORCL', '2026-12-09', '2026-12-04', p))
      .toMatchObject({ metric: 'fundamental_metric_within_range', lower: 0.3, upper: 0.38 })
  })

  it('cites a synthesis by topic with a link to its Alpha Engine page, and contradictions that touch the analyst\'s names', async () => {
    const p = await fullPack({ syntheses: ['Open Questions & Conflicts'], contradictions: { tickers: ['NVDA'], kinds: ['regime_divergence'], limit: 2 } })
    const [syn, ...contra] = p.items
    expect(syn).toMatchObject({ kind: 'research_synthesis', title: 'Alpha Engine synthesis: Where Our Evidence Disagrees — Open Scientific Questions' })
    expect(syn.text).toMatch(/^Alpha Engine synthesis "Where Our Evidence Disagrees[^"]*" \(mixed evidence; \d+ supporting records/)
    expect(syn.cite.record.link).toBe('/alpha-engine/syntheses/where-our-evidence-disagrees')
    expect(contra).toHaveLength(2)
    expect(contra[0].text).toMatch(/^Alpha Engine contradiction \(methodological disagreement, explained by conditions\): Nearest-neighbor conformal ranges/)
    expect(contra[0].text).toMatch(/One result: .+ The other: .+ What may explain it: /)
    expect(contra[0].cite.record.chart).toMatchObject({ type: 'contradiction', sideA: { metric: 'Macro score change -3.2%' }, sideB: { metric: 'Stock score change +2.2%' } })
    expect(contra[1].cite.record.chart.kind).toBe('regime_divergence')

    const db = createMemoryPrisma()
    const { evidence } = await citeEngineEvidence({ ownerKind: 'platform_agent', ownerId: 'marcus', record: syn.cite.record, session: '2026-12-04' }, { prismaClient: db })
    expect(evidence).toMatchObject({ evidenceClass: 'measured', provenance: expect.objectContaining({ link: '/alpha-engine/syntheses/where-our-evidence-disagrees' }) })
  })

  it('gives every analyst the new research that fits their method', () => {
    const req = h => WORKFLOWS[h].evidence(['NVDA', 'ORCL', 'AAPL', 'MSFT'], '2026-12-04')
    expect(req('marcus')).toMatchObject({ syntheses: ['Open Questions & Conflicts'], contradictions: { limit: 3 } })
    expect(req('victor').syntheses).toEqual(['Macroeconomic Regimes'])
    expect(req('evelyn').syntheses).toEqual(['Time Horizons'])
    expect(req('julian').syntheses).toEqual(['Directional Signals'])
    expect(req('claire').syntheses).toEqual(['Corporate Fundamentals'])
    expect(req('adrian').fundamentals).toHaveLength(1)
    expect(req('eleanor').contradictions.kinds).toEqual(['subgroup_divergence'])
    expect(req('maya').contradictions.tickers).toEqual(['NVDA', 'ORCL', 'AAPL', 'MSFT'])
  })
})

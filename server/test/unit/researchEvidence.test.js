import { describe, it, expect, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import { engineEvidence, symbolEvidence, createEvidenceGateway, EVIDENCE_CLASSES } from '../../src/services/researchEvidence/index.js'
import { createMemoryPrisma } from '../support/memoryPrisma.js'
import { getPersonalityResearchOutlook } from '../../src/services/researchLedger/outlook.js'

const fixture = name => JSON.parse(readFileSync(new URL(`../fixtures/researchEvidence/${name}`, import.meta.url), 'utf8'))
const SUMMARY = fixture('console-summary.json')
const AAPL = fixture('aapl-research-context-v1.2.json')

describe('engine evidence normalization', () => {
  const e = engineEvidence(SUMMARY)

  it('reports the absence of a validated directional signal as evidence, not silence', () => {
    const d = e.items.find(i => i.kind === 'directional_status')
    expect(d.evidenceClass).toBe('absent')
    expect(d.title).toBe('No validated directional signal')
    expect(e.items.filter(i => i.kind === 'validated_finding')).toHaveLength(0)
  })

  it('keeps every registered hypothesis with its adjusted statistics and trial count', () => {
    const h = e.items.filter(i => i.kind === 'registered_hypothesis')
    expect(h).toHaveLength(16)
    expect(h.every(i => i.evidenceClass === 'rejected')).toBe(true)
    const h01 = h.find(i => i.data.hypothesisId === 'H01')
    expect(h01.data).toMatchObject({ testsInFamily: 16, pHolm: 1 })
    expect(h01.data.minDetectableIc).toBeCloseTo(0.0538, 3)
    expect(h01.provenance).toMatchObject({ source: 'alpha_engine', contract: 'pit_findings', registered: '2026-11-29' })
  })

  it('describes the experiment without claiming holdout details the engine does not publish', () => {
    const x = e.items.find(i => i.kind === 'experiment')
    expect(x.data).toMatchObject({ tests: 16, supported: 0, registered: '2026-11-29' })
    expect(x.data.holdout.status).toBe('not_reported')
  })

  it('carries measured range reliability for backtest and live tracks', () => {
    const r = e.items.filter(i => i.kind === 'range_reliability')
    expect(r.map(i => `${i.data.track}:${i.horizonSessions}`).sort())
      .toEqual(['forward:5', 'historical_simulation:21', 'historical_simulation:5'])
    expect(r.every(i => i.evidenceClass === 'measured')).toBe(true)
  })

  it('uses only known classes and stable ids', () => {
    expect(e.items.every(i => EVIDENCE_CLASSES.includes(i.evidenceClass))).toBe(true)
    expect(engineEvidence(SUMMARY).items.map(i => i.id)).toEqual(e.items.map(i => i.id))
    expect(new Set(e.items.map(i => i.id)).size).toBe(e.items.length)
  })

  it('skips malformed sections instead of inventing values', () => {
    const out = engineEvidence({ lifecycle: { market_session: '2026-12-04' }, research_lab: { hypotheses: [{ name: 'no id' }] },
      price_range_forecasts: { historical_simulation: [{ horizon_sessions: 5 }] } })
    expect(out.items.map(i => i.kind)).toEqual(['directional_status', 'experiment'])
    expect(engineEvidence(null)).toBeNull()
  })
})

describe('symbol evidence normalization', () => {
  const s = symbolEvidence(AAPL)

  it('produces ranges, base rates, regime, market state and directional status with provenance', () => {
    const kinds = s.items.map(i => i.kind)
    expect(kinds.filter(k => k === 'calibrated_range')).toHaveLength(2)
    expect(kinds).toEqual(expect.arrayContaining(['base_rate', 'regime', 'market_state', 'directional_status']))
    const range = s.items.find(i => i.kind === 'calibrated_range' && i.horizonSessions === 5)
    expect(range.data.lower80).toBeCloseTo(329.69, 2)
    expect(range.summary).toContain('not their direction')
    expect(range.provenance).toMatchObject({ method: 'price_range/v2', contract: 'alpha-engine-market-research/v1.2' })
    expect(range.provenance.fingerprint).toMatch(/^[0-9a-f]{40,}/)
    expect(range.data.measuredCoverage.map(m => m.track).sort()).toEqual(['forward', 'historical_simulation'])
  })

  it('labels the regime as descriptive and the missing direction as absent', () => {
    expect(s.items.find(i => i.kind === 'regime').evidenceClass).toBe('descriptive')
    expect(s.items.find(i => i.kind === 'directional_status').evidenceClass).toBe('absent')
  })

  it('returns nothing for unavailable contexts', () => {
    expect(symbolEvidence({ ...AAPL, status: 'unavailable' })).toBeNull()
  })
})

function fakeEngine() {
  return {
    getResearchConsole: vi.fn(async () => SUMMARY),
    getMarketResearchContext: vi.fn(async (ticker) => {
      if (ticker === 'ZZZZ') { const e = new Error('nf'); e.statusCode = 404; throw e }
      return { ...AAPL, symbol: ticker, barFingerprints: { [ticker]: 'f'.repeat(60) } }
    })
  }
}

describe('evidence gateway', () => {
  it('caches engine reads and treats unknown symbols as no evidence', async () => {
    const engine = fakeEngine()
    const g = createEvidenceGateway({ engine })
    await g.engineLevel(); await g.engineLevel()
    expect(engine.getResearchConsole).toHaveBeenCalledTimes(1)
    expect(await g.forSymbol('ZZZZ')).toBeNull()
    expect(await g.forSymbol('bad ticker!')).toBeNull()
    const many = await g.forSymbols(['AAPL', 'ZZZZ', 'MSFT', 'AAPL'])
    expect(many.map(m => m.symbol)).toEqual(['AAPL', 'MSFT'])
  })

  it('reports which engine inputs are served, and nothing when the engine is down', async () => {
    const up = await createEvidenceGateway({ engine: fakeEngine() }).availability()
    expect(up.inputs).toEqual({ engine_regime: true, engine_range: true, engine_base_rates: true, engine_findings: true })
    const down = await createEvidenceGateway({ engine: { getResearchConsole: async () => { throw new Error('down') } } }).availability()
    expect(Object.values(down.inputs).every(v => v === false)).toBe(true)
  })

  it('cites an item into one owner ledger once, with class and provenance', async () => {
    const prismaClient = createMemoryPrisma()
    const g = createEvidenceGateway({ engine: fakeEngine() })
    const item = (await g.forSymbol('AAPL')).items.find(i => i.kind === 'calibrated_range')
    const a = await g.cite({ ownerKind: 'platform_agent', ownerId: 'maya', item, session: '2026-12-05' }, { prismaClient })
    const b = await g.cite({ ownerKind: 'platform_agent', ownerId: 'maya', item, session: '2026-12-06' }, { prismaClient })
    const c = await g.cite({ ownerKind: 'research_partner', ownerId: 'rp_1', item, session: '2026-12-05' }, { prismaClient })
    expect(a.created).toBe(true); expect(b.created).toBe(false); expect(c.created).toBe(true)
    expect(a.evidence).toMatchObject({ sourceKind: 'engine', sourceRef: item.id, evidenceClass: 'measured' })
    expect(a.evidence.provenance).toMatchObject({ source: 'alpha_engine', kind: 'calibrated_range', symbol: 'AAPL', method: 'price_range/v2' })
    await expect(g.cite({ ownerKind: 'platform_agent', ownerId: 'maya', item: { id: 'x', provenance: { source: 'web' } }, session: '2026-12-05' },
      { prismaClient })).rejects.toThrow(/gateway evidence/)
  })
})

describe('profile input status', () => {
  it('marks served engine inputs ready, never available', async () => {
    const prismaClient = createMemoryPrisma()
    const o = await getPersonalityResearchOutlook('victor', { prismaClient,
      inputAvailability: { engine_regime: true, engine_range: false } })
    const status = Object.fromEntries(o.methodology.inputs.map(i => [i.id, i.status]))
    expect(status).toMatchObject({ engine_regime: 'ready', engine_range: 'planned', macro_calendar: 'planned', price_history: 'available' })
  })
})

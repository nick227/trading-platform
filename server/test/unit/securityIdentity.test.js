import { existsSync, readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it, vi } from 'vitest'
import fastify from 'fastify'
import { SECURITY_ALIASES, normalizeSecurity } from '../../src/services/activeSecurityUniverse.js'
import { securityFlags } from '../../src/services/securities/securityIdentity.js'
import { COMPANY_DIRECTORY, ETF_AND_BENCHMARK_SYMBOLS } from '../../src/services/ai/stockUniverseCatalog.js'
import { COMMON_CIKS } from '../../src/services/ai/evidence/secFilingsEvidenceFetcher.js'

const { default: routes, cache } = await import('../../src/routes/alphaEnginePublic.js')
const here = dirname(fileURLToPath(import.meta.url))

describe('canonical security symbols', () => {
  it('resolves every spelling of one security to its canonical symbol', () => {
    for (const s of ['BRK-B', 'brk.b', 'BRK/B', 'BRKB', ' brkb ']) expect(normalizeSecurity(s)).toBe('BRK-B')
    expect(normalizeSecurity('bf.b')).toBe('BF-B')
    expect(normalizeSecurity('GOOG')).toBe('GOOG')
    expect(normalizeSecurity('GOOGL')).toBe('GOOGL')
    expect(normalizeSecurity('aapl')).toBe('AAPL')
    expect(normalizeSecurity('^VIX')).toBeNull()
  })

  it('has no duplicate identities in Trading Platform catalogs', () => {
    const aliases = Object.values(SECURITY_ALIASES).flat()
    expect(new Set(aliases).size).toBe(aliases.length)
    for (const catalog of [Object.keys(COMPANY_DIRECTORY), ETF_AND_BENCHMARK_SYMBOLS, Object.keys(COMMON_CIKS)]) {
      expect(catalog.filter((s) => aliases.includes(s))).toEqual([])
      expect(catalog.filter((s) => normalizeSecurity(s) !== s)).toEqual([])
    }
  })
})

describe('Trading Platform flags are independent of Alpha Engine flags', () => {
  it('reports simulation eligibility and Stocks directory separately', () => {
    const flags = securityFlags({ tradable: ['SPY', 'AAPL'], directory: ['AAPL', 'brk.b'] })
    expect(flags.for('SPY')).toEqual({ simulationEligible: true, stocksDirectory: false })
    expect(flags.for('BRKB')).toEqual({ simulationEligible: false, stocksDirectory: true })
    expect(flags.for('AAPL')).toEqual({ simulationEligible: true, stocksDirectory: true })
    expect(flags.summary).toEqual({ simulationEligible: ['AAPL', 'SPY'], stocksDirectory: ['AAPL', 'BRK-B'] })
  })
})

describe('/securities routes', () => {
  const LIST = { contract: 'alpha-engine-securities/v1', summary: { securities: 2 }, total: 2,
    securities: [{ symbol: 'SPY', kind: 'etf', directory: { listed: true }, monitoring: { monitored: true } },
      { symbol: '^VIX', kind: 'index', directory: { listed: false }, monitoring: { monitored: true } }] }
  const build = (engine) => {
    const app = fastify()
    app.register(routes, { engine, cache: cache(), sessionCache: cache(), prisma: {},
      securityFlags: async () => securityFlags({ tradable: ['SPY'], directory: ['AAPL'] }) })
    return app
  }

  it('adds Trading Platform flags without changing Alpha Engine flags', async () => {
    const engine = { getSecurities: vi.fn(async () => LIST) }
    const res = await build(engine).inject({ method: 'GET', url: '/securities?kind=etf&listed=true&limit=5' })
    expect(res.statusCode).toBe(200)
    expect(engine.getSecurities).toHaveBeenCalledWith(expect.objectContaining({ scope: 'registry', kind: 'etf', listed: true, limit: 5 }))
    const [spy, vix] = res.json().data.securities
    expect(spy).toMatchObject({ directory: { listed: true }, tradingPlatform: { simulationEligible: true, stocksDirectory: false } })
    expect(vix).toMatchObject({ directory: { listed: false }, monitoring: { monitored: true }, tradingPlatform: { simulationEligible: false } })
    expect(res.json().tradingPlatform.simulationEligible).toEqual(['SPY'])
  })

  it('resolves one security, maps 404 and validates input', async () => {
    const engine = { getSecurity: vi.fn(async (s) => {
      if (s === 'NOPE') throw Object.assign(new Error('nf'), { statusCode: 404 })
      return { symbol: 'BRK-B', kind: 'company', resolved_from_alias: true }
    }) }
    const app = build(engine)
    expect((await app.inject({ method: 'GET', url: '/securities/BRKB' })).json().data)
      .toMatchObject({ symbol: 'BRK-B', tradingPlatform: { simulationEligible: false, stocksDirectory: false } })
    expect((await app.inject({ method: 'GET', url: '/securities/NOPE' })).statusCode).toBe(404)
    expect((await app.inject({ method: 'GET', url: '/securities?kind=bond' })).statusCode).toBe(400)
  })
})

// ── Agreement with Alpha Engine's identity (when alpha-engine is checked out beside) ─────────────────────
function aeCheckout() {
  return [process.env.ALPHA_ENGINE_CHECKOUT, resolve(here, '../../../../alpha-engine')].filter(Boolean)
    .find((d) => existsSync(resolve(d, 'config/securities.yaml')))
}

function sections(yaml) {
  const out = {}
  let current = null
  for (const line of yaml.split('\n')) {
    const top = line.match(/^([a-z_]+):\s*$/)
    if (top) { current = out[top[1]] = {}; continue }
    const entry = line.match(/^ {2}([^\s:#][^:]*):\s*(.*)$/)
    if (entry && current) current[entry[1].replace(/^"|"$/g, '')] = entry[2].trim()
  }
  return out
}

describe('agreement with Alpha Engine identity', () => {
  const dir = aeCheckout()
  it.skipIf(!dir)('uses the same aliases, knows every catalog symbol, agrees on ETFs and issuer CIKs', () => {
    const cfg = sections(readFileSync(resolve(dir, 'config/securities.yaml'), 'utf8'))
    const aeAliases = Object.fromEntries(Object.entries(cfg.aliases).map(([k, v]) => [k, v.replace(/^\[|\]$/g, '').split(',').map((s) => s.trim())]))
    expect(aeAliases).toEqual(SECURITY_ALIASES)
    const fundamentals = readFileSync(resolve(dir, 'app/research/fundamentals.py'), 'utf8')
    const aeCompanies = new Set([...fundamentals.matchAll(/^ {4}"([A-Z][A-Z0-9.-]*)": \{"name"/gm)].map((m) => m[1]))
    const aeEtfs = new Set(Object.keys(cfg.etfs))
    const known = new Set([...aeCompanies, ...Object.keys(cfg.companies), ...aeEtfs])
    const unknown = [...Object.keys(COMPANY_DIRECTORY), ...ETF_AND_BENCHMARK_SYMBOLS].filter((s) => !known.has(s))
    expect(unknown).toEqual([])
    expect(ETF_AND_BENCHMARK_SYMBOLS.filter((s) => !aeEtfs.has(s))).toEqual([])
    expect(Object.keys(COMPANY_DIRECTORY).filter((s) => aeEtfs.has(s))).toEqual([])
    const aeCiks = Object.fromEntries(Object.entries(cfg.issuers).map(([k, v]) => [k, v.replace(/"/g, '')]))
    const tpCompanyCiks = Object.fromEntries(Object.entries(COMMON_CIKS).filter(([s]) => !aeEtfs.has(s)))
    expect(tpCompanyCiks).toEqual(aeCiks)
  })
})

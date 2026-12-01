import { describe, it, expect, beforeEach, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import { createMemoryPrisma } from '../support/memoryPrisma.js'
import { fixtureEngine } from '../support/fixtureEngine.js'
import {
  ensurePlatformFleet, ensurePlatformRiskVariants, platformFleetIds, platformRiskVariantIds, PLATFORM_FLEET_TEMPLATE_IDS,
  RISK_REFERENCE_HALF_WIDTH_PCT, fixedOrderNotional, isRiskVariantBot, getPlatformEmergencyStop, setPlatformEmergencyStop
} from '../../src/services/platformFleetService.js'
import { listPlatformResults, getPlatformResult, compareRiskSizing } from '../../src/services/platformResultsService.js'
import { assertValidConfig } from '../../src/services/botConfigService.js'
import { computeBuyQuantity, riskScaleFrom } from '../../../worker/src/engine/decisionCore.js'
import { loadRiskRange } from '../../../worker/src/engine/botEngine.js'

const seed = JSON.parse(readFileSync(new URL('../../prisma/seeds/bot-templates.json', import.meta.url), 'utf8'))
const templates = Array.isArray(seed) ? seed : seed.templates

describe('risk sizing (pure)', () => {
  const sizing = { baseNotional: 2000, referenceHalfWidthPct: 0.03, minScale: 0.25, maxScale: 2 }
  const bot = { config: { direction: 'buy', allocatedAmount: 10000, maxOrderNotional: 4000, riskSizing: sizing } }
  const fixed = { config: { direction: 'buy', allocatedAmount: 10000, maxOrderNotional: 2000 } }

  it('buys what the fixed bot buys at the reference range, less when the week is wilder, more when calmer', () => {
    expect(computeBuyQuantity({ bot, price: 500, riskScale: riskScaleFrom(sizing, 0.03) }))
      .toBe(computeBuyQuantity({ bot: fixed, price: 500 }))                       // 4 shares either way
    expect(computeBuyQuantity({ bot, price: 500, riskScale: riskScaleFrom(sizing, 0.06) })).toBe(2)
    expect(computeBuyQuantity({ bot, price: 500, riskScale: riskScaleFrom(sizing, 0.02) })).toBe(6)
  })

  it('clamps the scale and never falls back to fixed size without a range', () => {
    expect(riskScaleFrom(sizing, 0.001)).toBe(2)
    expect(riskScaleFrom(sizing, 1)).toBe(0.25)
    expect(riskScaleFrom(sizing, null)).toBeNull()
    expect(riskScaleFrom(sizing, 0)).toBeNull()
    expect(computeBuyQuantity({ bot, price: 500 })).toBe(0)
    expect(computeBuyQuantity({ bot, price: 500, riskScale: NaN })).toBe(0)
    // never above the per-order cap or the allocation
    expect(computeBuyQuantity({ bot: { config: { ...bot.config, maxOrderNotional: 2500 } }, price: 500, riskScale: 2 })).toBe(5)
  })

  it('validates the risk sizing settings', () => {
    const base = { tickers: ['SPY'], direction: 'buy', allocatedAmount: 10000, maxOrderNotional: 4000 }
    expect(() => assertValidConfig({ ...base, riskSizing: sizing })).not.toThrow()
    expect(() => assertValidConfig({ ...base, riskSizing: { ...sizing, baseNotional: 0 } })).toThrow(/Risk sizing/)
    expect(() => assertValidConfig({ ...base, riskSizing: { ...sizing, minScale: 3, maxScale: 2 } })).toThrow(/Risk sizing/)
    expect(() => assertValidConfig({ ...base, direction: 'sell', riskSizing: sizing })).toThrow(/buy bots/)
  })

  it('reads the normal-week half-width from portfolio risk and refuses a response without one', async () => {
    const client = { getPortfolioRisk: vi.fn(async (positions, session) => ({ asOfSession: session ?? '2026-11-27',
      page: { normalWeek: { halfWidthPct: 0.031 } }, details: { portfolio: { method: 'portfolio_range/C-market/v1' } } })) }
    const r = await loadRiskRange({ symbol: 'SPY' }, '2026-11-20', { client, today: new Date('2026-11-21') })
    expect(r).toEqual({ symbol: 'SPY', halfWidthPct: 0.031, asOfSession: '2026-11-20', method: 'portfolio_range/C-market/v1' })
    expect(client.getPortfolioRisk).toHaveBeenCalledWith([{ ticker: 'SPY', shares: 1 }], '2026-11-20')
    await loadRiskRange({ symbol: 'SPY' }, '2026-11-20', { client, today: new Date('2026-11-21') })
    expect(client.getPortfolioRisk).toHaveBeenCalledTimes(1)                         // cached per session and day
    const empty = { getPortfolioRisk: async () => ({ page: {} }) }
    // resizes daily: a new session (or a new day for the live session) fetches the live range again
    const live = { getPortfolioRisk: vi.fn(async () => ({ asOfSession: 'x', page: { normalWeek: { halfWidthPct: 0.05 } } })) }
    const d1 = await loadRiskRange({ symbol: 'SPY' }, null, { client: live, today: new Date('2026-12-02T22:30:00Z') })
    live.getPortfolioRisk.mockImplementationOnce(async () => ({ asOfSession: 'y', page: { normalWeek: { halfWidthPct: 0.02 } } }))
    const d2 = await loadRiskRange({ symbol: 'SPY' }, null, { client: live, today: new Date('2026-12-03T22:30:00Z') })
    expect([d1.halfWidthPct, d2.halfWidthPct]).toEqual([0.05, 0.02])
    expect(live.getPortfolioRisk).toHaveBeenCalledTimes(2)
    const s = { referenceHalfWidthPct: 0.026, baseNotional: 1000, minScale: 0.25, maxScale: 2 }
    expect(riskScaleFrom(s, d1.halfWidthPct)).toBeCloseTo(0.52)                      // wild week: about half size
    expect(riskScaleFrom(s, d2.halfWidthPct)).toBeCloseTo(1.3)                       // calm week: larger
    await expect(loadRiskRange({ symbol: 'SPY' }, '2026-11-19', { client: empty })).rejects.toThrow(/no normal-week range/)
  })
})

describe('risk-sized paper variants', () => {
  let db
  beforeEach(async () => {
    db = createMemoryPrisma()
    for (const t of templates) await db.botTemplate.create({ data: t })
    await ensurePlatformFleet({ prismaClient: db })
  })

  it('pairs one paper variant with each fleet bot, same rules, sized around the fixed order', async () => {
    const res = await ensurePlatformRiskVariants({ prismaClient: db, log: { error: vi.fn() } })
    expect(res.map(r => r.status)).toEqual(PLATFORM_FLEET_TEMPLATE_IDS.map(() => 'created'))
    for (const templateId of PLATFORM_FLEET_TEMPLATE_IDS) {
      const t = templates.find(x => x.id === templateId)
      const v = platformRiskVariantIds(templateId)
      const bot = await db.bot.findUnique({ where: { id: v.botId } })
      const base = fixedOrderNotional(t.config)
      expect(bot).toMatchObject({ userId: v.userId, portfolioId: v.portfolioId, templateId, botType: 'rule_based', enabled: true })
      expect(bot.config.pairedBotId).toBe(platformFleetIds(templateId).botId)
      expect(bot.config.riskSizing).toMatchObject({ symbol: 'SPY', baseNotional: base,
        referenceHalfWidthPct: RISK_REFERENCE_HALF_WIDTH_PCT, minScale: 0.25, maxScale: 2 })
      expect(bot.config.maxOrderNotional).toBe(Math.round(base * 2))
      expect(isRiskVariantBot(bot)).toBe(true)
      const rules = await db.botRule.findMany({ where: { botId: v.botId } })
      expect(rules.map(r => [r.type, r.config])).toEqual(t.rules.map(r => [r.type, r.config]))
      const p = await db.portfolio.findUnique({ where: { id: v.portfolioId } })
      expect(p).toMatchObject({ environment: 'internal_sim', accountKind: 'platform_strategy' })
    }
    expect((await ensurePlatformRiskVariants({ prismaClient: db })).every(r => r.status === 'exists')).toBe(true)
    expect(await db.bot.count({ where: { userId: { startsWith: 'usr_platform_' } } })).toBe(12)
  })

  it('is covered by the platform emergency stop', async () => {
    await ensurePlatformRiskVariants({ prismaClient: db })
    await setPlatformEmergencyStop(true, 'test', { prismaClient: db })
    const stop = await getPlatformEmergencyStop({ prismaClient: db })
    expect(stop.accountsStopped).toBe(stop.accounts)
    const v = await db.bot.findUnique({ where: { id: platformRiskVariantIds('tmpl_loss_guard').botId } })
    expect(v.enabled).toBe(false)
  })

  it('stays off the public results and shows up paired on the admin comparison', async () => {
    await ensurePlatformRiskVariants({ prismaClient: db })
    for (const b of await db.bot.findMany({})) await db.bot.update({ where: { id: b.id }, data: { createdAt: new Date('2026-11-23T15:00:00Z') } })
    const now = new Date('2026-11-27T23:00:00Z')
    const list = await listPlatformResults({ prismaClient: db, engine: fixtureEngine, now, useCache: false })
    expect(list.bots).toHaveLength(6)
    expect(list.bots.some(b => b.botId.endsWith('_risk'))).toBe(false)
    expect((await getPlatformResult('tmpl_loss_guard', { prismaClient: db, engine: fixtureEngine, now })).botId)
      .toBe(platformFleetIds('tmpl_loss_guard').botId)
    const cmp = await compareRiskSizing({ prismaClient: db, engine: fixtureEngine, now })
    expect(cmp.pairs).toHaveLength(6)
    const lg = cmp.pairs.find(p => p.templateId === 'tmpl_loss_guard')
    expect(lg.fixed.botId).toBe(platformFleetIds('tmpl_loss_guard').botId)
    expect(lg.riskSized.botId).toBe(platformRiskVariantIds('tmpl_loss_guard').botId)
    expect(lg.riskSized.sizing).toEqual({ sizedOrders: 0, rangeUnavailableSkips: 0, scale: null })
  })
})

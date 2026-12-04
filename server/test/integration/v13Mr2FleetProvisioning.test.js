import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { createMemoryPrisma } from '../support/memoryPrisma.js'
import {
  ensurePlatformFleet,
  getPlatformEmergencyStop,
  PLATFORM_FLEET_TEMPLATE_IDS,
  PLATFORM_OPENING_CAPITAL,
  platformFleetIds,
} from '../../src/services/platformFleetService.js'
import { AI_PERSONALITY_ROSTER } from '../../src/services/community/personalityRoster.js'
import { describeRuntimeSchedule, runtimeSlots } from '../../src/services/community/personalitySchedule.js'
import { describeUniverseSymbol } from '../../src/services/ai/stockUniverseCatalog.js'

const seed = JSON.parse(readFileSync(new URL('../../prisma/seeds/bot-templates.json', import.meta.url), 'utf8'))
const templates = Array.isArray(seed) ? seed : seed.templates

describe('MR2 standardized fleet provisioning', () => {
  it('provisions all 8 AI personalities and all 7 published rules with independent $100k internal_sim portfolios and differentiated universes', async () => {
    const db = createMemoryPrisma()
    for (const t of templates) await db.botTemplate.create({ data: t })

    const ruleRes = await ensurePlatformFleet({ prismaClient: db })
    expect(ruleRes.filter((r) => r.status === 'created')).toHaveLength(PLATFORM_FLEET_TEMPLATE_IDS.length)

    const bots = await db.bot.findMany({ where: { userId: { startsWith: 'usr_platform_' } } })
    expect(bots).toHaveLength(15)
    expect(new Set(bots.map((b) => b.userId)).size).toBe(15)
    expect(new Set(bots.map((b) => b.portfolioId)).size).toBe(15)

    const portfolios = await db.portfolio.findMany({ where: { userId: { startsWith: 'usr_platform_' } } })
    expect(portfolios).toHaveLength(15)
    for (const p of portfolios) {
      expect(p.environment).toBe('internal_sim')
      expect(p.accountKind).toBe('platform_strategy')
      expect(p.cashBalance).toBe(PLATFORM_OPENING_CAPITAL)
      expect(p.totalValue).toBe(PLATFORM_OPENING_CAPITAL)
    }

    // All 8 AI personalities have distinct curated symbol universes from the verified catalog
    const aiBots = bots.filter((b) => b.botType === 'strategy_based')
    expect(aiBots).toHaveLength(8)
    const universeKeys = new Set()
    for (const persona of AI_PERSONALITY_ROSTER) {
      const bot = aiBots.find((b) => b.id === persona.botId)
      expect(bot).toBeDefined()
      expect(bot.enabled).toBe(true)
      const symbols = bot.config?.universe?.symbols ?? bot.config?.tickers ?? []
      expect(symbols).toEqual(persona.symbols)
      for (const sym of symbols) {
        const meta = describeUniverseSymbol(sym)
        expect(meta.symbol).toBe(sym)
        expect(meta.isEtf || meta.sector !== 'Emerging Equities').toBe(true)
      }
      universeKeys.add([...symbols].sort().join(','))

      const sched = describeRuntimeSchedule([bot])
      expect(sched.slots.length).toBeGreaterThanOrEqual(2)
    }
    expect(universeKeys.size).toBe(8)

    // tmpl_take_profit_rebuy is provisioned among the 7 published rules
    const tpBot = bots.find((b) => b.id === platformFleetIds('tmpl_take_profit_rebuy').botId)
    expect(tpBot).toBeDefined()
    expect(tpBot.config.tickers).toEqual(['QQQ', 'AAPL', 'MSFT', 'GOOGL', 'META'])
    expect(runtimeSlots(tpBot)[0].cadence.windowEt).toBe('post_close')
    expect(describeRuntimeSchedule([tpBot]).slots[0]).toMatchObject({ slotKey: 'session_watch', time: '16:30', active: true })

    // Platform emergency stop covers all 15 accounts
    const stop = await getPlatformEmergencyStop({ prismaClient: db })
    expect(stop.accounts).toBe(15)
  })

  it('dynamically provisions newly published rule templates without touching historical portfolios, profiles, or paused bots', async () => {
    const db = createMemoryPrisma()
    for (const t of templates) await db.botTemplate.create({ data: t })

    // Pre-existing historical portfolio & paused bot & public profile
    await db.user.create({ data: { id: 'usr_platform_loss_guard', email: 'lg@tradeloom.internal', passwordHash: '$locked$' } })
    await db.portfolio.create({
      data: {
        id: 'port_platform_loss_guard',
        userId: 'usr_platform_loss_guard',
        environment: 'internal_sim',
        accountKind: 'platform_strategy',
        cashBalance: 9_267.08,
        totalValue: 10_050,
      },
    })
    await db.bot.create({
      data: {
        id: 'bot_platform_loss_guard',
        userId: 'usr_platform_loss_guard',
        portfolioId: 'port_platform_loss_guard',
        templateId: 'tmpl_loss_guard',
        botType: 'rule_based',
        name: 'Buy with a stop (TradeLoom paper)',
        enabled: false,
        config: { direction: 'buy', tickers: ['SPY'], allocatedAmount: 10_000 },
      },
    })
    await db.publicProfile.create({
      data: {
        id: 'prof_marcus',
        ownerUserId: 'usr_platform_loss_guard',
        handle: 'marcus',
        displayName: 'Marcus',
        profileKind: 'platform_personality',
        visibility: 'public',
        status: 'active',
        featuredPortfolioId: 'port_platform_loss_guard',
      },
    })

    // Add an extra published rule template
    await db.botTemplate.create({
      data: {
        id: 'tmpl_custom_breakout',
        name: 'Custom Breakout',
        description: 'Breakout rule',
        botType: 'rule_based',
        config: { direction: 'buy', tickers: ['QQQ', 'NVDA'], capitalMode: 'allocated', allocatedAmount: 5_000, maxOrderNotional: 1_000 },
        rules: [{ name: 'Market Hours', type: 'market_hours', config: {} }],
      },
    })

    await ensurePlatformFleet({ prismaClient: db })

    // Historical portfolio & paused state & public profile preserved verbatim
    expect((await db.bot.findUnique({ where: { id: 'bot_platform_loss_guard' } })).enabled).toBe(false)
    expect((await db.portfolio.findUnique({ where: { id: 'port_platform_loss_guard' } })).cashBalance).toBe(9_267.08)
    expect((await db.publicProfile.findUnique({ where: { id: 'prof_marcus' } })).handle).toBe('marcus')

    // New published rule dynamically provisioned at $100k
    const customBot = await db.bot.findUnique({ where: { id: 'bot_platform_custom_breakout' } })
    expect(customBot).toBeDefined()
    expect(customBot.config.allocatedAmount).toBe(PLATFORM_OPENING_CAPITAL)
    expect((await db.portfolio.findUnique({ where: { id: 'port_platform_custom_breakout' } })).cashBalance).toBe(PLATFORM_OPENING_CAPITAL)
  })
})

import { describe, expect, it } from 'vitest'
import { AI_PERSONALITY_ROSTER } from '../../src/services/community/personalityRoster.js'
import { platformHandleFor } from '../../src/services/community/platformPersonalities.js'
import { getPublicProfileDetail } from '../../src/services/community/profileViewService.js'

describe('analyst identity separation from legacy rule bots', () => {
  it('resolves all eight analysts to their canonical AI bot without rule-bot attribution', async () => {
    for (const analyst of AI_PERSONALITY_ROSTER) {
      const profile = {
        id: `prof_${analyst.handle}`,
        handle: analyst.handle,
        displayName: analyst.name,
        profileKind: 'platform_personality',
        visibility: 'public',
        status: 'active',
        ownerUserId: `usr_legacy_${analyst.key}`,
        featuredPortfolioId: `port_legacy_${analyst.key}`,
        followerCount: 0,
        syncedCount: 0,
        createdAt: new Date('2026-11-29T00:00:00Z')
      }
      const rulePortfolio = {
        id: `port_legacy_${analyst.key}`,
        userId: `usr_legacy_${analyst.key}`,
        environment: 'internal_sim',
        accountKind: 'platform_strategy',
        cashBalance: 100000,
        createdAt: new Date('2026-11-29T00:00:00Z')
      }
      const aiPortfolio = {
        id: analyst.portfolioId,
        userId: analyst.userId,
        environment: 'internal_sim',
        accountKind: 'platform_strategy',
        cashBalance: 10000,
        createdAt: new Date('2026-11-29T00:00:00Z')
      }
      const aiBot = {
        id: analyst.botId,
        userId: analyst.userId,
        portfolioId: analyst.portfolioId,
        templateId: analyst.templateId,
        botType: 'strategy_based',
        name: `${analyst.name} · AI Paper`,
        enabled: true,
        deletedAt: null,
        config: { allocatedAmount: 10000, universe: { symbols: analyst.symbols } },
        portfolio: aiPortfolio,
        rules: [],
        template: { id: analyst.templateId, name: 'AI Strategy', botType: 'strategy_based' },
        createdAt: new Date('2026-11-29T00:00:00Z')
      }
      const prismaClient = {
        publicProfile: { findUnique: async () => profile, findFirst: async () => profile },
        portfolio: { findUnique: async ({ where }) => (where.id === rulePortfolio.id ? rulePortfolio : aiPortfolio) },
        user: { findUnique: async () => ({ riskSettings: null }) },
        bot: {
          findMany: async () => [{ id: `bot_platform_${analyst.key.replace(/-/g, '_')}`, botType: 'rule_based' }],
          findUnique: async ({ where }) => (where.id === analyst.botId ? aiBot : null)
        },
        execution: { findMany: async () => [] },
        botEvent: { findMany: async () => [] },
        botEvaluation: { findMany: async () => [] },
        profileFollow: { findUnique: async () => null, count: async () => 0 },
        personalitySyncSubscription: { findFirst: async () => null, count: async () => 0 },
        schedulePackage: { findMany: async () => [] },
        publishedAgentSnapshot: { findMany: async () => [] },
        publicResearchPublication: { findMany: async () => [] },
        researchLedgerEntry: { findMany: async () => [] }
      }
      const view = await getPublicProfileDetail(analyst.handle, { prismaClient, engine: { getSessionClose: async () => null, getDailyBars: async () => ({ bars: [] }) } })
      expect(view.bots).toHaveLength(1)
      expect(view.bots[0].id).toBe(analyst.botId)
      expect(view.bots[0].botType).toBe('strategy_based')
      expect(view.bots[0].allocatedCapital).toBe(10000)
    }
  })
  it('keeps rule-based bots on their own strategy slug instead of aliasing onto analyst handles', () => {
    expect(platformHandleFor(
      { id: 'bot_platform_spy_trend_filter', templateId: 'tmpl_spy_trend_filter', botType: 'rule_based', name: 'Trend hold' },
      { name: 'Trend hold' }
    )).toBe('trend-hold')

    expect(platformHandleFor(
      { id: 'bot_platform_loss_guard', templateId: 'tmpl_loss_guard', botType: 'rule_based', name: 'Buy with a stop' },
      { name: 'Buy with a stop' }
    )).toBe('buy-with-a-stop')

    expect(platformHandleFor(
      { id: 'bot_platform_ai_evelyn', templateId: 'tmpl_ai_stock_trader', botType: 'strategy_based', name: 'Evelyn · AI Paper' },
      { name: 'AI Stock Trader' }
    )).toBe('evelyn')
  })

  it('excludes legacy rule-based bots and fills from an analyst profile when canonical AI bot is absent', async () => {
    const profile = {
      id: 'prof_evelyn',
      handle: 'evelyn',
      displayName: 'Evelyn',
      profileKind: 'platform_personality',
      visibility: 'public',
      status: 'active',
      ownerUserId: 'usr_platform_spy_trend_filter',
      featuredPortfolioId: 'port_platform_spy_trend_filter',
      followerCount: 2,
      syncedCount: 0,
      createdAt: new Date('2026-11-29T00:00:00Z')
    }
    const rulePortfolio = {
      id: 'port_platform_spy_trend_filter',
      userId: 'usr_platform_spy_trend_filter',
      environment: 'internal_sim',
      accountKind: 'platform_strategy',
      cashBalance: 100000,
      createdAt: new Date('2026-11-29T00:00:00Z')
    }
    const ruleBot = {
      id: 'bot_platform_spy_trend_filter',
      userId: 'usr_platform_spy_trend_filter',
      portfolioId: 'port_platform_spy_trend_filter',
      templateId: 'tmpl_spy_trend_filter',
      botType: 'rule_based',
      name: 'Trend hold (TradeLoom paper)',
      enabled: true,
      deletedAt: null,
      config: { allocatedAmount: 100000, tickers: ['SPY', 'QQQ'] },
      rules: [],
      template: { id: 'tmpl_spy_trend_filter', name: 'Trend hold', botType: 'rule_based' },
      createdAt: new Date('2026-11-29T00:00:00Z')
    }

    const prismaClient = {
      publicProfile: { findUnique: async () => profile, findFirst: async () => profile },
      portfolio: { findUnique: async ({ where }) => (where.id === rulePortfolio.id ? rulePortfolio : null) },
      user: { findUnique: async () => ({ riskSettings: null }) },
      bot: {
        findMany: async () => [ruleBot],
        findUnique: async () => null
      },
      execution: { findMany: async () => [{ id: 'exec_rule_1', botId: ruleBot.id, status: 'filled', ticker: 'SPY', direction: 'buy', quantity: 10, filledPrice: 500, filledAt: new Date('2026-12-03T15:00:00Z') }] },
      botEvent: { findMany: async () => [] },
      botEvaluation: { findMany: async () => [] },
      profileFollow: { findUnique: async () => null, count: async () => 0 },
      personalitySyncSubscription: { findFirst: async () => null, count: async () => 0 },
      schedulePackage: { findMany: async () => [] },
      publishedAgentSnapshot: { findMany: async () => [] },
      publicResearchPublication: { findMany: async () => [] },
      researchLedgerEntry: { findMany: async () => [] }
    }

    const view = await getPublicProfileDetail('evelyn', { prismaClient, engine: { getSessionClose: async () => null, getDailyBars: async () => ({ bars: [] }) } })
    expect(view.bots).toEqual([])
    expect(view.simulation).toBeNull()
  })

  it('resolves the canonical AI bot and attaches latestEvaluation when featuredPortfolioId points to a rule portfolio', async () => {
    const profile = {
      id: 'prof_victor',
      handle: 'victor',
      displayName: 'Victor',
      profileKind: 'platform_personality',
      visibility: 'public',
      status: 'active',
      ownerUserId: 'usr_platform_alpha_research',
      featuredPortfolioId: 'port_platform_alpha_research',
      followerCount: 1,
      syncedCount: 0,
      createdAt: new Date('2026-11-29T00:00:00Z')
    }
    const rulePortfolio = {
      id: 'port_platform_alpha_research',
      userId: 'usr_platform_alpha_research',
      environment: 'internal_sim',
      accountKind: 'platform_strategy',
      cashBalance: 100000,
      createdAt: new Date('2026-11-29T00:00:00Z')
    }
    const aiPortfolio = {
      id: 'port_platform_ai_victor',
      userId: 'usr_platform_ai_victor',
      environment: 'internal_sim',
      accountKind: 'platform_strategy',
      cashBalance: 10000,
      createdAt: new Date('2026-11-29T00:00:00Z')
    }
    const aiBot = {
      id: 'bot_platform_ai_victor',
      userId: 'usr_platform_ai_victor',
      portfolioId: 'port_platform_ai_victor',
      templateId: 'tmpl_ai_stock_trader',
      botType: 'strategy_based',
      name: 'Victor · AI Paper',
      enabled: true,
      deletedAt: null,
      config: { allocatedAmount: 10000, universe: { symbols: ['SPY', 'TLT', 'GLD'] } },
      portfolio: aiPortfolio,
      rules: [],
      template: { id: 'tmpl_ai_stock_trader', name: 'AI Stock Trader', botType: 'strategy_based' },
      createdAt: new Date('2026-11-29T00:00:00Z')
    }

    const prismaClient = {
      publicProfile: { findUnique: async () => profile, findFirst: async () => profile },
      portfolio: { findUnique: async ({ where }) => (where.id === rulePortfolio.id ? rulePortfolio : aiPortfolio) },
      user: { findUnique: async () => ({ riskSettings: null }) },
      bot: {
        findMany: async () => [{ id: 'bot_platform_alpha_research', botType: 'rule_based' }],
        findUnique: async ({ where }) => (where.id === 'bot_platform_ai_victor' ? aiBot : null)
      },
      execution: { findMany: async () => [] },
      botEvent: { findMany: async () => [] },
      botEvaluation: {
        findMany: async () => [{
          id: 'eval_v1',
          botId: 'bot_platform_ai_victor',
          session: '2026-12-04',
          evaluationKind: 'scheduled_ai_close',
          outcome: 'error',
          reasonCode: 'research_claim_exists',
          humanSummary: 'Research was already running; it will check again next session.',
          symbolsEvaluated: ['SPY', 'TLT', 'GLD'],
          evaluatedAt: new Date('2026-12-05T01:30:00Z')
        }]
      },
      profileFollow: { findUnique: async () => null, count: async () => 0 },
      personalitySyncSubscription: { findFirst: async () => null, count: async () => 0 },
      schedulePackage: { findMany: async () => [] },
      publishedAgentSnapshot: { findMany: async () => [] },
      publicResearchPublication: { findMany: async () => [] },
      researchLedgerEntry: { findMany: async () => [] }
    }

    const view = await getPublicProfileDetail('victor', { prismaClient, engine: { getSessionClose: async () => null, getDailyBars: async () => ({ bars: [] }) } })
    expect(view.bots).toHaveLength(1)
    expect(view.bots[0].id).toBe('bot_platform_ai_victor')
    expect(view.bots[0].allocatedCapital).toBe(10000)
    expect(view.bots[0].latestEvaluation).toMatchObject({
      session: '2026-12-04',
      outcome: 'error',
      reasonCode: 'research_claim_exists'
    })
  })
})

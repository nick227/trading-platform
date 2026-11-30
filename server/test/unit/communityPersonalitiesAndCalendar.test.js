import { describe, it, expect } from 'vitest'
import { adoptPlatformPersonalities, buildPersonalityDraft, getUserCalendar, parseMonth } from '../../src/services/community/index.js'

const tmpl = (id, name, description, tags = []) => ({ id, name, description, tags })

function adoptionDb({ profiles = [] } = {}) {
  const created = []
  const bots = [
    {
      id: 'bot_platform_spy_trend_filter', userId: 'usr_platform_spy_trend_filter', portfolioId: 'port_platform_spy_trend_filter',
      templateId: 'tmpl_spy_trend_filter', botType: 'rule_based', name: 'fallback', config: {},
      portfolio: { id: 'port_platform_spy_trend_filter', environment: 'internal_sim', accountKind: 'platform_strategy' },
      template: tmpl('tmpl_spy_trend_filter', 'SPY Trend Filter', 'Holds while SPY is above its 200-day average.', ['spy', 'trend'])
    },
    {
      id: 'bot_platform_ai_stock_trader_v1', userId: 'usr_platform_canonical', portfolioId: 'port_platform_ai_stock_trader_v1',
      templateId: 'tmpl_ai_stock_trader', botType: 'strategy_based', name: 'AI Stock Trader (Platform Paper)',
      config: { strategyId: 'tmpl_ai_stock_trader', strategyVersion: '2.0.0' },
      portfolio: { id: 'port_platform_ai_stock_trader_v1', environment: 'internal_sim', accountKind: 'custom' },
      template: tmpl('tmpl_ai_stock_trader', 'AI Stock Trader', 'AI-powered stock discovery.', ['ai'])
    },
    {
      id: 'bot_platform_live', userId: 'usr_platform_live', portfolioId: 'port_live', templateId: 'tmpl_x', botType: 'rule_based', name: 'x', config: {},
      portfolio: { id: 'port_live', environment: 'alpaca_live' }, template: tmpl('tmpl_x', 'Live X', 'x')
    },
    {
      id: 'bot_secondary_test_1', userId: 'usr_platform_canonical', portfolioId: 'port_test', templateId: 'tmpl_ai_catalyst_momentum',
      botType: 'strategy_based', name: 'extra', config: {},
      portfolio: { id: 'port_test', environment: 'internal_sim', accountKind: 'custom' },
      template: tmpl('tmpl_ai_catalyst_momentum', 'AI Momentum', 'Momentum research.')
    }
  ]
  const publications = []
  const events = [{
    id: 'evt_hold',
    botId: 'bot_platform_ai_stock_trader_v1',
    type: 'decision_made',
    metadata: {
      researchBundle: {
        definitionId: 'tmpl_ai_stock_trader',
        definitionVersion: '2.0.0',
        decision: {
          asOfSession: '2026-11-20',
          symbolEvaluations: [{ symbol: 'AAPL', action: 'HOLD', thesis: 'Wait for relative-strength evidence' }]
        }
      }
    }
  }]
  const sessions = [
    { id: 'rs_owner', partnerId: 'rp_platform', viewerUserId: null, status: 'completed', completedAt: new Date('2026-11-20T21:00:00Z'), report: { findings: [{ title: 'Margins', summary: 'Freight margins improved.' }] } },
    { id: 'rs_viewer', partnerId: 'rp_platform', viewerUserId: 'usr_reader', status: 'completed', completedAt: new Date('2026-11-20T21:00:00Z'), report: { findings: [{ title: 'Secret', summary: 'Visitor only.' }] } }
  ]
  return {
    created,
    publications,
    bot: { async findMany() { return bots } },
    researchPartner: {
      async findFirst({ where }) {
        return where.userId === 'usr_platform_canonical'
          ? { id: 'rp_platform', userId: where.userId, status: 'active' }
          : null
      }
    },
    botEvent: { async findMany({ where }) { return events.filter(event => event.botId === where.botId) } },
    researchSession: {
      async findMany({ where }) {
        return sessions.filter(row => row.partnerId === where.partnerId && row.viewerUserId === where.viewerUserId && row.status === where.status)
      }
    },
    publicResearchPublication: {
      async findFirst({ where }) { return publications.find(row => row.profileId === where.profileId && row.sourceRefId === where.sourceRefId) ?? null },
      async create({ data }) { publications.push(data); return data }
    },
    publicProfile: {
      async findFirst({ where }) {
        return profiles.find(profile => (
          where.featuredPortfolioId ? profile.featuredPortfolioId === where.featuredPortfolioId : profile.researchPartnerId === where.researchPartnerId
        )) ?? null
      },
      async findUnique({ where }) { return profiles.find(p => p.handle === where.handle) ?? null },
      async create({ data }) {
        const row = { id: `prof_${data.handle}`, ...data }
        created.push(row)
        profiles.push(row)
        return row
      }
    }
  }
}

describe('platform personality adoption', () => {
  it('drafts from real template/definition text, avoids reserved handles, and skips non-simulated bots', async () => {
    const db = adoptionDb()
    const dry = await adoptPlatformPersonalities({ prismaClient: db })
    expect(db.created).toHaveLength(0)
    const byBot = Object.fromEntries(dry.results.map(r => [r.botId, r]))
    expect(byBot.bot_platform_spy_trend_filter).toMatchObject({ status: 'would_create', handle: 'spy-trend-filter' })
    expect(byBot.bot_platform_ai_stock_trader_v1).toMatchObject({ status: 'would_create', handle: 'stock-trader-ai' })
    expect(byBot.bot_platform_live).toMatchObject({ status: 'skipped', reason: 'not_platform_internal_sim' })
    expect(byBot.bot_secondary_test_1).toMatchObject({ status: 'skipped', reason: 'not_canonical_platform_bot' })

    const applied = await adoptPlatformPersonalities({ prismaClient: db, apply: true })
    expect(applied.results.filter(r => r.status === 'created')).toHaveLength(2)
    const ai = db.created.find(c => c.handle === 'stock-trader-ai')
    expect(ai.profileKind).toBe('platform_personality')
    expect(ai.featuredPortfolioId).toBe('port_platform_ai_stock_trader_v1')
    expect(ai.philosophy).toMatch(/generalist investor/i)
    expect(ai.methodologyTags[0]).toBe('AI research')
    expect(ai.researchPartnerId).toBe('rp_platform')
    expect(db.created.find(row => row.handle === 'spy-trend-filter').researchPartnerId).toBeUndefined()
    expect(db.publications).toHaveLength(2)
    expect(JSON.stringify(db.publications)).not.toContain('Visitor only')
    expect(db.publications.map(row => row.headline).sort()).toEqual(['AAPL HOLD', 'Margins'])
  })

  it('is idempotent and never overwrites an existing profile', async () => {
    const db = adoptionDb({ profiles: [{ handle: 'spy-trend-filter', featuredPortfolioId: 'port_platform_spy_trend_filter' }] })
    const out = await adoptPlatformPersonalities({ prismaClient: db, apply: true })
    expect(out.results.find(r => r.botId === 'bot_platform_spy_trend_filter').status).toBe('exists')
    expect(db.created.map(c => c.handle)).toEqual(['stock-trader-ai'])
  })

  it('builds rule-bot philosophy only from the template description', () => {
    const draft = buildPersonalityDraft({ templateId: 'tmpl_x', botType: 'rule_based', name: 'n', portfolioId: 'p' }, tmpl('tmpl_x', 'Rise and exit', 'Buys after a rise.', ['momentum']))
    expect(draft.philosophy).toBe('Buys after a rise.')
    expect(draft.methodologyTags).toEqual(['Rules-based', 'momentum'])
  })
})

describe('user schedule & activity calendar', () => {
  const now = new Date('2026-11-24T15:00:00Z') // Tuesday, a trading day
  const sessions = [
    { id: 's1', partnerId: 'rp1', viewerUserId: null, status: 'completed', question: 'Do margins expand?', completedAt: new Date('2026-11-23T20:00:00Z') },
    { id: 's_viewer', partnerId: 'rp1', viewerUserId: 'usr_reader', status: 'completed', question: 'Private visitor question', completedAt: new Date('2026-11-23T21:00:00Z') }
  ]
  const db = {
    portfolio: { async findMany() { return [
      { id: 'port_paper', environment: 'internal_sim', accountKind: 'custom' },
      { id: 'port_broker', environment: 'alpaca_paper', accountKind: 'brokerage' }
    ] } },
    bot: { async findMany({ where }) { return [
      { id: 'b_ai', name: 'My AI', enabled: true, botType: 'strategy_based', portfolioId: 'port_paper' },
      { id: 'b_rule', name: 'My Rule', enabled: true, botType: 'rule_based', portfolioId: 'port_paper' },
      { id: 'b_off', name: 'Off', enabled: false, botType: 'rule_based', portfolioId: 'port_paper' },
      { id: 'b_broker', name: 'Broker bot', enabled: true, botType: 'rule_based', portfolioId: 'port_broker' }
    ].filter(bot => where.portfolioId.in.includes(bot.portfolioId)) } },
    researchPartner: { async findMany() { return [{ id: 'rp1', name: 'Energy Analyst' }] } },
    programInstallation: { async findMany() { return [{
      id: 'inst_1', userId: 'u1', status: 'active', versionApprovedAt: now, pinnedVersionId: 'schv_1',
      customization: { disabledSlotKeys: ['skipped'] },
      agentBindings: { daily: { agentId: 'rp1' } }
    }] } },
    scheduleVersion: { async findMany() { return [{
      id: 'schv_1',
      manifest: { slots: [
        { slotKey: 'daily', title: 'Daily review', category: 'research', cadence: { kind: 'every_session', windowEt: 'post_close' } },
        { slotKey: 'open', title: 'Open execution', category: 'execution', cadence: { kind: 'every_session', windowEt: 'market_open' } },
        { slotKey: 'skipped', title: 'Skipped review', category: 'research', cadence: { kind: 'every_session', windowEt: 'post_close' } }
      ] }
    }] } },
    execution: { async findMany({ where }) { return [
      { id: 'e1', portfolioId: 'port_paper', botId: 'b_rule', ticker: 'spy', direction: 'buy', filledQuantity: 2, filledPrice: 500, filledAt: new Date('2026-11-23T15:00:00Z') },
      { id: 'e_broker', portfolioId: 'port_broker', botId: 'b_broker', ticker: 'qqq', direction: 'buy', filledQuantity: 1, filledPrice: 400, filledAt: new Date('2026-11-23T15:05:00Z') }
    ].filter(row => where.portfolioId.in.includes(row.portfolioId)) } },
    botEvent: { async findMany() { return [
      { botId: 'b_ai', type: 'decision_made', detail: 'Decided to buy UNP', createdAt: new Date('2026-11-23T23:40:00Z') },
      { botId: 'b_ai', type: 'execution_blocked_by_risk', detail: 'x', createdAt: new Date('2026-11-23T23:41:00Z') }
    ] } },
    researchSession: { async findMany({ where }) { return sessions.filter(row => row.viewerUserId === where.viewerUserId) } },
    researchMonitor: { async findMany() { return [{ id: 'm1', partnerId: 'rp1', name: 'UNP filings', cadence: 'daily', nextCheckAt: new Date('2026-11-25T22:20:00Z') }] } },
    copilotProposal: { async findMany() { return [{ id: 'c1', botId: 'b_ai', symbol: 'UNP', action: 'BUY', deadlineAt: new Date('2026-11-27T21:00:00Z') }] } }
  }

  it('aggregates recorded activity per Eastern day without inventing any', async () => {
    const cal = await getUserCalendar('u1', { month: '2026-11', now, prismaClient: db })
    const d23 = cal.days.find(d => d.date === '2026-11-23')
    expect(d23.activity).toEqual({ fills: 1, decisions: 1, riskHolds: 1, research: 1 })
    expect(d23.items.map(i => i.kind).sort()).toEqual(['decision', 'fill', 'research', 'risk_hold'])
    expect(d23.items.some(item => String(item.label).includes('Private visitor') || String(item.label).includes('QQQ'))).toBe(false)
    expect(d23.scheduled).toEqual([])
    expect(cal.programs).toMatchObject({ aiBots: 1, ruleBots: 1, pausedBots: 1, researchAgents: 1, importedSchedules: 1, activeMonitors: 1, pendingProposals: 1 })
  })

  it('projects only armed schedules, on trading days from today forward', async () => {
    const cal = await getUserCalendar('u1', { month: '2026-11', now, prismaClient: db })
    const today = cal.days.find(d => d.date === '2026-11-24')
    expect(today.isToday).toBe(true)
    expect(today.scheduled.map(s => `${s.time}:${s.kind}`)).toEqual(['09:30:watch', '09:50:settle', '18:30:research', '18:30:educational_research'])
    expect(today.scheduled.some(item => item.label === 'Open execution' || item.label === 'Skipped review')).toBe(false)
    expect(cal.days.find(d => d.date === '2026-11-22').scheduled).toEqual([]) // past
    expect(cal.days.find(d => d.date === '2026-11-28').scheduled.filter(s => s.kind === 'research')).toEqual([]) // Saturday
    expect(cal.days.find(d => d.date === '2026-11-26').tradingDay).toBe(false) // Thanksgiving
    expect(cal.days.find(d => d.date === '2026-11-25').scheduled.some(s => s.kind === 'monitor')).toBe(true)
    expect(cal.days.find(d => d.date === '2026-11-27').scheduled.some(s => s.kind === 'proposal_deadline')).toBe(true)
    expect(cal.gates.scheduleImport).toMatchObject({ available: true, paperOnly: true, executesAutomatically: false })
    expect(cal.gates.publicConversation).toMatchObject({ available: true, paperOnly: true, viewerScoped: true })
  })

  it('rejects malformed months', () => {
    expect(() => parseMonth('2026-13')).toThrow(/YYYY-MM/)
    expect(parseMonth('2026-02').days).toBe(28)
  })
})

import { describe, it, expect } from 'vitest'
import fastify from 'fastify'
import jwt from '@fastify/jwt'
import cookie from '@fastify/cookie'
import communityRoutes from '../../src/routes/community.js'
import {
  buildRelationshipCapabilities,
  formatSlotCadenceLabel,
  getPublicProfileDetail,
  listPublicProfileDirectory
} from '../../src/services/community/index.js'

function mockEngineWithDailyCloses(closesBySymbol) {
  return {
    async getDailyBars(symbol) {
      const rows = closesBySymbol[symbol] ?? []
      return {
        bars: rows.map(([date, close]) => [date, close, close, close, close, 100000])
      }
    }
  }
}

function createProfileReadPrismaFixture() {
  const profiles = [
    {
      id: 'prof_evelyn',
      ownerUserId: 'usr_persona_evelyn',
      handle: 'evelyn',
      displayName: 'Evelyn',
      profileKind: 'platform_personality',
      visibility: 'public',
      headline: 'Long-term market research and systematic analysis.',
      philosophy: 'Focus on durable operating margin expansion and disciplined position sizing.',
      methodologyTags: ['Fundamental research', 'Long-term outlook', 'Evidence-driven'],
      researchPartnerId: 'rp_evelyn',
      publishedAgentSnapshotId: 'pas_' + 'b'.repeat(28),
      featuredScheduleId: 'sched_evelyn_1',
      featuredPortfolioId: 'port_evelyn_sim',
      status: 'active',
      revision: 2,
      createdAt: new Date('2026-11-01T00:00:00Z')
    },
    {
      id: 'prof_member_maya',
      ownerUserId: 'usr_maya',
      handle: 'maya',
      displayName: 'Maya Chen',
      profileKind: 'member',
      visibility: 'public',
      headline: 'Systematic macro researcher.',
      philosophy: 'Regime-aware ETF allocation.',
      methodologyTags: ['Macro', 'Regime-aware'],
      researchPartnerId: null,
      publishedAgentSnapshotId: null,
      featuredScheduleId: null,
      featuredPortfolioId: 'port_maya_live_broker', // Non-sim portfolio must NEVER be exposed!
      status: 'active',
      revision: 0,
      createdAt: new Date('2026-11-05T00:00:00Z')
    },
    {
      id: 'prof_agent_freight',
      ownerUserId: 'usr_maya',
      handle: 'maya-freight-agent',
      displayName: 'Freight Margin Scout',
      profileKind: 'agent',
      visibility: 'public',
      headline: 'Tracks diesel & intermodal margin filings.',
      philosophy: null,
      methodologyTags: ['Filings'],
      researchPartnerId: 'rp_maya_freight',
      publishedAgentSnapshotId: null,
      featuredScheduleId: null,
      featuredPortfolioId: null,
      status: 'active',
      revision: 0,
      createdAt: new Date('2026-11-06T00:00:00Z')
    },
    {
      id: 'prof_private_draft',
      ownerUserId: 'usr_maya',
      handle: 'maya-private-lab',
      displayName: 'Private Draft Agent',
      profileKind: 'agent',
      visibility: 'private',
      headline: 'Unpublished',
      philosophy: null,
      methodologyTags: [],
      researchPartnerId: 'rp_maya_priv',
      status: 'active',
      revision: 0,
      createdAt: new Date('2026-11-07T00:00:00Z')
    }
  ]

  const portfolios = new Map([
    [
      'port_evelyn_sim',
      {
        id: 'port_evelyn_sim',
        userId: 'usr_persona_evelyn',
        name: 'Evelyn Simulated Book',
        accountKind: 'platform_strategy',
        environment: 'internal_sim',
        status: 'active',
        cashBalance: '9000.00',
        totalValue: '10100.00',
        createdAt: new Date('2026-11-24T00:00:00Z')
      }
    ],
    [
      'port_maya_live_broker',
      {
        id: 'port_maya_live_broker',
        userId: 'usr_maya',
        name: 'Maya Brokerage Account',
        accountKind: 'brokerage',
        environment: 'alpaca_paper',
        status: 'active',
        cashBalance: '50000.00',
        totalValue: '50000.00',
        createdAt: new Date('2026-11-24T00:00:00Z')
      }
    ]
  ])

  return {
    user: {
      async findUnique({ where }) {
        return { id: where.id, riskSettings: null }
      }
    },
    portfolio: {
      async findUnique({ where }) {
        return portfolios.get(where.id) ?? null
      }
    },
    portfolioCashEntry: {
      async findFirst() {
        return { amountDecimal: '10000.0000' }
      }
    },
    bot: {
      async findMany({ where }) {
        if (where.portfolioId !== 'port_evelyn_sim') return []
        return [
          {
            id: 'bot_evelyn_core',
            userId: 'usr_persona_evelyn',
            portfolioId: 'port_evelyn_sim',
            templateId: 'tmpl_spy_trend_filter',
            botType: 'rule_based',
            name: 'Evelyn Trend Guard',
            enabled: true,
            config: { tickers: ['UNP', 'SPY'], allocatedAmount: 10000 },
            createdAt: new Date('2026-11-24T00:00:00Z'),
            template: { id: 'tmpl_spy_trend_filter', name: 'SPY Trend Filter', botType: 'rule_based' },
            rules: [{ id: 'r_1', name: 'SPY uptrend', type: 'trend_filter', enabled: true }]
          }
        ]
      }
    },
    execution: {
      async findMany({ where }) {
        if (where.portfolioId !== 'port_evelyn_sim') return []
        return [
          {
            id: 'exec_fill_1',
            userId: 'usr_persona_evelyn',
            portfolioId: 'port_evelyn_sim',
            botId: 'bot_evelyn_core',
            ticker: 'UNP',
            direction: 'buy',
            status: 'filled',
            filledQuantity: 4,
            filledPrice: 250,
            fees: 0,
            commission: 0,
            simSession: '2026-11-24',
            filledAt: new Date('2026-11-24T14:50:00Z'),
            createdAt: new Date('2026-11-24T14:50:00Z'),
            sourceType: 'TEMPLATE'
          }
        ]
      }
    },
    botEvent: {
      async findMany({ where }) {
        if (where.portfolioId !== 'port_evelyn_sim') return []
        return [
          {
            botId: 'bot_evelyn_core',
            type: 'execution_created',
            detail: 'Placed buy order for UNP',
            metadata: {},
            createdAt: new Date('2026-11-24T14:50:00Z')
          },
          {
            botId: 'bot_evelyn_core',
            type: 'decision_made',
            detail: '[Pipeline: ai_research_decision] internal bookkeeping should be stripped',
            metadata: {},
            createdAt: new Date('2026-11-24T23:30:00Z')
          }
        ]
      }
    },
    publicProfile: {
      async findMany({ where }) {
        return profiles.filter(p => {
          if (where.visibility && p.visibility !== where.visibility) return false
          if (where.status && p.status !== where.status) return false
          if (where.profileKind && p.profileKind !== where.profileKind) return false
          if (where.ownerUserId?.in && !where.ownerUserId.in.includes(p.ownerUserId)) return false
          if (typeof where.ownerUserId === 'string' && p.ownerUserId !== where.ownerUserId) return false
          return true
        })
      },
      async findUnique({ where }) {
        return profiles.find(p => p.handle === where.handle || p.id === where.id) ?? null
      },
      async findFirst({ where }) {
        return profiles.find(p =>
          p.ownerUserId === where.ownerUserId &&
          p.profileKind === where.profileKind &&
          p.visibility === where.visibility &&
          p.status === where.status
        ) ?? null
      }
    },
    profileFollow: {
      async count({ where }) {
        return where.profileId === 'prof_evelyn' ? 3 : 0
      },
      async findUnique({ where }) {
        return where.followerUserId_profileId.followerUserId === 'usr_follower'
          ? { id: 'fol_1' }
          : null
      }
    },
    publicResearchPublication: {
      async findMany({ where }) {
        if (where.profileId !== 'prof_evelyn') return []
        return [
          {
            id: 'pub_1',
            profileId: 'prof_evelyn',
            sessionDate: '2026-11-25',
            slotKey: 'company_financials_wed',
            sourceKind: 'research_session',
            sourceRefId: 'rs_internal_hidden',
            headline: 'Transportation operating margins',
            summary: 'Examines whether declining energy costs are improving operating margins across transportation.',
            publicPayload: {
              findings: [{ title: 'Rail margin expansion', summary: 'Operating ratio improved 140 bps YoY.' }],
              citedEvidenceRefs: [{ source: 'filings', sourceItemId: '10Q_UNP_2026', asOf: '2026-11-25' }]
            },
            publishedByUserId: 'usr_persona_evelyn',
            publishedAt: new Date('2026-11-25T22:00:00Z')
          }
        ]
      },
      async count({ where }) {
        return where.profileId === 'prof_evelyn' ? 1 : 0
      }
    },
    schedulePackage: {
      async count({ where }) {
        return where.profileId === 'prof_evelyn' ? 1 : 0
      },
      async findMany({ where }) {
        if (where.profileId !== 'prof_evelyn') return []
        return [
          {
            id: 'sched_evelyn_1',
            profileId: 'prof_evelyn',
            slug: 'systematic-research',
            title: 'Research schedule',
            summary: 'Daily market review, Wednesday company financials, and Friday weekly assessment.',
            visibility: 'public',
            status: 'active',
            currentVersion: 1,
            latestVersionId: 'schv_1',
            updatedAt: new Date('2026-11-25T00:00:00Z')
          }
        ]
      }
    },
    scheduleVersion: {
      async findMany() {
        return [
          {
            id: 'schv_1',
            packageId: 'sched_evelyn_1',
            version: 1,
            manifest: {
              recommendedCapital: 10000,
              slots: [
                {
                  slotKey: 'market_review',
                  title: 'Market conditions review',
                  category: 'research',
                  cadence: { kind: 'every_session', windowEt: 'post_close' },
                  target: { refType: 'research_partner_mandate', publishedAgentSnapshotId: 'pas_' + 'b'.repeat(28), taskKind: 'market_review' }
                },
                {
                  slotKey: 'company_financials',
                  title: 'Company financial analysis',
                  category: 'research',
                  cadence: { kind: 'weekly_day', weekday: 'WED', windowEt: 'post_close' },
                  target: { refType: 'research_partner_mandate', publishedAgentSnapshotId: 'pas_' + 'b'.repeat(28), taskKind: 'company_financials' }
                }
              ]
            }
          }
        ]
      }
    }
  }
}

describe('Unified Public Profile Service & Capability Gates', () => {
  it('assembles identity, philosophy, published research, schedules, recorded internal_sim performance, bots, and stripped activity without fabrication', async () => {
    const prismaClient = createProfileReadPrismaFixture()
    const engine = mockEngineWithDailyCloses({
      SPY: [['2026-11-24', 500], ['2026-11-25', 505]],
      UNP: [['2026-11-24', 250], ['2026-11-25', 260]]
    })

    const detail = await getPublicProfileDetail('@Evelyn', {
      viewerUserId: 'usr_follower',
      prismaClient,
      engine,
      now: new Date('2026-11-26T12:00:00Z')
    })

    expect(detail.profile.displayName).toBe('Evelyn')
    expect(detail.profile.profileKind).toBe('platform_personality')
    expect(detail.viewerRelationship).toEqual({ authenticated: true, isOwner: false, isFollowing: true, synced: false })

    // Relationship independence & unavailability gates
    expect(detail.capabilities.follow.available).toBe(true)
    expect(detail.capabilities.converse.available).toBe(true)
    expect(detail.capabilities.sync.available).toBe(true)
    expect(detail.capabilities.customize.available).toBe(true)
    expect(detail.capabilities.publish.available).toBe(false)

    // Published research omits internal sourceRefId and owner userId
    expect(detail.publishedResearch).toHaveLength(1)
    expect(detail.publishedResearch[0]).not.toHaveProperty('sourceRefId')
    expect(detail.publishedResearch[0].headline).toBe('Transportation operating margins')

    // Schedule cadence labels render cleanly
    expect(detail.schedules[0].slots.map(s => s.cadenceLabel)).toEqual([
      'Daily · After close',
      'Wednesday · After close'
    ])
    expect(formatSlotCadenceLabel({ kind: 'monthly_session', sessionOrdinal: 1, windowEt: 'market_open' }))
      .toBe('Monthly (session 1) · Market open')

    // Recorded internal_sim performance uses real FIFO marks (4 shares UNP bought @ $250 -> $260 = +$40 on $10,000 = $10,040)
    expect(detail.simulation).not.toBeNull()
    expect(detail.simulation.equity).toBe(10040)
    expect(detail.simulation.unrealizedPnl).toBe(40)
    expect(detail.bots).toHaveLength(1)
    expect(detail.bots[0].name).toBe('Evelyn Trend Guard')
    // Internal [Pipeline: ...] events are stripped from public activity
    expect(detail.activity).toHaveLength(1)
    expect(detail.activity[0].summary).toContain('UNP')
  })

  it('links showcased AI agents to their human operator, never exposes non-internal_sim portfolios, and hides private profiles from non-owners', async () => {
    const prismaClient = createProfileReadPrismaFixture()
    const engine = mockEngineWithDailyCloses({ SPY: [] })

    const directory = await listPublicProfileDirectory({ prismaClient })
    expect(directory.profiles.map(p => p.handle)).toEqual(['evelyn', 'maya', 'maya-freight-agent'])
    const evelynCard = directory.profiles.find(p => p.handle === 'evelyn')
    expect(evelynCard.returnPct).toBeNull()
    expect(evelynCard.hasRecordedSimulation).toBe(true)
    expect(evelynCard.simulatedCapital).toBe(10000)
    expect(evelynCard.transactionCount).toBe(1)
    expect(evelynCard.openPositions).toBe(1)
    expect(evelynCard.symbols).toEqual(['UNP', 'SPY'])
    expect(evelynCard.evaluationCadence).toEqual({ label: 'Daily', detail: 'Evaluated at close' })
    expect(evelynCard.lastTransactionAt).toEqual(new Date('2026-11-24T14:50:00Z'))
    expect(evelynCard.lastEvaluationAt).toEqual(new Date('2026-11-24T23:30:00Z'))

    const mayaCard = directory.profiles.find(p => p.handle === 'maya')
    expect(mayaCard.hasRecordedSimulation).toBe(false)
    expect(mayaCard.simulatedCapital).toBeNull()
    expect(mayaCard.transactionCount).toBeNull()
    expect(mayaCard.openPositions).toBeNull()
    expect(mayaCard.lastTransactionAt).toBeNull()

    const freightCard = directory.profiles.find(p => p.handle === 'maya-freight-agent')
    expect(freightCard.operatedBy).toEqual({ handle: 'maya', displayName: 'Maya Chen' })

    // Member profile lists showcasedAgents, and refuses to expose brokerage portfolio even if linked
    const mayaDetail = await getPublicProfileDetail('maya', { prismaClient, engine })
    expect(mayaDetail.profile.showcasedAgents).toHaveLength(1)
    expect(mayaDetail.profile.showcasedAgents[0].handle).toBe('maya-freight-agent')
    expect(mayaDetail.simulation).toBeNull()
    expect(mayaDetail.bots).toEqual([])

    // Private profile returns 404 to guests/other users, 200 to owner with publish capability enabled
    await expect(
      getPublicProfileDetail('maya-private-lab', { viewerUserId: 'usr_stranger', prismaClient, engine })
    ).rejects.toThrow(/not found/i)

    const ownerPreview = await getPublicProfileDetail('maya-private-lab', {
      viewerUserId: 'usr_maya',
      prismaClient,
      engine
    })
    expect(ownerPreview.viewerRelationship.isOwner).toBe(true)
    expect(ownerPreview.capabilities.publish.available).toBe(true)
    expect(ownerPreview.capabilities.follow.available).toBe(false)
    expect(buildRelationshipCapabilities({ profile: ownerPreview.profile, viewerUserId: 'usr_maya' }).converse.available).toBe(false)
  })

  it('asks for approval before importing a schedule', async () => {
    const app = fastify()
    await app.register(cookie)
    await app.register(jwt, { secret: 'test_secret' })
    app.addHook('preHandler', async req => {
      req.user = { id: 'usr_tester', role: 'user', status: 'active' }
    })
    await app.register(communityRoutes, { prefix: '/api/community' })
    const res = await app.inject({ method: 'POST', url: '/api/community/schedules/sched_1/sync', payload: {} })
    expect(res.statusCode).toBe(400)
    expect(res.json().error.field).toBe('approved')
    await app.close()
  })

  it('batches directory metadata and simulation queries without N+1 calls', async () => {
    const counts = { groupByFollow: 0, schedules: 0, publications: 0, portfolios: 0, bots: 0, executions: 0, events: 0 }
    const batchDb = {
      publicProfile: {
        async findMany({ where }) {
          if (where.profileKind === 'member') {
            return [{ ownerUserId: 'usr_1', handle: 'ada', displayName: 'Ada' }]
          }
          return [
            {
              id: 'p_1', ownerUserId: 'usr_1', handle: 'ada', displayName: 'Ada',
              profileKind: 'member', visibility: 'public', status: 'active',
              methodologyTags: [], featuredPortfolioId: 'port_1', broadcasting: true, createdAt: new Date('2026-11-01T00:00:00Z')
            },
            {
              id: 'p_2', ownerUserId: 'usr_1', handle: 'ada-agent', displayName: 'Ada Agent',
              profileKind: 'agent', visibility: 'public', status: 'active',
              methodologyTags: [], featuredScheduleId: 'sched_2', featuredPortfolioId: null, broadcasting: false, createdAt: new Date('2026-11-02T00:00:00Z')
            }
          ]
        }
      },
      profileFollow: {
        async groupBy() {
          counts.groupByFollow += 1
          return [{ profileId: 'p_1', _count: { _all: 5 } }]
        }
      },
      schedulePackage: {
        async findMany() {
          counts.schedules += 1
          return [{ id: 'sched_2', profileId: 'p_2', latestVersionId: 'schv_2', updatedAt: new Date('2026-11-20T00:00:00Z') }]
        }
      },
      scheduleVersion: {
        async findMany() {
          return [{
            id: 'schv_2',
            defaultCapitalMicros: '25000000000',
            manifest: { slots: [{ cadence: { kind: 'weekly_day', weekday: 'WED', windowEt: 'post_close' } }] }
          }]
        }
      },
      publicResearchPublication: {
        async findMany() {
          counts.publications += 1
          return [{ id: 'pub_2', profileId: 'p_2', sessionDate: '2026-11-25', headline: 'Note', publishedAt: new Date('2026-11-25T20:00:00Z') }]
        }
      },
      portfolio: {
        async findMany() {
          counts.portfolios += 1
          return [{ id: 'port_1', userId: 'usr_1', environment: 'internal_sim', cashBalance: '15000.00' }]
        }
      },
      bot: {
        async findMany() {
          counts.bots += 1
          return [{ id: 'b_1', userId: 'usr_1', portfolioId: 'port_1', botType: 'strategy_based', templateId: 'tmpl_ai_catalyst_momentum', config: { tickers: ['AAPL', 'MSFT'], allocatedAmount: 15000 } }]
        }
      },
      portfolioCashEntry: {
        async findMany() {
          return [{ portfolioId: 'port_1', amountDecimal: '15000.0000' }]
        }
      },
      execution: {
        async findMany() {
          counts.executions += 1
          return [
            { id: 'ex_1', userId: 'usr_1', portfolioId: 'port_1', botId: 'b_1', ticker: 'AAPL', direction: 'buy', filledQuantity: 5, filledPrice: 200, sourceType: 'TEMPLATE', filledAt: new Date('2026-11-26T15:00:00Z'), createdAt: new Date('2026-11-26T15:00:00Z') },
            { id: 'ex_2', userId: 'usr_1', portfolioId: 'port_1', botId: 'b_1', ticker: 'MSFT', direction: 'buy', filledQuantity: 3, filledPrice: 400, sourceType: 'TEMPLATE', filledAt: new Date('2026-11-27T15:00:00Z'), createdAt: new Date('2026-11-27T15:00:00Z') }
          ]
        }
      },
      botEvent: {
        async groupBy() {
          counts.events += 1
          return [{ portfolioId: 'port_1', botId: 'b_1', _max: { createdAt: new Date('2026-11-28T21:00:00Z') } }]
        }
      }
    }

    const res = await listPublicProfileDirectory({ prismaClient: batchDb })
    expect(counts).toEqual({ groupByFollow: 1, schedules: 1, publications: 1, portfolios: 1, bots: 1, executions: 1, events: 1 })
    const ada = res.profiles.find(p => p.handle === 'ada')
    expect(ada.simulatedCapital).toBe(15000)
    expect(ada.transactionCount).toBe(2)
    expect(ada.openPositions).toBe(2)
    expect(ada.symbols).toEqual(['AAPL', 'MSFT'])
    expect(ada.lastTransactionAt).toEqual(new Date('2026-11-27T15:00:00Z'))
    expect(ada.lastEvaluationAt).toEqual(new Date('2026-11-28T21:00:00Z'))

    const agent = res.profiles.find(p => p.handle === 'ada-agent')
    expect(agent.defaultAllocation).toBe(25000)
    expect(agent.evaluationCadence).toEqual({ label: 'Weekly', detail: 'Wednesday · After close' })
    expect(agent.latestResearch.headline).toBe('Note')

    for (const item of res.profiles) {
      expect(item.returnPct).toBeNull()
      expect(item).not.toHaveProperty('ownerUserId')
      expect(item).not.toHaveProperty('revision')
      expect(item).not.toHaveProperty('researchPartnerId')
      expect(item).not.toHaveProperty('featuredPortfolioId')
    }
  })
})

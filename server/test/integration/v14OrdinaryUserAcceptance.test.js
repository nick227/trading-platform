import { randomUUID } from 'node:crypto'
import { realSessionToken } from '../support/authFixture.js'
import Fastify from 'fastify'
import jwt from '@fastify/jwt'
import cookie from '@fastify/cookie'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
const clock = vi.hoisted(() => ({ at: '2026-12-01T22:00:00Z' }))
vi.mock('../../src/execution/simulation/operational.js', async original => ({ ...await original(), databaseSimulationTime: async () => new Date(clock.at) }))
vi.mock('../../../worker/src/db/prisma.js', async () => ({ default: (await import('../../src/loaders/prisma.js')).default }))
import db from '../../src/loaders/prisma.js'
import { engineClient } from '../../src/clients/engine.js'
import { authenticate } from '../../src/middleware/authenticate.js'
import executionsRoutes from '../../src/routes/executions.js'
import botsRoutes from '../../src/routes/bots/index.js'
import publicProfilesRoutes from '../../src/routes/publicProfiles.js'
import { evaluateBot, stopBotEngine } from '../../../worker/src/engine/botEngine.js'
import { priceCache } from '../../../worker/src/market/priceCache.js'
import { setMarketOpenState } from '../../../worker/src/market/calendar.js'
import { runSimulationProcessingCycle } from '../../src/jobs/simulationProcessingJob.js'
import { simulationSession } from '../../src/execution/simulation/calendar.js'

import { resetSimSessionCache } from '../../src/services/simulationService.js'

// Real MySQL, ordinary user authentication, existing worker and settlement code.
// Only market observations and time are controlled; no risk/authorization bypass.
// It creates and settles real rows, so it runs only against a disposable database
// (name ending _test or _ci, as in CI). Elsewhere it is skipped, not failed.
const disposableDatabase = /(?:_test|_ci)$/.test(new URL(process.env.DATABASE_URL || 'mysql://x/none').pathname)
if (!disposableDatabase) console.warn('[v14 acceptance] skipped: DATABASE_URL is not a disposable _test/_ci database')

describe.skipIf(!disposableDatabase)('v1.4 ordinary user autonomous paper acceptance', () => {
  let app, user, stranger, portfolio, bot, profile, headers
  const users = []
  const at = value => { clock.at = value; vi.setSystemTime(new Date(value)) }
  beforeAll(async () => {
    if (!new URL(process.env.DATABASE_URL).pathname.match(/(?:_test|_ci)$/)) throw new Error('Disposable test database required')
    vi.useFakeTimers({ toFake: ['Date'] }); at(clock.at)
    vi.stubEnv('BROKER_MODE', 'simulated'); vi.stubEnv('SIM_REPLAY_SESSION', 'latest')
    vi.spyOn(engineClient, 'getSessionClose').mockImplementation(async ticker => ({ ticker, session: clock.at.slice(0,10), close: 100, volume: 10000000, avgVolume20: 10000000, source: 'acceptance_fixture' }))
    vi.spyOn(engineClient, 'getDailyBars').mockResolvedValue({ bars: [['2026-12-01',100,100,100,100,10000000],['2026-12-02',100,110,100,110,10000000],['2026-12-03',110,110,110,110,10000000]] })
    vi.spyOn(engineClient, 'getSimulationObservation').mockImplementation(async (symbol, session) => ({ symbol, session, timeframe: '1d', open: '100', complete: true,
      source: 'isolated_acceptance', sourceVersion: 'v14', adjustmentBasis: 'unadjusted', observedAt: simulationSession(session).closeAt,
      modelVersion: 'daily_session_v1', calendarVersion: 'xnys_2020_2028_v1' }))
    for (let i=0;i<2;i++) users.push(await db.user.create({ data: { email: `v14-${randomUUID()}@example.test`, fullName: 'Isolated acceptance', passwordHash: 'test-only', role: 'user', subscription: { create: { status: 'ACTIVE', endsAt: new Date('2027-01-01T00:00:00Z') } } } }))
    ;[user, stranger] = users
    portfolio = await db.portfolio.create({ data: { id: randomUUID(), userId: user.id, name: 'V14 isolated acceptance', environment: 'internal_sim', accountKind: 'simulated_custom', status: 'active', cashBalance: 100000, totalValue: 100000 } })
    app = Fastify(); await app.register(cookie); await app.register(jwt, { secret: 'isolated-v14-acceptance-secret' })
    await app.register(executionsRoutes, { prefix: '/api/executions' })
    await app.register(async scope => { scope.addHook('preHandler', authenticate); await scope.register(botsRoutes) }, { prefix: '/api/bots' })
    await app.register(publicProfilesRoutes, { prefix: '/api/public/profiles' }); await app.ready()
    headers = { authorization: `Bearer ${(await realSessionToken(app, db, user.id))}` }
  })
  afterAll(async () => {
    stopBotEngine(); resetSimSessionCache(); vi.restoreAllMocks(); vi.unstubAllEnvs(); vi.useRealTimers(); await app?.close()
    for (const u of users) {
      const where={userId:u.id}; const bots=await db.bot.findMany({where,select:{id:true}}); const ids=bots.map(b=>b.id)
      const portfolioIds=(await db.portfolio.findMany({where,select:{id:true}})).map(p=>p.id)
      await db.publicProfile.deleteMany({where:{ownerUserId:u.id}})
      await db.botEvaluation.deleteMany({where:{OR:[{botId:{in:ids}},{portfolioId:{in:portfolioIds}}]}})
      await db.botEvent.deleteMany({where:{botId:{in:ids}}}); await db.botRule.deleteMany({where:{botId:{in:ids}}})
      await db.equityPeak.deleteMany({where:{portfolioId:{in:portfolioIds}}})
      await db.executionAudit.deleteMany({where})
      await db.portfolioCashEntry.deleteMany({where:{OR:[{portfolioId:{in:portfolioIds}},{userId:u.id}]}})
      await db.portfolioCapitalReservation.deleteMany({where:{OR:[{portfolioId:{in:portfolioIds}},{userId:u.id}]}})
      for(const model of ['tradeIntentRecord','execution','bot','defaultPaperPortfolio','portfolio','subscription']) await db[model].deleteMany({where})
      await db.user.delete({where:{id:u.id}})
    }
    await db.simulationObservation.deleteMany({where:{symbol:'SPY',evidence:{path:'$.source',equals:'isolated_acceptance'}}})
  })
  it('activates a user bot, records its evaluation and settles unattended without a browser', async () => {
    const saved=await app.inject({method:'POST',url:'/api/bots/configuration',headers,payload:{portfolioId:portfolio.id,name:'Acceptance rule',enabled:true,
      config:{tickers:['SPY'],direction:'buy',quantity:1,capitalMode:'allocated',allocatedAmount:10000,maxOrderNotional:1000},
      rules:[{type:'price_threshold',name:'Above 90',config:{price:90,operator:'above',direction:'above'},enabled:true}]}})
    expect(saved.statusCode, saved.body).toBe(201); bot=saved.json().data
    priceCache.set('SPY',{last:100,bid:100,ask:100,volume:10000000}); setMarketOpenState(true)
    await evaluateBot(await db.bot.findUnique({where:{id:bot.id},include:{rules:true}}),'SPY')
    const evaluation=await db.botEvaluation.findFirst({where:{botId:bot.id}})
    expect(evaluation,JSON.stringify(evaluation)).toMatchObject({outcome:'order_admitted'})
    const order=await db.execution.findFirst({where:{botId:bot.id}})
    expect(order).toMatchObject({status:'queued',filledPrice:null,simulationEligibleSession:'2026-12-02'})
    expect(order.quantity).toBe(10)
    expect((await app.inject({url:`/api/executions/${order.id}`,headers})).json().data.status).toBe('queued')
    expect((await app.inject({url:`/api/executions/${order.id}`,headers:{authorization:`Bearer ${(await realSessionToken(app, db, stranger.id))}`}})).statusCode).toBe(404)

    profile=await db.publicProfile.create({data:{id:randomUUID(),ownerUserId:user.id,handle:`acceptance-${randomUUID().slice(0,8)}`,displayName:'Acceptance',profileKind:'member',visibility:'public',status:'active',featuredPortfolioId:portfolio.id,methodologyTags:[]}})
    const beforeSettle=await app.inject({url:`/api/public/profiles/${profile.handle}`})
    expect(beforeSettle.statusCode,beforeSettle.body).toBe(200)
    expect(beforeSettle.json().data.simulation.instructions).toEqual(expect.arrayContaining([expect.objectContaining({id:order.id,status:'queued',symbol:'SPY',eligibleSession:'2026-12-02'})]))
    expect(beforeSettle.json().data.simulation.transactions).not.toEqual(expect.arrayContaining([expect.objectContaining({id:order.id})]))

    at('2026-12-02T22:03:00Z')
    await runSimulationProcessingCycle({db,now:async()=>new Date(clock.at)})
    const filled=await db.execution.findUnique({where:{id:order.id}})
    expect(filled).toMatchObject({status:'filled',filledPrice:100,filledQuantity:order.quantity})
    await runSimulationProcessingCycle({db,now:async()=>new Date(clock.at)})
    expect(await db.portfolioCashEntry.count({where:{executionId:order.id}})).toBe(1)
    expect(await db.executionAudit.count({where:{executionId:order.id,eventType:'filled'}})).toBe(1)
    expect(await db.portfolioCapitalReservation.findUnique({where:{executionId:order.id}})).toMatchObject({status:'settled'})

    const refusedOrder=await db.execution.create({data:{id:randomUUID(),userId:user.id,portfolioId:portfolio.id,botId:bot.id,ticker:'QQQ',direction:'buy',quantity:2,price:400,commission:0,fees:0,origin:'bot',status:'refused',refusalReason:'private risk note',simulationContractVersion:1,simulationAcceptedAt:new Date('2026-12-02T21:00:00Z')}})
    const detail=await app.inject({url:`/api/public/profiles/${profile.handle}`})
    expect(detail.statusCode,detail.body).toBe(200)
    expect(detail.json().data.simulation.transactions).toEqual(expect.arrayContaining([expect.objectContaining({id:order.id,session:'2026-12-02',quantity:order.quantity})]))
    expect(detail.json().data.simulation.instructions).not.toEqual(expect.arrayContaining([expect.objectContaining({id:order.id})]))
    expect(detail.json().data.simulation.instructions).toEqual(expect.arrayContaining([expect.objectContaining({id:refusedOrder.id,status:'refused',reason:'order_refused',symbol:'QQQ'})]))
    expect(detail.json().data.simulation.transactions).not.toEqual(expect.arrayContaining([expect.objectContaining({id:refusedOrder.id})]))
    expect(detail.body).not.toContain('private risk note')
    expect(detail.body).not.toContain(user.email)
    await db.publicProfile.update({where:{id:profile.id},data:{visibility:'private'}})
    expect((await app.inject({url:`/api/public/profiles/${profile.handle}`})).statusCode).toBe(404)
    expect((await app.inject({url:`/api/public/profiles/${profile.handle}`,headers})).statusCode).toBe(200)
  })
  it('recovers from session research unavailability and records no_qualified_signal on the same session', async () => {
    resetSimSessionCache()
    at('2026-12-03T22:00:00Z')
    const researchSaved=await app.inject({method:'POST',url:'/api/bots/configuration',headers,payload:{portfolioId:portfolio.id,name:'Acceptance research',enabled:true,
      config:{signalSource:'alpha_research',tickers:['SPY'],direction:'buy',quantity:1,capitalMode:'allocated',allocatedAmount:10000,maxOrderNotional:1000},rules:[]}})
    expect(researchSaved.statusCode,researchSaved.body).toBe(201)
    const researchBot=await db.bot.findUnique({where:{id:researchSaved.json().data.id},include:{rules:true}})
    const locateSpy=vi.spyOn(engineClient,'locateResearchPrediction')
      .mockRejectedValueOnce(new Error('engine temporarily down'))
      .mockResolvedValueOnce({found:false,reason:'no_signal',publicationId:'pub_v14',marketDate:'2026-12-03'})
    await evaluateBot(researchBot,'SPY')
    expect(await db.botEvaluation.findFirst({where:{botId:researchBot.id,session:'2026-12-03',symbolScope:'SPY'}})).toMatchObject({outcome:'research_unavailable',reasonCode:'research_unavailable'})
    await evaluateBot(researchBot,'SPY')
    expect(await db.botEvaluation.findFirst({where:{botId:researchBot.id,session:'2026-12-03',symbolScope:'SPY'}})).toMatchObject({outcome:'no_qualified_signal',reasonCode:'no_qualified_signal'})
    await evaluateBot(researchBot,'SPY')
    expect(locateSpy).toHaveBeenCalledTimes(2)
  })
})

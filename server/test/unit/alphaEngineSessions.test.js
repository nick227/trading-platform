import { afterEach, describe, expect, it, vi } from 'vitest'
import fastify from 'fastify'
import { engineAvailability, regimeLag } from '../../src/services/alphaEngineSessions.js'

const { default: routes, cache } = await import('../../src/routes/alphaEnginePublic.js')

const LIST = {
  contract: 'alpha-engine-session/v1',
  latest_session: '2026-12-04',
  sessions: [{ session: '2026-12-04', status: 'complete' }, { session: '2026-12-03', status: 'complete' }],
  next_before: null
}
const RECORD = { contract: 'alpha-engine-session/v1', session: '2026-12-04', previous_session: '2026-12-03', status: 'complete',
  freshness: { latest_market_session: '2026-12-04' } }

const err = (statusCode, body) => Object.assign(new Error(`Alpha Engine ${statusCode}`), { statusCode, body })

function build(engine, snapshot = { symbol: 'SPY', asOf: new Date('2026-12-03T00:00:00Z'), regime: 'risk_on', createdAt: new Date('2026-12-04T21:15:00Z') }) {
  const prisma = { marketRegime: { findFirst: vi.fn(async () => snapshot) } }
  const app = fastify()
  app.register(routes, { engine, prisma, cache: cache(), sessionCache: cache(), valuePortfolio: async () => ({}) })
  return { app, prisma }
}

describe('regime lag (reporting only)', () => {
  it('counts Alpha Engine sessions newer than the stored regime', () => {
    const lag = regimeLag({ snapshot: { symbol: 'SPY', asOf: new Date('2026-12-03T00:00:00Z'), regime: 'risk_on' },
      recordedSessions: ['2026-12-02', '2026-12-03', '2026-12-04'], latestMarketSession: '2026-12-04' })
    expect(lag).toMatchObject({ asOf: '2026-12-03', alphaEngineSession: '2026-12-04', sessionsBehind: 1, current: false })
    expect(lag.note).toMatch(/21:15 UTC/)
  })

  it('is current when the regime is for the latest session', () => {
    const lag = regimeLag({ snapshot: { asOf: new Date('2026-12-04T00:00:00Z') }, recordedSessions: ['2026-12-04'] })
    expect(lag).toMatchObject({ sessionsBehind: 0, current: true })
  })

  it('reports a missing snapshot without guessing', () => {
    expect(regimeLag({ snapshot: null, recordedSessions: ['2026-12-04'] })).toMatchObject({ asOf: null, sessionsBehind: null, current: false })
  })
})

describe('engine availability', () => {
  it('separates initialization, failed start, unreachable and other errors', () => {
    expect(engineAvailability(err(503, { status: 'initializing', phase: 'preflight', since: 't0' })))
      .toMatchObject({ status: 'initializing', phase: 'preflight', since: 't0' })
    expect(engineAvailability(err(503, { status: 'failed', failure: { reason: 'preflight_refused_start' } })))
      .toMatchObject({ status: 'failed', reason: 'preflight_refused_start' })
    expect(engineAvailability(Object.assign(err(502), { cause: { code: 'ECONNREFUSED' } })))
      .toEqual({ status: 'unreachable', detail: 'ECONNREFUSED' })
    expect(engineAvailability(err(500, null)).status).toBe('error')
  })
})

describe('/sessions routes', () => {
  it('lists sessions with the simulation regime lag', async () => {
    const engine = { getSessions: vi.fn(async () => LIST) }
    const { app } = build(engine)
    const res = await app.inject({ method: 'GET', url: '/sessions?limit=5' })
    expect(res.statusCode).toBe(200)
    expect(engine.getSessions).toHaveBeenCalledWith({ limit: 5, before: undefined })
    const body = res.json()
    expect(body.data.latest_session).toBe('2026-12-04')
    expect(body.tradingPlatform.regime).toMatchObject({ asOf: '2026-12-03', sessionsBehind: 1, current: false })
  })

  it('pages history without a regime block and validates dates', async () => {
    const engine = { getSessions: vi.fn(async () => ({ ...LIST, sessions: [] })) }
    const { app } = build(engine)
    const res = await app.inject({ method: 'GET', url: '/sessions?before=2026-12-03' })
    expect(res.json().tradingPlatform.regime).toBeNull()
    expect((await app.inject({ method: 'GET', url: '/sessions?before=friday' })).statusCode).toBe(400)
  })

  it('serves the latest record and one session, mapping 404', async () => {
    const engine = {
      getLatestSession: vi.fn(async () => RECORD),
      getSession: vi.fn(async (s) => { if (s === '2026-11-02') throw err(404); return { ...RECORD, session: s } })
    }
    const { app } = build(engine)
    const latest = (await app.inject({ method: 'GET', url: '/sessions/latest' })).json()
    expect(latest.data.session).toBe('2026-12-04')
    expect(latest.tradingPlatform.regime.sessionsBehind).toBe(1)
    expect((await app.inject({ method: 'GET', url: '/sessions/2026-12-03' })).json().data.session).toBe('2026-12-03')
    expect((await app.inject({ method: 'GET', url: '/sessions/2026-11-02' })).statusCode).toBe(404)
    expect((await app.inject({ method: 'GET', url: '/sessions/yesterday' })).statusCode).toBe(400)
  })

  it('reports initialization distinctly from failure', async () => {
    const engine = { getLatestSession: vi.fn(async () => { throw err(503, { status: 'initializing', phase: 'preflight' }) }) }
    const { app } = build(engine)
    const res = await app.inject({ method: 'GET', url: '/sessions/latest' })
    expect(res.statusCode).toBe(503)
    expect(res.json()).toMatchObject({ error: 'alpha_engine_unavailable', engine: { status: 'initializing', phase: 'preflight' } })
  })
})

describe('engineClient.checkHealth', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('returns initializing, not unreachable, while Alpha Engine verifies its database', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ status: 'initializing', phase: 'preflight' }), { status: 503 })))
    const { engineClient } = await import('../../src/clients/engine.js')
    const health = await engineClient.checkHealth()
    expect(health).toMatchObject({ status: 'initializing', phase: 'preflight' })
  })

  it('returns unreachable when the connection is refused', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => { throw Object.assign(new TypeError('fetch failed'), { cause: { code: 'ECONNREFUSED' } }) }))
    const { engineClient } = await import('../../src/clients/engine.js')
    expect((await engineClient.checkHealth()).status).toBe('unreachable')
  })
})

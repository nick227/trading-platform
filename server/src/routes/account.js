import prisma from '../loaders/prisma.js'
import { authenticate } from '../middleware/authenticate.js'
import { encrypt } from '../utils/encryption.js'
import { generateId, ID_PREFIXES } from '../utils/idGenerator.js'
import { getReconcileStatus, reconcileBrokerActivity } from '../services/brokerReconciliationService.js'
import { DEFAULT_TRADABLE_SYMBOLS, simulationConfig } from '../services/simulationService.js'
import { valuePortfolio, valueHistory } from '../services/portfolioValuationService.js'
import {
  AccountDomainError,
  connectOrRotateBrokerAccount,
  disconnectUserBrokerConnections
} from '../services/accountDomainService.js'
import { sendAuthError } from '../services/auth/tokens.js'
import { clearSessionCookie } from '../services/auth/sessions.js'
import { updateProfile } from '../services/auth/lifecycle.js'
import {
  buildExport,
  deleteAccount,
  disableTwoFactor,
  enableTwoFactor,
  exportCsv,
  exportRetryAfter,
  markExported,
  startTwoFactorSetup,
  twoFactorStatus
} from '../services/auth/account.js'

function requestedPortfolioId(request) {
  const id = request.query?.portfolioId ?? request.body?.portfolioId
  return typeof id === 'string' && id.trim() ? id.trim() : null
}

export default async function accountRoutes(fastify) {
  // Enforce authentication across all account routes
  fastify.addHook('preHandler', authenticate)

  // GET /api/account — account summary for authenticated user (authoritative valuation)
  fastify.get('/', async (request, reply) => {
    try {
      const userId = request.user.id
      const v = await valuePortfolio(userId, { portfolioId: requestedPortfolioId(request) })
      return reply.send({
        equity:         v.equity,
        buying_power:   v.cash !== null ? Math.max(0, v.cash) : null,
        cash:           v.cash,
        total_pnl:      v.totalPnl,
        realized_pnl:   v.realizedPnl,
        unrealized_pnl: v.unrealizedPnl,
        total_trades:   v.fillCount,
        source:         v.source,
        prices_as_of:   v.pricesAsOf,
      })
    } catch (error) {
      return reply.code(500).send({ error: error.message })
    }
  })

  // GET /api/account/valuation — full portfolio valuation (summary + holdings + bot attribution)
  fastify.get('/valuation', async (request, reply) => {
    try {
      return reply.send({ data: await valuePortfolio(request.user.id, { portfolioId: requestedPortfolioId(request) }) })
    } catch (error) {
      return reply.code(500).send({ error: error.message })
    }
  })

  // GET /api/account/value-history — the user's own daily portfolio value series
  fastify.get('/value-history', async (request, reply) => {
    try {
      const range = ['1M', '3M', '6M', '1Y'].includes(request.query?.range) ? request.query.range : '3M'
      return reply.send({ data: await valueHistory(request.user.id, { range, portfolioId: requestedPortfolioId(request) }) })
    } catch (error) {
      return reply.code(500).send({ error: error.message })
    }
  })

  // GET /api/account/positions — open holdings valued at the latest known close
  fastify.get('/positions', async (request, reply) => {
    try {
      const v = await valuePortfolio(request.user.id, { portfolioId: requestedPortfolioId(request) })
      return reply.send(v.positions.map((p) => ({
        symbol:         p.symbol,
        quantity:       p.quantity,
        avg_price:      p.avgPrice,
        cost_basis:     p.costBasis,
        current_price:  p.price,
        price_session:  p.priceSession,
        market_value:   p.marketValue,
        unrealized_pnl: p.unrealizedPnl,
      })))
    } catch (error) {
      return reply.code(500).send({ error: error.message })
    }
  })

  // POST /api/account/broker-credentials — save or update Alpaca keys for the logged-in user
  fastify.post('/broker-credentials', async (request, reply) => {
    const { apiKey, apiSecret, paper = true } = request.body ?? {}
    if (!apiKey || !apiSecret) {
      return reply.code(400).send({ error: 'apiKey and apiSecret are required' })
    }
    if (!paper && process.env.ALLOW_LIVE_TRADING !== 'true') {
      return reply.code(403).send({
        error: 'Live brokerage execution is disabled. Only Alpaca paper credentials may be connected.',
        code: 'LIVE_TRADING_DISABLED'
      })
    }

    const userId = request.user.id

    // Verify credentials against Alpaca before saving
    const base = paper ? 'https://paper-api.alpaca.markets' : 'https://api.alpaca.markets'
    let verifiedAccount = null
    try {
      const verifyRes = await fetch(`${base}/v2/account`, {
        headers: { 'APCA-API-KEY-ID': apiKey, 'APCA-API-SECRET-KEY': apiSecret }
      })
      if (!verifyRes.ok) {
        return reply.code(400).send({ error: 'Invalid Alpaca credentials — verification failed' })
      }
      verifiedAccount = await verifyRes.json().catch(() => null)
    } catch {
      return reply.code(502).send({ error: 'Could not reach Alpaca to verify credentials' })
    }

    try {
      const { connection } = await connectOrRotateBrokerAccount({
        userId,
        apiKey,
        apiSecret,
        paper,
        verifiedAccount,
        prismaClient: prisma
      })
      return reply.send({
        ok: true,
        paper,
        ...(connection ? { brokerConnectionId: connection.id, externalAccountId: connection.externalAccountId } : {})
      })
    } catch (err) {
      if (err instanceof AccountDomainError) {
        return reply.code(err.statusCode).send({ error: err.message, code: err.code })
      }
      throw err
    }
  })

  // GET /api/account/broker-credentials — check if broker account is connected
  fastify.get('/broker-credentials', async (request, reply) => {
    const userId = request.user.id
    const sim = simulationConfig()
    const v = await valuePortfolio(userId, { portfolioId: requestedPortfolioId(request) })
    const environment = v.environment ?? 'internal_sim'
    if (environment === 'alpaca_live' || v.reason === 'live_disabled') {
      return reply.send({
        connected: false, paper: false, simulated: false, environment: 'alpaca_live',
        portfolioId: v.portfolioId ?? null, portfolioName: v.portfolioName ?? null,
        status: 'live_disabled', equity: null, cash: null, buyingPower: null,
      })
    }
    if (environment === 'alpaca_paper') {
      const unavailable = v.source === 'unavailable' || v.cash == null
      return reply.send({
        connected: !unavailable, paper: true, simulated: false, environment,
        portfolioId: v.portfolioId ?? null, portfolioName: v.portfolioName ?? null,
        status: unavailable ? 'unavailable' : 'alpaca_paper',
        equity: unavailable ? null : v.equity,
        cash: unavailable ? null : v.cash,
        buyingPower: unavailable ? null : (v.buyingPower ?? null),
        lastVerifiedAt: null, accountNumber: null,
      })
    }
    return reply.send({
      connected: true, paper: true, simulated: true, environment: 'internal_sim',
      portfolioId: v.portfolioId ?? v.defaultPaperPortfolioId ?? null,
      portfolioName: v.portfolioName ?? null,
      mode: v.simMode ?? sim.mode, session: v.session ?? sim.session, status: 'tradeloom_paper',
      tradableSymbols: sim.tradableSymbols ?? DEFAULT_TRADABLE_SYMBOLS,
      lastVerifiedAt: null, accountNumber: null,
      equity: v.equity, cash: v.cash, openingCash: v.openingCash ?? null,
      buyingPower: v.cash !== null ? Math.max(0, v.cash) : null,
    })
  })

  // DELETE /api/account/broker-credentials — disconnect broker account & halt bound brokerage portfolios
  fastify.delete('/broker-credentials', async (request, reply) => {
    const userId = request.user.id
    const res = await disconnectUserBrokerConnections(userId, { prismaClient: prisma })
    return reply.send({ ok: true, ...(res ?? { deleted: false }) })
  })

  // ── CadenceDesk /settings/account ───────────────────────────────────────────

  // PUT /api/account/profile { fullName, email?, currentPassword? } — a new email is confirmed by link first.
  fastify.put('/profile', async (request, reply) => {
    try {
      return await updateProfile(prisma, { user: request.user, body: request.body ?? {} })
    } catch (err) {
      return sendAuthError(reply, err)
    }
  })

  fastify.get('/2fa', async (request) => twoFactorStatus(request.user))

  fastify.post('/2fa/setup', async (request, reply) => {
    try {
      return await startTwoFactorSetup(prisma, request.user)
    } catch (err) {
      return sendAuthError(reply, err)
    }
  })

  fastify.post('/2fa/enable', async (request, reply) => {
    try {
      return await enableTwoFactor(prisma, request.user, request.body?.code)
    } catch (err) {
      return sendAuthError(reply, err)
    }
  })

  fastify.post('/2fa/disable', async (request, reply) => {
    try {
      return await disableTwoFactor(prisma, request.user, { currentPassword: request.body?.currentPassword, code: request.body?.code })
    } catch (err) {
      return sendAuthError(reply, err)
    }
  })

  // POST /api/account/export { format: 'json' | 'csv' } — one per hour; never passwords, 2FA secrets or broker tokens.
  fastify.post('/export', async (request, reply) => {
    const userId = request.user.id
    const wait = exportRetryAfter(userId)
    if (wait > 0) {
      reply.header('Retry-After', String(wait))
      return reply.code(429).send({ error: { code: 'EXPORT_RATE_LIMITED', message: `One export per hour. Try again in ${Math.ceil(wait / 60)} minutes.` }, retryAfterSeconds: wait })
    }
    const format = request.body?.format === 'csv' ? 'csv' : 'json'
    const archive = await buildExport(prisma, userId)
    markExported(userId)
    const stamp = archive.generatedAt.slice(0, 10)
    return format === 'csv'
      ? { format, message: 'Export ready: fills and daily reports as CSV.', files: exportCsv(archive), filenamePrefix: `cadencedesk-${stamp}` }
      : { format, message: 'Export ready (JSON).', filename: `cadencedesk-export-${stamp}.json`, archive }
  })

  // DELETE /api/account { email, password, code? } — revokes every session, wipes broker tokens, marks deleted.
  fastify.delete('/', async (request, reply) => {
    try {
      const result = await deleteAccount(prisma, request.user, request.body ?? {}, { log: request.log })
      clearSessionCookie(reply)
      return result
    } catch (err) {
      return sendAuthError(reply, err)
    }
  })

  fastify.get('/reconcile-status', async (request, reply) => {
    const userId = request.user.id
    const status = await getReconcileStatus(String(userId), { portfolioId: requestedPortfolioId(request) })
    return reply.send(status)
  })

  fastify.post('/reconcile', async (request, reply) => {
    const userId = request.user.id
    try {
      const result = await reconcileBrokerActivity(String(userId), { portfolioId: requestedPortfolioId(request) })
      return reply.send(result)
    } catch (error) {
      if (error?.code === 'BROKER_NOT_CONFIGURED' || error?.code === 'BROKER_CREDENTIALS_INVALID') {
        return reply.code(403).send({ error: error.message })
      }
      if (error?.code === 'LIVE_TRADING_DISABLED') {
        return reply.code(403).send({ error: error.message })
      }
      return reply.code(503).send({ error: 'Broker reconciliation failed', detail: error.message })
    }
  })
}

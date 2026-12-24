import authRoutes from '../routes/auth.js'
import researchPartnerRoutes from '../routes/researchPartners/index.js'
import strategiesRoutes from '../routes/strategies.js'
import predictionsRoutes from '../routes/predictions.js'
import operatorBotRoutes from '../routes/bot.js'
import executionRoutes from '../routes/executions.js'
import portfolioRoutes from '../routes/portfolios.js'
import opsRoutes from '../routes/ops.js'
import engineRoutes from '../routes/engine.js'
import performanceRoutes from '../routes/performance.js'
import accountRoutes from '../routes/account.js'
import marketRoutes from '../routes/market.js'
import botRoutes from '../routes/bots/index.js'
import riskRoutes from '../routes/risk.js'
import metricsRoutes from '../routes/metrics.js'
import backtestRoutes from '../routes/backtests.js'
import publicStrategyRoutes from '../routes/publicStrategies.js'
import publicPlatformBotRoutes from '../routes/publicPlatformBots.js'
import publicAiStockTraderRoutes from '../routes/publicAiStockTrader.js'
import publicResearchRoutes from '../routes/publicResearch.js'
import publicBuyListRoutes from '../routes/publicBuyLists.js'
import communityRoutes from '../routes/community.js'
import sessionDeskRoutes from '../routes/sessionDesk.js'
import dashboardRoutes from '../routes/dashboard.js'
import aiStrategyRoutes from '../routes/aiStrategyRoutes.js'
import adminRoutes from '../routes/adminRoutes.js'
import adminSecurityRoutes from '../routes/adminSecurities.js'
import stocksRoutes from '../routes/stocks.js'
import alphaEngineConsoleRoutes from '../routes/alphaEngineConsole.js'
import alphaEnginePublicRoutes from '../routes/alphaEnginePublic.js'
import v2Routes from '../routes/v2/index.js'
import v2ProfileRoutes from '../routes/v2/profiles.js'
import publicStatusRoutes from '../routes/publicStatusRoutes.js'
import publicWaitlistRoutes from '../routes/publicWaitlist.js'
import billingRoutes from '../routes/billing.js'
import connectionRoutes from '../routes/connections.js'
import researchApiRoutes from '../routes/researchApi.js'
import researchWorkerRoutes from '../routes/researchWorker.js'
import { authenticate, attachUser, requireVerified } from '../middleware/authenticate.js'
import { engineClient } from '../clients/engine.js'

// Unmounted for CadenceDesk (PR #0): /api/broker (legacy BrokerAccount dual write), /api/alpaca, /api/trade,
// /api/orders and /api/public/profiles (old AI personality roster). The modules and their unit tests stay for
// reference; broker connections now go through /api/connections only. LEGACY_UNMOUNTED_PREFIXES is asserted
// by the API contract test.
export const LEGACY_UNMOUNTED_PREFIXES = Object.freeze(['/api/broker', '/api/alpaca', '/api/trade', '/api/orders', '/api/public/profiles'])

export default async function registerRoutes(app) {
  await app.register(authRoutes,        { prefix: '/api/auth' })
  await app.register(adminRoutes,       { prefix: '/api/admin' })
  await app.register(adminSecurityRoutes, { prefix: '/api/admin' })
  await app.register(alphaEngineConsoleRoutes, { prefix: '/api/alpha-engine/console' })
  // Public read-only engine data for /alpha-engine (my-stocks needs a login).
  await app.register(alphaEnginePublicRoutes, { prefix: '/api/alpha-engine/public' })
  // Public, no login: XNYS session and feed/job health for the shell's /status page.
  await app.register(publicStatusRoutes, { prefix: '/api/public/status' })
  // Public, no login: /request-access beta waitlist (rate-limited, silent on duplicates).
  await app.register(publicWaitlistRoutes, { prefix: '/api/public/waitlist' })
  // V2 Member Profiles & Follows (public reads for public profiles; authenticated writes inside plugin).
  await app.register(v2ProfileRoutes, { prefix: '/api/v2/profiles' })
  // Public, no login: TradeLoom's standardized strategy evidence.
  await app.register(publicStrategyRoutes, { prefix: '/api/public/strategies' })
  // Public: recorded paper-trading results of TradeLoom's own bots (not backtests).
  await app.register(publicPlatformBotRoutes, { prefix: '/api/public/platform-bots' })
  await app.register(publicAiStockTraderRoutes, { prefix: '/api/public/ai-stock-trader' })
  await app.register(publicResearchRoutes, { prefix: '/api/public/research' })
  await app.register(publicBuyListRoutes, { prefix: '/api/public/buy-lists' })
  // Local research worker polls outbound; authenticated by RESEARCH_WORKER_KEY, not a user session.
  await app.register(researchWorkerRoutes, { prefix: '/api/internal/research' })
  await app.register(async (directory) => {
    directory.addHook('preHandler', attachUser)
    await directory.register(stocksRoutes, { prefix: '/api/stocks' })
  })
  await app.register(aiStrategyRoutes, { prefix: '/api/ai' })
  await app.register(strategiesRoutes,  { prefix: '/api/strategies' })
  await app.register(predictionsRoutes, { prefix: '/api/predictions' })
  // /api/bots disabled until schema/service alignment is complete.
  // The worker bot engine is the source of truth; this HTTP surface is currently unsafe to expose.
  await app.register(operatorBotRoutes, { prefix: '/api/bot' })

  // Bot CRUD (rule bots) — requires auth.
  // The worker is still the runtime engine; these routes manage configuration only.
  await app.register(async (secured) => {
    secured.addHook('preHandler', authenticate)
    await secured.register(botRoutes, { prefix: '/api/bots' })
    await secured.register(researchPartnerRoutes, { prefix: '/api/research-partners' })
    await secured.register(backtestRoutes, { prefix: '/api/backtests' })
    await secured.register(communityRoutes, { prefix: '/api/community' })
    await secured.register(sessionDeskRoutes, { prefix: '/api/session-desk' })
    await secured.register(dashboardRoutes, { prefix: '/api/dashboard' })
    // CadenceDesk /settings/billing and /settings/connections (own account only).
    await secured.register(billingRoutes, { prefix: '/api/billing' })
    await secured.register(connectionRoutes, { prefix: '/api/connections' })
    // Desk data needs a verified email (accounts that predate verification were backfilled as verified).
    await secured.register(async (desk) => {
      desk.addHook('preHandler', requireVerified)
      await desk.register(v2Routes, { prefix: '/api/v2' })
      await desk.register(researchApiRoutes, { prefix: '/api/research' })
    })
  })
  await app.register(executionRoutes,   { prefix: '/api/executions' })
  await app.register(portfolioRoutes,   { prefix: '/api/portfolios' })
  await app.register(opsRoutes,         { prefix: '/api/ops' })
  await app.register(engineRoutes,      { prefix: '/api/engine' })
  await app.register(performanceRoutes, { prefix: '/api/performance' })
  await app.register(accountRoutes,     { prefix: '/api/account' })
  await app.register(marketRoutes,     { prefix: '/api/market' })
  await app.register(riskRoutes,        { prefix: '/api/risk' })
  await app.register(metricsRoutes,     { prefix: '/api/metrics' })

  // Direct root regime mapping for UI components calling /api/regime/:symbol
  app.get('/api/regime/:symbol', async (request, reply) => {
    try {
      const data = await engineClient.getRegime(request.params.symbol)
      return reply.send({ success: true, data })
    } catch (error) {
      request.log?.warn?.({ err: error, symbol: request.params.symbol }, 'Failed to fetch regime from engine, returning degraded fallback')
      return reply.send({
        success: true,
        data: {
          symbol: request.params.symbol,
          marketRegime: 'UNKNOWN',
          confidence: 0,
          isDegraded: true,
          source: 'fallback'
        }
      })
    }
  })

  // Direct root tickers alias
  app.get('/tickers', async (request, reply) => {
    try {
      const data = await engineClient.getTickers()
      return reply.send({ success: true, data })
    } catch (error) {
      return reply.code(error.status ?? 500).send({ error: error.message })
    }
  })
}

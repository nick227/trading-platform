import 'dotenv/config'
import createApp from './loaders/fastify.js'
import registerRoutes from './loaders/routes.js'
import prisma from './loaders/prisma.js'
import { startSchedulers } from './jobs/scheduler.js'
import { warmCache } from './clients/engine.js'
import { startEngineReadMeter } from './clients/engineReadMeter.js'
import { ensurePlatformFleet } from './services/platformFleetService.js'
import { adoptPlatformPersonalities } from './services/community/platformPersonalities.js'
import { authReadiness } from './services/auth/betaFlags.js'

async function start() {
  const app = await createApp()

  await registerRoutes(app)
  startEngineReadMeter(prisma, { process: 'api' })
  await startSchedulers()

  // TradeLoom v2: Alpha Engine day plans and outcomes (practice menu). Opt-in per environment.
  if (String(process.env.V2_DAYPLAN_INGEST_ENABLED ?? '').toLowerCase() === 'true') {
    const [{ startDayplanIngest }, { fetchDayplan, fetchSetupOutcomes }, { isSimulationTradingDay }, { previousSession }] = await Promise.all([
      import('./v2/dayplanIngest.js'), import('./clients/engine.js'), import('./execution/simulation/calendar.js'), import('./v2/chart.js')])
    startDayplanIngest({ prisma, fetchPlan: fetchDayplan, fetchOutcomes: fetchSetupOutcomes, isTradingDay: isSimulationTradingDay, previousSession, log: app.log })
  }

  // One-time, append-only correction of AI books whose opening cash absorbed their fills.
  import('./services/ai/openingCashRepair.js')
    .then(({ repairDoubleCountedOpeningCash }) => repairDoubleCountedOpeningCash())
    .then((r) => { if (r.length) console.log('[opening_cash_repair]', JSON.stringify(r)) })
    .catch((err) => console.error('[opening_cash_repair] failed:', err?.message ?? err))

  // TradeLoom's own paper bots (one per rule-based strategy). Opt-in per environment.
  if (process.env.ENABLE_PLATFORM_FLEET === 'true') {
    ensurePlatformFleet()
      .then((r) => {
        console.log('[platform_fleet]', JSON.stringify(r.map(({ templateId, status }) => ({ templateId, status }))))
        return adoptPlatformPersonalities({ apply: true })
          .then((adopted) => {
            const summary = adopted.results.map(({ botId, status, handle, broadcastingEnabled }) => ({
              botId,
              status,
              handle,
              broadcastingEnabled: Boolean(broadcastingEnabled),
            }))
            console.log('[platform_personalities]', JSON.stringify(summary))
          })
      })
      .catch((err) => console.error('[platform_fleet] provisioning failed:', err?.message ?? err))
  }

  const signals = ['SIGINT', 'SIGTERM']
  signals.forEach(signal => {
    process.on(signal, async () => {
      console.log(`Received ${signal}, shutting down gracefully`)
      await app.close()
      await prisma.$disconnect()
      process.exit(0)
    })
  })

  try {
    const port = process.env.PORT || 3001
    const host = process.env.HOST || '0.0.0.0'
    await app.listen({ port, host })
    console.log(`Server listening on http://${host}:${port}`)
    const auth = authReadiness()
    // Settings only, never secrets: which account-security pieces are active and what is missing.
    console[auth.signupBlocked ? 'error' : auth.problems.length ? 'warn' : 'log']('[auth_readiness]', JSON.stringify(auth))
    console.log(`API docs available at http://${host}:${port}/docs`)

    // Warm cache after server is ready
    warmCache().catch(err => console.error('Cache warm-up failed:', err))
  } catch (err) {
    app.log.error(err)
    process.exit(1)
  }
}

start()

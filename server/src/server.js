import 'dotenv/config'
import createApp from './loaders/fastify.js'
import registerRoutes from './loaders/routes.js'
import prisma from './loaders/prisma.js'
import { startSchedulers } from './jobs/scheduler.js'
import { warmCache } from './clients/engine.js'
import { ensurePlatformFleet, ensurePlatformRiskVariants } from './services/platformFleetService.js'

async function start() {
  const app = await createApp()

  await registerRoutes(app)
  await startSchedulers()

  // TradeLoom's own paper bots (one per rule-based strategy). Opt-in per environment.
  if (process.env.ENABLE_PLATFORM_FLEET === 'true') {
    ensurePlatformFleet()
      .then((r) => console.log('[platform_fleet]', JSON.stringify(r.map(({ templateId, status }) => ({ templateId, status })))))
      .catch((err) => console.error('[platform_fleet] provisioning failed:', err?.message ?? err))
  }
  // Risk-sized paper variants of the fleet (sized from Alpha Engine's normal-week range). Separate opt-in.
  if (process.env.ENABLE_PLATFORM_FLEET === 'true' && process.env.ENABLE_PLATFORM_RISK_VARIANTS === 'true') {
    ensurePlatformRiskVariants()
      .then((r) => console.log('[platform_fleet:risk]', JSON.stringify(r.map(({ templateId, status }) => ({ templateId, status })))))
      .catch((err) => console.error('[platform_fleet:risk] provisioning failed:', err?.message ?? err))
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
    console.log(`API docs available at http://${host}:${port}/docs`)

    // Warm cache after server is ready
    warmCache().catch(err => console.error('Cache warm-up failed:', err))
  } catch (err) {
    app.log.error(err)
    process.exit(1)
  }
}

start()

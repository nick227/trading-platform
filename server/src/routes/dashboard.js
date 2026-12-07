import { readNightlyDigest } from '../dashboard/nightlyDigest.js'

/** Read-only overnight rows for /dashboard. Nothing here writes a plan, a gate, or a book. */
export default async function dashboardRoutes(app) {
  app.get('/digest', async () => ({ data: await readNightlyDigest() }))
}

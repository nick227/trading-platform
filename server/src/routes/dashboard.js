import { readDailyDesk } from '../dashboard/dailyDeskService.js'
import { readNightlyDigest } from '../dashboard/nightlyDigest.js'

/** Read-only research endpoints for /dashboard. Nothing here triggers AI or writes state. */
export default async function dashboardRoutes(app) {
  app.get('/digest', async (request, reply) => {
    try {
      const date = typeof request.query?.date === 'string' ? request.query.date : null
      return { data: await readNightlyDigest({ date }) }
    } catch (err) {
      request.log?.error?.(err, 'dashboard/digest failed')
      return reply.code(500).send({ error: 'Unable to load daily digest.' })
    }
  })

  app.get('/daily-desk', async (request, reply) => {
    try {
      const date = typeof request.query?.date === 'string' ? request.query.date : null
      return { data: await readDailyDesk({ date }) }
    } catch (err) {
      request.log?.error?.(err, 'dashboard/daily-desk failed')
      return reply.code(500).send({ error: 'Unable to load daily research desk.' })
    }
  })
}

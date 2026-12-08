import { getPublication, listPublications } from '../services/researchLedger/publications.js'
import { researchNetwork } from '../services/researchLedger/network.js'
import { researchCalendar } from '../services/researchLedger/calendar.js'
import { researchAccuracy } from '../services/researchLedger/accuracy.js'
import { symbolResearch } from '../services/researchLedger/symbolResearch.js'
import { publicationPrices } from '../services/researchLedger/publicationPrices.js'

/** Public research: the AI personalities' publications. Read-only; no private ledgers. */
export default async function publicResearchRoutes(app) {
  app.get('/findings', async (request, reply) => {
    const q = request.query ?? {}
    const data = await listPublications({ handle: q.handle ? String(q.handle).toLowerCase() : null, symbol: q.symbol ?? null,
      limit: q.limit, offset: q.offset, before: /^\d{4}-\d{2}-\d{2}$/.test(q.before ?? '') ? q.before : null })
    reply.header('Cache-Control', 'public, max-age=60')
    return { data }
  })

  app.get('/findings/:id', async (request, reply) => {
    const data = await getPublication(request.params.id)
    if (!data) return reply.code(404).send({ error: { code: 'PUBLICATION_NOT_FOUND', message: 'This research publication does not exist or is not public.' } })
    reply.header('Cache-Control', 'public, max-age=60')
    return { data }
  })

  app.get('/findings/:id/prices', async (request, reply) => {
    const data = await publicationPrices(request.params.id)
    if (!data) return reply.code(404).send({ error: { code: 'PUBLICATION_NOT_FOUND', message: 'This research publication does not exist or is not public.' } })
    reply.header('Cache-Control', 'public, max-age=900')
    return { data }
  })

  app.get('/network', async (_request, reply) => {
    const data = await researchNetwork()
    reply.header('Cache-Control', 'public, max-age=120')
    return { data }
  })

  app.get('/calendar', async (request, reply) => {
    const q = request.query ?? {}
    const data = await researchCalendar({ from: q.from ?? null, to: q.to ?? null })
    reply.header('Cache-Control', 'public, max-age=120')
    return { data }
  })

  app.get('/accuracy', async (_request, reply) => {
    const data = await researchAccuracy()
    reply.header('Cache-Control', 'public, max-age=300')
    return { data }
  })

  app.get('/symbols/:symbol', async (request, reply) => {
    const data = await symbolResearch(request.params.symbol)
    if (!data) return reply.code(400).send({ error: { code: 'INVALID_SYMBOL', message: 'Use a ticker symbol such as AAPL.' } })
    reply.header('Cache-Control', 'public, max-age=120')
    return { data }
  })
}

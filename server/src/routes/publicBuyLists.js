import prisma from '../loaders/prisma.js'
import { createBuyListService } from '../services/community/buyListService.js'
import { CommunityNotFoundError } from '../services/community/errors.js'

function sendCommunityError(reply, err) {
  const status = Number.isInteger(err?.statusCode) ? err.statusCode : 500
  if (status >= 500) throw err
  return reply.code(status).send({ error: { code: err.code || 'COMMUNITY_ERROR', message: err.message } })
}

export default async function publicBuyListRoutes(app) {
  const buyLists = createBuyListService({ db: prisma })

  app.get('/', async (_request, reply) => {
    const data = await buyLists.listPublished()
    reply.header('Cache-Control', 'public, max-age=60')
    return { data: { buyLists: data.map(row => row.publication ? { ...row, lines: row.publication.lines, total: row.publication.total, name: row.publication.name, description: row.publication.description } : row) } }
  })

  app.get('/:id', async (request, reply) => {
    try {
      const rows = await buyLists.listPublished()
      const found = rows.find(row => row.id === String(request.params.id))
      if (!found?.publication) throw new CommunityNotFoundError('Buy List not found')
      reply.header('Cache-Control', 'public, max-age=60')
      return { data: { ...found, name: found.publication.name, description: found.publication.description, lines: found.publication.lines, total: found.publication.total } }
    } catch (err) {
      return sendCommunityError(reply, err)
    }
  })
}

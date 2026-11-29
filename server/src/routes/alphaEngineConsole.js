import { authenticate } from '../middleware/authenticate.js'
import { engineClient } from '../clients/engine.js'
import { CONSOLE_SECTIONS, consoleQuery, presentConsole } from '../services/alphaEngineConsole.js'

export default async function alphaEngineConsoleRoutes(app) {
  app.get('/:section', { preHandler: [authenticate] }, async (request, reply) => {
    const { section } = request.params
    if (!CONSOLE_SECTIONS.includes(section)) {
      return reply.code(404).send({ error: 'unknown_section' })
    }
    const admin = request.user?.role === 'admin'
    try {
      const payload = await engineClient.getResearchConsole(section, consoleQuery(request.query, { admin }))
      return { data: presentConsole(payload, { admin }) }
    } catch (error) {
      const status = Number(error.statusCode)
      const code = status >= 400 && status < 600 ? status : 502
      return reply.code(code).send({ error: error.message || 'Alpha Engine unreachable' })
    }
  })

  app.get('/tasks/:taskId', { preHandler: [authenticate] }, async (request, reply) => {
    const admin = request.user?.role === 'admin'
    try {
      const payload = await engineClient.getResearchTask(request.params.taskId, consoleQuery(request.query, { admin }))
      return { data: presentConsole(payload, { admin }) }
    } catch (error) {
      const status = Number(error.statusCode)
      const code = status >= 400 && status < 600 ? status : 502
      return reply.code(code).send({ error: error.message || 'Alpha Engine unreachable' })
    }
  })
}

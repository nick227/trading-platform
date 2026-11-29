import { authenticate } from '../middleware/authenticate.js'
import { engineClient } from '../clients/engine.js'
import { CONSOLE_SECTIONS, consoleQuery, presentConsole } from '../services/alphaEngineConsole.js'
import { getPlatformTask, listPlatformTasks, setPlatformTaskEnabled } from '../services/platformTasks.js'

function proxyError(error, reply) {
  const status = Number(error.statusCode)
  const code = status >= 400 && status < 600 ? status : 502
  return reply.code(code).send({ error: error.message || 'Alpha Engine unreachable' })
}

export default async function alphaEngineConsoleRoutes(app) {
  app.get('/:section', { preHandler: [authenticate] }, async (request, reply) => {
    const { section } = request.params
    if (!CONSOLE_SECTIONS.includes(section)) {
      return reply.code(404).send({ error: 'unknown_section' })
    }
    const admin = request.user?.role === 'admin'
    if (section !== 'tasks') {
      try {
        const payload = await engineClient.getResearchConsole(section, consoleQuery(request.query, { admin }))
        return { data: presentConsole(payload, { admin }) }
      } catch (error) {
        return proxyError(error, reply)
      }
    }
    let engineTasks = []
    try {
      const payload = await engineClient.getResearchConsole(section, consoleQuery(request.query, { admin }))
      engineTasks = presentConsole(payload, { admin }).tasks ?? []
    } catch {
      engineTasks = []
    }
    const local = await listPlatformTasks({ admin }).catch(() => [])
    return { data: { tasks: [...engineTasks, ...local] } }
  })

  app.get('/tasks/:taskId', { preHandler: [authenticate] }, async (request, reply) => {
    const admin = request.user?.role === 'admin'
    const local = await getPlatformTask(request.params.taskId, { admin, ...request.query }).catch(() => null)
    if (local) return { data: presentConsole(local, { admin }) }
    try {
      const payload = await engineClient.getResearchTask(request.params.taskId, consoleQuery(request.query, { admin }))
      return { data: presentConsole(payload, { admin }) }
    } catch (error) {
      return proxyError(error, reply)
    }
  })

  app.post('/tasks/:taskId', { preHandler: [authenticate] }, async (request, reply) => {
    if (request.user?.role !== 'admin') return reply.code(403).send({ error: 'admin_required' })
    const enabled = request.body?.enabled
    if (typeof enabled !== 'boolean') return reply.code(422).send({ error: 'enabled_boolean_required' })
    const local = await setPlatformTaskEnabled(request.params.taskId, enabled)
    if (local) {
      const task = await getPlatformTask(request.params.taskId, { admin: true })
      return { data: task }
    }
    try {
      const payload = await engineClient.setResearchTaskEnabled(request.params.taskId, enabled, consoleQuery(request.query, { admin: true }))
      return { data: presentConsole(payload, { admin: true }) }
    } catch (error) {
      if (Number(error.statusCode) === 409) return reply.code(409).send({ error: 'control_unsupported' })
      return proxyError(error, reply)
    }
  })
}

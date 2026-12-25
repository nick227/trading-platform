import { researchFetch } from '../clients/researchEngine.js'
import { researchMode, UPLOAD_BODY_LIMIT } from '../research/limits.js'
import researchQueueApi from './researchQueueApi.js'
import { route } from './helpers/routeWrapper.js'

function userId(request) {
  return request.user.id
}

function send(reply, error) {
  const status = error.statusCode || 500
  return reply.code(status).send(error.body || { error: error.message })
}

async function proxy(request, reply, path, { method = request.method, upload = false } = {}) {
  try {
    return await researchFetch(path, {
      method,
      userId: userId(request),
      body: ['GET', 'HEAD'].includes(method) ? undefined : request.body,
      query: request.query,
      upload
    })
  } catch (error) {
    if (error.statusCode === 502) {
      return reply.code(503).send({
        error: 'Research service unavailable',
        service: { mode: 'proxy', worker: 'offline',
          message: 'Research is offline right now. Finished studies are still readable; new ones will run when it is back.' }
      })
    }
    return send(reply, error)
  }
}

export default async function researchApiRoutes(fastify) {
  if (researchMode() === 'queue') {
    await fastify.register(researchQueueApi)
    return
  }

  fastify.get('/status', route(async () => ({
    mode: 'proxy', worker: 'local',
    message: 'CadenceDesk is proxying to the local Research API.'
  })))
  fastify.get('/datasets', route((request, reply) => proxy(request, reply, '/research/v1/datasets')))
  const upload = { bodyLimit: UPLOAD_BODY_LIMIT }
  fastify.post('/datasets/preview', upload, route((request, reply) =>
    proxy(request, reply, '/research/v1/datasets/preview', { method: 'POST', upload: true })))
  fastify.post('/datasets', upload, route((request, reply) =>
    proxy(request, reply, '/research/v1/datasets', { method: 'POST', upload: true })))
  fastify.get('/datasets/:datasetId/preview', route((request, reply) =>
    proxy(request, reply, `/research/v1/datasets/${encodeURIComponent(request.params.datasetId)}/preview`)))
  fastify.get('/datasets/:datasetId', route((request, reply) =>
    proxy(request, reply, `/research/v1/datasets/${encodeURIComponent(request.params.datasetId)}`)))
  fastify.patch('/datasets/:datasetId', route((request, reply) =>
    proxy(request, reply, `/research/v1/datasets/${encodeURIComponent(request.params.datasetId)}`, { method: 'PATCH' })))
  fastify.put('/datasets/:datasetId', upload, route((request, reply) =>
    proxy(request, reply, `/research/v1/datasets/${encodeURIComponent(request.params.datasetId)}`, { method: 'PUT', upload: true })))
  fastify.delete('/datasets/:datasetId', route((request, reply) =>
    proxy(request, reply, `/research/v1/datasets/${encodeURIComponent(request.params.datasetId)}`, { method: 'DELETE' })))

  fastify.post('/jobs', route((request, reply) => proxy(request, reply, '/research/v1/jobs', { method: 'POST' })))
  fastify.get('/jobs', route((request, reply) => proxy(request, reply, '/research/v1/jobs')))
  fastify.get('/jobs/:jobId', route((request, reply) => proxy(request, reply, `/research/v1/jobs/${request.params.jobId}`)))
  fastify.post('/jobs/:jobId/cancel', route((request, reply) =>
    proxy(request, reply, `/research/v1/jobs/${request.params.jobId}/cancel`, { method: 'POST' })))

  fastify.get('/results/:resultId', route((request, reply) =>
    proxy(request, reply, `/research/v1/results/${request.params.resultId}`)))
  fastify.delete('/results/:resultId', route((request, reply) =>
    proxy(request, reply, `/research/v1/results/${request.params.resultId}`, { method: 'DELETE' })))

  fastify.get('/saved', route((request, reply) => proxy(request, reply, '/research/v1/saved')))
  fastify.post('/saved', route((request, reply) => proxy(request, reply, '/research/v1/saved', { method: 'POST' })))
  fastify.get('/saved/:savedId', route((request, reply) =>
    proxy(request, reply, `/research/v1/saved/${request.params.savedId}`)))
  fastify.patch('/saved/:savedId', route((request, reply) =>
    proxy(request, reply, `/research/v1/saved/${request.params.savedId}`, { method: 'PATCH' })))
  fastify.delete('/saved/:savedId', route((request, reply) =>
    proxy(request, reply, `/research/v1/saved/${request.params.savedId}`, { method: 'DELETE' })))

  fastify.get('/examples', route((request, reply) => proxy(request, reply, '/research/v1/examples')))
  fastify.get('/examples/:exampleId', route((request, reply) =>
    proxy(request, reply, `/research/v1/examples/${request.params.exampleId}`)))
}

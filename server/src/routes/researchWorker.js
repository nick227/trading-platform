import { requireWorker } from '../research/workerAuth.js'
import { claimJob, completeJob, progressJob } from '../research/queueJobs.js'
import {
  claimTask, completeTask, publishCatalog, publishExamples, workerJob
} from '../research/queueWorker.js'
import { getStore } from '../research/store.js'
import { recoverJobs } from '../research/serviceState.js'

async function send(reply, error) {
  return reply.code(error.statusCode || 500).send({ error: error.message })
}

export default async function researchWorkerRoutes(fastify) {
  fastify.addHook('preHandler', async (request, reply) => {
    if (!requireWorker(request, reply)) return reply
  })

  fastify.post('/heartbeat', async () => {
    await getStore().heartbeat()
    await recoverJobs()
    return { ok: true }
  })
  fastify.post('/catalog', async (request, reply) => {
    try { return await publishCatalog(request.body) } catch (error) { return send(reply, error) }
  })
  fastify.post('/examples', async (request, reply) => {
    try { return await publishExamples(request.body) } catch (error) { return send(reply, error) }
  })
  fastify.post('/tasks/claim', async () => (await claimTask()) || {})
  fastify.post('/tasks/:taskId/complete', async (request, reply) => {
    try { return await completeTask(request.params.taskId, request.body) } catch (error) { return send(reply, error) }
  })
  fastify.post('/jobs/claim', async () => (await claimJob()) || {})
  fastify.get('/jobs/:jobId', async (request, reply) => {
    try { return await workerJob(request.params.jobId) } catch (error) { return send(reply, error) }
  })
  fastify.post('/jobs/:jobId/progress', async (request, reply) => {
    try { return await progressJob(request.params.jobId, request.body.progress) } catch (error) { return send(reply, error) }
  })
  fastify.post('/jobs/:jobId/complete', async (request, reply) => {
    try { return await completeJob(request.params.jobId, request.body) } catch (error) { return send(reply, error) }
  })
}

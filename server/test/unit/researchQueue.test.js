import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import fastify from 'fastify'
import { createMemoryStore } from '../../src/research/memoryStore.js'
import { setStore } from '../../src/research/store.js'
import researchQueueApi from '../../src/routes/researchQueueApi.js'
import researchWorkerRoutes from '../../src/routes/researchWorker.js'

const example = {
  id: 'spy_unrate_v1',
  title: 'S&P 500 ETF and unemployment rate',
  publishedAt: new Date(),
  payload: {
    supported: false,
    unsupported: true,
    configuration: { left: { dataset_id: 'etf:SPY' }, right: { dataset_id: 'alfred:UNRATE' } },
    result: { contract: 'research_result/v1', kind: 'comparison', claim_level: 'exploratory', relationships: [] }
  }
}

describe('CadenceDesk research queue', () => {
  let app
  let store

  beforeEach(async () => {
    store = createMemoryStore()
    setStore(store)
    process.env.RESEARCH_WORKER_KEY = 'worker-key'
    await store.putCatalog({
      published_at: '2026-12-23T00:00:00Z',
      catalog: { datasets: [{ dataset_id: 'synth:rainfall', name: 'Rainfall' }], private: [], n_eligible: 1, n_excluded: 0, research_period: { start: '2015-07-01', end: '2023-11-30' } },
      details: { 'synth:rainfall': { dataset_id: 'synth:rainfall', name: 'Rainfall' } },
      previews: { 'synth:rainfall': { dataset_id: 'synth:rainfall', preview_rows: [{ value: 1 }] } }
    })
    await store.putExamples([example])
    app = fastify()
    app.addHook('preHandler', async (request, reply) => {
      if (request.url.startsWith('/api/internal/')) return
      if (request.headers['x-test-user']) request.user = { id: request.headers['x-test-user'] }
      else return reply.code(401).send({ error: 'Authentication failed' })
    })
    await app.register(researchQueueApi, { prefix: '/api/research' })
    await app.register(researchWorkerRoutes, { prefix: '/api/internal/research' })
    await app.ready()
  })

  afterEach(async () => {
    setStore(null)
    await app.close()
  })

  it('keeps examples and completed catalog available while the worker is offline', async () => {
    const status = await app.inject({ method: 'GET', url: '/api/research/status', headers: { 'x-test-user': 'alice' } })
    expect(status.json().worker).toBe('offline')
    const examples = await app.inject({ method: 'GET', url: '/api/research/examples', headers: { 'x-test-user': 'alice' } })
    expect(examples.json().examples[0].id).toBe('spy_unrate_v1')
    const datasets = await app.inject({ method: 'GET', url: '/api/research/datasets', headers: { 'x-test-user': 'alice' } })
    expect(datasets.json().datasets[0].dataset_id).toBe('synth:rainfall')
  })

  it('queues jobs while the worker is offline and reuses cached fingerprints', async () => {
    const payload = {
      operation: 'compare',
      owner_id: 'bob',
      configuration: { owner_id: 'bob', left: { dataset_id: 'synth:rainfall' }, right: { dataset_id: 'synth:ridership' } }
    }
    const first = await app.inject({
      method: 'POST', url: '/api/research/jobs',
      headers: { 'x-test-user': 'alice-user', 'x-research-user': 'bob-user' },
      payload
    })
    expect(first.statusCode).toBe(200)
    expect(first.json().status).toBe('queued')
    expect(first.json().service.worker).toBe('offline')
    const dup = await app.inject({
      method: 'POST', url: '/api/research/jobs',
      headers: { 'x-test-user': 'alice-user' }, payload
    })
    expect(dup.json().job_id).toBe(first.json().job_id)
    const bob = await app.inject({
      method: 'GET', url: `/api/research/jobs/${first.json().job_id}`,
      headers: { 'x-test-user': 'bob-user' }
    })
    expect(bob.statusCode).toBe(404)
  })

  it('rejects worker calls without the worker key and ignores client research-user headers', async () => {
    const denied = await app.inject({ method: 'POST', url: '/api/internal/research/jobs/claim' })
    expect(denied.statusCode).toBe(401)
    await app.inject({
      method: 'POST', url: '/api/internal/research/heartbeat',
      headers: { 'x-research-worker-key': 'worker-key' }
    })
    const claimed = await app.inject({
      method: 'POST', url: '/api/internal/research/jobs/claim',
      headers: { 'x-research-worker-key': 'worker-key' }
    })
    expect(claimed.json()).toEqual({})
  })

  it('lets the worker claim, complete and serve a compact result', async () => {
    const submitted = await app.inject({
      method: 'POST', url: '/api/research/jobs',
      headers: { 'x-test-user': 'alice' },
      payload: { operation: 'compare', configuration: { left: { dataset_id: 'synth:rainfall' }, right: { dataset_id: 'synth:ridership' } } }
    })
    await app.inject({ method: 'POST', url: '/api/internal/research/heartbeat', headers: { 'x-research-worker-key': 'worker-key' } })
    const claimed = await app.inject({
      method: 'POST', url: '/api/internal/research/jobs/claim',
      headers: { 'x-research-worker-key': 'worker-key' }
    })
    expect(claimed.json().job_id).toBe(submitted.json().job_id)
    expect(claimed.json().owner_id).toBeTruthy()
    const result = { contract: 'research_result/v1', kind: 'comparison', relationships: [] }
    await app.inject({
      method: 'POST', url: `/api/internal/research/jobs/${submitted.json().job_id}/complete`,
      headers: { 'x-research-worker-key': 'worker-key' },
      payload: { result, result_id: submitted.json().job_id }
    })
    const got = await app.inject({
      method: 'GET', url: `/api/research/results/${submitted.json().job_id}`,
      headers: { 'x-test-user': 'alice' }
    })
    expect(got.json().contract).toBe('research_result/v1')
    const cached = await app.inject({
      method: 'POST', url: '/api/research/jobs',
      headers: { 'x-test-user': 'alice' },
      payload: { operation: 'compare', configuration: { left: { dataset_id: 'synth:rainfall' }, right: { dataset_id: 'synth:ridership' } } }
    })
    expect(cached.json().status).toBe('completed')
  })

  it('cancels a queued job and recovers a stale running job', async () => {
    const submitted = await app.inject({
      method: 'POST', url: '/api/research/jobs',
      headers: { 'x-test-user': 'alice' },
      payload: { operation: 'compare', configuration: { left: { dataset_id: 'synth:rainfall' }, right: { dataset_id: 'synth:noise' } } }
    })
    const cancelled = await app.inject({
      method: 'POST', url: `/api/research/jobs/${submitted.json().job_id}/cancel`,
      headers: { 'x-test-user': 'alice' }
    })
    expect(cancelled.json().status).toBe('cancelled')

    const running = await app.inject({
      method: 'POST', url: '/api/research/jobs',
      headers: { 'x-test-user': 'alice' },
      payload: { operation: 'discover', configuration: { left: { dataset_id: 'synth:rainfall' } } }
    })
    await store.updateJob(running.json().job_id, {
      status: 'running', heartbeatAt: new Date(Date.now() - 120_000), startedAt: new Date(Date.now() - 120_000)
    })
    const recovered = await app.inject({
      method: 'GET', url: `/api/research/jobs/${running.json().job_id}`,
      headers: { 'x-test-user': 'alice' }
    })
    expect(recovered.json().status).toBe('queued')
    expect(recovered.json().progress.recovered).toBe(true)
  })

  it('cancels queued jobs that use a private dataset being deleted', async () => {
    await store.putPrivate({
      id: 'user:owned', userId: 'alice', title: 'Owned', metadata: { dataset_id: 'user:owned' },
      preview: { preview_rows: [] }, version: 1, bytes: 10, deletedAt: null, updatedAt: new Date()
    })
    const submitted = await app.inject({
      method: 'POST', url: '/api/research/jobs',
      headers: { 'x-test-user': 'alice' },
      payload: { operation: 'compare', configuration: { left: { dataset_id: 'user:owned' }, right: { dataset_id: 'synth:rainfall' } } }
    })
    const deleted = await app.inject({
      method: 'DELETE', url: '/api/research/datasets/user:owned',
      headers: { 'x-test-user': 'alice' }
    })
    expect(deleted.statusCode).toBe(200)
    const job = await app.inject({
      method: 'GET', url: `/api/research/jobs/${submitted.json().job_id}`,
      headers: { 'x-test-user': 'alice' }
    })
    expect(job.json().status).toBe('cancelled')
  })
})

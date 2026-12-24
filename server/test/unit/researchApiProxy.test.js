import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import fastify from 'fastify'

vi.mock('../../src/middleware/authenticate.js', () => ({
  authenticate: async (request, reply) => {
    if (request.headers['x-test-user']) request.user = { id: request.headers['x-test-user'] }
    else return reply.code(401).send({ error: 'Authentication failed' })
  },
  requireVerified: async () => {},
}))

const { authenticate } = await import('../../src/middleware/authenticate.js')
const { default: researchApiRoutes } = await import('../../src/routes/researchApi.js')

describe('CadenceDesk research API proxy', () => {
  let app
  const fetchMock = vi.fn()

  beforeEach(async () => {
    fetchMock.mockReset()
    vi.stubGlobal('fetch', fetchMock)
    process.env.INTERNAL_READ_KEY = 'proxy-key'
    process.env.RESEARCH_URL = 'http://research.test'
    app = fastify()
    app.addHook('preHandler', authenticate)
    await app.register(researchApiRoutes, { prefix: '/api/research' })
    await app.ready()
  })

  afterEach(async () => {
    vi.unstubAllGlobals()
    await app.close()
  })

  it('rejects unauthenticated requests', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/research/datasets' })
    expect(res.statusCode).toBe(401)
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('forwards the authenticated user and strips client owner ids', async () => {
    fetchMock.mockResolvedValue({
      ok: true,
      status: 200,
      text: async () => JSON.stringify({ job_id: 'job_1', status: 'queued' })
    })
    const res = await app.inject({
      method: 'POST',
      url: '/api/research/jobs',
      headers: { 'x-test-user': 'alice-user', 'x-research-user': 'bob-user' },
      payload: { operation: 'compare', owner_id: 'bob', configuration: { owner_id: 'bob', left: { dataset_id: 'synth:rainfall' } } }
    })
    expect(res.statusCode).toBe(200)
    expect(fetchMock).toHaveBeenCalledTimes(1)
    const [url, options] = fetchMock.mock.calls[0]
    expect(String(url)).toContain('/research/v1/jobs')
    expect(options.headers['X-Research-User']).toBe('alice-user')
    expect(options.headers['X-Internal-Key']).toBe('proxy-key')
    const body = JSON.parse(options.body)
    expect(body.owner_id).toBeUndefined()
    expect(body.configuration.owner_id).toBeUndefined()
  })

  it('does not let user A read user B resources through a client-supplied owner', async () => {
    fetchMock.mockResolvedValue({
      ok: false,
      status: 404,
      text: async () => JSON.stringify({ error: 'job not found' })
    })
    const res = await app.inject({
      method: 'GET',
      url: '/api/research/jobs/job_bob',
      headers: { 'x-test-user': 'alice-user', 'x-research-user': 'bob-user' }
    })
    expect(res.statusCode).toBe(404)
    const [, options] = fetchMock.mock.calls[0]
    expect(options.headers['X-Research-User']).toBe('alice-user')
  })
})

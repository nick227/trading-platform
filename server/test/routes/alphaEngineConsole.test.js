import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest'
import Fastify from 'fastify'
import request from 'supertest'

vi.mock('../../src/middleware/authenticate.js', () => ({
  authenticate: async (req) => {
    req.user = { role: req.headers['x-test-role'] === 'admin' ? 'admin' : 'user' }
  }
}))

vi.mock('../../src/clients/engine.js', () => ({
  engineClient: { getResearchConsole: vi.fn() }
}))

import { engineClient } from '../../src/clients/engine.js'
import alphaEngineConsoleRoutes from '../../src/routes/alphaEngineConsole.js'

let app

beforeEach(async () => {
  vi.clearAllMocks()
  app = Fastify()
  await app.register(alphaEngineConsoleRoutes, { prefix: '/api/alpha-engine/console' })
  await app.ready()
})

afterEach(async () => {
  await app.close()
})

describe('alpha engine console route', () => {
  it('strips infrastructure and notes for a signed-in user and forces admin=0', async () => {
    engineClient.getResearchConsole.mockResolvedValue({
      section: 'foundation',
      infrastructure: { database_path: '/secret/alpha.db' },
      heartbeats: { rows: [{ loop_type: 'live', notes: 'host=db.internal' }] },
      models: [{ scaler_json: 'SECRET', weights_json: { mom: 0.2 } }]
    })

    const response = await request(app.server).get('/api/alpha-engine/console/foundation?admin=1').expect(200)

    expect(engineClient.getResearchConsole).toHaveBeenCalledWith('foundation', { admin: '0' })
    expect(response.body.data.infrastructure).toBeUndefined()
    expect(response.body.data.heartbeats.rows[0].notes).toBeUndefined()
    expect(response.body.data.models[0].scaler_json).toBeUndefined()
    expect(response.body.data.models[0].weights_json).toEqual({ mom: 0.2 })
  })

  it('keeps infrastructure for an admin', async () => {
    engineClient.getResearchConsole.mockResolvedValue({
      infrastructure: { database_path: '/secret/alpha.db', pipeline_sentinel: 'ok' }
    })

    const response = await request(app.server)
      .get('/api/alpha-engine/console/ml')
      .set('x-test-role', 'admin')
      .expect(200)

    expect(engineClient.getResearchConsole).toHaveBeenCalledWith('ml', { admin: '1' })
    expect(response.body.data.infrastructure.database_path).toBe('/secret/alpha.db')
  })

  it('rejects an unknown section', async () => {
    const response = await request(app.server).get('/api/alpha-engine/console/controls').expect(404)
    expect(response.body.error).toBe('unknown_section')
    expect(engineClient.getResearchConsole).not.toHaveBeenCalled()
  })
})

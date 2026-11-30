import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest'
import Fastify from 'fastify'
import request from 'supertest'

vi.mock('../../src/middleware/authenticate.js', () => ({
  authenticate: async (req) => {
    req.user = { role: req.headers['x-test-role'] === 'admin' ? 'admin' : 'user' }
  }
}))

vi.mock('../../src/clients/engine.js', () => ({
  engineClient: { getResearchConsole: vi.fn(), getResearchTask: vi.fn(), setResearchTaskEnabled: vi.fn() }
}))

vi.mock('../../src/services/platformTasks.js', () => ({
  listPlatformTasks: vi.fn(async () => []),
  getPlatformTask: vi.fn(async () => null),
  setPlatformTaskEnabled: vi.fn(async () => null)
}))

import { engineClient } from '../../src/clients/engine.js'
import { listPlatformTasks, setPlatformTaskEnabled } from '../../src/services/platformTasks.js'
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

  it('gives members task history without host or storage fields', async () => {
    engineClient.getResearchTask.mockResolvedValue({
      task: { id: 'daily_pipeline', task: 'daily_pipeline', host: 'secret-host', free_mb: 10 },
      runs: { rows: [{ state: 'succeeded', host: 'secret-host', db_path: '/secret/alpha.db' }] }
    })

    const response = await request(app.server).get('/api/alpha-engine/console/tasks/daily_pipeline?admin=1').expect(200)

    expect(engineClient.getResearchTask).toHaveBeenCalledWith('daily_pipeline', { admin: '0' })
    expect(response.body.data.task.host).toBeUndefined()
    expect(response.body.data.task.free_mb).toBeUndefined()
    expect(response.body.data.runs.rows[0].state).toBe('succeeded')
    expect(response.body.data.runs.rows[0].db_path).toBeUndefined()
  })

  it('keeps scheduler host for an admin task history request', async () => {
    engineClient.getResearchTask.mockResolvedValue({
      runs: { rows: [{ state: 'failed', host: 'secret-host' }] }
    })

    const response = await request(app.server)
      .get('/api/alpha-engine/console/tasks/daily_pipeline')
      .set('x-test-role', 'admin')
      .expect(200)

    expect(engineClient.getResearchTask).toHaveBeenCalledWith('daily_pipeline', { admin: '1' })
    expect(response.body.data.runs.rows[0].host).toBe('secret-host')
  })

  it('proxies the forecast and summary sections', async () => {
    engineClient.getResearchConsole.mockResolvedValue({ latest: { rows: [] } })
    await request(app.server).get('/api/alpha-engine/console/forecasts').expect(200)
    expect(engineClient.getResearchConsole).toHaveBeenCalledWith('forecasts', { admin: '0' })

    engineClient.getResearchConsole.mockResolvedValue({ headline: { status: 'no_verified_result', items: [] } })
    await request(app.server).get('/api/alpha-engine/console/summary').expect(200)
    expect(engineClient.getResearchConsole).toHaveBeenCalledWith('summary', { admin: '0' })
  })

  it('rejects an unknown section', async () => {
    const response = await request(app.server).get('/api/alpha-engine/console/controls').expect(404)
    expect(response.body.error).toBe('unknown_section')
    expect(engineClient.getResearchConsole).not.toHaveBeenCalled()
  })

  it('merges publisher and platform tasks and hides enable controls from members', async () => {
    engineClient.getResearchConsole.mockResolvedValue({
      tasks: [{ id: 'research_publisher', task: 'research_publisher', controllable: true }]
    })
    listPlatformTasks.mockResolvedValue([
      { id: 'ai_fleet_close', task: 'ai_fleet_close', schedule: '6:30 p.m. ET and 8:30 p.m. ET weekdays' }
    ])

    const response = await request(app.server).get('/api/alpha-engine/console/tasks').expect(200)

    expect(response.body.data.tasks.map((task) => task.id)).toEqual(['research_publisher', 'ai_fleet_close'])
    expect(response.body.data.tasks[0].controllable).toBeUndefined()
  })

  it('rejects a member trying to enable a task', async () => {
    const response = await request(app.server)
      .post('/api/alpha-engine/console/tasks/daily_pipeline')
      .send({ enabled: true })
      .expect(403)

    expect(response.body.error).toBe('admin_required')
    expect(engineClient.setResearchTaskEnabled).not.toHaveBeenCalled()
    expect(setPlatformTaskEnabled).not.toHaveBeenCalled()
  })

  it('lets an admin change a supported engine task', async () => {
    engineClient.setResearchTaskEnabled.mockResolvedValue({ task: { id: 'live_bars', enabled: false, controllable: true } })

    const response = await request(app.server)
      .post('/api/alpha-engine/console/tasks/live_bars')
      .set('x-test-role', 'admin')
      .send({ enabled: false })
      .expect(200)

    expect(setPlatformTaskEnabled).toHaveBeenCalledWith('live_bars', false)
    expect(engineClient.setResearchTaskEnabled).toHaveBeenCalledWith('live_bars', false, { admin: '1' })
    expect(response.body.data.task.controllable).toBe(true)
  })
})

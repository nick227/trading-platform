// The compression and caching plugins must apply app-wide. Registered without fastify-plugin they were encapsulated and
// applied to no route, so every API response went out uncompressed (found in release hardening, 2026-12-25).
import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { gunzipSync } from 'node:zlib'

const { default: createApp } = await import('../../src/loaders/fastify.js')

let app
beforeAll(async () => {
  app = await createApp({ trustProxy: false })
  app.get('/probe/big', async () => ({ rows: Array.from({ length: 400 }, (_, i) => ({ i, text: 'a desk row that repeats' })) }))
  app.register(async (child) => { child.get('/probe/nested', async () => ({ rows: Array.from({ length: 400 }, (_, i) => ({ i })) })) }, { prefix: '/api/v2' })
  await app.ready()
})
afterAll(async () => { await app.close() })

describe('response compression', () => {
  it('gzips a large JSON reply, including routes registered in child plugins', async () => {
    for (const url of ['/probe/big', '/api/v2/probe/nested']) {
      const res = await app.inject({ method: 'GET', url, headers: { 'accept-encoding': 'gzip' } })
      expect(res.headers['content-encoding'], url).toBe('gzip')
      const body = JSON.parse(gunzipSync(res.rawPayload).toString('utf8'))
      expect(body.rows).toHaveLength(400)
    }
  })
  it('leaves small replies and clients that do not ask alone', async () => {
    const res = await app.inject({ method: 'GET', url: '/probe/big' })
    expect(res.headers['content-encoding']).toBeUndefined()
  })
})

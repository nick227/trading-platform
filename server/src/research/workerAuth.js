import { timingSafeEqual } from 'node:crypto'

export function requireWorker(request, reply) {
  const expected = process.env.RESEARCH_WORKER_KEY || ''
  if (!expected) {
    reply.code(503).send({ error: 'Set RESEARCH_WORKER_KEY' })
    return false
  }
  const incoming = String(request.headers['x-research-worker-key'] || '')
  const a = Buffer.from(incoming)
  const b = Buffer.from(expected)
  if (a.length !== b.length || !timingSafeEqual(a, b)) {
    reply.code(401).send({ error: 'unauthorized' })
    return false
  }
  return true
}

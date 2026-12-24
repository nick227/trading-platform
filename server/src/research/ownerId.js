import { createHash } from 'node:crypto'

const OWNER_RE = /^[a-z][a-z0-9_-]{1,31}$/

export function ownerFromUserId(userId) {
  const raw = String(userId || '').trim().toLowerCase()
  if (!raw) {
    const err = new Error('research user id is required')
    err.statusCode = 401
    throw err
  }
  if (OWNER_RE.test(raw)) return raw
  return `u${createHash('sha256').update(raw).digest('hex').slice(0, 31)}`
}

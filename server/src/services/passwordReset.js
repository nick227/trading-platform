import { createHash, randomBytes } from 'node:crypto'
import bcrypt from 'bcryptjs'
import prisma from '../loaders/prisma.js'

const RESET_TTL_MS = 30 * 60 * 1000

function hashToken(token) {
  return createHash('sha256').update(token).digest('hex')
}

function fail(code, message, statusCode) {
  return Object.assign(new Error(message), { code, statusCode })
}

export async function issuePasswordReset(email, { db = prisma, now = Date.now(), deliver = null } = {}) {
  const user = await db.user.findUnique({ where: { email } })
  if (!user || user.status === 'suspended' || typeof deliver !== 'function') return { ok: true }
  const token = randomBytes(32).toString('hex')
  const expiresAt = new Date(now + RESET_TTL_MS)
  await db.user.update({
    where: { id: user.id },
    data: { passwordResetHash: hashToken(token), passwordResetExpires: expiresAt }
  })
  try {
    await deliver({ email: user.email, token, expiresAt: expiresAt.toISOString() })
  } catch (error) {
    await db.user.update({
      where: { id: user.id },
      data: { passwordResetHash: null, passwordResetExpires: null }
    })
    throw error
  }
  return { ok: true }
}

export async function applyPasswordReset(token, password, { db = prisma, now = Date.now() } = {}) {
  if (!token || String(password ?? '').length < 8) {
    throw fail('INVALID_RESET', 'A reset link and a password of at least 8 characters are required', 400)
  }
  const user = await db.user.findFirst({
    where: { passwordResetHash: hashToken(String(token)), passwordResetExpires: { gt: new Date(now) } }
  })
  if (!user) throw fail('INVALID_RESET', 'This reset link is invalid or has expired', 400)
  await db.user.update({
    where: { id: user.id },
    data: { passwordHash: await bcrypt.hash(password, 12), passwordResetHash: null, passwordResetExpires: null }
  })
  return { ok: true }
}

export async function changePassword(userId, currentPassword, nextPassword, { db = prisma } = {}) {
  if (String(nextPassword ?? '').length < 8) {
    throw fail('INVALID_PASSWORD', 'Choose a password of at least 8 characters', 400)
  }
  const user = await db.user.findUnique({ where: { id: userId } })
  if (!user || !(await bcrypt.compare(String(currentPassword ?? ''), user.passwordHash))) {
    throw fail('INVALID_PASSWORD', 'Current password is incorrect', 403)
  }
  await db.user.update({
    where: { id: user.id },
    data: { passwordHash: await bcrypt.hash(nextPassword, 12), passwordResetHash: null, passwordResetExpires: null }
  })
  return { ok: true }
}

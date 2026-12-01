import bcrypt from 'bcryptjs'
import { describe, expect, it } from 'vitest'
import { applyPasswordReset, changePassword, issuePasswordReset } from '../../src/services/passwordReset.js'

function users() {
  const rows = new Map()
  rows.set('ada@example.test', {
    id: 'user-1',
    email: 'ada@example.test',
    status: 'active',
    passwordHash: bcrypt.hashSync('old-password', 4),
    passwordResetHash: null,
    passwordResetExpires: null
  })
  const db = {
    user: {
      findUnique: async ({ where }) => [...rows.values()].find(row => row.email === where.email || row.id === where.id) ?? null,
      findFirst: async ({ where }) => [...rows.values()].find(row => row.passwordResetHash === where.passwordResetHash && row.passwordResetExpires > where.passwordResetExpires.gt) ?? null,
      update: async ({ where, data }) => {
        const row = [...rows.values()].find(item => item.id === where.id)
        Object.assign(row, data)
        return row
      }
    }
  }
  return { db, rows }
}

describe('password recovery', () => {
  it('issues a reset link and replaces the password once', async () => {
    const { db, rows } = users()
    const issued = await issuePasswordReset('ada@example.test', { db, now: 1_000 })
    expect(issued.resetPath).toMatch(/^\/auth\/reset\?token=/)
    const token = issued.resetPath.split('token=')[1]
    await applyPasswordReset(token, 'new-password', { db, now: 1_000 })
    expect(rows.get('ada@example.test').passwordResetHash).toBeNull()
    expect(await bcrypt.compare('new-password', rows.get('ada@example.test').passwordHash)).toBe(true)
    await expect(applyPasswordReset(token, 'another-password', { db, now: 1_000 })).rejects.toMatchObject({ code: 'INVALID_RESET' })
  })

  it('changes the password for a signed-in user who knows the current one', async () => {
    const { db, rows } = users()
    await changePassword('user-1', 'old-password', 'replaced-password', { db })
    expect(await bcrypt.compare('replaced-password', rows.get('ada@example.test').passwordHash)).toBe(true)
    await expect(changePassword('user-1', 'old-password', 'nope-password', { db })).rejects.toMatchObject({ code: 'INVALID_PASSWORD' })
  })
})

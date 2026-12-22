import { describe, it, expect, vi } from 'vitest'
import { base32Decode, base32Encode, generateRecoveryCodes, hotp, spendRecoveryCode, totpAt, verifyTotp } from '../../src/services/auth/totp.js'
import { sendEmail, templates, linkTo } from '../../src/services/auth/email.js'
import { toCsv } from '../../src/services/auth/account.js'
import { cleanInviteInput, inviteUsable, joinWaitlist } from '../../src/services/auth/invites.js'
import { deviceLabel, isLive } from '../../src/services/auth/sessions.js'
import { createMemoryPrisma } from '../support/memoryPrisma.js'
import { issuePasswordReset } from '../../src/services/auth/lifecycle.js'

// RFC 6238 appendix B, SHA-1 seed "12345678901234567890" (last 6 of the 8-digit vectors).
const RFC_SECRET = base32Encode(Buffer.from('12345678901234567890'))

describe('TOTP', () => {
  it('matches the RFC 6238 SHA-1 vectors', () => {
    expect(RFC_SECRET).toBe('GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ')
    expect(totpAt(RFC_SECRET, 59_000)).toBe('287082')
    expect(totpAt(RFC_SECRET, 1_111_111_109_000)).toBe('081804')
    expect(totpAt(RFC_SECRET, 1_234_567_890_000)).toBe('005924')
    expect(totpAt(RFC_SECRET, 2_000_000_000_000)).toBe('279037')
    expect(base32Decode(RFC_SECRET).toString()).toBe('12345678901234567890')
    expect(hotp(RFC_SECRET, 0)).toBe('755224') // RFC 4226 vector
  })

  it('accepts one step of drift either side and nothing else', () => {
    const t = 1_111_111_109_000
    expect(verifyTotp(RFC_SECRET, totpAt(RFC_SECRET, t - 30_000), t)).toBe(true)
    expect(verifyTotp(RFC_SECRET, totpAt(RFC_SECRET, t + 30_000), t)).toBe(true)
    expect(verifyTotp(RFC_SECRET, totpAt(RFC_SECRET, t - 90_000), t)).toBe(false)
    expect(verifyTotp(RFC_SECRET, '12345', t)).toBe(false)
    expect(verifyTotp(RFC_SECRET, 'abcdef', t)).toBe(false)
  })
})

describe('recovery codes', () => {
  it('ten codes, stored only as hashes, each spendable once (case and dashes ignored)', () => {
    const { codes, hashes } = generateRecoveryCodes()
    expect(codes).toHaveLength(10)
    expect(new Set(codes).size).toBe(10)
    expect(hashes.every((h) => /^[a-f0-9]{64}$/.test(h))).toBe(true)
    const left = spendRecoveryCode(hashes, codes[2].toLowerCase().replace('-', ' '))
    expect(left).toHaveLength(9)
    expect(spendRecoveryCode(left, codes[2])).toBeNull()
    expect(spendRecoveryCode(hashes, 'NOT-ACODE')).toBeNull()
  })
})

describe('email transport', () => {
  const message = templates.passwordReset({ to: 'a@example.test', token: 'tok123' })

  it('production without a provider sends nothing and logs no link or token', async () => {
    const log = { warn: vi.fn(), info: vi.fn() }
    const res = await sendEmail(message, { env: { NODE_ENV: 'production' }, log })
    expect(res).toEqual({ sent: false, reason: 'not_configured' })
    expect(JSON.stringify([log.warn.mock.calls, log.info.mock.calls])).not.toContain('tok123')
  })

  it('sends through Resend when configured, and reports (not throws) a provider failure', async () => {
    const env = { RESEND_API_KEY: 'k', EMAIL_FROM: 'CadenceDesk <hi@example.test>', NODE_ENV: 'production' }
    const fetchImpl = vi.fn(async () => ({ ok: true }))
    expect(await sendEmail(message, { env, fetchImpl })).toEqual({ sent: true })
    expect(JSON.parse(fetchImpl.mock.calls[0][1].body)).toMatchObject({ to: ['a@example.test'], subject: message.subject })
    const failing = vi.fn(async () => ({ ok: false, status: 500 }))
    expect(await sendEmail(message, { env, fetchImpl: failing, log: { warn: () => {} } })).toEqual({ sent: false, reason: 'failed' })
  })

  it('links go to APP_BASE_URL', () => {
    expect(linkTo('/verify-email', { token: 'x' }, { APP_BASE_URL: 'https://app.example.test/' })).toBe('https://app.example.test/verify-email?token=x')
  })

  it('a reset that could not be delivered leaves no live reset credential', async () => {
    const db = createMemoryPrisma()
    await db.user.create({ data: { id: 'u1', email: 'a@example.test', status: 'active', passwordHash: 'x' } })
    await issuePasswordReset(db, 'a@example.test', { mail: async () => ({ sent: false, reason: 'not_configured' }) })
    expect((await db.user.findUnique({ where: { id: 'u1' } })).passwordResetHash).toBeNull()
    await issuePasswordReset(db, 'a@example.test', { mail: async () => ({ sent: true }) })
    expect((await db.user.findUnique({ where: { id: 'u1' } })).passwordResetHash).toMatch(/^[a-f0-9]{64}$/)
  })
})

describe('invites and waitlist', () => {
  it('usable only when unrevoked, unexpired and under maxUses', () => {
    const now = new Date('2026-12-22T12:00:00Z')
    expect(inviteUsable({ revokedAt: null, expiresAt: null, usesCount: 0, maxUses: 1 }, now)).toBe(true)
    expect(inviteUsable({ revokedAt: null, expiresAt: null, usesCount: 1, maxUses: 1 }, now)).toBe(false)
    expect(inviteUsable({ revokedAt: now, expiresAt: null, usesCount: 0, maxUses: 1 }, now)).toBe(false)
    expect(inviteUsable({ revokedAt: null, expiresAt: new Date('2026-12-22T11:59:59Z'), usesCount: 0, maxUses: 1 }, now)).toBe(false)
  })

  it('cleans admin input', () => {
    const now = new Date('2026-12-22T12:00:00Z')
    expect(cleanInviteInput({ maxUses: '2', expiresAt: '2027-01-31', note: '  Week 1  ' }, now)).toMatchObject({ maxUses: 2, note: 'Week 1' })
    expect(() => cleanInviteInput({ maxUses: 0 }, now)).toThrow(/1 to 100/)
    expect(() => cleanInviteInput({ maxUses: 1, expiresAt: '2026-01-01' }, now)).toThrow(/future/)
  })

  it('drops unknown waitlist answers instead of storing free text', async () => {
    const db = createMemoryPrisma()
    await joinWaitlist(db, { email: 'x@example.test', primaryBroker: '<script>', topRuleHelp: 'Closing on time' })
    expect((await db.waitlistEntry.findMany({}))[0]).toMatchObject({ primaryBroker: null, topRuleHelp: 'Closing on time' })
  })
})

describe('sessions and CSV', () => {
  it('a session is live only while unrevoked and inside both windows', () => {
    const now = new Date('2026-12-22T12:00:00Z')
    const later = new Date('2026-12-29T12:00:00Z')
    expect(isLive({ revokedAt: null, expiresAt: later, absoluteExpiresAt: later }, now)).toBe(true)
    expect(isLive({ revokedAt: now, expiresAt: later, absoluteExpiresAt: later }, now)).toBe(false)
    expect(isLive({ revokedAt: null, expiresAt: later, absoluteExpiresAt: now }, now)).toBe(false)
  })

  it('labels devices plainly', () => {
    expect(deviceLabel('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36')).toBe('Chrome on macOS')
    expect(deviceLabel(null)).toBe('Browser session')
  })

  it('quotes CSV cells and defuses spreadsheet formulas', () => {
    expect(toCsv([{ a: '=HYPERLINK("x")', b: 'x,y' }], ['a', 'b'])).toBe('a,b\n"\'=HYPERLINK(""x"")","x,y"')
  })
})

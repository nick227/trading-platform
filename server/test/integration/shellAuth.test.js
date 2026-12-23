/**
 * CadenceDesk shell backend: invite signup, email verification, DB sessions, password reset, TOTP 2FA,
 * account export/delete, waitlist, and the admin beta operations. SPEC_APP_SHELL_AUTH_AND_PAGES.md §6.
 */
import { describe, it, expect, vi, beforeAll, beforeEach, afterAll } from 'vitest'
import bcrypt from 'bcryptjs'
import { createMemoryPrisma } from '../support/memoryPrisma.js'
import { sessionToken } from '../support/authFixture.js'

const h = vi.hoisted(() => ({ db: null, outbox: [] }))
vi.mock('../../src/loaders/prisma.js', () => ({ default: new Proxy({}, { get: (_, k) => h.db[k] }) }))
vi.mock('../../src/services/auth/email.js', async (importOriginal) => ({
  ...(await importOriginal()),
  sendEmail: vi.fn(async (message) => { h.outbox.push(message); return { sent: true } }),
}))
vi.mock('../../src/clients/engine.js', () => ({ engineClient: {}, warmCache: async () => {} }))
vi.mock('../../src/services/ai/aiPipelineTracker.js', () => ({ getAiPipelineStatus: vi.fn().mockResolvedValue({ status: 'ok' }) }))

const { default: createApp } = await import('../../src/loaders/fastify.js')
const { default: registerRoutes } = await import('../../src/loaders/routes.js')
const { totpAt } = await import('../../src/services/auth/totp.js')
const { decrypt } = await import('../../src/utils/encryption.js')
const { resetExportLimits } = await import('../../src/services/auth/account.js')

let app
const PASSWORD = 'correct-horse-battery'
const NEW_PASSWORD = 'another-long-password'

beforeAll(async () => {
  process.env.SKIP_EMAIL_VERIFICATION = 'false'
  h.db = createMemoryPrisma()
  app = await createApp()
  await registerRoutes(app)
  await app.ready()
})
afterAll(async () => {
  delete process.env.SKIP_EMAIL_VERIFICATION
  delete process.env.ALLOW_OPEN_REGISTRATION
  return app.close()
})
beforeEach(() => {
  h.db.reset()
  h.outbox.length = 0
  resetExportLimits()
})

// Each test uses its own client address so the in-memory auth throttle never carries over between tests.
let ipSeq = 0
const nextIp = () => `198.51.100.${(ipSeq++ % 250) + 1}`

const cookieOf = (res) => {
  const raw = [res.headers['set-cookie']].flat().find((c) => c?.startsWith('access_token='))
  return raw ? raw.split(';')[0] : null
}
const call = (method, url, { cookie, payload, headers = {}, ip } = {}) =>
  app.inject({ method, url, payload, remoteAddress: ip ?? nextIp(), headers: { ...headers, ...(cookie ? { cookie } : {}) } })

async function seedUser({ id = 'usr_1', email = 'ada@example.test', role = 'user', verified = true, onboarded = true, twoFactor = null } = {}) {
  await h.db.user.create({
    data: {
      id, email, fullName: 'Ada', role, status: 'active', passwordHash: await bcrypt.hash(PASSWORD, 4),
      emailVerifiedAt: verified ? new Date() : null, onboardingCompletedAt: onboarded ? new Date() : null,
      twoFactorEnabled: false, subscription: { status: 'ACTIVE', plan: 'BETA' }, ...(twoFactor ?? {}),
    },
  })
  return id
}
async function login(email = 'ada@example.test', password = PASSWORD) {
  const res = await call('POST', '/api/auth/login', { payload: { email, password } })
  return { res, cookie: cookieOf(res) }
}
async function seedInvite({ code = 'CD-TEST-0001', maxUses = 1, expiresAt = null, revokedAt = null } = {}) {
  return h.db.inviteCode.create({ data: { code, maxUses, usesCount: 0, expiresAt, revokedAt } })
}
// A fresh address per signup: the register throttle (5 an hour per email) lives as long as the app.
let emailSeq = 0
const signupBody = (over = {}) => ({
  inviteCode: 'CD-TEST-0001', fullName: 'New Trader', email: `new${++emailSeq}@example.test`, password: PASSWORD,
  acceptedDisclosures: true, displayTimezone: 'America/Denver', ...over,
})
const tokenFromLink = (message) => new URL(/https?:\/\/\S+/.exec(message.text)[0]).searchParams.get('token')

describe('sessions: JWT sid + Session row', () => {
  it('signs in with a Session row; a token without sid is refused', async () => {
    await seedUser()
    const { res, cookie } = await login()
    expect(res.statusCode).toBe(200)
    expect(res.json()).toMatchObject({ email: 'ada@example.test', emailVerifiedAt: expect.any(String), onboardingCompletedAt: expect.any(String) })
    expect(await h.db.session.count({ where: { userId: 'usr_1' } })).toBe(1)
    expect((await call('GET', '/api/auth/me', { cookie })).statusCode).toBe(200)

    const legacy = app.jwt.sign({ sub: 'usr_1' })
    expect((await call('GET', '/api/auth/me', { headers: { authorization: `Bearer ${legacy}` } })).statusCode).toBe(401)
  })

  it('logout revokes the session server-side, so a copied cookie stops working', async () => {
    await seedUser()
    const { cookie } = await login()
    expect((await call('POST', '/api/auth/logout', { cookie })).statusCode).toBe(200)
    expect((await call('GET', '/api/auth/me', { cookie })).statusCode).toBe(401)
  })

  it('lists sessions, revokes one (blocking that cookie at once) and signs out other devices', async () => {
    await seedUser()
    const a = await login()
    const b = await login()
    const c = await login()
    const list = (await call('GET', '/api/auth/sessions', { cookie: a.cookie })).json().sessions
    expect(list).toHaveLength(3)
    expect(list.filter((s) => s.current)).toHaveLength(1)
    expect(list[0]).not.toHaveProperty('tokenHash')

    const bId = list.find((s) => !s.current).id
    expect((await call('DELETE', `/api/auth/sessions/${bId}`, { cookie: a.cookie })).statusCode).toBe(200)
    const bStillOk = (await call('GET', '/api/auth/me', { cookie: b.cookie })).statusCode
    const cStillOk = (await call('GET', '/api/auth/me', { cookie: c.cookie })).statusCode
    expect([bStillOk, cStillOk].sort()).toEqual([200, 401])

    expect((await call('POST', '/api/auth/sessions/revoke-others', { cookie: a.cookie })).statusCode).toBe(200)
    expect((await call('GET', '/api/auth/me', { cookie: b.cookie })).statusCode).toBe(401)
    expect((await call('GET', '/api/auth/me', { cookie: c.cookie })).statusCode).toBe(401)
    expect((await call('GET', '/api/auth/me', { cookie: a.cookie })).statusCode).toBe(200)
  })

  it("can't revoke another user's session", async () => {
    await seedUser()
    await seedUser({ id: 'usr_2', email: 'bob@example.test' })
    const a = await login()
    const b = await login('bob@example.test')
    const bSid = (await call('GET', '/api/auth/sessions', { cookie: b.cookie })).json().sessions[0].id
    expect((await call('DELETE', `/api/auth/sessions/${bSid}`, { cookie: a.cookie })).statusCode).toBe(404)
    expect((await call('GET', '/api/auth/me', { cookie: b.cookie })).statusCode).toBe(200)
  })

  it('an expired session (idle past 7 days) no longer authenticates', async () => {
    await seedUser()
    const { cookie } = await login()
    const [row] = await h.db.session.findMany({ where: { userId: 'usr_1' } })
    await h.db.session.update({ where: { id: row.id }, data: { expiresAt: new Date(Date.now() - 1000) } })
    expect((await call('GET', '/api/auth/me', { cookie })).statusCode).toBe(401)
  })

  it('existing accounts (backfilled verified + onboarded) keep desk access', async () => {
    await seedUser()
    const { cookie } = await login()
    expect((await call('GET', '/api/v2/events/archived', { cookie })).statusCode).toBe(200)
  })

  it('a suspended account gets the plain 403 on sign-in, and deleted accounts read as invalid credentials', async () => {
    await seedUser()
    await h.db.user.update({ where: { id: 'usr_1' }, data: { status: 'suspended' } })
    const { res } = await login()
    expect(res.statusCode).toBe(403)
    expect(res.json().error).toBe('This account is suspended. Contact support for help.')
    await h.db.user.update({ where: { id: 'usr_1' }, data: { status: 'active', deletedAt: new Date() } })
    expect((await login()).res.statusCode).toBe(401)
    expect((await login('nobody@example.test')).res.json().error).toBe('Invalid email or password.')
  })
})

describe('signup', () => {
  it('validate says valid/invalid only, never the note or uses', async () => {
    await h.db.inviteCode.create({ data: { code: 'CD-GOOD-0001', maxUses: 3, usesCount: 1, note: 'secret cohort' } })
    const ok = await call('GET', '/api/auth/invites/validate?code=cd-good-0001')
    expect(ok.json()).toEqual({ valid: true })
    expect((await call('GET', '/api/auth/invites/validate?code=NOPE')).json()).toEqual({ valid: false })
  })

  it('creates an unverified, un-onboarded user with beta plan, defaults and a session, and mails a link', async () => {
    await seedInvite()
    const res = await call('POST', '/api/auth/signup', { payload: signupBody({ email: ' Fresh@Example.test ' }) })
    expect(res.statusCode).toBe(201)
    expect(res.json()).toMatchObject({ email: 'fresh@example.test', role: 'user', emailVerifiedAt: null, onboardingCompletedAt: null })
    const cookie = cookieOf(res)
    expect(cookie).toBeTruthy()
    const user = await h.db.user.findUnique({ where: { email: 'fresh@example.test' } })
    expect(user.subscription).toMatchObject({ status: 'ACTIVE', plan: 'BETA' })
    expect(user.inviteCodeId).toBeTruthy()
    expect(await h.db.userPreference.findUnique({ where: { userId: user.id } })).toMatchObject({ displayTimezone: 'America/Denver' })
    expect(await h.db.riskProfile.findUnique({ where: { userId: user.id } })).toBeTruthy()
    expect(await h.db.userWatchlistItem.count({ where: { userId: user.id } })).toBe(10)
    expect((await h.db.inviteCode.findUnique({ where: { code: 'CD-TEST-0001' } })).usesCount).toBe(1)
    expect(h.outbox.map((m) => m.kind)).toEqual(['verify_email'])
    const stored = await h.db.emailVerificationToken.findFirst({ where: { userId: user.id } })
    expect(stored.tokenHash).toMatch(/^[a-f0-9]{64}$/)
    expect(stored.tokenHash).not.toBe(tokenFromLink(h.outbox[0]))
  })

  it('two simultaneous signups on a 1-use code: exactly one 201 and one 400 INVITE_INVALID', async () => {
    await seedInvite({ maxUses: 1 })
    const [a, b] = await Promise.all([
      call('POST', '/api/auth/signup', { payload: signupBody({ email: 'one@example.test' }) }),
      call('POST', '/api/auth/signup', { payload: signupBody({ email: 'two@example.test' }) }),
    ])
    expect([a.statusCode, b.statusCode].sort()).toEqual([201, 400])
    expect([a, b].find((r) => r.statusCode === 400).json().error.code).toBe('INVITE_INVALID')
    expect((await h.db.inviteCode.findUnique({ where: { code: 'CD-TEST-0001' } })).usesCount).toBe(1)
    expect(await h.db.user.count()).toBe(1)
  })

  it('expired and revoked codes fail validation and signup cleanly', async () => {
    await seedInvite({ code: 'CD-OLD0-0001', expiresAt: new Date(Date.now() - 60_000) })
    await seedInvite({ code: 'CD-REVK-0001', revokedAt: new Date() })
    for (const code of ['CD-OLD0-0001', 'CD-REVK-0001']) {
      expect((await call('GET', `/api/auth/invites/validate?code=${code}`)).json()).toEqual({ valid: false })
      const res = await call('POST', '/api/auth/signup', { payload: signupBody({ inviteCode: code }) })
      expect(res.statusCode).toBe(400)
      expect(res.json().error.code).toBe('INVITE_INVALID')
    }
    expect(await h.db.user.count()).toBe(0)
  })

  it('a taken email is 409 and does not spend the invite', async () => {
    await seedUser({ email: 'taken@example.test' })
    await seedInvite()
    const res = await call('POST', '/api/auth/signup', { payload: signupBody({ email: 'taken@example.test' }) })
    expect(res.statusCode).toBe(409)
    expect(res.json().error.code).toBe('EMAIL_TAKEN')
    expect((await h.db.inviteCode.findUnique({ where: { code: 'CD-TEST-0001' } })).usesCount).toBe(0)
  })

  it('needs a 12-character password and the disclosure checkbox', async () => {
    await seedInvite()
    expect((await call('POST', '/api/auth/signup', { payload: signupBody({ password: 'short-pass1' }) })).json().error.code).toBe('PASSWORD_WEAK')
    expect((await call('POST', '/api/auth/signup', { payload: signupBody({ acceptedDisclosures: false }) })).json().error.code).toBe('DISCLOSURES_REQUIRED')
  })

  it('creates a self-serve account without an invite and keeps shared IEX off', async () => {
    const res = await call('POST', '/api/auth/signup', { payload: signupBody({ inviteCode: undefined, email: 'open@example.test' }) })
    expect(res.statusCode).toBe(201)
    const user = await h.db.user.findUnique({ where: { email: 'open@example.test' } })
    expect(user.inviteCodeId).toBeNull()
    expect(user.sharedIexFeed).toBe(false)
  })

  it('ALLOW_OPEN_REGISTRATION=false pauses signup without an invite and still allows /register to 403', async () => {
    process.env.ALLOW_OPEN_REGISTRATION = 'false'
    const closed = await call('POST', '/api/auth/signup', { payload: signupBody({ inviteCode: '', email: 'paused@example.test' }) })
    expect(closed.statusCode).toBe(403)
    expect(closed.json().error.code).toBe('REGISTRATION_CLOSED')
    const reg = await call('POST', '/api/auth/register', { payload: { email: 'x@example.test', password: PASSWORD, fullName: 'X', acceptedDisclosures: true } })
    expect(reg.statusCode).toBe(403)
    delete process.env.ALLOW_OPEN_REGISTRATION
  })

  it('SKIP_EMAIL_VERIFICATION leaves a new account usable without a confirmation email', async () => {
    process.env.SKIP_EMAIL_VERIFICATION = 'true'
    const res = await call('POST', '/api/auth/signup', { payload: signupBody({ inviteCode: '', email: 'skip@example.test' }) })
    expect(res.statusCode).toBe(201)
    expect(res.json().emailVerifiedAt).toEqual(expect.any(String))
    expect(h.outbox).toEqual([])
    const cookie = cookieOf(res)
    expect((await call('GET', '/api/v2/events/archived', { cookie })).statusCode).toBe(200)
    process.env.SKIP_EMAIL_VERIFICATION = 'false'
  })
})

describe('email verification gate and onboarding', () => {
  async function signedUpUser() {
    await seedInvite()
    const res = await call('POST', '/api/auth/signup', { payload: signupBody() })
    return { cookie: cookieOf(res), token: tokenFromLink(h.outbox.at(-1)) }
  }

  it('unverified: 403 on desk data, onboarding refused; the link verifies once and then the desk opens', async () => {
    const { cookie, token } = await signedUpUser()
    const blocked = await call('GET', '/api/v2/events/archived', { cookie })
    expect(blocked.statusCode).toBe(403)
    expect(blocked.json().error.code).toBe('EMAIL_UNVERIFIED')
    expect((await call('POST', '/api/auth/onboarding/complete', { cookie })).statusCode).toBe(403)

    const verified = await call('GET', `/api/auth/verify-email?token=${token}`)
    expect(verified.statusCode).toBe(200)
    expect(verified.json()).toMatchObject({ ok: true, onboardingCompleted: false })
    expect((await call('GET', `/api/auth/verify-email?token=${token}`)).statusCode).toBe(400) // single use
    expect((await call('GET', '/api/auth/me', { cookie })).json().emailVerifiedAt).toEqual(expect.any(String))
    expect((await call('GET', '/api/v2/events/archived', { cookie })).statusCode).toBe(200)

    const done = await call('POST', '/api/auth/onboarding/complete', { cookie })
    expect(done.statusCode).toBe(200)
    expect(done.json().onboardingCompletedAt).toEqual(expect.any(String))
    expect((await call('GET', '/api/auth/me', { cookie })).json().onboardingCompletedAt).toEqual(expect.any(String))

    // The first-run manual is remembered on the account (any device); dismissing twice keeps the first time.
    expect((await call('GET', '/api/auth/me', { cookie })).json().welcomeDismissedAt).toBeNull()
    const closed = await call('POST', '/api/auth/welcome/dismiss', { cookie })
    expect(closed.statusCode).toBe(200)
    const at = closed.json().user.welcomeDismissedAt
    expect(at).toEqual(expect.any(String))
    expect((await call('POST', '/api/auth/welcome/dismiss', { cookie })).json().user.welcomeDismissedAt).toBe(at)
    expect((await call('GET', '/api/auth/me', { cookie })).json().welcomeDismissedAt).toBe(at)
    expect((await call('POST', '/api/auth/welcome/dismiss')).statusCode).toBe(401)
  })

  it('resend: 60-second cooldown, and the earlier link stops working', async () => {
    const { cookie, token } = await signedUpUser()
    const early = await call('POST', '/api/auth/verify-email/resend', { cookie })
    expect(early.statusCode).toBe(429)
    const [row] = await h.db.emailVerificationToken.findMany({})
    await h.db.emailVerificationToken.update({ where: { id: row.id }, data: { createdAt: new Date(Date.now() - 61_000) } })
    expect((await call('POST', '/api/auth/verify-email/resend', { cookie })).statusCode).toBe(200)
    expect((await call('GET', `/api/auth/verify-email?token=${token}`)).statusCode).toBe(400)
    expect((await call('GET', `/api/auth/verify-email?token=${tokenFromLink(h.outbox.at(-1))}`)).statusCode).toBe(200)
  })

  it('an expired link is refused', async () => {
    const { token } = await signedUpUser()
    const [row] = await h.db.emailVerificationToken.findMany({})
    await h.db.emailVerificationToken.update({ where: { id: row.id }, data: { expiresAt: new Date(Date.now() - 1) } })
    expect((await call('GET', `/api/auth/verify-email?token=${token}`)).statusCode).toBe(400)
  })
})

describe('waitlist', () => {
  it('a duplicate email gets the exact same answer and changes nothing', async () => {
    const first = await call('POST', '/api/public/waitlist', { payload: { email: 'Trader@Example.test', primaryBroker: 'Schwab / thinkorswim', typicalHours: 'First 2–3 hours' } })
    const again = await call('POST', '/api/public/waitlist', { payload: { email: 'trader@example.test', primaryBroker: 'Fidelity' } })
    await seedUser({ email: 'member@example.test' })
    const member = await call('POST', '/api/public/waitlist', { payload: { email: 'member@example.test' } })
    expect(first.statusCode).toBe(200)
    expect(again.body).toBe(first.body)
    expect(member.body).toBe(first.body)
    expect(first.json().message).toBe('You are on the list. We will email you once when a beta slot opens.')
    const rows = await h.db.waitlistEntry.findMany({ where: { email: 'trader@example.test' } })
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({ primaryBroker: 'Schwab/thinkorswim', typicalHours: 'First 2–3 hours', status: 'waiting' })
  })

  it('is rate limited per address', async () => {
    const ip = '203.0.113.40'
    let last
    for (let i = 0; i < 4; i++) last = await call('POST', '/api/public/waitlist', { payload: { email: 'spam@example.test' }, ip })
    expect(last.statusCode).toBe(429)
  })
})

describe('password reset and change', () => {
  it('reset revokes every existing session; old cookies fail with 401 at once', async () => {
    await seedUser()
    const a = await login()
    const b = await login()
    expect((await call('POST', '/api/auth/forgot-password', { payload: { email: 'ada@example.test' } })).json()).toEqual({ ok: true })
    expect((await call('POST', '/api/auth/forgot-password', { payload: { email: 'missing@example.test' } })).json()).toEqual({ ok: true })
    expect(h.outbox).toHaveLength(1)
    const token = tokenFromLink(h.outbox[0])
    expect((await h.db.user.findUnique({ where: { id: 'usr_1' } })).passwordResetHash).not.toBe(token)

    expect((await call('POST', '/api/auth/reset-password', { payload: { token, password: 'too-short' } })).statusCode).toBe(400)
    const reset = await call('POST', '/api/auth/reset-password', { payload: { token, password: NEW_PASSWORD } })
    expect(reset.statusCode).toBe(200)
    expect(reset.json().revokedSessions).toBe(2)
    expect((await call('GET', '/api/auth/me', { cookie: a.cookie })).statusCode).toBe(401)
    expect((await call('GET', '/api/auth/me', { cookie: b.cookie })).statusCode).toBe(401)
    expect((await call('POST', '/api/auth/reset-password', { payload: { token, password: NEW_PASSWORD } })).statusCode).toBe(400)
    expect((await login('ada@example.test', NEW_PASSWORD)).res.statusCode).toBe(200)
  })

  it('change password keeps this device and signs out the others', async () => {
    await seedUser()
    const a = await login()
    const b = await login()
    expect((await call('POST', '/api/auth/change-password', { cookie: a.cookie, payload: { currentPassword: 'wrong-password-x', password: NEW_PASSWORD } })).statusCode).toBe(403)
    const ok = await call('POST', '/api/auth/change-password', { cookie: a.cookie, payload: { currentPassword: PASSWORD, password: NEW_PASSWORD } })
    expect(ok.statusCode).toBe(200)
    expect((await call('GET', '/api/auth/me', { cookie: a.cookie })).statusCode).toBe(200)
    expect((await call('GET', '/api/auth/me', { cookie: b.cookie })).statusCode).toBe(401)
  })
})

describe('profile and email change', () => {
  it('a new email needs the password, is confirmed by link, and the old one works until then', async () => {
    await seedUser()
    const { cookie } = await login()
    expect((await call('PUT', '/api/account/profile', { cookie, payload: { fullName: 'Ada L', email: 'ada2@example.test', currentPassword: 'nope-nope-nope' } })).statusCode).toBe(403)
    const res = await call('PUT', '/api/account/profile', { cookie, payload: { fullName: 'Ada L', email: 'ada2@example.test', currentPassword: PASSWORD } })
    expect(res.statusCode).toBe(200)
    expect(res.json()).toMatchObject({ user: { fullName: 'Ada L', email: 'ada@example.test' }, pendingEmail: 'ada2@example.test' })
    expect(h.outbox.map((m) => [m.kind, m.to])).toEqual([['change_email', 'ada2@example.test'], ['email_change_notice', 'ada@example.test']])
    expect((await login('ada@example.test')).res.statusCode).toBe(200)
    expect((await call('GET', `/api/auth/verify-email?token=${tokenFromLink(h.outbox[0])}`)).statusCode).toBe(200)
    expect((await h.db.user.findUnique({ where: { id: 'usr_1' } })).email).toBe('ada2@example.test')
  })
})

describe('two-factor (TOTP + recovery codes)', () => {
  async function enable2fa(cookie) {
    const setup = (await call('POST', '/api/account/2fa/setup', { cookie })).json()
    expect(setup.secret).toMatch(/^[A-Z2-7]{32}$/)
    expect(setup.otpauthUrl).toContain('otpauth://totp/')
    const stored = await h.db.user.findUnique({ where: { id: 'usr_1' } })
    expect(stored.twoFactorSecretEnc).not.toContain(setup.secret)
    expect(decrypt(stored.twoFactorSecretEnc)).toBe(setup.secret)
    expect((await call('POST', '/api/account/2fa/enable', { cookie, payload: { code: '000000' } })).statusCode).toBe(400)
    const enabled = await call('POST', '/api/account/2fa/enable', { cookie, payload: { code: totpAt(setup.secret) } })
    expect(enabled.statusCode).toBe(200)
    return { secret: setup.secret, recoveryCodes: enabled.json().recoveryCodes }
  }

  it('sign-in needs a valid code; a recovery code works once; the challenge token is not a session', async () => {
    await seedUser()
    const { cookie } = await login()
    const { secret, recoveryCodes } = await enable2fa(cookie)
    expect(recoveryCodes).toHaveLength(10)
    const hashes = (await h.db.user.findUnique({ where: { id: 'usr_1' } })).twoFactorRecoveryHashes
    expect(hashes).toHaveLength(10)
    expect(hashes).not.toContain(recoveryCodes[0])
    expect((await call('GET', '/api/account/2fa', { cookie })).json()).toEqual({ enabled: true, recoveryCodesLeft: 10 })

    const first = await login()
    expect(first.res.json()).toEqual({ requiresTwoFactor: true, challengeToken: expect.any(String) })
    expect(first.cookie).toBeNull()
    const challengeToken = first.res.json().challengeToken
    expect((await call('GET', '/api/auth/me', { headers: { authorization: `Bearer ${challengeToken}` } })).statusCode).toBe(401)

    expect((await call('POST', '/api/auth/login/2fa', { payload: { challengeToken, code: '123456' } })).statusCode).toBe(401)
    const viaTotp = await call('POST', '/api/auth/login/2fa', { payload: { challengeToken, code: totpAt(secret) } })
    expect(viaTotp.statusCode).toBe(200)
    expect(cookieOf(viaTotp)).toBeTruthy()

    const second = (await login()).res.json().challengeToken
    const viaRecovery = await call('POST', '/api/auth/login/2fa', { payload: { challengeToken: second, code: recoveryCodes[3].toLowerCase() } })
    expect(viaRecovery.statusCode).toBe(200)
    const third = (await login()).res.json().challengeToken
    expect((await call('POST', '/api/auth/login/2fa', { payload: { challengeToken: third, code: recoveryCodes[3] } })).statusCode).toBe(401)
    expect((await h.db.user.findUnique({ where: { id: 'usr_1' } })).twoFactorRecoveryHashes).toHaveLength(9)

    const forged = app.jwt.sign({ sub: 'usr_1', sid: 'whatever' })
    expect((await call('POST', '/api/auth/login/2fa', { payload: { challengeToken: forged, code: totpAt(secret) } })).statusCode).toBe(401)
  })

  it('two concurrent uses of the same recovery code: only one passes', async () => {
    await seedUser()
    const { cookie } = await login()
    const { recoveryCodes } = await enable2fa(cookie)
    const [c1, c2] = [(await login()).res.json().challengeToken, (await login()).res.json().challengeToken]
    const results = await Promise.all([c1, c2].map((challengeToken) => call('POST', '/api/auth/login/2fa', { payload: { challengeToken, code: recoveryCodes[0] } })))
    expect(results.map((r) => r.statusCode).sort()).toEqual([200, 401])
  })

  it('disable needs the password and a code', async () => {
    await seedUser()
    const { cookie } = await login()
    const { secret } = await enable2fa(cookie)
    expect((await call('POST', '/api/account/2fa/disable', { cookie, payload: { currentPassword: 'wrong-password-x', code: totpAt(secret) } })).statusCode).toBe(403)
    expect((await call('POST', '/api/account/2fa/disable', { cookie, payload: { currentPassword: PASSWORD, code: '000000' } })).statusCode).toBe(400)
    expect((await call('POST', '/api/account/2fa/disable', { cookie, payload: { currentPassword: PASSWORD, code: totpAt(secret) } })).statusCode).toBe(200)
    const user = await h.db.user.findUnique({ where: { id: 'usr_1' } })
    expect(user).toMatchObject({ twoFactorEnabled: false, twoFactorSecretEnc: null, twoFactorRecoveryHashes: null })
  })
})

describe('data export', () => {
  it("returns only the user's own records, without password, 2FA or broker secrets; 1 per hour", async () => {
    await seedUser()
    await seedUser({ id: 'usr_2', email: 'bob@example.test' })
    await h.db.user.update({ where: { id: 'usr_1' }, data: { twoFactorSecretEnc: 'v1:enc:secret', twoFactorRecoveryHashes: ['deadbeef'], passwordResetHash: 'resethash' } })
    await h.db.calendarEvent.create({ data: { id: 'evt_a', userId: 'usr_1', session: '2026-12-22', kind: 'trade', state: 'done' } })
    await h.db.calendarEvent.create({ data: { id: 'evt_b', userId: 'usr_2', session: '2026-12-22', kind: 'trade', state: 'done' } })
    await h.db.tradeFill.create({ data: { id: 'fill_a', userId: 'usr_1', eventId: 'evt_a', session: '2026-12-22', side: 'buy', price: 10, qty: 5, filledAt: new Date() } })
    await h.db.tradeFill.create({ data: { id: 'fill_b', userId: 'usr_2', eventId: 'evt_b', session: '2026-12-22', side: 'buy', price: 10, qty: 5, filledAt: new Date() } })
    await h.db.brokerConnection.create({ data: { id: 'bc_1', userId: 'usr_1', externalAccountId: 'acct', encryptedApiKey: 'ENC_KEY', encryptedApiSecret: 'ENC_SECRET', encryptedAccessToken: 'ENC_ACCESS', encryptedRefreshToken: 'ENC_REFRESH' } })
    const { cookie } = await login()

    const res = await call('POST', '/api/account/export', { cookie, payload: { format: 'json' } })
    expect(res.statusCode).toBe(200)
    const body = res.body
    for (const secret of ['passwordHash', '$2', 'twoFactorSecretEnc', 'twoFactorRecoveryHashes', 'v1:enc:secret', 'deadbeef', 'resethash', 'ENC_KEY', 'ENC_SECRET', 'ENC_ACCESS', 'ENC_REFRESH', 'encryptedApiKey']) {
      expect(body).not.toContain(secret)
    }
    const { archive } = res.json()
    expect(archive.profile).toMatchObject({ id: 'usr_1', email: 'ada@example.test' })
    expect(archive.calendarEvents.map((e) => e.id)).toEqual(['evt_a'])
    expect(archive.tradeFills.map((f) => f.id)).toEqual(['fill_a'])
    expect(archive.brokerConnections).toEqual([expect.objectContaining({ id: 'bc_1', provider: 'alpaca' })])
    expect(body).not.toContain('bob@example.test')

    const again = await call('POST', '/api/account/export', { cookie, payload: { format: 'csv' } })
    expect(again.statusCode).toBe(429)
  })

  it('CSV holds fills and daily reports', async () => {
    await seedUser()
    await h.db.tradeFill.create({ data: { id: 'fill_a', userId: 'usr_1', eventId: 'evt_a', session: '2026-12-22', side: 'buy', price: 10, qty: 5, filledAt: new Date() } })
    const { cookie } = await login()
    const res = (await call('POST', '/api/account/export', { cookie, payload: { format: 'csv' } })).json()
    expect(res.files['trade_fills.csv'].split('\n')[0]).toBe('id,eventId,session,side,price,qty,filledAt,source,createdAt')
    expect(res.files['trade_fills.csv']).toContain('fill_a')
    expect(res.files).toHaveProperty('daily_reports.csv')
  })
})

describe('account deletion', () => {
  it('needs the exact email + password (+ 2FA), then revokes sessions, wipes broker tokens and blocks sign-in', async () => {
    await seedUser()
    await h.db.brokerConnection.create({ data: { id: 'bc_1', userId: 'usr_1', externalAccountId: 'acct', encryptedApiKey: 'ENC_KEY', encryptedApiSecret: 'ENC_SECRET', encryptedAccessToken: 'ENC_ACCESS' } })
    const a = await login()
    const b = await login()
    expect((await call('DELETE', '/api/account', { cookie: a.cookie, payload: { email: 'other@example.test', password: PASSWORD } })).statusCode).toBe(400)
    expect((await call('DELETE', '/api/account', { cookie: a.cookie, payload: { email: 'ada@example.test', password: 'wrong-password-x' } })).statusCode).toBe(403)
    const res = await call('DELETE', '/api/account', { cookie: a.cookie, payload: { email: 'ADA@example.test', password: PASSWORD } })
    expect(res.statusCode).toBe(200)
    expect((await call('GET', '/api/auth/me', { cookie: a.cookie })).statusCode).toBe(401)
    expect((await call('GET', '/api/auth/me', { cookie: b.cookie })).statusCode).toBe(401)
    const conn = await h.db.brokerConnection.findUnique({ where: { id: 'bc_1' } })
    expect(conn).toMatchObject({ status: 'disconnected', encryptedApiKey: '', encryptedApiSecret: '', encryptedAccessToken: null })
    expect(conn.revokedAt).toBeTruthy()
    const user = await h.db.user.findUnique({ where: { id: 'usr_1' } })
    expect(user.deletedAt).toBeTruthy()
    expect(user.status).toBe('suspended')
    expect((await login()).res.statusCode).toBe(401)
  })
})

describe('admin: invites, waitlist, backfill retry, suspension', () => {
  const audit = async (action) => h.db.adminAuditLog.findMany({ where: { action } })

  beforeEach(async () => {
    await seedUser({ id: 'usr_adm', email: 'admin@example.test', role: 'admin' })
    await seedUser({ id: 'usr_op', email: 'op@example.test', role: 'operator' })
    await seedUser({ id: 'usr_reg', email: 'reg@example.test' })
  })
  const as = (id) => ({ headers: { authorization: `Bearer ${sessionToken(app, id)}` } })

  it('non-admins get 403 on the beta admin APIs', async () => {
    for (const id of ['usr_reg', 'usr_op']) {
      expect((await call('POST', '/api/admin/invites', { ...as(id), payload: { maxUses: 1 } })).statusCode).toBe(403)
      expect((await call('GET', '/api/admin/invites', as(id))).statusCode).toBe(403)
      expect((await call('POST', '/api/admin/backfill/PLTR/retry', as(id))).statusCode).toBe(403)
      expect((await call('POST', '/api/admin/users/usr_reg/status', { ...as(id), payload: { status: 'suspended' } })).statusCode).toBe(403)
    }
    expect((await call('GET', '/api/admin/overview', as('usr_reg'))).statusCode).toBe(403)
  })

  it('invite creation and revocation write AdminAuditLog rows; a revoked code stops validating', async () => {
    const created = await call('POST', '/api/admin/invites', { ...as('usr_adm'), payload: { maxUses: 2, expiresAt: '2099-01-31', note: 'Week 1 cohort' } })
    expect(created.statusCode).toBe(201)
    const invite = created.json().data.invite
    expect(invite).toMatchObject({ code: expect.stringMatching(/^CD-[2-9A-HJ-NP-Z]{4}-[2-9A-HJ-NP-Z]{4}$/), maxUses: 2, usesCount: 0, status: 'active', note: 'Week 1 cohort' })
    expect((await call('GET', `/api/auth/invites/validate?code=${invite.code}`)).json()).toEqual({ valid: true })
    expect(await audit('create_invite')).toHaveLength(1)

    const batch = await call('POST', '/api/admin/invites', { ...as('usr_adm'), payload: { maxUses: 1, count: 3 } })
    expect(batch.json().data.invites).toHaveLength(3)

    expect((await call('POST', `/api/admin/invites/${invite.id}/revoke`, as('usr_adm'))).statusCode).toBe(200)
    expect(await audit('revoke_invite')).toHaveLength(1)
    expect((await call('GET', `/api/auth/invites/validate?code=${invite.code}`)).json()).toEqual({ valid: false })
    expect((await call('POST', '/api/admin/invites', { ...as('usr_adm'), payload: { maxUses: 0 } })).statusCode).toBe(400)
  })

  it('issuing an invite from the waitlist links a code, marks the entry invited, emails it and audits', async () => {
    await call('POST', '/api/public/waitlist', { payload: { email: 'wait@example.test' } })
    const [entry] = await h.db.waitlistEntry.findMany({})
    const res = await call('POST', `/api/admin/waitlist/${entry.id}/invite`, as('usr_adm'))
    expect(res.statusCode).toBe(200)
    const after = await h.db.waitlistEntry.findUnique({ where: { id: entry.id } })
    expect(after.status).toBe('invited')
    expect(after.inviteCodeId).toBe(res.json().data.invite.id)
    expect(h.outbox.at(-1)).toMatchObject({ kind: 'invite', to: 'wait@example.test' })
    expect(h.outbox.at(-1).text).toContain(res.json().data.invite.code)
    expect(await audit('issue_waitlist_invite')).toHaveLength(1)
    expect((await call('POST', `/api/admin/waitlist/${entry.id}/invite`, as('usr_adm'))).statusCode).toBe(409)
  })

  it('backfill retry re-queues only failed symbols and audits', async () => {
    await h.db.symbolBackfillStatus.create({ data: { symbol: 'PLTR', status: 'failed', progressPct: 40, storedSessions: 0, lastError: 'alpaca 500', tier: 'expanded' } })
    await h.db.symbolBackfillStatus.create({ data: { symbol: 'SOFI', status: 'ready', progressPct: 100, storedSessions: 252, tier: 'expanded' } })
    const res = await call('POST', '/api/admin/backfill/PLTR/retry', as('usr_adm'))
    expect(res.statusCode).toBe(200)
    expect(await audit('retry_backfill')).toHaveLength(1)
    expect((await call('POST', '/api/admin/backfill/SOFI/retry', as('usr_adm'))).statusCode).toBe(409)
    expect((await call('POST', '/api/admin/backfill/NOPE/retry', as('usr_adm'))).statusCode).toBe(404)
  })

  it('suspending a user blocks their cookie on the next call and audits; restore lets them sign in again', async () => {
    const { cookie } = await login('reg@example.test')
    expect((await call('GET', '/api/auth/me', { cookie })).statusCode).toBe(200)
    const res = await call('POST', '/api/admin/users/usr_reg/status', { ...as('usr_adm'), payload: { status: 'suspended' } })
    expect(res.statusCode).toBe(200)
    expect([401, 403]).toContain((await call('GET', '/api/auth/me', { cookie })).statusCode)
    expect(await h.db.session.count({ where: { userId: 'usr_reg', revokedAt: null } })).toBe(0)
    expect(await audit('suspend_user')).toHaveLength(1)
    await call('POST', '/api/admin/users/usr_reg/status', { ...as('usr_adm'), payload: { status: 'active' } })
    expect((await call('GET', '/api/auth/me', { cookie })).statusCode).toBe(401) // the old session stays ended
    expect((await login('reg@example.test')).res.statusCode).toBe(200)
  })

  it('overview keeps workers as the legacy { …, list } object and adds the shell sections (invites/waitlist admin-only)', async () => {
    await h.db.workerStatus.create({ data: { id: 'w1', lastSeen: new Date(), lastWsOkAt: new Date() } })
    await h.db.inviteCode.create({ data: { code: 'CD-AAAA-BBBB', maxUses: 1, usesCount: 0 } })
    await call('POST', '/api/public/waitlist', { payload: { email: 'wait@example.test' } })
    const admin = (await call('GET', '/api/admin/overview', as('usr_adm'))).json().data
    expect(Array.isArray(admin.workers)).toBe(false)
    expect(admin.workers).toMatchObject({ total: 1, list: [expect.objectContaining({ id: 'w1', lastWsOkAt: expect.anything() })] })
    expect(admin.invites).toEqual([expect.objectContaining({ code: 'CD-AAAA-BBBB', status: 'active' })])
    expect(admin.waitlist).toEqual([expect.objectContaining({ email: 'wait@example.test', status: 'waiting' })])
    expect(admin.backfill).toMatchObject({ rateLimit: 120, counts: expect.any(Object), rows: expect.any(Array) })

    const operator = (await call('GET', '/api/admin/overview', as('usr_op'))).json().data
    expect(operator).not.toHaveProperty('invites')
    expect(operator).not.toHaveProperty('waitlist')
    expect(operator.backfill).toBeTruthy()
  })

  it('user search accepts q and reports onboarding', async () => {
    const res = (await call('GET', '/api/admin/users?q=reg@', as('usr_adm'))).json().data
    expect(res.users).toEqual([expect.objectContaining({ email: 'reg@example.test', onboardingCompletedAt: expect.anything() })])
  })
})

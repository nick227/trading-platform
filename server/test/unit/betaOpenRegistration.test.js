import { describe, expect, it } from 'vitest'
import { authReadiness, emailIsVerified, openRegistrationEnabled, skipEmailVerification } from '../../src/services/auth/betaFlags.js'
import { signupAccount } from '../../src/services/auth/lifecycle.js'
import { stripLiveIexFromChart, stripLiveIexFromDay, userMayUseSharedIex } from '../../src/v2/sharedIex.js'

describe('beta flags', () => {
  it('opens registration and skips email unless the kill-switch is false', () => {
    expect(openRegistrationEnabled({})).toBe(true)
    expect(openRegistrationEnabled({ ALLOW_OPEN_REGISTRATION: 'false' })).toBe(false)
    expect(skipEmailVerification({})).toBe(true)
    expect(skipEmailVerification({ SKIP_EMAIL_VERIFICATION: 'false' })).toBe(false)
    expect(emailIsVerified({ emailVerifiedAt: null }, { SKIP_EMAIL_VERIFICATION: 'false' })).toBe(false)
    expect(emailIsVerified({ emailVerifiedAt: null }, {})).toBe(true)
  })
})

describe('account-security readiness', () => {
  const email = { RESEND_API_KEY: 'k', EMAIL_FROM: 'desk@example.test', APP_BASE_URL: 'https://app.example.test' }

  it('reports what is missing without exposing values', () => {
    const today = authReadiness({ NODE_ENV: 'production' })
    expect(today).toMatchObject({ openRegistration: true, verificationRequired: false, emailConfigured: false, signupBlocked: false })
    expect(today.problems.join(' ')).toMatch(/password reset .* cannot be delivered/)
    expect(JSON.stringify(authReadiness({ NODE_ENV: 'production', ...email, SKIP_EMAIL_VERIFICATION: 'false' }))).not.toContain('k"')
    expect(authReadiness({ NODE_ENV: 'production', ...email, SKIP_EMAIL_VERIFICATION: 'false' })).toMatchObject({ problems: [], signupBlocked: false })
  })

  it('blocks sign-up in production when verification is required but no email can be sent', async () => {
    const env = { NODE_ENV: 'production', SKIP_EMAIL_VERIFICATION: 'false' }
    expect(authReadiness(env).signupBlocked).toBe(true)
    const body = { email: 'new@example.test', fullName: 'New', password: 'a-long-Passw0rd!', acceptedDisclosures: true }
    await expect(signupAccount({}, body, { env })).rejects.toMatchObject({ code: 'SIGNUP_UNAVAILABLE', statusCode: 503 })
    expect(authReadiness({ ...env, NODE_ENV: 'development' }).signupBlocked).toBe(false) // local dev prints links instead
  })
})

describe('shared IEX allowlist', () => {
  it('keeps existing allowlisted users on the shared feed and strips live IEX otherwise', () => {
    expect(userMayUseSharedIex({ email: 'ada@example.test', role: 'user', sharedIexFeed: true })).toBe(true)
    expect(userMayUseSharedIex({ email: 'new@example.test', role: 'user', sharedIexFeed: false })).toBe(false)
    expect(userMayUseSharedIex({ email: 'ops@example.test', role: 'user', sharedIexFeed: false }, { SHARED_IEX_ALLOWLIST: 'ops@example.test' })).toBe(true)
    const day = stripLiveIexFromDay({ feed: { overall: 'LIVE', symbols: [{ symbol: 'SPY', state: 'LIVE', lastPrice: 500, ageMs: 10, lastObservedAt: 't' }] }, opens: { SPY: 499 } })
    expect(day.feed).toEqual({ overall: 'NO_FEED', symbols: [{ symbol: 'SPY', state: 'NO_FEED', lastPrice: null, ageMs: null, lastObservedAt: null }] })
    expect(day.opens).toEqual({})
    expect(stripLiveIexFromChart({ feed: 'iex', bars: [{ t: 1 }], levels: { openingRange: 1, vwap: [1], vwapNow: 1 } })).toMatchObject({ feed: null, bars: [] })
  })
})

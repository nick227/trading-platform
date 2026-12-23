import { describe, expect, it } from 'vitest'
import { emailIsVerified, openRegistrationEnabled, skipEmailVerification } from '../../src/services/auth/betaFlags.js'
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

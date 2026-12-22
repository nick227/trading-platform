// Test sessions. authenticate() now requires the JWT's sid to name a live Session row; route tests that
// only care about "signed in as X" sign tokens with a fixture sid that the in-memory Prisma double (and the
// hand-written prisma mocks) resolve to a live session for that user. Never used outside tests.
const FAR = new Date('2099-01-01T00:00:00Z')
export const FIXTURE_PREFIX = 'fixture:'
export const fixtureSid = (userId) => `${FIXTURE_PREFIX}${userId}`

export function fixtureSession(id) {
  if (typeof id !== 'string' || !id.startsWith(FIXTURE_PREFIX)) return null
  const now = new Date()
  return { id, userId: id.slice(FIXTURE_PREFIX.length), userAgent: null, ipAddress: null, lastSeenAt: now, expiresAt: FAR, absoluteExpiresAt: FAR, revokedAt: null, createdAt: now }
}

/** For hand-written prisma mocks: `session: fixtureSessionModel`. */
export const fixtureSessionModel = {
  findUnique: async ({ where }) => fixtureSession(where?.id),
  updateMany: async () => ({ count: 0 }),
  create: async ({ data }) => ({ id: `ses_${Math.random().toString(36).slice(2)}`, revokedAt: null, createdAt: new Date(), ...data }),
}

export const sessionToken = (app, userId, extra = {}) => app.jwt.sign({ sub: userId, sid: fixtureSid(userId), ...extra })

/** Real-database tests: a genuine Session row (removed with the user by the FK cascade) and its token. */
export async function realSessionToken(app, prisma, userId) {
  const { createSession } = await import('../../src/services/auth/sessions.js')
  const session = await createSession(prisma, { userId })
  return app.jwt.sign({ sub: userId, sid: session.id })
}

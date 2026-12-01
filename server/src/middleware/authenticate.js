import prisma from '../loaders/prisma.js'

/** Reads a session when one is present. Public pages keep working without it. */
export async function attachUser(request) {
  try {
    await request.jwtVerify()
    const user = await prisma.user.findUnique({
      where: { id: request.user.sub },
      include: { subscription: true }
    })
    if (user && user.status !== 'suspended' && user.subscription?.status === 'ACTIVE') request.user = user
    else request.user = null
  } catch {
    request.user = null
  }
}

export async function authenticate(request, reply) {
  try {
    request.log.info({
      hasAuthCookie: Boolean(request.cookies?.pr_token),
      cookieCount: Object.keys(request.cookies ?? {}).length
    }, 'auth_check_start')
    
    await request.jwtVerify()
    
    const user = await prisma.user.findUnique({
      where: { id: request.user.sub },
      include: { subscription: true }
    })
    
    if (!user) {
      request.log.warn('auth_user_not_found')
      return reply.code(401).send({ error: 'User not found' })
    }

    if (user.status === 'suspended') {
      request.log.warn({ userId: user.id }, 'auth_user_suspended')
      return reply.code(403).send({ error: 'Account suspended by administration', code: 'ACCOUNT_SUSPENDED' })
    }
    
    if (user.subscription?.status !== 'ACTIVE') {
      request.log.warn({ subscriptionStatus: user.subscription?.status ?? null }, 'auth_subscription_inactive')
      return reply.code(401).send({ error: 'Subscription not active' })
    }
    
    request.user = user
  } catch (error) {
    request.log.warn({ error: error.message }, 'auth_failed')
    return reply.code(401).send({ error: 'Authentication failed' })
  }
}

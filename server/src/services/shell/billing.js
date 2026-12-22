/**
 * /settings/billing during the free closed beta: plan, Ask AI usage, market-data attestation.
 * Stripe checkout and the customer portal stay off (BILLING_NOT_ENABLED) until public launch.
 */
import { deskGovernor, BOT_ID } from '../../v2/ai/governor.js'

export const ATTESTATIONS = Object.freeze(['none', 'non_professional', 'professional'])
const PLAN_LABELS = { BETA: 'Closed Beta', BASIC: 'Early access', PRO: 'CadenceDesk' }
const PLAN_PRICE_CENTS = { BETA: 0, BASIC: 0, PRO: 2900 }

export class BillingError extends Error {
  constructor(message, code, statusCode = 400) { super(message); this.code = code; this.statusCode = statusCode }
}

/**
 * The user's own Ask AI spend this month against the shared beta budget. The platform-wide total is used
 * only to say whether Ask AI is paused; it is never returned.
 */
export async function aiUsageFor(db, userId, { env = process.env, now = () => new Date() } = {}) {
  const governor = deskGovernor({ prisma: db, env, now })
  const shared = await governor.usage()
  const mine = await db.aiUsageCall.aggregate({
    where: { botId: BOT_ID, userId, period: shared.period, actualCents: { not: null } },
    _sum: { actualCents: true },
  })
  return {
    period: shared.period,
    spentCents: Number(mine?._sum?.actualCents ?? 0),
    budgetCents: shared.budgetCents,
    scope: 'platform_guard',
    paused: shared.spentCents + shared.reservedCents >= shared.budgetCents,
    enabled: env.V2_AI_ENABLED === 'true',
  }
}

export async function billingSummary(db, user, opts = {}) {
  const sub = user.subscription ?? (await db.subscription.findUnique({ where: { userId: user.id } }))
  const plan = sub?.plan ?? 'BETA'
  return {
    plan,
    planLabel: PLAN_LABELS[plan] ?? plan,
    priceCents: PLAN_PRICE_CENTS[plan] ?? 0,
    status: sub?.status ?? null,
    endsAt: sub?.endsAt ? new Date(sub.endsAt).toISOString() : null,
    marketDataAttestation: user.marketDataAttestation ?? 'none',
    marketDataAttestedAt: user.marketDataAttestedAt ? new Date(user.marketDataAttestedAt).toISOString() : null,
    attestationRequired: false, // only once centralized exchange-licensed data is turned on
    checkoutEnabled: false,
    aiUsage: await aiUsageFor(db, user.id, opts),
  }
}

export async function saveAttestation(db, user, attestation, now = new Date()) {
  if (!ATTESTATIONS.includes(attestation)) {
    throw new BillingError('Choose Non-Professional or Professional.', 'BAD_ATTESTATION', 400)
  }
  const updated = await db.user.update({
    where: { id: user.id },
    data: { marketDataAttestation: attestation, marketDataAttestedAt: attestation === 'none' ? null : now },
  })
  return {
    marketDataAttestation: updated.marketDataAttestation,
    marketDataAttestedAt: updated.marketDataAttestedAt ? new Date(updated.marketDataAttestedAt).toISOString() : null,
  }
}

export const BILLING_NOT_ENABLED = () =>
  new BillingError('Paid plans start at public launch. The closed beta is free.', 'BILLING_NOT_ENABLED', 409)

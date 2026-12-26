// Spend governor for the v2 desk partner: platform monthly bucket (default $25) plus a per-user cap
// so one self-serve account cannot exhaust the pool. Fails closed: off unless V2_AI_ENABLED=true.
import { randomUUID } from 'node:crypto'
import { PRICES, DEFAULT_MODEL } from './openai.js'

const int = (v, d) => { const n = Number(v); return Number.isSafeInteger(n) && n > 0 ? n : d }
export const BOT_ID = 'v2_desk'

export function deskGovernor({ prisma, env = process.env, now = () => new Date() }) {
  const budgetCents = int(env.V2_AI_MONTHLY_BUDGET_CENTS, 2500)
  const userBudgetCents = int(env.V2_AI_USER_MONTHLY_BUDGET_CENTS, 100)
  const reserveCents = int(env.V2_AI_RESERVE_CENTS_PER_CALL, 3)
  const bucketId = (period) => `v2_desk:${period}`
  const userBucketId = (period, userId) => `v2_desk:${period}:${userId}`
  const period = () => now().toISOString().slice(0, 7)

  function assertEnabled() {
    if (env.V2_AI_ENABLED !== 'true') throw Object.assign(new Error('Partner AI is off.'), { code: 'AI_OFF', statusCode: 403 })
    if (!rates()) throw Object.assign(new Error(`No price is configured for ${model}`), { code: 'NO_PRICE', statusCode: 503 })
  }

  async function usage() {
    const b = await prisma.aiUsageBucket.findUnique({ where: { id: bucketId(period()) } })
    return { period: period(), budgetCents, userBudgetCents, spentCents: b?.spentCents ?? 0, reservedCents: b?.reservedCents ?? 0 }
  }

  async function bump(tx, id, periodKey, cap) {
    await tx.aiUsageBucket.upsert({ where: { id }, create: { id, period: periodKey, budgetCents: cap, reservedCents: 0, spentCents: 0 }, update: { budgetCents: cap } })
    const changed = await tx.$executeRaw`UPDATE AiUsageBucket SET reservedCents = reservedCents + ${reserveCents} WHERE id = ${id} AND (reservedCents + spentCents + ${reserveCents}) <= budgetCents`
    return Number(changed) === 1
  }

  async function reserve({ userId, model, jobKey }) {
    assertEnabled()
    const p = period()
    const id = `ai_call_v2_${randomUUID()}`
    await prisma.$transaction(async (tx) => {
      await tx.aiUsageCall.create({ data: { id, botId: BOT_ID, userId, cycleId: jobKey, period: p, jobKey, model, status: 'reserved', reservedCents: reserveCents } })
      if (!(await bump(tx, bucketId(p), p, budgetCents))) {
        throw Object.assign(new Error('Partner AI has reached this month’s limit.'), { code: 'BUDGET', statusCode: 429 })
      }
      if (!(await bump(tx, userBucketId(p, userId), p, userBudgetCents))) {
        throw Object.assign(new Error('You have used this month’s Partner AI questions.'), { code: 'USER_BUDGET', statusCode: 429 })
      }
    })
    return { id, period: p, userId, reservedCents: reserveCents }
  }

  const model = env.V2_AI_MODEL || DEFAULT_MODEL
  function rates() {
    if (env.V2_AI_INPUT_USD_PER_MILLION && env.V2_AI_OUTPUT_USD_PER_MILLION) return [Number(env.V2_AI_INPUT_USD_PER_MILLION), Number(env.V2_AI_OUTPUT_USD_PER_MILLION)]
    return PRICES[model] ?? null
  }
  function cost(usage) {
    const [inRate, outRate] = rates()
    const i = int(usage?.prompt_tokens, 0); const o = int(usage?.completion_tokens, 0)
    return { i, o, cents: Math.max(1, Math.ceil(100 * (i * inRate + o * outRate) / 1_000_000)) }
  }

  async function settle(r, { usage = null } = {}) {
    const c = usage ? cost(usage) : { i: 0, o: 0, cents: r.reservedCents }
    await prisma.$transaction(async (tx) => {
      const changed = await tx.aiUsageCall.updateMany({ where: { id: r.id, status: 'reserved' }, data: { status: usage ? 'completed' : 'uncertain', actualCents: c.cents, promptTokens: c.i, outputTokens: c.o, completedAt: now() } })
      if (changed.count !== 1) return
      const delta = { reservedCents: { decrement: r.reservedCents }, spentCents: { increment: c.cents } }
      await tx.aiUsageBucket.update({ where: { id: bucketId(r.period) }, data: delta })
      await tx.aiUsageBucket.update({ where: { id: userBucketId(r.period, r.userId) }, data: delta })
    })
    return c.cents
  }

  async function release(r, failure = 'failed') {
    await prisma.$transaction(async (tx) => {
      const changed = await tx.aiUsageCall.updateMany({ where: { id: r.id, status: 'reserved' }, data: { status: 'released', actualCents: 0, failure: String(failure).slice(0, 191), completedAt: now() } })
      if (changed.count !== 1) return
      await tx.aiUsageBucket.update({ where: { id: bucketId(r.period) }, data: { reservedCents: { decrement: r.reservedCents } } })
      await tx.aiUsageBucket.update({ where: { id: userBucketId(r.period, r.userId) }, data: { reservedCents: { decrement: r.reservedCents } } })
    })
  }

  return { assertEnabled, usage, reserve, settle, release, budgetCents, userBudgetCents, model }
}

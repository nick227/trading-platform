/**
 * Durable, fail-closed AI spending governor.
 * One governor for momentum, flagship, and personal bots.
 * Units are integer cents. Personal calls use the user cap and the platform cap.
 * Flagship and momentum use the bot cap and the platform cap.
 */
import { createHash } from 'node:crypto'
import prisma from '../../loaders/prisma.js'

const positiveInt = value => {
  const n = Number(value)
  return Number.isSafeInteger(n) && n > 0 ? n : 0
}

function callId(audience, userId, botId, jobKey) {
  const key = audience === 'personal'
    ? `user:${userId}:${botId}:${jobKey}`
    : `${botId}:${jobKey}`
  return 'ai_call_' + createHash('sha256').update(key).digest('hex').slice(0, 40)
}

export function createAiUsageGovernor({
  userId = null,
  audience = null,
  researchBudgetCents = null,
  prismaClient = prisma,
  env = process.env,
  now = () => new Date()
} = {}) {
  const resolved = audience || (userId ? 'personal' : 'flagship')
  if (!['momentum', 'flagship', 'personal', 'research'].includes(resolved)) {
    throw new Error('AI usage audience required')
  }
  const cleanUserId = String(userId ?? '').trim()
  const platformCap = positiveInt(env.AI_STOCK_TRADER_MONTHLY_BUDGET_CENTS)
  const botCap = positiveInt(env.AI_STOCK_TRADER_BOT_BUDGET_CENTS)
  const userCap = positiveInt(env.AI_USER_TRADER_MONTHLY_BUDGET_CENTS)
  const reserveCents = positiveInt(env.AI_STOCK_TRADER_RESERVE_CENTS_PER_CALL) || 5

  // Research workflows: the same aggregate platform ceiling, plus one cap per research agent.
  const researchCap = resolved === 'research' ? positiveInt(researchBudgetCents) : 0

  function scopeIds(botId, period) {
    if (resolved === 'research') {
      return [
        { id: `platform:${period}`, budgetCents: platformCap },
        { id: `research:${botId}:${period}`, budgetCents: researchCap }
      ]
    }
    if (resolved === 'personal') {
      return [
        { id: `platform:${period}`, budgetCents: platformCap },
        { id: `user_trader:${cleanUserId}:${period}`, budgetCents: userCap }
      ]
    }
    return [
      { id: `platform:${period}`, budgetCents: platformCap },
      { id: `bot:${botId}:${period}`, budgetCents: botCap }
    ]
  }

  function assertReady() {
    if (env.ENABLE_AI_PAID_CALLS !== 'true') throw new Error('AI provider spending is not enabled')
    if (resolved === 'flagship' && env.ENABLE_FLAGSHIP_STOCK_TRADER !== 'true') {
      throw new Error('AI provider spending is not enabled')
    }
    if (resolved === 'research' && env.ENABLE_RESEARCH_WORKFLOWS !== 'true') {
      throw new Error('Research workflow spending is not enabled')
    }
    if (resolved === 'personal') {
      if (!cleanUserId) throw new Error('User attribution required for Personal AI Trader budget')
      if (env.ENABLE_USER_AI_TRADERS !== 'true') {
        throw new Error('Personal AI Trader provider spending is not enabled')
      }
    }
    const caps = resolved === 'personal' ? [platformCap, userCap]
      : resolved === 'research' ? [platformCap, researchCap] : [platformCap, botCap]
    if (caps.some(cap => !cap) || reserveCents > Math.min(...caps)) {
      throw new Error(resolved === 'personal'
        ? 'Personal AI Trader budget missing or too small for reserved call'
        : 'AI budget missing or too small for reserved call')
    }
  }

  async function reserve({ botId, jobKey, model, userId: callUserId = null, cycleId = null }) {
    assertReady()
    const attributedUser = resolved === 'personal' ? cleanUserId : String(callUserId ?? '').trim()
    if (!attributedUser) throw new Error('User attribution required')
    if (!botId || !jobKey || !model) throw new Error('AI call attribution required')
    const period = now().toISOString().slice(0, 7)
    const id = callId(resolved, attributedUser, botId, jobKey)
    const storedCycle = String(cycleId || jobKey)
    await prismaClient.$transaction(async tx => {
      await tx.aiUsageCall.create({
        data: {
          id, botId, userId: attributedUser, cycleId: storedCycle, period, jobKey, model,
          status: 'reserved', reservedCents: reserveCents
        }
      })
      for (const scope of scopeIds(botId, period)) {
        await tx.aiUsageBucket.upsert({
          where: { id: scope.id },
          create: { ...scope, period, reservedCents: 0, spentCents: 0 },
          update: { budgetCents: scope.budgetCents }
        })
        const changed = await tx.$executeRaw`
          UPDATE AiUsageBucket
          SET reservedCents = reservedCents + ${reserveCents}
          WHERE id = ${scope.id}
            AND (reservedCents + spentCents + ${reserveCents}) <= budgetCents
        `
        if (Number(changed) !== 1) throw new Error(`AI budget exhausted: ${scope.id}`)
      }
    })
    return { id, botId, userId: attributedUser, cycleId: storedCycle, period, reservedCents: reserveCents }
  }

  function tokenCost(usage) {
    const inputTokens = positiveInt(usage?.prompt_tokens)
    const outputTokens = positiveInt(usage?.completion_tokens)
    // Research workflows may run a different model; their prices are configured separately.
    const research = resolved === 'research'
    const inputRate = Number((research && env.RESEARCH_INPUT_USD_PER_MILLION) || env.AI_OPENAI_INPUT_USD_PER_MILLION || 0.15)
    const outputRate = Number((research && env.RESEARCH_OUTPUT_USD_PER_MILLION) || env.AI_OPENAI_OUTPUT_USD_PER_MILLION || 0.60)
    if (![inputRate, outputRate].every(n => Number.isFinite(n) && n >= 0)) {
      throw new Error('Invalid AI token pricing configuration')
    }
    const calculated = Math.ceil(100 * (inputTokens * inputRate + outputTokens * outputRate) / 1_000_000)
    return { inputTokens, outputTokens, calculated }
  }

  async function settle(reservation, { usage = null, uncertain = false } = {}) {
    if (!reservation?.id || !reservation.botId || !reservation.period) throw new Error('AI reservation required')
    const priced = tokenCost(usage)
    const actualCents = uncertain || !usage ? reservation.reservedCents : Math.max(1, priced.calculated)
    const status = uncertain || !usage ? 'uncertain' : 'completed'
    return prismaClient.$transaction(async tx => {
      const changed = await tx.aiUsageCall.updateMany({
        where: { id: reservation.id, status: 'reserved' },
        data: {
          status, actualCents,
          promptTokens: priced.inputTokens, outputTokens: priced.outputTokens,
          completedAt: now()
        }
      })
      if (changed.count !== 1) return { settled: false, reason: 'already_settled' }
      for (const scope of scopeIds(reservation.botId, reservation.period)) {
        await tx.aiUsageBucket.update({
          where: { id: scope.id },
          data: {
            reservedCents: { decrement: reservation.reservedCents },
            spentCents: { increment: actualCents }
          }
        })
      }
      return { settled: true, status, actualCents }
    })
  }

  async function release(reservation, { failure = 'failed' } = {}) {
    if (!reservation?.id || !reservation.botId || !reservation.period) throw new Error('AI reservation required')
    return prismaClient.$transaction(async tx => {
      const changed = await tx.aiUsageCall.updateMany({
        where: { id: reservation.id, status: 'reserved' },
        data: {
          status: 'released', actualCents: 0,
          failure: String(failure).slice(0, 191),
          completedAt: now()
        }
      })
      if (changed.count !== 1) return { settled: false, reason: 'already_settled' }
      for (const scope of scopeIds(reservation.botId, reservation.period)) {
        await tx.aiUsageBucket.update({
          where: { id: scope.id },
          data: { reservedCents: { decrement: reservation.reservedCents } }
        })
      }
      return { settled: true, status: 'released', actualCents: 0 }
    })
  }

  return { reserve, settle, release, assertReady }
}

export function createPersonalAiUsageGovernor(options = {}) {
  return createAiUsageGovernor({ ...options, audience: 'personal' })
}

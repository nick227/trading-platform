import { fenceEvaluation } from '../queues/evaluationContext.js'
import { evaluateCooldown } from './rules/cooldown.js'

// All bot placements serialize eligibility and insertion on the persistent bot row.
// The callback must insert the execution using tx, without external broker calls.
export function withBotAdmission(client, { bot, ticker, cooldownRule }, insert) {
  // Explicit isolation prevents eligibility reads from using an older snapshot
  // after waiting for a competing placement to commit.
  return client.$transaction(async (tx) => {
    await fenceEvaluation(tx)
    // UPDATE acquires an InnoDB row lock even when enabled is already true.
    // Conditional ownership/state checks reject stale scheduler snapshots.
    const claimed = await tx.bot.updateMany({
      where: { id: bot.id, userId: bot.userId, portfolioId: bot.portfolioId, enabled: true, deletedAt: null },
      data: { enabled: true }
    })
    if (claimed.count !== 1) throw Object.assign(new Error('bot_context_changed'), { admissionBlock: true })
    const portfolio = await tx.portfolio.findFirst({ where: { id: bot.portfolioId, userId: bot.userId } })
    if (!portfolio) throw Object.assign(new Error('portfolio_owner_mismatch'), { admissionBlock: true })
    if (cooldownRule) {
      const recheck = await evaluateCooldown(cooldownRule.config ?? {}, bot.id, ticker, { fresh: true, prismaClient: tx })
      if (!recheck.pass) throw Object.assign(new Error('cooldown_active'), { cooldownBlock: recheck })
    }
    return insert(tx)
  }, { isolationLevel: 'ReadCommitted' })
}

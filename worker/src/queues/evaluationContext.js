import { AsyncLocalStorage } from 'node:async_hooks'
const context = new AsyncLocalStorage()
export const currentEvaluation = () => context.getStore()
export const withEvaluation = (job, fn) => context.run(job, fn)
export function noteEvaluationOutcome(reason) {
  const job = currentEvaluation()
  if (job && reason) job.outcome = String(reason).slice(0, 190)
}
export async function fenceEvaluation(tx) {
  const job = currentEvaluation()
  if (!job) return
  const claimed = await tx.evaluationJob.updateMany({
    where: { id: job.id, userId: job.userId, botId: job.botId, ticker: job.ticker,
      status: 'running', leaseToken: job.leaseToken, leaseExpiresAt: { gt: job.now() } },
    data: { leaseToken: job.leaseToken }
  })
  if (claimed.count !== 1) throw new Error('evaluation_lease_lost')
}

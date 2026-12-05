import prisma from '../../loaders/prisma.js'
import { randomUUID } from 'node:crypto'
import { finalizeReservationForExecution } from '../../policy/centralPolicyEngine.js'

/** Unfilled legacy operational intents are cancelled explicitly, never reinterpreted. */
export async function retireLegacySimulationOrders({ db = prisma } = {}) {
  const rows = await db.execution.findMany({ where: { simulationContractVersion: null, status: 'queued',
    portfolio: { environment: 'internal_sim', brokerConnectionId: null },
    brokerConnectionId: null, brokerOrderId: null, submitAttemptedAt: null,
    OR: [{ filledQuantity: null }, { filledQuantity: 0 }] }, select: { id: true, portfolioId: true, userId: true } })
  let retired = 0
  for (const row of rows) await db.$transaction(async tx => {
    await tx.$queryRaw`SELECT id FROM Portfolio WHERE id = ${row.portfolioId} FOR UPDATE`
    const result = await tx.execution.updateMany({ where: { id: row.id, simulationContractVersion: null,
      status: 'queued', brokerOrderId: null, submitAttemptedAt: null, lockedAt: null,
      OR: [{ filledQuantity: null }, { filledQuantity: 0 }] },
    data: { status: 'cancelled', cancelReason: 'simulation_model_retired', activeIntentKey: null, version: { increment: 1 } } })
    if (!result.count) return
    await finalizeReservationForExecution(tx, { executionId: row.id, status: 'cancelled', reason: 'simulation_model_retired' })
    await tx.executionAudit.create({ data: { id: `aud_${randomUUID()}`, executionId: row.id, userId: row.userId,
      eventType: 'cancelled', detail: 'Legacy simulation instruction cancelled; submit a new daily-model order to continue',
      metadata: { reason: 'simulation_model_retired', historicalModelPreserved: true } } })
    retired++
  }, { isolationLevel: 'ReadCommitted' })
  return retired
}

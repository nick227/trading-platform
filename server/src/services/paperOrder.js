import { createHash } from 'node:crypto'
import { engineClient } from '../clients/engine.js'
import prisma from '../loaders/prisma.js'
import { admitSimulationOrder } from '../execution/simulation/admission.js'
import { processSimulationPortfolio } from '../execution/simulation/operational.js'
import {
  AUTHORIZATION_MODES,
  buildAuthorizationEnvelope,
  buildMarketObservation
} from '../policy/centralPolicyEngine.js'

export const PAPER_INSTRUCTIONS = ['immediate', 'target', 'conditional']

function fail(code, message, statusCode = 409) {
  return Object.assign(new Error(message), { code, statusCode })
}

export function paperOrderId({ userId, portfolioId, requestId }) {
  return `exec_manual_${createHash('sha256').update(JSON.stringify([userId, portfolioId, requestId])).digest('hex').slice(0, 40)}`
}

export async function createPaperOrder(data, deps = {}) {
  const instruction = data.instruction ?? 'immediate'
  if (!PAPER_INSTRUCTIONS.includes(instruction)) throw fail('INVALID_INSTRUCTION', 'Choose a market, target, or conditional paper order', 400)
  if (!data.requestId) throw fail('REQUEST_ID_REQUIRED', 'A stable request ID is required', 400)
  const db = deps.db ?? prisma
  const id = paperOrderId(data)
  // This is an estimate for reservation only. Missing executable data never
  // turns submission into a fabricated fill; the processor waits for evidence.
  let observation = null
  try { observation = await (deps.sessionClose ?? (ticker => engineClient.getSessionClose(ticker)))(data.ticker) } catch { /* pending data */ }
  const reference = instruction === 'immediate' && Number(observation?.close) > 0 ? Number(observation.close) : Number(data.price)
  if (!Number.isFinite(reference) || reference <= 0) throw fail('INVALID_INSTRUCTION', 'A positive reservation estimate is required', 400)
  return admitSimulationOrder({
    data: { id, userId: data.userId, portfolioId: data.portfolioId, ticker: data.ticker,
      direction: data.direction, quantity: data.quantity, price: reference, origin: 'manual',
      sourceType: 'MANUAL', sourceId: 'paper-order', clientOrderId: `tp_${id}` },
    instructions: { orderType: instruction === 'target' ? 'limit' : instruction === 'conditional' ? 'stop' : 'market',
      timeInForce: instruction === 'immediate' ? 'day' : 'gtc',
      ...(instruction === 'target' ? { limitPrice: data.price } : {}),
      ...(instruction === 'conditional' ? { stopPrice: data.price } : {}) },
    authorization: buildAuthorizationEnvelope({ authorizationMode: AUTHORIZATION_MODES.USER_MANUAL, actorUserId: data.userId }),
    marketObservation: buildMarketObservation({ symbol: data.ticker, price: reference,
      asOfSession: observation?.session ?? new Date().toISOString().slice(0, 10), source: observation?.source ?? 'submission_estimate' }),
    ...(deps.now ? { now: async () => deps.now() } : {})
  }, { db })
}

/** Background compatibility entry point; no legacy price evaluation or direct fills. */
export async function settleDuePaperOrders(userId, deps = {}) {
  const db = deps.db ?? prisma
  const portfolios = await db.execution.findMany({ where: { simulationContractVersion: 1, status: 'queued', ...(userId ? { userId } : {}) },
    distinct: ['portfolioId'], select: { portfolioId: true } })
  const results = []
  for (const { portfolioId } of portfolios) results.push(...await processSimulationPortfolio(portfolioId, { db }))
  return results
}

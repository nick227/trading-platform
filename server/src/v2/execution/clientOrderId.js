// Deterministic client_order_id (V2_EXECUTION_ADAPTER_SPEC §3). Same intent → same id, so a retry never becomes
// a second order: the broker de-duplicates on it. 48 chars, Alpaca's limit. Pure.
import { createHash } from 'node:crypto'

export const ORDER_LEGS = Object.freeze(['entry', 'stop', 'target', 'flatten', 'replace_stop'])
export const CLIENT_ORDER_ID_LENGTH = 48

export class ClientOrderIdError extends Error {
  constructor(message, code = 'BAD_ORDER_IDENTITY') { super(message); this.code = code }
}

/** "v2" + the first 46 hex chars of SHA-256(userId|planId|planVersion|leg). */
export function clientOrderId({ userId, planId, planVersion, leg }) {
  if (!userId || !planId) throw new ClientOrderIdError('userId and planId are required')
  if (!Number.isInteger(planVersion) || planVersion < 0) throw new ClientOrderIdError('planVersion must be a non-negative integer')
  if (!ORDER_LEGS.includes(leg)) throw new ClientOrderIdError(`unknown leg ${leg}`)
  const material = `${userId}|${planId}|${planVersion}|${leg}`
  return `v2${createHash('sha256').update(material, 'utf8').digest('hex').slice(0, CLIENT_ORDER_ID_LENGTH - 2)}`
}

/** The three ids of one bracket intent. */
export function bracketClientOrderIds({ userId, planId, planVersion }) {
  return {
    entry: clientOrderId({ userId, planId, planVersion, leg: 'entry' }),
    stop: clientOrderId({ userId, planId, planVersion, leg: 'stop' }),
    target: clientOrderId({ userId, planId, planVersion, leg: 'target' }),
  }
}

/**
 * A stored row whose id matches but whose inputs differ is a hash collision: abort, never submit (§3).
 * Returns true when the stored row is the same intent.
 */
export function assertSameIdentity(row, { userId, planId, planVersion, leg }) {
  if (!row) return false
  if (row.userId !== userId || row.planId !== planId || Number(row.planVersion) !== planVersion || row.leg !== leg) {
    throw new ClientOrderIdError('client_order_id collision', 'CLIENT_ORDER_ID_COLLISION')
  }
  return true
}

// The broker_orders state machine (V2_EXECUTION_ADAPTER_SPEC §4.1). Pure.
//
// UNKNOWN is not terminal and never goes back to SUBMITTING: an unknown outcome is reconciled by client_order_id.
// SHADOW rows only ever go INTENT_CREATED → SHADOW_LOGGED; they never touch a broker status.

export const ORDER_STATUS = Object.freeze({
  INTENT_CREATED: 'INTENT_CREATED', SUBMITTING: 'SUBMITTING', ACCEPTED: 'ACCEPTED', WORKING: 'WORKING',
  PARTIALLY_FILLED: 'PARTIALLY_FILLED', FILLED: 'FILLED', REJECTED: 'REJECTED', CANCELLED: 'CANCELLED',
  EXPIRED: 'EXPIRED', UNKNOWN: 'UNKNOWN', SHADOW_LOGGED: 'SHADOW_LOGGED',
})
const S = ORDER_STATUS

export const TERMINAL = Object.freeze(new Set([S.FILLED, S.REJECTED, S.CANCELLED, S.EXPIRED, S.SHADOW_LOGGED]))
export const EXECUTION_MODES = Object.freeze(['shadow', 'paper'])

const NEXT = {
  [S.INTENT_CREATED]: [S.SUBMITTING, S.CANCELLED], // cancelled: disarmed / released before the broker was called
  [S.SUBMITTING]: [S.ACCEPTED, S.WORKING, S.REJECTED, S.UNKNOWN],
  [S.ACCEPTED]: [S.WORKING, S.PARTIALLY_FILLED, S.FILLED, S.REJECTED, S.CANCELLED, S.UNKNOWN],
  [S.WORKING]: [S.PARTIALLY_FILLED, S.FILLED, S.CANCELLED, S.EXPIRED, S.UNKNOWN],
  [S.PARTIALLY_FILLED]: [S.PARTIALLY_FILLED, S.FILLED, S.CANCELLED, S.EXPIRED, S.UNKNOWN],
  [S.UNKNOWN]: [S.ACCEPTED, S.WORKING, S.PARTIALLY_FILLED, S.FILLED, S.REJECTED, S.CANCELLED, S.EXPIRED],
}

export class IllegalTransitionError extends Error {
  constructor(from, to, mode) {
    super(`illegal broker order transition ${from} → ${to} (${mode})`)
    this.code = 'ILLEGAL_ORDER_TRANSITION'; this.from = from; this.to = to; this.mode = mode
  }
}

export const isTerminal = (status) => TERMINAL.has(status)

/** May a row move from → to? SHADOW rows have exactly one move. */
export function canTransition(from, to, mode = 'paper') {
  if (mode === 'shadow') return from === S.INTENT_CREATED && (to === S.SHADOW_LOGGED || to === S.CANCELLED)
  if (to === S.SHADOW_LOGGED) return false
  return (NEXT[from] ?? []).includes(to)
}

/** Throws IllegalTransitionError; callers write an audit row when it does (§4.1). */
export function assertTransition(from, to, mode = 'paper') {
  if (!canTransition(from, to, mode)) throw new IllegalTransitionError(from, to, mode)
  return to
}

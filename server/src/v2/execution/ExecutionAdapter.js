// The v2 ExecutionAdapter contract (V2_EXECUTION_ADAPTER_SPEC §2) and the execution mode switch (§1.4).
//
// Slice 2A ships the contract, SHADOW mode and NO broker-submitting implementation. In SHADOW the execution path
// never calls an adapter's mutating methods at all; `shadowGuardAdapter` exists so any accidental call fails
// loudly instead of reaching a broker. The Alpaca Paper adapter lands in a later slice, after the SHADOW soak.

export const EXECUTION_METHODS = Object.freeze(['capabilities', 'submitBracket', 'replaceStop', 'cancelOrder', 'flattenAll', 'subscribeOrderUpdates'])
export const MUTATING_METHODS = Object.freeze(['submitBracket', 'replaceStop', 'cancelOrder', 'flattenAll'])

/** Alpaca Paper's capability profile (§2.1). SHADOW gates against it so the soak matches what Paper will do. */
export const ALPACA_PAPER_CAPABILITIES = Object.freeze({ supportsNativeBracket: true, supportsStreamingFills: false, tokenTtlHours: null })

export class ExecutionError extends Error {
  constructor(message, code, { retryable = false } = {}) { super(message); this.code = code; this.retryable = retryable }
}
export class LiveExecutionDisabledError extends ExecutionError {
  constructor() { super('Live execution is disabled', 'LIVE_EXECUTION_DISABLED') }
}
/** Timeout / 5xx / 408 / 425 / 429 → the order's outcome is UNKNOWN; reconcile by client_order_id. */
export class BrokerNetworkError extends ExecutionError {
  constructor(message = 'broker network error') { super(message, 'BROKER_NETWORK', { retryable: true }) }
}
/** A 4xx refusal → REJECTED. */
export class BrokerRejectionError extends ExecutionError {
  constructor(message = 'broker rejected the order') { super(message, 'BROKER_REJECTED') }
}

/** Throws unless `adapter` implements every method of the contract. */
export function assertExecutionAdapter(adapter) {
  const missing = EXECUTION_METHODS.filter((m) => typeof adapter?.[m] !== 'function')
  if (missing.length) throw new ExecutionError(`execution adapter missing ${missing.join(', ')}`, 'BAD_ADAPTER')
  if (adapter.environment !== 'alpaca_paper') throw new LiveExecutionDisabledError()
  return adapter
}

/**
 * The effective mode, failing closed (§1.4): 'off' unless V2_EXECUTION_ENABLED=true and V2_EXECUTION_MODE is a
 * known mode. 'live' is never returned. Slice 2A also refuses 'paper' (no submitting adapter exists yet): it maps
 * to 'off' with reason PAPER_NOT_AVAILABLE so a mis-set flag can't half-arm anything.
 */
export function executionMode(env = process.env) {
  const enabled = String(env.V2_EXECUTION_ENABLED ?? '').toLowerCase() === 'true'
  const requested = String(env.V2_EXECUTION_MODE ?? 'off').toLowerCase()
  if (!enabled) return { mode: 'off', requested, reason: 'EXECUTION_OFF' }
  if (requested === 'shadow') return { mode: 'shadow', requested, reason: null }
  if (requested === 'live') return { mode: 'off', requested, reason: 'LIVE_DISABLED' }
  if (requested === 'paper') {
    const paperArmed = String(env.V2_PAPER_EXECUTION_ENABLED ?? '').toLowerCase() === 'true'
    return paperArmed
      ? { mode: 'paper', requested, reason: null }
      : { mode: 'off', requested, reason: 'PAPER_NOT_AVAILABLE' }
  }
  return { mode: 'off', requested, reason: 'EXECUTION_OFF' }
}

/**
 * An adapter whose broker-touching methods throw. SHADOW code paths receive this, so a regression that tries to
 * send an order in SHADOW fails with SHADOW_BROKER_CALL instead of reaching a broker. `calls` records attempts.
 */
export function shadowGuardAdapter() {
  const calls = []
  const refuse = (method) => async () => {
    calls.push(method)
    throw new ExecutionError(`${method} called in SHADOW mode`, 'SHADOW_BROKER_CALL')
  }
  return {
    provider: 'alpaca', environment: 'alpaca_paper', shadow: true, calls,
    capabilities: () => ({ ...ALPACA_PAPER_CAPABILITIES }),
    submitBracket: refuse('submitBracket'), replaceStop: refuse('replaceStop'), cancelOrder: refuse('cancelOrder'),
    flattenAll: refuse('flattenAll'), subscribeOrderUpdates: refuse('subscribeOrderUpdates'),
  }
}

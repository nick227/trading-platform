/**
 * BrokerReadAdapter: the read-only contract every broker integration implements (Slice 1: Alpaca; later SnapTrade,
 * Schwab). Nothing here can place, change or cancel an order. Each adapter turns its provider's shapes into these:
 *
 *   getAccount()                 -> { equity, buyingPower, cash, currency, status }
 *   listFills({ after })         -> [{ externalFillId, externalOrderId, symbol, side, qty, price, filledAt }]
 *                                   oldest first, every page; side: buy | sell | sell_short
 *   listPositions()              -> [{ symbol, qty (signed, negative = short), avgEntryPrice }]
 *   listOpenOrders()             -> [{ id, symbol, side, type, qty, stopPrice, status, parentId }] with bracket / OCO
 *                                   legs flattened in, so stop legs are visible
 *   capabilities                 -> { fills, positions, openOrders, shortSide }
 *
 * Errors are BrokerReadError with a short code safe to store and show ("HTTP 401", "network_error"); provider
 * messages, URLs and keys never leave the adapter.
 */

export class BrokerReadError extends Error {
  constructor(code, { httpStatus = null, credential = false, retryable = false } = {}) {
    super(code)
    this.name = 'BrokerReadError'
    this.code = code
    this.httpStatus = httpStatus
    this.credential = credential
    this.retryable = retryable
  }
}

/**
 * Stored connection sync statuses that mean "never sync this row" (besides status !== 'active'). The one
 * definition: the provider registry (registry.js) builds its filter from these.
 *   legacy: rows that predate Slice 1 (old TradeLoom key connections), marked by the migration; never synced until
 *           the user connects the account again from Settings → Connections.
 *   pending_account: a Schwab login that still has to pick which account to sync.
 */
export const LEGACY_SYNC_STATUS = 'legacy'
export const PENDING_ACCOUNT_SYNC_STATUS = 'pending_account'

export const FILL_SIDES = Object.freeze(['buy', 'sell', 'sell_short'])
export const STOP_TYPES = Object.freeze(['stop', 'stop_limit', 'trailing_stop'])

const num = (v) => (v == null || v === '' ? null : Number(v))

/** Validates one normalized fill; returns null for anything incomplete (never guessed). */
export function normalizeFill(raw) {
  const fill = {
    externalFillId: raw?.externalFillId == null ? null : String(raw.externalFillId),
    externalOrderId: raw?.externalOrderId == null ? null : String(raw.externalOrderId),
    symbol: String(raw?.symbol ?? '').trim().toUpperCase(),
    side: String(raw?.side ?? '').toLowerCase(),
    qty: num(raw?.qty),
    price: num(raw?.price),
    filledAt: raw?.filledAt ? new Date(raw.filledAt) : null,
  }
  if (!fill.externalFillId || !fill.symbol || !FILL_SIDES.includes(fill.side)) return null
  if (!(fill.qty > 0) || !(fill.price > 0) || !fill.filledAt || Number.isNaN(fill.filledAt.getTime())) return null
  return fill
}

/** Asserts an object implements the contract (used when wiring a provider). */
export function assertAdapter(adapter) {
  for (const m of ['getAccount', 'listFills', 'listPositions', 'listOpenOrders']) {
    if (typeof adapter?.[m] !== 'function') throw new Error(`BrokerReadAdapter is missing ${m}()`)
  }
  return adapter
}

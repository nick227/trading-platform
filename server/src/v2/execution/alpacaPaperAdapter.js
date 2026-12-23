/**
 * Alpaca Paper bracket execution adapter (ExecutionAdapter contract, see ExecutionAdapter.js).
 *
 * Strictly paper-only by construction:
 * - Refuses any environment other than 'alpaca_paper' with LiveExecutionDisabledError.
 * - Refuses any baseUrl whose origin is not https://paper-api.alpaca.markets.
 * - Uses deterministic client_order_id for idempotent bracket submission and reconciliation.
 * - Network/timeout/408/425/429/5xx → BrokerNetworkError (outcome UNKNOWN; reconcile by client_order_id).
 * - Other 4xx → BrokerRejectionError. Never leaks API keys, secrets, URLs, or raw provider bodies.
 */
import {
  ALPACA_PAPER_CAPABILITIES,
  BrokerNetworkError,
  BrokerRejectionError,
  ExecutionError,
  LiveExecutionDisabledError,
} from './ExecutionAdapter.js'

export const ALPACA_PAPER_BASE = 'https://paper-api.alpaca.markets'
const DEFAULT_TIMEOUT_MS = 8_000
const UNKNOWN_STATUSES = new Set([408, 425, 429])

const fixed2 = (v) => Number(v).toFixed(2)
const num = (v) => (v == null || v === '' ? null : Number(v))

function normalizeOrder(raw) {
  if (!raw) return null
  return {
    brokerOrderId: raw.id ?? null,
    clientOrderId: raw.client_order_id ?? null,
    symbol: raw.symbol ? String(raw.symbol).toUpperCase() : null,
    side: raw.side ?? null,
    type: raw.type ?? null,
    qty: num(raw.qty),
    filledQty: num(raw.filled_qty) ?? 0,
    filledAvgPrice: num(raw.filled_avg_price),
    limitPrice: num(raw.limit_price),
    stopPrice: num(raw.stop_price),
    status: raw.status ?? null,
    legs: Array.isArray(raw.legs)
      ? raw.legs.map((leg) => ({
          brokerOrderId: leg.id ?? null,
          clientOrderId: leg.client_order_id ?? null,
          type: leg.type ?? null,
          side: leg.side ?? null,
          limitPrice: num(leg.limit_price),
          stopPrice: num(leg.stop_price),
          status: leg.status ?? null,
        }))
      : [],
  }
}

export function createAlpacaPaperAdapter({
  apiKey,
  apiSecret,
  environment = 'alpaca_paper',
  baseUrl = ALPACA_PAPER_BASE,
  fetchImpl = globalThis.fetch,
  timeoutMs = DEFAULT_TIMEOUT_MS,
} = {}) {
  if (environment !== 'alpaca_paper') throw new LiveExecutionDisabledError()
  let parsedBase
  try {
    parsedBase = new URL(baseUrl)
  } catch {
    throw new LiveExecutionDisabledError()
  }
  if (parsedBase.origin !== ALPACA_PAPER_BASE) throw new LiveExecutionDisabledError()
  if (!apiKey || !apiSecret) throw new ExecutionError('missing_credentials', 'MISSING_CREDENTIALS')

  async function request(method, path, { params = null, body = null, allow404 = false } = {}) {
    const url = new URL(path, parsedBase.origin)
    if (params) {
      for (const [k, v] of Object.entries(params)) {
        if (v != null && v !== '') url.searchParams.set(k, String(v))
      }
    }
    let res
    try {
      res = await fetchImpl(url.toString(), {
        method,
        headers: {
          'APCA-API-KEY-ID': apiKey,
          'APCA-API-SECRET-KEY': apiSecret,
          accept: 'application/json',
          ...(body != null ? { 'content-type': 'application/json' } : {}),
        },
        ...(body != null ? { body: JSON.stringify(body) } : {}),
        signal: AbortSignal.timeout(timeoutMs),
      })
    } catch (err) {
      const code = err?.name === 'TimeoutError' || err?.name === 'AbortError' ? 'timeout' : 'network_error'
      throw new BrokerNetworkError(code)
    }

    if (allow404 && res.status === 404) return null
    if (!res.ok) {
      const code = `HTTP ${res.status}`
      if (UNKNOWN_STATUSES.has(res.status) || res.status >= 500) {
        throw new BrokerNetworkError(code)
      }
      throw new BrokerRejectionError(code)
    }
    if (res.status === 204) return null
    return res.json()
  }

  return {
    provider: 'alpaca',
    environment: 'alpaca_paper',
    capabilities: () => ({ ...ALPACA_PAPER_CAPABILITIES }),

    /** Submits a long day-limit bracket order (entry + take-profit limit + stop-loss stop). */
    async submitBracket({ symbol, qty, limitPrice, stopPrice, targetPrice, clientOrderId, timeInForce = 'day' }) {
      const sym = String(symbol ?? '').trim().toUpperCase()
      if (!sym) throw new ExecutionError('symbol is required', 'INVALID_ORDER')
      if (!Number.isInteger(qty) || qty < 1) throw new ExecutionError('qty must be a positive integer', 'INVALID_ORDER')
      const limit = Number(limitPrice)
      const stop = Number(stopPrice)
      const target = Number(targetPrice)
      if (!(limit > 0) || !(stop > 0 && stop < limit) || !(target > limit)) {
        throw new ExecutionError('bracket prices must satisfy 0 < stop < limit < target', 'INVALID_ORDER')
      }
      const cid = String(clientOrderId ?? '').trim()
      if (!cid || cid.length > 48) throw new ExecutionError('clientOrderId must be 1..48 characters', 'INVALID_ORDER')

      const raw = await request('POST', '/v2/orders', {
        body: {
          symbol: sym,
          qty: String(qty),
          side: 'buy',
          type: 'limit',
          limit_price: fixed2(limit),
          time_in_force: timeInForce,
          order_class: 'bracket',
          client_order_id: cid,
          take_profit: { limit_price: fixed2(target) },
          stop_loss: { stop_price: fixed2(stop) },
        },
      })
      return normalizeOrder(raw)
    },

    /** Replaces the stop price on an open stop leg. */
    async replaceStop({ brokerOrderId, stopPrice, clientOrderId = null }) {
      const id = String(brokerOrderId ?? '').trim()
      const stop = Number(stopPrice)
      if (!id) throw new ExecutionError('brokerOrderId is required', 'INVALID_ORDER')
      if (!(stop > 0)) throw new ExecutionError('stopPrice must be positive', 'INVALID_ORDER')
      const raw = await request('PATCH', `/v2/orders/${encodeURIComponent(id)}`, {
        body: {
          stop_price: fixed2(stop),
          ...(clientOrderId ? { client_order_id: String(clientOrderId).slice(0, 48) } : {}),
        },
      })
      return normalizeOrder(raw)
    },

    /** Cancels an open order by broker id. */
    async cancelOrder({ brokerOrderId }) {
      const id = String(brokerOrderId ?? '').trim()
      if (!id) throw new ExecutionError('brokerOrderId is required', 'INVALID_ORDER')
      await request('DELETE', `/v2/orders/${encodeURIComponent(id)}`)
      return { cancelled: true, brokerOrderId: id }
    },

    /** Emergency flatten: closes all open paper positions and optionally cancels open orders. */
    async flattenAll({ cancelOrders = true } = {}) {
      const res = await request('DELETE', '/v2/positions', {
        params: { cancel_orders: cancelOrders ? 'true' : 'false' },
      })
      return { flattened: true, count: Array.isArray(res) ? res.length : 0 }
    },

    /** Reconciles an UNKNOWN submission outcome by deterministic client_order_id. Returns null on 404. */
    async reconcileByClientOrderId({ clientOrderId }) {
      const cid = String(clientOrderId ?? '').trim()
      if (!cid) throw new ExecutionError('clientOrderId is required', 'INVALID_ORDER')
      const raw = await request('GET', '/v2/orders:by_client_order_id', {
        params: { client_order_id: cid },
        allow404: true,
      })
      return normalizeOrder(raw)
    },

    /** Paper uses REST fill reconciliation until streaming fills are enabled. */
    subscribeOrderUpdates() {
      return { unsubscribe() {} }
    },
  }
}

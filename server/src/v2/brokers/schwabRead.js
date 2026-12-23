/**
 * Charles Schwab read adapter (BrokerReadAdapter contract, see adapter.js).
 * Read-only by construction: issues GET requests only. Prepared for commercial OAuth activation.
 *
 * Never leaks access tokens, account hashes, or raw provider messages in thrown errors.
 */
import { BrokerReadError, normalizeFill } from './adapter.js'

export const SCHWAB_TRADER_BASE = 'https://api.schwabapi.com/trader/v1'
const DEFAULT_TIMEOUT_MS = 8_000
const WORKING_STATUSES = new Set(['WORKING', 'QUEUED', 'ACCEPTED', 'AWAITING_PARENT_ORDER', 'AWAITING_CONDITION', 'PENDING_ACTIVATION', 'PENDING_REPLACE'])

const num = (v) => (v == null || v === '' ? null : Number(v))

function mapSide(instruction) {
  const s = String(instruction ?? '').toUpperCase()
  if (s === 'BUY' || s === 'BUY_TO_COVER') return 'buy'
  if (s === 'SELL_SHORT') return 'sell_short'
  if (s === 'SELL') return 'sell'
  return ''
}

function mapOrderType(t) {
  const s = String(t ?? '').toUpperCase()
  if (s === 'STOP') return 'stop'
  if (s === 'STOP_LIMIT') return 'stop_limit'
  if (s === 'TRAILING_STOP') return 'trailing_stop'
  if (s === 'LIMIT') return 'limit'
  if (s === 'MARKET') return 'market'
  return s.toLowerCase()
}

function flattenOrders(orders, parentId = null, out = []) {
  for (const o of orders ?? []) {
    if (!o) continue
    const status = String(o.status ?? '').toUpperCase()
    const leg = o.orderLegCollection?.[0] ?? null
    const symbol = leg?.instrument?.symbol ? String(leg.instrument.symbol).toUpperCase() : null
    if (symbol && WORKING_STATUSES.has(status)) {
      out.push({
        id: o.orderId != null ? String(o.orderId) : null,
        symbol,
        side: mapSide(leg.instruction),
        type: mapOrderType(o.orderType),
        qty: num(o.quantity ?? leg.quantity),
        stopPrice: num(o.stopPrice),
        status: status.toLowerCase(),
        parentId: parentId != null ? String(parentId) : null,
      })
    }
    if (Array.isArray(o.childOrderStrategies) && o.childOrderStrategies.length) {
      flattenOrders(o.childOrderStrategies, o.orderId ?? parentId, out)
    }
  }
  return out
}

export function createSchwabReadAdapter({
  accessToken,
  accountHash,
  fetchImpl = globalThis.fetch,
  timeoutMs = DEFAULT_TIMEOUT_MS,
} = {}) {
  if (!accessToken || !accountHash) {
    throw new BrokerReadError('missing_credentials', { credential: true })
  }

  async function get(path, params = {}) {
    const url = new URL(`${SCHWAB_TRADER_BASE}${path}`)
    for (const [k, v] of Object.entries(params)) {
      if (v != null && v !== '') url.searchParams.set(k, String(v))
    }
    let res
    try {
      res = await fetchImpl(url.toString(), {
        method: 'GET',
        headers: {
          authorization: `Bearer ${accessToken}`,
          accept: 'application/json',
        },
        signal: AbortSignal.timeout(timeoutMs),
      })
    } catch (err) {
      const code = err?.name === 'TimeoutError' || err?.name === 'AbortError' ? 'timeout' : 'network_error'
      throw new BrokerReadError(code, { retryable: true })
    }
    if (!res.ok) {
      const status = res.status
      throw new BrokerReadError(`HTTP ${status}`, {
        httpStatus: status,
        credential: status === 401 || status === 403,
        retryable: status === 429 || status >= 500,
      })
    }
    return res.json()
  }

  const acctPath = `/accounts/${encodeURIComponent(accountHash)}`

  return {
    provider: 'schwab',
    environment: 'schwab_live',
    capabilities: Object.freeze({ fills: true, positions: true, openOrders: true, shortSide: true }),

    async getAccount() {
      const data = await get(acctPath)
      const sa = data?.securitiesAccount ?? data ?? {}
      const bal = sa.currentBalances ?? {}
      return {
        equity: num(bal.liquidationValue ?? bal.equity),
        buyingPower: num(bal.buyingPower ?? bal.dayTradingBuyingPower),
        cash: num(bal.cashBalance ?? bal.availableFunds),
        currency: 'USD',
        status: sa.isClosingOnlyRestricted ? 'closing_only' : 'active',
        accountNumber: sa.accountNumber ?? null,
      }
    },

    async listPositions() {
      const data = await get(acctPath, { fields: 'positions' })
      const rows = data?.securitiesAccount?.positions ?? []
      return rows
        .filter((p) => p?.instrument?.symbol && (!p.instrument.assetType || String(p.instrument.assetType).toUpperCase() === 'EQUITY'))
        .map((p) => {
          const longQty = num(p.longQuantity) ?? 0
          const shortQty = num(p.shortQuantity) ?? 0
          const qty = longQty - shortQty
          return {
            symbol: String(p.instrument.symbol).toUpperCase(),
            qty,
            avgEntryPrice: num(p.averagePrice),
          }
        })
        .filter((p) => p.qty !== 0)
    },

    async listOpenOrders() {
      const rows = await get(`${acctPath}/orders`, { status: 'WORKING' })
      return flattenOrders(Array.isArray(rows) ? rows : [])
    },

    async listFills({ after = null, now = new Date() } = {}) {
      const to = new Date(now)
      const from = after ? new Date(after) : new Date(to.getTime() - 30 * 86_400_000)
      const rows = await get(`${acctPath}/orders`, {
        status: 'FILLED',
        fromEnteredTime: from.toISOString(),
        toEnteredTime: to.toISOString(),
      })
      const out = []
      const afterMs = after ? new Date(after).getTime() : null
      for (const order of Array.isArray(rows) ? rows : []) {
        const legMap = new Map()
        for (const leg of order?.orderLegCollection ?? []) {
          if (leg?.legId != null) legMap.set(leg.legId, leg)
        }
        const defaultLeg = order?.orderLegCollection?.[0] ?? null
        for (const act of order?.orderActivityCollection ?? []) {
          if (String(act?.activityType ?? '').toUpperCase() !== 'EXECUTION') continue
          for (const ex of act?.executionLegs ?? []) {
            const leg = legMap.get(ex.legId) ?? defaultLeg
            const fill = normalizeFill({
              externalFillId: ex.legId != null ? `${order.orderId}:${ex.legId}` : `${order.orderId}:${ex.time}`,
              externalOrderId: order.orderId,
              symbol: leg?.instrument?.symbol,
              side: mapSide(leg?.instruction),
              qty: ex.quantity,
              price: ex.price,
              filledAt: ex.time ?? order.closeTime ?? order.enteredTime,
            })
            if (!fill) continue
            if (afterMs != null && fill.filledAt.getTime() <= afterMs) continue
            out.push(fill)
          }
        }
      }
      return out.sort((a, b) => a.filledAt - b.filledAt)
    },
  }
}

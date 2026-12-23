/**
 * Alpaca read adapter (BrokerReadAdapter, see adapter.js). Read-only by construction: it only issues GETs.
 *
 * - Paper by default. A live base URL is used only when the caller passes environment 'alpaca_live', which
 *   connect.js allows solely for users on the off-by-default V2_BROKER_LIVE_READ_USER_IDS allowlist.
 * - Fills come from /v2/account/activities/FILL (one row per partial fill, with a stable activity id), paged with
 *   page_token, oldest first.
 * - Open orders come from /v2/orders?status=open&nested=true; bracket / OCO legs are flattened in so a stop leg is
 *   seen as protection.
 * - Never imports worker/src/broker, clientCache, orderWorker or simulationConfig.
 */
import { BrokerReadError, normalizeFill } from './adapter.js'

export const ALPACA_BASE = Object.freeze({
  alpaca_paper: 'https://paper-api.alpaca.markets',
  alpaca_live: 'https://api.alpaca.markets',
})
export const PAGE_SIZE = 100
export const MAX_PAGES = 20 // 2,000 fills per sync: far beyond a day trader's day; the next sync carries on
const TIMEOUT_MS = 8_000
// Orders Alpaca still holds open (a bracket's stop leg waits as "held" until the parent fills).
const OPEN_STATUSES = new Set(['new', 'accepted', 'held', 'partially_filled', 'pending_new', 'accepted_for_bidding', 'pending_replace', 'calculated'])

const num = (v) => (v == null || v === '' ? null : Number(v))

export function createAlpacaReadAdapter({ apiKey, apiSecret, environment = 'alpaca_paper', fetchImpl = globalThis.fetch }) {
  const base = ALPACA_BASE[environment]
  if (!base) throw new BrokerReadError('unsupported_environment')
  if (!apiKey || !apiSecret) throw new BrokerReadError('missing_credentials', { credential: true })

  async function get(path, params = {}) {
    const url = new URL(path, base)
    for (const [k, v] of Object.entries(params)) if (v != null && v !== '') url.searchParams.set(k, String(v))
    let res
    try {
      res = await fetchImpl(url.toString(), {
        method: 'GET',
        headers: { 'APCA-API-KEY-ID': apiKey, 'APCA-API-SECRET-KEY': apiSecret, accept: 'application/json' },
        signal: AbortSignal.timeout(TIMEOUT_MS),
      })
    } catch (err) {
      throw new BrokerReadError(err?.name === 'TimeoutError' || err?.name === 'AbortError' ? 'timeout' : 'network_error', { retryable: true })
    }
    if (!res.ok) {
      const status = res.status
      throw new BrokerReadError(`HTTP ${status}`, { httpStatus: status, credential: status === 401 || status === 403, retryable: status === 429 || status >= 500 })
    }
    return res.json()
  }

  return {
    provider: 'alpaca',
    environment,
    capabilities: Object.freeze({ fills: true, positions: true, openOrders: true, shortSide: true }),

    async getAccount() {
      const a = await get('/v2/account')
      return { equity: num(a?.equity), buyingPower: num(a?.buying_power), cash: num(a?.cash), currency: a?.currency ?? 'USD',
        status: a?.status ?? null, accountNumber: a?.account_number ?? a?.id ?? null }
    },

    /** Every fill after `after` (a Date), oldest first, across pages. Incomplete rows are dropped, never guessed. */
    async listFills({ after = null } = {}) {
      const out = []
      let pageToken = null
      for (let page = 0; page < MAX_PAGES; page++) {
        const rows = await get('/v2/account/activities/FILL', {
          direction: 'asc', page_size: PAGE_SIZE, after: after ? new Date(after).toISOString() : null, page_token: pageToken,
        })
        if (!Array.isArray(rows) || !rows.length) break
        for (const r of rows) {
          const fill = normalizeFill({ externalFillId: r.id, externalOrderId: r.order_id, symbol: r.symbol, side: r.side,
            qty: r.qty, price: r.price, filledAt: r.transaction_time })
          if (fill) out.push(fill)
        }
        if (rows.length < PAGE_SIZE) break
        pageToken = rows.at(-1).id
      }
      return out.sort((a, b) => a.filledAt - b.filledAt)
    },

    async listPositions() {
      const rows = await get('/v2/positions')
      return (Array.isArray(rows) ? rows : []).map((p) => {
        const qty = Math.abs(num(p.qty) ?? 0)
        return { symbol: String(p.symbol).toUpperCase(), qty: p.side === 'short' || num(p.qty) < 0 ? -qty : qty, avgEntryPrice: num(p.avg_entry_price) }
      }).filter((p) => p.qty !== 0)
    },

    async listOpenOrders() {
      const rows = await get('/v2/orders', { status: 'open', nested: 'true', limit: 500 })
      const flat = []
      const add = (o, parentId = null) => {
        if (!o) return
        flat.push({ id: String(o.id), symbol: String(o.symbol ?? '').toUpperCase(), side: String(o.side ?? '').toLowerCase(),
          type: String(o.type ?? o.order_type ?? '').toLowerCase(), qty: num(o.qty), stopPrice: num(o.stop_price),
          status: String(o.status ?? '').toLowerCase(), parentId })
        for (const leg of o.legs ?? []) add(leg, String(o.id))
      }
      for (const o of Array.isArray(rows) ? rows : []) add(o)
      return flat.filter((o) => OPEN_STATUSES.has(o.status))
    },
  }
}

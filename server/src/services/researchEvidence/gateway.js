/**
 * Research evidence gateway: the one read path from Alpha Engine into agent research.
 *
 * Owner-agnostic and read-only. Platform personalities, Research Partners and public pages all
 * read the same normalized items; nothing here writes to Alpha Engine or grants trade authority.
 * `cite` stores an item in one owner's ledger (deduplicated, with provenance), which is the only
 * write, and it goes through the research ledger's own validation.
 */
import { engineClient } from '../../clients/engine.js'
import { recordEvidence } from '../researchLedger/ledger.js'
import { engineEvidence, symbolEvidence } from './normalize.js'

const TICKER = /^[A-Z][A-Z0-9.-]{0,9}$/
const TTL_MS = 10 * 60 * 1000
const MAX_SYMBOLS = 12

export const GATEWAY_INPUTS = Object.freeze({
  engine_regime: ['regime', 'market_state'],
  engine_range: ['calibrated_range', 'range_reliability'],
  engine_base_rates: ['base_rate'],
  engine_findings: ['registered_hypothesis', 'experiment', 'directional_status']
})

export function createEvidenceGateway({ engine = engineClient, ttlMs = TTL_MS, now = () => Date.now() } = {}) {
  const store = new Map()
  const remember = async (key, load) => {
    const hit = store.get(key)
    if (hit && now() - hit.at < ttlMs) return hit.value
    const value = await load()
    store.set(key, { value, at: now() })
    return value
  }

  const summary = () => remember('summary', () => engine.getResearchConsole('summary').catch(() => null))

  async function engineLevel() {
    return remember('engine-evidence', async () => engineEvidence(await summary()))
  }

  async function forSymbol(symbol) {
    const ticker = String(symbol ?? '').trim().toUpperCase()
    if (!TICKER.test(ticker)) return null
    const s = (await summary())?.lifecycle?.market_session
    if (!s) return null
    return remember(`sym:${s}:${ticker}`, async () => {
      const ctx = await engine.getMarketResearchContext(ticker, s).catch(e => {
        if (e?.statusCode === 404 || e?.statusCode === 422) return null
        throw e
      })
      return symbolEvidence(ctx)
    })
  }

  async function forSymbols(symbols) {
    const list = [...new Set((symbols ?? []).map(s => String(s).toUpperCase()).filter(s => TICKER.test(s)))].slice(0, MAX_SYMBOLS)
    const out = []
    for (const s of list) {
      try { const e = await forSymbol(s); if (e) out.push(e) } catch { /* one symbol never fails the batch */ }
    }
    return out
  }

  /** Which gateway-backed inputs are being served right now (probe symbol: SPY). */
  async function availability() {
    return remember('availability', async () => {
      const kinds = new Set()
      let asOfSession = null
      try {
        const e = await engineLevel()
        if (e) { asOfSession = e.asOfSession; e.items.forEach(i => kinds.add(i.kind)) }
        const spy = await forSymbol('SPY')
        if (spy) spy.items.forEach(i => kinds.add(i.kind))
      } catch { /* engine down: everything reports unavailable */ }
      const inputs = Object.fromEntries(Object.entries(GATEWAY_INPUTS).map(([id, ks]) => [id, ks.some(k => kinds.has(k))]))
      return { asOfSession, inputs }
    })
  }

  /** Store one evidence item in an owner's ledger, once, with its provenance. */
  async function cite({ ownerKind, ownerId, item, session }, opts = {}) {
    if (!item?.id || item.provenance?.source !== 'alpha_engine') throw new Error('Only gateway evidence items can be cited')
    return recordEvidence({
      ownerKind, ownerId, sourceKind: 'engine', sourceRef: item.id, session,
      title: item.title, summary: item.summary, observedAt: item.provenance.availableAt ?? null,
      evidenceClass: item.evidenceClass, provenance: { ...item.provenance, kind: item.kind, symbol: item.symbol, asOfSession: item.asOfSession }
    }, opts)
  }

  return { engineLevel, forSymbol, forSymbols, availability, cite }
}

export const evidenceGateway = createEvidenceGateway()

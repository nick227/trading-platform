// Toasts and pills follow the same copy rules as the Partner feed (server/src/v2/deskTemplates.js): plain,
// complete sentences; no shorthand, capitals-only labels or trading jargon.
import { describe, it, expect } from 'vitest'
import { deriveDeskConditions, adaptWorkerAlert, buildFillSyncedToastsBySymbol, plainDuration } from '../utils/deskNotifications.js'

const BANNED = /\b(RTH|bps|R-multiple|1R|cooldown|flat|ASAP|naked|tripped|stand down|sh|P&L|IEX|stale|degraded|gates?|shadow|bid|ask|inspect|block|imported|tap)\b|!|@/i
// Tickers are the only capitals-only words allowed.
const capsWords = (text) => (String(text).match(/\b[A-Z]{2,}\b/g) ?? []).filter((w) => !['NVDA', 'SPY', 'QQQ', 'TSLA'].includes(w))

function everything() {
  const { conditionToasts, liveActivities } = deriveDeskConditions({
    session: '2026-12-22', now: '2026-12-22T15:01:34Z', marketOpen: true,
    feed: { overall: 'STALE', symbols: [{ symbol: 'SPY', state: 'STALE', ageMs: 14_000 }] },
    risk: { locked: true, lockReason: 'daily_loss', dailyLossLimitCents: 25000 },
    events: [
      { id: 'e1', symbol: 'TSLA', shortUntracked: true },
      { id: 'e2', symbol: 'NVDA', fills: [{ id: 'f9', qty: 10, price: 140, source: 'broker', matchStatus: 'ambiguous' }] },
    ],
    broker: { connected: true,
      positions: [{ id: 'p1', symbol: 'NVDA', qty: 100, protection: 'none', bannerDue: true, unprotectedSince: '2026-12-22T14:58:00Z', mentalStopAt: null }],
      shadowOrders: [{ id: 's1', symbol: 'NVDA', side: 'buy', qty: 10, limitPrice: 138 }] },
  })
  const worker = ['trigger', 'stop', 'goal', 'stale_feed', 'close_out', 'close_out_warning', 'shadow_intent']
    .map((kind) => adaptWorkerAlert({ id: kind, kind, symbol: 'SPY', eventId: 'e1', sentence: '', ticket: kind === 'trigger' ? 'BUY 10 SPY LIMIT $600.30' : null }))
  const fills = buildFillSyncedToastsBySymbol([{ id: 'f1', symbol: 'NVDA', side: 'buy', qty: 10, price: 138.5 }], { brokerLabel: 'Alpaca Paper' })
    .concat(buildFillSyncedToastsBySymbol([{ id: 'f2', symbol: 'SPY', side: 'sell', qty: 5, price: 600 }, { id: 'f3', symbol: 'SPY', side: 'sell', qty: 5, price: 601 }], { brokerLabel: 'Alpaca Paper' }))
  return { toasts: [...conditionToasts, ...worker, ...fills], pills: liveActivities }
}

describe('toast and pill copy', () => {
  it('uses plain words: no shorthand, no capitals-only labels, full sentences in bodies', () => {
    const { toasts, pills } = everything()
    // Every toast kind is covered: delayed prices, short sale, fill match, not sent, seven worker kinds, two fill toasts.
    expect(toasts.map((t) => t.eventType)).toEqual(expect.arrayContaining(['feed_degraded', 'short_not_tracked', 'check_match', 'shadow_intent', 'trigger_alert', 'stop', 'goal', 'close_out', 'fill_synced']))
    const texts = [
      ...toasts.flatMap((t) => [t.title, t.hint, ...(t.actions ?? []).map((a) => a.label)]),
      ...toasts.map((t) => t.body).filter((b) => b && !b.startsWith('SPY hit')),
      ...pills.flatMap((p) => [p.label, p.metric]),
    ].filter(Boolean)
    for (const text of texts) {
      expect(text, text).not.toMatch(BANNED)
      expect(capsWords(text), text).toEqual([])
    }
    for (const t of toasts) if (t.body) expect(t.body, t.body).toMatch(/[.]$/)
  })

  it('a missing-stop pill shows a time only when the desk knows when the stop went missing', () => {
    const base = { session: '2026-12-22', now: '2026-12-22T15:01:34Z', marketOpen: true, feed: { overall: 'LIVE', symbols: [] }, events: [] }
    const pos = { id: 'p1', symbol: 'NVDA', qty: 100, protection: 'none', bannerDue: true, mentalStopAt: null }
    const known = deriveDeskConditions({ ...base, broker: { connected: true, positions: [{ ...pos, unprotectedSince: '2026-12-22T14:58:00Z' }] } }).liveActivities[0]
    expect(known).toMatchObject({ label: 'NVDA has no stop', metric: '3 min' })
    const unknown = deriveDeskConditions({ ...base, broker: { connected: true, positions: [pos] } }).liveActivities[0]
    expect(unknown).toMatchObject({ label: 'NVDA has no stop', metric: null })
  })

  it('durations read as words', () => {
    expect([plainDuration(14), plainDuration(94), plainDuration(3600), plainDuration(3900)]).toEqual(['14 sec', '1 min', '1 hr', '1 hr 5 min'])
  })
})

// Read-only broker sync on the desk (Slice 1): badges, the TopBar pill, the short caveat. Pure; tested.
import { ENVIRONMENT, ENVIRONMENT_LABEL, VERIFICATION, VERIFICATION_LABEL, verificationOf } from '../../../server/src/v2/tradeClassification.js'

export const SHORT_CAVEAT = 'Short — not tracked. It counts toward your trade limit, but the daily loss lock can’t see this trade’s P&L.'
export const UNTRACKED_EXIT = 'Sold shares bought before sync started — not tracked in today’s P&L or limits.'

const hasBroker = (e) => (e?.fills ?? []).some((f) => f.source === 'broker')

/** The block's sync badge: Confirmed · Schwab / Alpaca · Unplanned · Check this match · Short — not tracked. null without broker fills. */
export function syncBadge(e) {
  if (!hasBroker(e)) return null
  const fills = e.fills ?? []
  if (e.shortUntracked) return { key: 'short', text: 'Short — not tracked', tone: 'warn' }
  if (fills.some((f) => f.matchStatus === 'untracked_exit')) return { key: 'untracked', text: 'Earlier shares', tone: 'plain' }
  if (fills.some((f) => f.matchStatus === 'ambiguous')) return { key: 'check', text: 'Check this match', tone: 'warn' }
  if (e.origin === 'unplanned_broker') return { key: 'unplanned', text: 'Unplanned', tone: 'warn' }
  const provider = fills.find((f) => f.source === 'broker' && f.brokerProvider)?.brokerProvider ?? null
  return { key: 'synced', text: provider === 'schwab' ? 'Confirmed · Schwab' : 'Confirmed · Alpaca', tone: 'plain' }
}

/** Other blocks a broker fill could belong to: same symbol, same day, still a trade on the desk. */
export function reassignTargets(day, e) {
  return (day?.events ?? []).filter((x) => x.id !== e?.id && x.kind === 'trade' && x.symbol === e?.symbol && !['cancelled', 'archived'].includes(x.state))
}

const ago = (iso, now) => {
  if (!iso) return 'never'
  const s = Math.max(0, Math.round((new Date(now) - new Date(iso)) / 1000))
  if (s < 60) return `${s}s ago`
  if (s < 3600) return `${Math.round(s / 60)}m ago`
  return `${Math.round(s / 3600)}h ago`
}

/** Collapses "Margin · ••••1234" to "Margin ••••1234" for compact TopBar display. */
export function formatSchwabAccountShort(accountLabel) {
  if (!accountLabel) return null
  return String(accountLabel).replace(/\s*·\s*/g, ' ').trim() || null
}

/** TopBar pill: { text, tone, title } or null when no broker is connected. */
export function brokerPill(broker, now = new Date()) {
  if (!broker?.connected) return null
  const schwabAcct = broker.provider === 'schwab' ? formatSchwabAccountShort(broker.accountLabel ?? broker.schwab?.accountLabel) : null
  // Paper vs real money comes first: it is the one thing the trader must never confuse.
  const label = broker.provider === 'schwab'
    ? `Real money · Schwab${schwabAcct ? ` ${schwabAcct}` : ''}`
    : broker.environment === 'alpaca_live' ? 'Real money · Alpaca' : 'Paper account'
  const unprotected = (broker.positions ?? []).filter((p) => p.bannerDue && !p.mentalStopAt).length
  if (broker.syncStatus === 'error') return { text: `${label} · sync error`, tone: 'down', title: `Last error: ${broker.lastError ?? 'unknown'}. Click to retry.` }
  if (unprotected) return { text: `${label} · ${unprotected} without stop`, tone: 'warn', title: 'A broker position has no full stop order. Click to refresh.' }
  return { text: label, tone: 'plain', title: `Read only. Last synced ${ago(broker.lastSyncedAt, now)}.` }
}

/**
 * Simple verification badge for tracked trades (Confirmed | Partially confirmed | Recorded by you),
 * or null for reminders with no tracked fills.
 */
export function verificationBadge(eventOrItem) {
  const v = eventOrItem?.verification !== undefined
    ? eventOrItem.verification
    : verificationOf(eventOrItem?.fills ?? [])
  if (!v) return null
  if (v === VERIFICATION.CONFIRMED) return { key: v, text: VERIFICATION_LABEL[v], tone: 'up' }
  if (v === VERIFICATION.PARTIALLY_CONFIRMED) return { key: v, text: VERIFICATION_LABEL[v], tone: 'warn' }
  return { key: VERIFICATION.SELF_LOGGED, text: VERIFICATION_LABEL[VERIFICATION.SELF_LOGGED], tone: 'muted' }
}

/** Subtle account-type tag for real-money or practice trades/accounts; null when unspecified. */
export function environmentBadge(env) {
  if (env === ENVIRONMENT.LIVE) return { key: env, text: ENVIRONMENT_LABEL[env], tone: 'up' }
  if (env === ENVIRONMENT.PAPER) return { key: env, text: ENVIRONMENT_LABEL[env], tone: 'warn' }
  return null
}

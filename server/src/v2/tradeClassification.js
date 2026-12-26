// Unified trade classification across lifecycle, verification, and environment (MR 1).
// Pure module shared by server and app — mirrors position.js and review.js.
//
// Critical invariant: only actual broker execution fills (TradeFill with source === 'broker'
// that are tracked — not superseded and not untracked short/exit) confirm a fill.
// Submitted, accepted, working, rejected, cancelled, expired, unknown, or shadow BrokerOrder
// rows NEVER confirm or complete a trade.
import { isTrackedFill, positionOf, trackedFills } from './position.js'

export const LIFECYCLE = Object.freeze({
  PLANNED: 'planned',
  OPEN: 'open',
  CLOSED: 'closed',
  SKIPPED: 'skipped',
})

export const VERIFICATION = Object.freeze({
  SELF_LOGGED: 'self_logged',
  PARTIALLY_CONFIRMED: 'partially_confirmed',
  CONFIRMED: 'confirmed',
})

export const ENVIRONMENT = Object.freeze({
  LIVE: 'live',
  PAPER: 'paper',
  UNSPECIFIED: 'unspecified',
})

export const LIFECYCLE_LABEL = Object.freeze({
  [LIFECYCLE.PLANNED]: 'Planned',
  [LIFECYCLE.OPEN]: 'Open',
  [LIFECYCLE.CLOSED]: 'Closed',
  [LIFECYCLE.SKIPPED]: 'Skipped',
})

export const VERIFICATION_LABEL = Object.freeze({
  [VERIFICATION.SELF_LOGGED]: 'Recorded by you',
  [VERIFICATION.PARTIALLY_CONFIRMED]: 'Partially confirmed',
  [VERIFICATION.CONFIRMED]: 'Confirmed',
})

export const ENVIRONMENT_LABEL = Object.freeze({
  [ENVIRONMENT.LIVE]: 'Real money',
  [ENVIRONMENT.PAPER]: 'Paper practice',
  [ENVIRONMENT.UNSPECIFIED]: 'Not set',
})

/** Normalize broker/portfolio environment strings into live | paper | unspecified. */
export function normalizeBrokerEnvironment(raw) {
  if (raw == null) return ENVIRONMENT.UNSPECIFIED
  const v = String(raw).trim().toLowerCase()
  if (v === 'schwab_live' || v === 'alpaca_live' || v === 'live') return ENVIRONMENT.LIVE
  if (v === 'alpaca_paper' || v === 'paper' || v === 'internal_sim') return ENVIRONMENT.PAPER
  return ENVIRONMENT.UNSPECIFIED
}

/** True only for tracked fills that represent an actual broker execution. */
export function isConfirmedFill(fill) {
  return isTrackedFill(fill) && fill?.source === 'broker'
}

/**
 * Trade lifecycle derived from tracked fills and event state.
 * Reminders with zero tracked buy fills can never be 'open' or 'closed'.
 */
export function lifecycleOf(event, fills = []) {
  const pos = positionOf(fills)
  if (pos) return pos.closed ? LIFECYCLE.CLOSED : LIFECYCLE.OPEN
  if (['skipped', 'cancelled', 'archived'].includes(event?.state)) return LIFECYCLE.SKIPPED
  return LIFECYCLE.PLANNED
}

/**
 * Verification level across tracked fills, or null when the block has no tracked fills (a reminder).
 * Superseded manual fills and untracked short/exit rows are ignored.
 */
export function verificationOf(fills = []) {
  const tracked = trackedFills(fills)
  if (!tracked.length) return null
  const confirmed = tracked.filter(isConfirmedFill).length
  if (confirmed === 0) return VERIFICATION.SELF_LOGGED
  if (confirmed === tracked.length) return VERIFICATION.CONFIRMED
  return VERIFICATION.PARTIALLY_CONFIRMED
}

/**
 * Execution environment resolved across tracked fills using broker connection metadata.
 * Returns 'live' or 'paper' only when all environment-tagged tracked fills agree; otherwise 'unspecified'.
 */
export function environmentOf(fills = [], connById = new Map()) {
  const tracked = trackedFills(fills)
  if (!tracked.length) return ENVIRONMENT.UNSPECIFIED
  const envs = new Set()
  for (const f of tracked) {
    let env = ENVIRONMENT.UNSPECIFIED
    if (f.source === 'broker') {
      const raw = connById?.get?.(f.brokerConnectionId)?.environment ?? f.environment ?? null
      env = normalizeBrokerEnvironment(raw)
    } else if (f.source === 'paper') {
      env = ENVIRONMENT.PAPER
    }
    if (env !== ENVIRONMENT.UNSPECIFIED) envs.add(env)
  }
  if (envs.size === 1) return [...envs][0]
  return ENVIRONMENT.UNSPECIFIED
}

/** Combined classification across all three independent axes. */
export function classifyTrade(event, fills = [], { connById = new Map() } = {}) {
  const tracked = trackedFills(fills)
  const lifecycle = lifecycleOf(event, tracked)
  const verification = verificationOf(tracked)
  const environment = environmentOf(tracked, connById)
  return {
    lifecycle,
    verification,
    environment,
    isTrackedTrade: lifecycle === LIFECYCLE.OPEN || lifecycle === LIFECYCLE.CLOSED,
    hasFills: tracked.length > 0,
  }
}

/**
 * Rollup `TradeMetricFact.fillSource` classification:
 * - 'broker' only when every tracked fill is broker-confirmed
 * - 'mixed' when some (but not all) tracked fills are broker-confirmed
 * - 'paper' when unconfirmed and any tracked fill has source 'paper'
 * - 'manual' otherwise
 */
export function fillSourceForMetric(fills = []) {
  const tracked = trackedFills(fills)
  const verification = verificationOf(tracked)
  if (verification === VERIFICATION.CONFIRMED) return 'broker'
  if (verification === VERIFICATION.PARTIALLY_CONFIRMED) return 'mixed'
  if (tracked.some((f) => f.source === 'paper')) return 'paper'
  return 'manual'
}

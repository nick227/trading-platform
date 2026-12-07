/** Action-oriented title shown on the Morning Plan card. */
export const PLAYBOOK_LABEL = {
  failed_auction_reversal: 'Fade a failed breakout',
  value_reclaim_mean_reversion: 'Buy the reclaim back inside',
  range_breakout_squeeze: 'Hold the breakout',
  liquidity_sweep_fade: 'Buy the bounce in the green zone'
}

/** Formal playbook names — one of four desk-routed strategies locked at plan time. */
export const PLAYBOOK_NAME = {
  failed_auction_reversal: 'Failed-Auction / Absorption Reversal',
  value_reclaim_mean_reversion: 'Value-Area / VWAP Reclaim',
  range_breakout_squeeze: 'Range / Value-Breakout & Squeeze',
  liquidity_sweep_fade: 'Liquidity Sweep & Failed Break'
}

export const SKIP_LABEL = {
  REGIME: 'Structure changed',
  LOCATION: 'Outside the zone',
  PARTICIPATION: 'Volume below the floor',
  FLOW: 'Flow did not confirm',
  STAND_DOWN: 'Session stood down'
}

export const BLOCK_COPY = {
  REGIME: 'Skipped: the market shape no longer matches this morning’s plan.',
  LOCATION: 'Skipped: that candle closed outside the green entry zone.',
  PARTICIPATION: 'Skipped: volume on that candle was too light to trust.',
  FLOW: 'Skipped: buyers/sellers did not confirm the setup on that candle.',
  STAND_DOWN: 'Skipped: new trades are closed for this session.'
}

export const STAND_DOWN_LABEL = {
  MAX_CONSECUTIVE_LOSSES: 'Paused for the session after two losses in a row.',
  SESSION_CUTOFF: 'The session window has ended. New trades are closed.',
  RULE_VIOLATION: 'A rule violation closed new trades.',
  MANUAL: 'You stood the session down. New trades are closed.'
}

export const OUTCOME_LABEL = {
  PROCESS_WIN: 'Process win',
  PROCESS_LOSS: 'Process loss',
  RULE_VIOLATION: 'Rule violation'
}

export const ADHERENCE_LABEL = {
  FOLLOWED_PLAN: 'Followed Plan',
  SKIPPED_GATE: 'Skipped (Gate/Filter)',
  RULE_OVERRIDE: 'Rule Override'
}

export const ADHERENCE_STATUSES = Object.keys(ADHERENCE_LABEL)

export const VIOLATION_LABEL = {
  EARLY_ANTICIPATION: 'Early anticipation',
  LOW_VOLUME: 'Low volume',
  POST_CUTOFF: 'After the cutoff',
  MOVED_STOP: 'Moved stop',
  OVERSIZED: 'Oversized'
}

export function price(value) {
  if (value == null || Number.isNaN(Number(value))) return '—'
  return Number(value).toLocaleString('en-US', { maximumFractionDigits: 2 })
}

export function clock(iso) {
  if (!iso) return '—'
  return new Date(iso).toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'UTC' })
}

export function rMultiple(value) {
  if (value == null) return '—'
  return `${Number(value).toFixed(4)} R`
}

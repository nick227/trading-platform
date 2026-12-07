export const PLAYBOOK_LABEL = {
  failed_auction_reversal: 'Failed Breakout Reversal',
  value_reclaim_mean_reversion: 'Value Reclaim',
  range_breakout_squeeze: 'Range Breakout',
  liquidity_sweep_fade: 'Range Reversal (Fade)'
}

export const SKIP_LABEL = {
  REGIME: 'Structure changed',
  LOCATION: 'Outside the zone',
  PARTICIPATION: 'Volume below the floor',
  FLOW: 'Flow did not confirm',
  STAND_DOWN: 'Session stood down'
}

export const BLOCK_COPY = {
  REGIME: 'Blocked because the structure no longer matches the locked playbook.',
  LOCATION: 'Blocked because price closed outside the target zone.',
  PARTICIPATION: 'Blocked because volume is below the session floor.',
  FLOW: 'Blocked because the bar did not confirm the playbook.',
  STAND_DOWN: 'Blocked because new trades are closed for this session.'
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

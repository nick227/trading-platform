export const PLAYBOOK_LABEL = {
  failed_auction_reversal: 'Failed-auction reversal',
  value_reclaim_mean_reversion: 'Value-area reclaim',
  range_breakout_squeeze: 'Range breakout',
  liquidity_sweep_fade: 'Liquidity sweep'
}

export const STAGE = {
  PRE_MARKET_LOCK: { label: 'Ready to lock the plan', help: 'Review the setup and the limits, then lock them before stepping a bar.', tone: '' },
  WAITING_FOR_ZONE: { label: 'Waiting for the target zone', help: 'The plan is locked. Step bars until a close lands inside the zone.', tone: 'running' },
  IN_ZONE: { label: 'Watching the setup in the zone', help: 'Price closed inside the target zone. The stored checks decide whether it qualifies.', tone: 'running' },
  ACTIVE_TRADE: { label: 'Trade open', help: 'A journal trade is open. Close it in R when you exit.', tone: 'running' },
  EVALUATE: { label: 'Reviewing the last bar', help: 'The latest bar is under review.', tone: 'running' },
  STAND_DOWN: { label: 'Stood down', help: 'New trades are closed for this session.', tone: 'paused' },
  AUDITED: { label: 'Session reviewed', help: 'The chart is put away. The record below is what was stored.', tone: 'stopped' }
}

export const STRUCTURE_LABEL = {
  value_up: 'Value migrating higher',
  value_down: 'Value migrating lower',
  balanced: 'Balanced value'
}

export const VOLATILITY_LABEL = {
  positive_gamma: 'Positive gamma',
  negative_gamma: 'Negative gamma',
  neutral: 'Neutral gamma'
}

export const ROUTE_LABEL = {
  ACTIVE: 'Locked for this session',
  CONDITIONAL: 'Only if the checks pass',
  SUPPRESSED: 'Not used this session'
}

export const GATE_COPY = [
  ['regime', 'Regime', 'The session structure still matches the locked playbook.'],
  ['location', 'Location', 'Price closed inside the target zone.'],
  ['participation', 'Participation', 'Volume meets the session floor.'],
  ['flow', 'Flow', 'The bar confirms the playbook.']
]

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

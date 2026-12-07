export const PLAYBOOK_LABEL = {
  failed_auction_reversal: 'Failed-auction reversal',
  value_reclaim_mean_reversion: 'Value-area reclaim',
  range_breakout_squeeze: 'Range breakout',
  liquidity_sweep_fade: 'Liquidity sweep'
}

export const LIFECYCLE_LABEL = {
  PRE_MARKET_LOCK: 'Morning lock',
  WAITING_FOR_ZONE: 'Waiting for zone',
  IN_ZONE: 'In zone',
  ACTIVE_TRADE: 'Journal trade open',
  EVALUATE: 'Evaluating',
  STAND_DOWN: 'Stand-down',
  AUDITED: 'Post-session audit'
}

export const STAND_DOWN_LABEL = {
  MAX_CONSECUTIVE_LOSSES: 'Consecutive-loss cap reached. New risk is closed.',
  SESSION_CUTOFF: 'The session window has ended. New risk is closed.',
  RULE_VIOLATION: 'A rule violation closed new risk.',
  MANUAL: 'You stood the session down. New risk is closed.'
}

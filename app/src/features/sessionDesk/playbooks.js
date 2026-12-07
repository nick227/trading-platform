/** Desk playbooks selectable from the session desk switcher. */
export const PLAYBOOKS = [
  { id: 'liquidity_sweep_fade', pill: 'Bounce' },
  { id: 'value_reclaim_mean_reversion', pill: 'Reclaim' },
  { id: 'failed_auction_reversal', pill: 'Failed Break' },
  { id: 'range_breakout_squeeze', pill: 'Breakout' }
]

export const DEFAULT_PLAYBOOK = 'liquidity_sweep_fade'

export function playbookOf(id) {
  return PLAYBOOKS.find(item => item.id === id) ?? PLAYBOOKS[0]
}

/** Desk playbook thresholds. Code, not a BotTemplate row. */

export const playbookPresets = Object.freeze({
  failed_auction_reversal: Object.freeze({
    fibBand: Object.freeze([0.705, 0.788]),
    invalidationFib: 0.886,
    imbalancePct: 400,
    targetR: 1.75
  }),
  value_reclaim_mean_reversion: Object.freeze({
    reclaimBufferTicks: 4,
    target: 'POC',
    imbalancePct: 350
  }),
  range_breakout_squeeze: Object.freeze({
    volumeExpansion: 1.25,
    imbalancePct: 400
  }),
  liquidity_sweep_fade: Object.freeze({
    maxSweepTicks: 15,
    rejectionWindowBars: 2
  })
})

export const PLAYBOOK_IDS = Object.freeze(Object.keys(playbookPresets))

export function isPlaybookId(id) {
  return Object.prototype.hasOwnProperty.call(playbookPresets, id)
}

import { PLAYBOOK_IDS } from './playbookPresets.js'

const PRIORITY = PLAYBOOK_IDS

function statusFor(playbookId, structureState, volatilityState) {
  if (playbookId === 'failed_auction_reversal') {
    if (structureState === 'balanced') return 'SUPPRESSED'
    if (volatilityState === 'negative_gamma' || volatilityState === 'neutral') return 'ACTIVE'
    return 'CONDITIONAL'
  }
  if (playbookId === 'value_reclaim_mean_reversion') {
    const expansion = structureState === 'value_up' || structureState === 'value_down'
    if (expansion && volatilityState === 'negative_gamma') return 'SUPPRESSED'
    if (structureState === 'balanced' && volatilityState === 'positive_gamma') return 'ACTIVE'
    return 'CONDITIONAL'
  }
  if (playbookId === 'range_breakout_squeeze') {
    if (structureState === 'balanced' && volatilityState === 'negative_gamma') return 'ACTIVE'
    return 'SUPPRESSED'
  }
  if (structureState === 'balanced' && (volatilityState === 'positive_gamma' || volatilityState === 'neutral')) {
    return 'ACTIVE'
  }
  return 'CONDITIONAL'
}

/** MorningBriefEngine. Routing is fixed from the pack. Levels are the pack's levels. */
export function evaluateMorningBrief({ structureState, volatilityState, levels, gex }) {
  const routing = {}
  for (const playbookId of PRIORITY) routing[playbookId] = statusFor(playbookId, structureState, volatilityState)
  const activePlaybookId = PRIORITY.find(id => routing[id] === 'ACTIVE')
    ?? PRIORITY.find(id => routing[id] === 'CONDITIONAL')
  return {
    activePlaybookId,
    routing,
    suppressedPlaybooks: PRIORITY.filter(id => routing[id] === 'SUPPRESSED'),
    structureState,
    volatilityState,
    vah: levels.vah,
    poc: levels.poc,
    val: levels.val,
    zoneLow: levels.zoneLow,
    zoneHigh: levels.zoneHigh,
    hardInvalidation: levels.hardInvalidation,
    provenance: gex.meta,
    gexCalculationType: gex.calculationType
  }
}

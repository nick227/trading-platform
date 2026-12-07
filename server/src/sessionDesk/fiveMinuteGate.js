import { playbookPresets } from './playbookPresets.js'
import { evaluateMorningBrief } from './morningBrief.js'

const GATE_ORDER = ['REGIME', 'LOCATION', 'PARTICIPATION', 'FLOW']

function flowConfirmed(flow, playbookId) {
  if (!flow) return false
  const threshold = playbookPresets[playbookId].imbalancePct ?? 400
  const imbalance = Math.max(flow.maxAskImbalancePct, flow.maxBidImbalancePct)
  return flow.wickAbsorptionScore >= 0.5 && imbalance >= threshold
}

/** FiveMinuteGateEngine. The same rules score an hourly drift bar. */
export function evaluateGates({
  playbookId,
  structureState,
  volatilityState,
  levels,
  gex,
  bar,
  flow,
  minFiveMinVolume,
  isStoodDown
}) {
  const routing = evaluateMorningBrief({ structureState, volatilityState, levels, gex }).routing[playbookId]
  const regimeAligned = routing !== 'SUPPRESSED'
  const inTargetLocation = bar.close >= levels.zoneLow && bar.close <= levels.zoneHigh
  const participationPassed = bar.volume >= minFiveMinVolume
  const confirmed = flowConfirmed(flow, playbookId)
  const flags = {
    REGIME: regimeAligned,
    LOCATION: inTargetLocation,
    PARTICIPATION: participationPassed,
    FLOW: confirmed
  }
  const failed = GATE_ORDER.find(gate => !flags[gate])
  const blockedByGate = isStoodDown ? 'STAND_DOWN' : failed
  return {
    regimeAligned,
    inTargetLocation,
    participationPassed,
    flowConfirmed: confirmed,
    overallStatus: blockedByGate ? 'BLOCKED' : 'PASS',
    blockReason: blockedByGate ?? null
  }
}

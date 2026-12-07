import { isPlaybookId } from './playbookPresets.js'
import { replayPacks } from './packFixtures.js'
import { budgetProfiles, demoSessionSpecs } from './demoSessions.js'

const STRUCTURE = new Set(['value_up', 'value_down', 'balanced'])
const VOLATILITY = new Set(['positive_gamma', 'negative_gamma', 'neutral'])
const LIFECYCLE = new Set(['PRE_MARKET_LOCK', 'WAITING_FOR_ZONE', 'IN_ZONE', 'ACTIVE_TRADE', 'EVALUATE', 'STAND_DOWN', 'AUDITED'])
const STAND_DOWN = new Set(['MAX_CONSECUTIVE_LOSSES', 'SESSION_CUTOFF', 'RULE_VIOLATION', 'MANUAL'])
const CADENCE = new Set(['MORNING', 'HOURLY', 'FIVE_MIN'])
const GATE_STATUS = new Set(['PASS', 'BLOCKED'])
const DIRECTION = new Set(['LONG', 'SHORT'])
const OUTCOME = new Set(['PROCESS_WIN', 'PROCESS_LOSS', 'RULE_VIOLATION'])
const VIOLATION = new Set(['EARLY_ANTICIPATION', 'LOW_VOLUME', 'POST_CUTOFF', 'MOVED_STOP', 'OVERSIZED'])
const BLOCKED_BY = new Set(['REGIME', 'LOCATION', 'PARTICIPATION', 'FLOW', 'STAND_DOWN'])
const PROFILE_KIND = new Set(['PROP_EVAL', 'PROP_FUNDED', 'PERSONAL'])

function ascending(stamps) {
  for (let i = 1; i < stamps.length; i += 1) {
    if (stamps[i] <= stamps[i - 1]) return false
  }
  return true
}

/**
 * Structural checks for the Week 1 fixtures.
 * Gate equality with the cadence engines is a Week 2 check.
 * @returns {string[]}
 */
export function auditDeskFixtures() {
  const errors = []
  const slugs = new Set()
  const packs = new Map(replayPacks.map(pack => [pack.slug, pack]))

  if (replayPacks.length !== 5) errors.push('expected 5 replay packs')

  for (const pack of replayPacks) {
    if (slugs.has(pack.slug)) errors.push(`duplicate slug ${pack.slug}`)
    slugs.add(pack.slug)
    if (pack.id !== pack.slug) errors.push(`${pack.slug} id must equal slug`)
    if (!STRUCTURE.has(pack.structureState)) errors.push(`${pack.slug} structure`)
    if (!VOLATILITY.has(pack.volatilityState)) errors.push(`${pack.slug} volatility`)
    if (pack.calculationType !== 'naive') errors.push(`${pack.slug} calculationType`)
    if (pack.isReplay !== true) errors.push(`${pack.slug} isReplay`)
    if (pack.isProxy !== false) errors.push(`${pack.slug} isProxy`)
    if (!isPlaybookId(pack.activePlaybookId)) errors.push(`${pack.slug} playbook`)
    for (const id of pack.suppressedPlaybooks) {
      if (!isPlaybookId(id)) errors.push(`${pack.slug} suppressed ${id}`)
    }
    const stamps = pack.bars.map(bar => bar.timestamp)
    if (!ascending(stamps)) errors.push(`${pack.slug} bars out of order`)
    const stampSet = new Set(stamps)
    for (const flow of pack.footprints) {
      if (!stampSet.has(flow.barTimestamp)) errors.push(`${pack.slug} footprint ${flow.barTimestamp}`)
    }
    for (const key of ['vah', 'poc', 'val', 'zoneHigh', 'zoneLow', 'hardInvalidation']) {
      if (typeof pack.levels[key] !== 'number') errors.push(`${pack.slug} level ${key}`)
    }
  }

  for (const profile of budgetProfiles) {
    if (!PROFILE_KIND.has(profile.profileKind)) errors.push(`${profile.id} kind`)
  }

  const sessionIds = new Set()
  for (const spec of demoSessionSpecs) {
    if (sessionIds.has(spec.id)) errors.push(`duplicate session ${spec.id}`)
    sessionIds.add(spec.id)
    const pack = packs.get(spec.packSlug)
    if (!pack) errors.push(`${spec.id} missing pack`)
    if (!LIFECYCLE.has(spec.lifecycleState)) errors.push(`${spec.id} lifecycle`)
    if (spec.standDownReason != null && !STAND_DOWN.has(spec.standDownReason)) {
      errors.push(`${spec.id} stand-down`)
    }
    if (!budgetProfiles.some(profile => profile.id === spec.budgetProfileId)) {
      errors.push(`${spec.id} budget`)
    }
    for (const gate of spec.gates) {
      if (!CADENCE.has(gate.cadence)) errors.push(`${gate.id} cadence`)
      if (!GATE_STATUS.has(gate.overallStatus)) errors.push(`${gate.id} status`)
      if (gate.overallStatus === 'PASS' && gate.blockReason != null) errors.push(`${gate.id} pass has a block`)
      if (gate.overallStatus === 'BLOCKED' && !gate.blockReason) errors.push(`${gate.id} block reason`)
      if (pack && !pack.bars.some(bar => bar.timestamp === gate.barTimestamp)) {
        errors.push(`${gate.id} bar missing from pack`)
      }
    }
    for (const trade of spec.journal) {
      if (!DIRECTION.has(trade.direction)) errors.push(`${trade.id} direction`)
      if (!OUTCOME.has(trade.outcomeCategory)) errors.push(`${trade.id} outcome`)
      if (trade.violationTag != null && !VIOLATION.has(trade.violationTag)) errors.push(`${trade.id} violation`)
      if (trade.outcomeCategory === 'RULE_VIOLATION' && !trade.violationTag) errors.push(`${trade.id} missing tag`)
    }
    for (const skip of spec.skipped) {
      if (!isPlaybookId(skip.candidatePlaybook)) errors.push(`${skip.id} playbook`)
      if (!BLOCKED_BY.has(skip.blockedByGate)) errors.push(`${skip.id} gate`)
    }
  }

  const byId = new Map(demoSessionSpecs.map(spec => [spec.id, spec]))
  const pack02 = byId.get('sess_demo_pack_02')
  if (!pack02?.skipped.some(skip => skip.hypotheticalR != null)) errors.push('pack_02 hypothetical R')
  const pack03 = byId.get('sess_demo_pack_03')
  if (pack03?.standDownReason !== 'MAX_CONSECUTIVE_LOSSES') errors.push('pack_03 stand-down')
  if (pack03?.journal.filter(trade => trade.outcomeCategory === 'PROCESS_LOSS').length !== 1) {
    errors.push('pack_03 process loss')
  }
  if (pack03?.journal.filter(trade => trade.outcomeCategory === 'RULE_VIOLATION').length !== 1) {
    errors.push('pack_03 rule violation')
  }
  const pack04 = byId.get('sess_demo_pack_04')
  const pack04Pack = packs.get('pack_04_hourly_drift')
  if (pack04Pack?.activePlaybookId !== 'failed_auction_reversal') errors.push('pack_04 lock')
  if (!pack04?.skipped.some(skip => skip.candidatePlaybook === 'value_reclaim_mean_reversion' && skip.blockedByGate === 'REGIME')) {
    errors.push('pack_04 skip')
  }

  return errors
}

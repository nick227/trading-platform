import { budgetProfiles } from './demoSessions.js'
import { canonicalFromPack } from './replayPackAdapter.js'
import { evaluateMorningBrief } from './morningBrief.js'
import { evaluateHourlyCadence } from './hourlyCadence.js'
import { evaluateGates } from './fiveMinuteGate.js'
import { applyJournalExit, evaluateStandDown } from './standDown.js'

function money(value) {
  return Number(value).toFixed(4)
}

function elapsedMinutes(planLockedAt, timestamp) {
  return (Date.parse(timestamp) - Date.parse(planLockedAt)) / 60000
}

function hypotheticalR(bars, fromTimestamp, invalidation) {
  for (const bar of bars) {
    if (bar.timestamp <= fromTimestamp) continue
    if (bar.low <= invalidation) return '-1.0000'
  }
  return null
}

/** Replay visible through the cursor. Later bars stay out, so a skip's hypothetical R appears only after the path is reached. */
export function reviewThrough(pack, journal, budget, planLockedAt, cursorTimestamp) {
  return runPack({
    pack: {
      ...pack,
      bars: pack.bars.filter(bar => bar.timestamp <= cursorTimestamp),
      footprints: pack.footprints.filter(window => window.barTimestamp <= cursorTimestamp)
    },
    journal: journal.filter(trade => trade.exitedAt && trade.exitedAt <= cursorTimestamp),
    budget,
    planLockedAt
  })
}

/** Run one pack from its canonical replay. Journal exits are inputs. Gates and stand-down are outputs. */
export function runPack({ pack, journal, budget, planLockedAt }) {
  const canonical = canonicalFromPack(pack)
  const brief = evaluateMorningBrief({
    structureState: pack.structureState,
    volatilityState: pack.volatilityState,
    levels: pack.levels,
    gex: canonical.gex
  })
  const flowByBar = new Map(canonical.flow.map(window => [window.barTimestamp, window]))
  let consecutiveLosses = 0
  let hasRuleViolation = false
  let standDownReason = null
  const gates = []
  const skipped = []
  const hourBars = []

  const events = [
    ...canonical.bars.map(bar => ({ timestamp: bar.timestamp, kind: 'bar', bar })),
    ...journal.map(trade => ({ timestamp: trade.exitedAt, kind: 'exit', trade }))
  ].sort((left, right) => {
    if (left.timestamp === right.timestamp) return left.kind === 'exit' ? -1 : 1
    return left.timestamp < right.timestamp ? -1 : 1
  })

  for (const event of events) {
    if (event.kind === 'exit') {
      const next = applyJournalExit({ consecutiveLosses, hasRuleViolation }, event.trade)
      consecutiveLosses = next.consecutiveLosses
      hasRuleViolation = next.hasRuleViolation
      if (standDownReason == null) {
        const decision = evaluateStandDown({
          consecutiveLosses,
          maxConsecutiveLosses: budget.maxConsecutiveLosses,
          elapsedMinutes: elapsedMinutes(planLockedAt, event.timestamp),
          sessionDurationMinutes: budget.sessionDurationMinutes,
          hasRuleViolation
        })
        if (decision.shouldStandDown) standDownReason = decision.reason
      }
      continue
    }

    const bar = event.bar
    let structureState = pack.structureState
    let cadence = null
    if (bar.timeframe === '1h' || bar.timeframe === '4h') {
      hourBars.push(bar)
      const hourly = evaluateHourlyCadence({
        lockedPlaybookId: brief.activePlaybookId,
        structureState: pack.structureState,
        hourBars,
        levels: pack.levels
      })
      if (hourly.status === 'ON_TRACK') continue
      structureState = hourly.structureState
      cadence = 'HOURLY'
    } else if (bar.close >= pack.levels.zoneLow && bar.close <= pack.levels.zoneHigh) {
      cadence = 'FIVE_MIN'
    }
    if (cadence == null) continue

    const gate = evaluateGates({
      playbookId: brief.activePlaybookId,
      structureState,
      volatilityState: pack.volatilityState,
      levels: pack.levels,
      gex: canonical.gex,
      bar,
      flow: flowByBar.get(bar.timestamp),
      minFiveMinVolume: budget.minFiveMinVolume,
      isStoodDown: standDownReason != null
    })
    gates.push({ barTimestamp: bar.timestamp, cadence, ...gate })
    if (gate.overallStatus !== 'BLOCKED') continue
    skipped.push({
      timestamp: bar.timestamp,
      candidatePlaybook: cadence === 'HOURLY' && gate.blockReason === 'REGIME'
        ? 'value_reclaim_mean_reversion'
        : brief.activePlaybookId,
      blockedByGate: gate.blockReason,
      referencePrice: money(bar.close),
      hypotheticalR: hypotheticalR(canonical.bars, bar.timestamp, pack.levels.hardInvalidation)
    })
  }

  return {
    activePlaybookId: brief.activePlaybookId,
    suppressedPlaybooks: brief.suppressedPlaybooks,
    gexCalculationType: brief.gexCalculationType,
    isReplay: brief.provenance.isReplay,
    isProxy: brief.provenance.isProxy,
    standDownReason,
    consecutiveLosses,
    gates,
    skipped
  }
}

export function runFixture(pack, spec) {
  const budget = budgetProfiles.find(profile => profile.id === spec.budgetProfileId)
  return runPack({ pack, journal: spec.journal, budget, planLockedAt: spec.planLockedAt })
}

export function checkpointFromSpec(pack, spec) {
  return {
    activePlaybookId: pack.activePlaybookId,
    suppressedPlaybooks: [...pack.suppressedPlaybooks],
    gexCalculationType: 'naive',
    isReplay: true,
    isProxy: pack.isProxy,
    standDownReason: spec.standDownReason,
    consecutiveLosses: spec.consecutiveLosses,
    gates: spec.gates.map(gate => ({
      barTimestamp: gate.barTimestamp,
      cadence: gate.cadence,
      regimeAligned: gate.regimeAligned,
      inTargetLocation: gate.inTargetLocation,
      participationPassed: gate.participationPassed,
      flowConfirmed: gate.flowConfirmed,
      overallStatus: gate.overallStatus,
      blockReason: gate.blockReason
    })),
    skipped: spec.skipped.map(skip => ({
      timestamp: skip.timestamp,
      candidatePlaybook: skip.candidatePlaybook,
      blockedByGate: skip.blockedByGate,
      referencePrice: Number(skip.referencePrice).toFixed(4),
      hypotheticalR: skip.hypotheticalR == null ? null : Number(skip.hypotheticalR).toFixed(4)
    }))
  }
}

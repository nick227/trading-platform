import { PLAYBOOK_IDS } from './playbookPresets.js'

const REASONS = {
  ACTIVE: 'Fits this structure and volatility.',
  CONDITIONAL: 'Allowed only with confirmation.',
  SUPPRESSED: 'Outside this structure or volatility.'
}

function num(value) {
  if (value == null) return null
  return Number(value)
}

function iso(value) {
  if (!value) return null
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString()
}

function sessionDay(value) {
  const stamp = iso(value)
  return stamp ? stamp.slice(0, 10) : null
}

function timeframeOf(pack) {
  const bar = pack?.bars?.find(item => item.timeframe) ?? pack?.bars?.[0]
  return bar?.timeframe ?? '5m'
}

export function lifecycleAfterStep({ standDownReason, gate, openTrade }) {
  if (standDownReason) return 'STAND_DOWN'
  if (openTrade) return 'ACTIVE_TRADE'
  if (gate?.cadence === 'FIVE_MIN' && gate.inTargetLocation) return 'IN_ZONE'
  return 'WAITING_FOR_ZONE'
}

export function buildSnapshot(session, pack) {
  const suppressed = new Set(session.suppressedJson ?? [])
  const gates = [...(session.gateEvaluations ?? [])].sort((a, b) => iso(a.barTimestamp).localeCompare(iso(b.barTimestamp)))
  const latest = gates.at(-1) ?? null
  const hourly = [...gates].reverse().find(gate => gate.cadence === 'HOURLY' && gate.blockReason === 'REGIME')
  const cursor = iso(session.cursorTimestamp)
  const open = (session.journalTrades ?? []).find(trade => !trade.exitedAt) ?? null
  const lockedAt = iso(session.planLockedAt)
  const elapsed = lockedAt && cursor ? Math.max(0, Math.round((Date.parse(cursor) - Date.parse(lockedAt)) / 60000)) : 0
  const budget = session.budgetProfile
  return {
    sessionId: session.id,
    packSlug: pack?.slug ?? null,
    symbol: pack?.symbol ?? null,
    sessionDate: sessionDay(session.sessionDate),
    timeframe: timeframeOf(pack),
    lifecycleState: session.lifecycleState,
    standDownReason: session.standDownReason ?? null,
    adherenceStatus: session.adherenceStatus ?? null,
    provenance: {
      isReplay: pack?.isReplay !== false,
      isProxy: Boolean(pack?.isProxy),
      gexCalculationType: 'naive',
      provider: 'replay-pack'
    },
    context: {
      structureState: session.structureState,
      volatilityState: session.volatilityState,
      activePlaybookId: session.activePlaybookId,
      playbookRouting: PLAYBOOK_IDS.map(playbookId => {
        const status = playbookId === session.activePlaybookId ? 'ACTIVE' : suppressed.has(playbookId) ? 'SUPPRESSED' : 'CONDITIONAL'
        return { playbookId, status, reason: REASONS[status] }
      }),
      hourlyDriftNote: hourly
        ? 'Hourly check-in: the locked playbook stayed put. Price stalled back inside the value area.'
        : null
    },
    fourGates: {
      barTimestamp: latest ? iso(latest.barTimestamp) : null,
      regime: Boolean(latest?.regimeAligned),
      location: Boolean(latest?.inTargetLocation),
      participation: Boolean(latest?.participationPassed),
      flow: Boolean(latest?.flowConfirmed),
      qualified: latest?.overallStatus === 'PASS',
      blockedByGate: latest?.blockReason ?? null
    },
    guardrails: {
      consecutiveLosses: session.consecutiveLosses,
      maxConsecutiveLosses: budget.maxConsecutiveLosses,
      elapsedMinutes: elapsed,
      sessionWindowMinutes: budget.sessionDurationMinutes,
      minFiveMinVolume: budget.minFiveMinVolume,
      isMicroHabitMode: budget.isMicroHabitMode,
      dollarDrawdownApplied: false
    },
    openTrade: open ? {
      id: open.id,
      direction: open.direction,
      entryPrice: num(open.entryPrice),
      stopPrice: num(open.stopPrice),
      targetPrice: num(open.targetPrice),
      contractSize: open.contractSize ?? 1
    } : null,
    chart: pack ? {
      bars: pack.bars.map((bar, index) => ({
        index,
        timestamp: bar.timestamp,
        open: num(bar.open),
        high: num(bar.high),
        low: num(bar.low),
        close: num(bar.close),
        volume: num(bar.volume),
        isBarUnderReview: bar.timestamp === cursor
      })),
      valueArea: { vah: num(session.vah), poc: num(session.poc), val: num(session.val) },
      lockedZone: { low: num(session.zoneLow), high: num(session.zoneHigh) },
      hardInvalidation: num(session.hardInvalidation),
      gammaLevels: {
        gammaFlip: num(session.gammaFlip),
        callWall: num(session.callWall),
        putWall: num(session.putWall),
        badge: 'naive'
      }
    } : null
  }
}

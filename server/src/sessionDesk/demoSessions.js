/** Scripted demo sessions. Levels and the locked playbook come from the pack. */

export const DEMO_USER_ID = 'usr_session_desk_demo'

export const demoUser = Object.freeze({
  id: DEMO_USER_ID,
  email: 'session-desk-demo@tradeloom.internal',
  fullName: 'Session Desk Demo',
  role: 'user',
  status: 'active',
  passwordHash: '$session_desk_demo_locked$'
})

export const budgetProfiles = Object.freeze([
  Object.freeze({
    id: 'budget_prop_50k',
    name: '50K prop evaluation',
    profileKind: 'PROP_EVAL',
    startingBalance: '50000.00',
    maxDrawdownLimit: '2000.00',
    dailyLossLimit: '1000.00',
    maxConsecutiveLosses: 2,
    sessionDurationMinutes: 90,
    minFiveMinVolume: 20000,
    isMicroHabitMode: false
  }),
  Object.freeze({
    id: 'budget_micro_habit',
    name: 'Micro habit',
    profileKind: 'PERSONAL',
    startingBalance: '5000.00',
    maxDrawdownLimit: '500.00',
    dailyLossLimit: '150.00',
    maxConsecutiveLosses: 2,
    sessionDurationMinutes: 90,
    minFiveMinVolume: 20000,
    isMicroHabitMode: true
  })
])

export const demoSessionSpecs = Object.freeze([
  Object.freeze({
    id: 'sess_demo_pack_01',
    packSlug: 'pack_01_absorption_win',
    budgetProfileId: 'budget_prop_50k',
    sessionDate: '2026-01-06T00:00:00.000Z',
    lifecycleState: 'AUDITED',
    standDownReason: null,
    planLockedAt: '2026-01-06T14:30:00.000Z',
    consecutiveLosses: 0,
    gates: Object.freeze([Object.freeze({
      id: 'gate_demo_pack_01_5m',
      barTimestamp: '2026-01-06T15:10:00.000Z',
      cadence: 'FIVE_MIN',
      regimeAligned: true,
      inTargetLocation: true,
      participationPassed: true,
      flowConfirmed: true,
      overallStatus: 'PASS',
      blockReason: null
    })]),
    journal: Object.freeze([Object.freeze({
      id: 'journal_demo_pack_01',
      direction: 'LONG',
      entryPrice: '21330.0000',
      stopPrice: '21294.0000',
      targetPrice: '21394.8000',
      exitPrice: '21394.8000',
      realizedR: '1.8000',
      outcomeCategory: 'PROCESS_WIN',
      violationTag: null,
      enteredAt: '2026-01-06T15:10:00.000Z',
      exitedAt: '2026-01-06T15:40:00.000Z'
    })]),
    skipped: Object.freeze([])
  }),
  Object.freeze({
    id: 'sess_demo_pack_02',
    packSlug: 'pack_02_low_participation_skip',
    budgetProfileId: 'budget_prop_50k',
    sessionDate: '2026-01-07T00:00:00.000Z',
    lifecycleState: 'AUDITED',
    standDownReason: null,
    planLockedAt: '2026-01-07T14:30:00.000Z',
    consecutiveLosses: 0,
    gates: Object.freeze([Object.freeze({
      id: 'gate_demo_pack_02_5m',
      barTimestamp: '2026-01-07T16:00:00.000Z',
      cadence: 'FIVE_MIN',
      regimeAligned: true,
      inTargetLocation: true,
      participationPassed: false,
      flowConfirmed: false,
      overallStatus: 'BLOCKED',
      blockReason: 'PARTICIPATION'
    })]),
    journal: Object.freeze([]),
    skipped: Object.freeze([Object.freeze({
      id: 'skip_demo_pack_02',
      timestamp: '2026-01-07T16:00:00.000Z',
      candidatePlaybook: 'failed_auction_reversal',
      blockedByGate: 'PARTICIPATION',
      referencePrice: '21340.0000',
      hypotheticalR: '-1.0000'
    })])
  }),
  Object.freeze({
    id: 'sess_demo_pack_03',
    packSlug: 'pack_03_two_loss_stand_down',
    budgetProfileId: 'budget_prop_50k',
    sessionDate: '2026-01-08T00:00:00.000Z',
    lifecycleState: 'AUDITED',
    standDownReason: 'MAX_CONSECUTIVE_LOSSES',
    planLockedAt: '2026-01-08T14:30:00.000Z',
    consecutiveLosses: 2,
    gates: Object.freeze([Object.freeze({
      id: 'gate_demo_pack_03_block',
      barTimestamp: '2026-01-08T15:10:00.000Z',
      cadence: 'FIVE_MIN',
      regimeAligned: true,
      inTargetLocation: true,
      participationPassed: true,
      flowConfirmed: true,
      overallStatus: 'BLOCKED',
      blockReason: 'STAND_DOWN'
    })]),
    journal: Object.freeze([
      Object.freeze({
        id: 'journal_demo_pack_03_process',
        direction: 'LONG',
        entryPrice: '20102.0000',
        stopPrice: '20070.0000',
        targetPrice: '20150.0000',
        exitPrice: '20070.0000',
        realizedR: '-1.0000',
        outcomeCategory: 'PROCESS_LOSS',
        violationTag: null,
        enteredAt: '2026-01-08T15:00:00.000Z',
        exitedAt: '2026-01-08T15:04:00.000Z'
      }),
      Object.freeze({
        id: 'journal_demo_pack_03_rule',
        direction: 'LONG',
        entryPrice: '20108.0000',
        stopPrice: '20076.0000',
        targetPrice: '20156.0000',
        exitPrice: '20076.0000',
        realizedR: '-1.0000',
        outcomeCategory: 'RULE_VIOLATION',
        violationTag: 'EARLY_ANTICIPATION',
        enteredAt: '2026-01-08T15:05:00.000Z',
        exitedAt: '2026-01-08T15:09:00.000Z'
      })
    ]),
    skipped: Object.freeze([Object.freeze({
      id: 'skip_demo_pack_03',
      timestamp: '2026-01-08T15:10:00.000Z',
      candidatePlaybook: 'liquidity_sweep_fade',
      blockedByGate: 'STAND_DOWN',
      referencePrice: '20090.0000',
      hypotheticalR: null
    })])
  }),
  Object.freeze({
    id: 'sess_demo_pack_04',
    packSlug: 'pack_04_hourly_drift',
    budgetProfileId: 'budget_prop_50k',
    sessionDate: '2026-01-09T00:00:00.000Z',
    lifecycleState: 'AUDITED',
    standDownReason: null,
    planLockedAt: '2026-01-09T14:30:00.000Z',
    consecutiveLosses: 0,
    gates: Object.freeze([Object.freeze({
      id: 'gate_demo_pack_04_hour',
      barTimestamp: '2026-01-09T16:00:00.000Z',
      cadence: 'HOURLY',
      regimeAligned: false,
      inTargetLocation: false,
      participationPassed: true,
      flowConfirmed: false,
      overallStatus: 'BLOCKED',
      blockReason: 'REGIME'
    })]),
    journal: Object.freeze([]),
    skipped: Object.freeze([Object.freeze({
      id: 'skip_demo_pack_04',
      timestamp: '2026-01-09T16:00:00.000Z',
      candidatePlaybook: 'value_reclaim_mean_reversion',
      blockedByGate: 'REGIME',
      referencePrice: '21390.0000',
      hypotheticalR: null
    })])
  }),
  Object.freeze({
    id: 'sess_demo_pack_05',
    packSlug: 'pack_05_mes_range_fade',
    budgetProfileId: 'budget_prop_50k',
    sessionDate: '2026-01-10T00:00:00.000Z',
    lifecycleState: 'AUDITED',
    standDownReason: null,
    planLockedAt: '2026-01-10T14:30:00.000Z',
    consecutiveLosses: 0,
    gates: Object.freeze([Object.freeze({
      id: 'gate_demo_pack_05_pass',
      barTimestamp: '2026-01-10T15:10:00.000Z',
      cadence: 'FIVE_MIN',
      regimeAligned: true,
      inTargetLocation: true,
      participationPassed: true,
      flowConfirmed: true,
      overallStatus: 'PASS',
      blockReason: null
    })]),
    journal: Object.freeze([]),
    skipped: Object.freeze([])
  })
])

export const DEMO_SESSION_IDS = Object.freeze(demoSessionSpecs.map(spec => spec.id))

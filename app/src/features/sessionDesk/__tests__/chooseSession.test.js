import { describe, expect, it } from 'vitest'
import { chooseSession } from '../chooseSession'

const boot = {
  budgets: [{ id: 'budget_prop_50k' }],
  packs: [
    { id: 'p1', slug: 'pack_01_absorption_win', symbol: 'MNQ' },
    { id: 'p2', slug: 'pack_02_low_participation_skip', symbol: 'MNQ' },
    { id: 'p5', slug: 'pack_05_mes_range_fade', symbol: 'MES' }
  ],
  sessions: [
    { id: 'newer-audited', packSlug: 'pack_01_absorption_win', symbol: 'MNQ', lifecycleState: 'AUDITED' },
    { id: 'open-two', packSlug: 'pack_02_low_participation_skip', symbol: 'MNQ', lifecycleState: 'WAITING_FOR_ZONE' },
    { id: 'mes-audited', packSlug: 'pack_05_mes_range_fade', symbol: 'MES', lifecycleState: 'AUDITED' }
  ]
}

describe('chooseSession', () => {
  it('opens the live MNQ session by default', () => {
    expect(chooseSession(boot, { symbol: 'MNQ' })).toEqual({ sessionId: 'open-two' })
  })

  it('starts a fresh MES session when the only MES run is already reviewed', () => {
    expect(chooseSession(boot, { symbol: 'MES' })).toEqual({
      create: { budgetProfileId: 'budget_prop_50k', replayPackId: 'p5' }
    })
  })

  it('opens a fixture only when the address names its pack', () => {
    expect(chooseSession(boot, { packQuery: 'pack_01', symbol: 'MNQ' })).toEqual({ sessionId: 'newer-audited' })
  })

  it('prepares one MES session when that pack has not been opened', () => {
    const empty = { ...boot, sessions: [] }
    expect(chooseSession(empty, { symbol: 'MES' })).toEqual({
      create: { budgetProfileId: 'budget_prop_50k', replayPackId: 'p5' }
    })
  })

  it('does not invent a session for an unknown pack', () => {
    expect(chooseSession(boot, { packQuery: 'pack_99', symbol: 'MNQ' }).error).toBeTruthy()
  })
})

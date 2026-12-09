import { describe, expect, it } from 'vitest'
import { chooseSession, createSessionRequest } from '../chooseSession'

const boot = {
  budgets: [{ id: 'budget_prop_50k' }],
  packs: [
    { id: 'p1', slug: 'pack_01_absorption_win', symbol: 'MNQ' },
    { id: 'p2', slug: 'pack_02_low_participation_skip', symbol: 'MNQ' },
    { id: 'p5', slug: 'pack_05_mes_range_fade', symbol: 'MES' }
  ],
  sessions: [
    { id: 'newer-audited', packSlug: 'pack_01_absorption_win', symbol: 'MNQ', lifecycleState: 'AUDITED', sessionDate: '2026-01-06' },
    { id: 'open-two', packSlug: 'pack_02_low_participation_skip', symbol: 'MNQ', lifecycleState: 'WAITING_FOR_ZONE', sessionDate: '2026-01-07' },
    { id: 'mes-audited', packSlug: 'pack_05_mes_range_fade', symbol: 'MES', lifecycleState: 'AUDITED', sessionDate: '2026-01-08' }
  ]
}

describe('chooseSession', () => {
  it('does not auto-create a session when no date or session matches', () => {
    expect(chooseSession(boot, { dateQuery: '2026-12-09' })).toEqual({
      sessionId: null,
      emptyDate: '2026-12-09'
    })
  })

  it('opens a completed AUDITED session by sessionIdQuery', () => {
    expect(chooseSession(boot, { sessionIdQuery: 'newer-audited' })).toEqual({ sessionId: 'newer-audited' })
  })

  it('opens a completed AUDITED session by dateQuery', () => {
    expect(chooseSession(boot, { dateQuery: '2026-01-08' })).toEqual({ sessionId: 'mes-audited' })
  })

  it('opens a fixture when the address names its pack', () => {
    expect(chooseSession(boot, { packQuery: 'pack_01' })).toEqual({ sessionId: 'newer-audited' })
  })

  it('does not invent a session for an unknown pack or sessionId', () => {
    expect(chooseSession(boot, { packQuery: 'pack_99' }).error).toBeTruthy()
    expect(chooseSession(boot, { sessionIdQuery: 'missing-id' }).error).toBeTruthy()
  })

  it('builds an explicit creation payload only when requested', () => {
    expect(createSessionRequest(boot, { symbol: 'MES' })).toEqual({
      create: { budgetProfileId: 'budget_prop_50k', replayPackId: 'p5' }
    })
  })
})

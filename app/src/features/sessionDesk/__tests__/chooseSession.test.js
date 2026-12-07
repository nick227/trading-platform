import { describe, expect, it } from 'vitest'
import { chooseSession } from '../chooseSession'

const boot = {
  budgets: [{ id: 'budget_prop_50k' }],
  packs: [
    { id: 'p1', slug: 'pack_01_absorption_win' },
    { id: 'p2', slug: 'pack_02_low_participation_skip' }
  ],
  sessions: [
    { id: 'newer-audited', packSlug: 'pack_01_absorption_win', lifecycleState: 'AUDITED' },
    { id: 'open-two', packSlug: 'pack_02_low_participation_skip', lifecycleState: 'WAITING_FOR_ZONE' }
  ]
}

describe('chooseSession', () => {
  it('opens the live session and ignores fixture titles', () => {
    expect(chooseSession(boot, null)).toEqual({ sessionId: 'open-two' })
  })

  it('opens a fixture only when the address names its pack', () => {
    expect(chooseSession(boot, 'pack_01')).toEqual({ sessionId: 'newer-audited' })
    expect(chooseSession(boot, 'pack_02_low_participation_skip')).toEqual({ sessionId: 'open-two' })
  })

  it('prepares one session when that pack has not been opened', () => {
    const empty = { ...boot, sessions: [] }
    expect(chooseSession(empty, 'pack_02')).toEqual({
      create: { budgetProfileId: 'budget_prop_50k', replayPackId: 'p2' }
    })
  })

  it('does not invent a session for an unknown pack', () => {
    expect(chooseSession(boot, 'pack_99').error).toBeTruthy()
  })
})

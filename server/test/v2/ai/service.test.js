import { describe, it, expect } from 'vitest'
import { runDeskTurn, thread } from '../../../src/v2/ai/service.js'
import { memoryPrisma } from '../support/memoryPrisma.js'
import { fixtureDay, AE_CONTEXT } from './fixtures.js'

const NV_PD = 'dp1:2026-12-21:NVDA:pd_reclaim:v1'
const fakeGovernor = (over = {}) => {
  const log = []
  return { log, model: 'gpt-5.4-mini', assertEnabled() {}, async reserve(a) { log.push(['reserve', a.jobKey]); return { id: 'r1', period: '2026-12', reservedCents: 3 } },
    async settle(r, { usage }) { log.push(['settle', usage.completion_tokens]); return 1 }, async release(r, why) { log.push(['release', why]) },
    async usage() { return { budgetCents: 2500, spentCents: 1 } }, ...over }
}
const reply = (over) => ({ input_kind: 'desk_view', new_fact: null, request_reads: [], claims: [], stance_updates: [], proposal: null, ...over })
const deps = (governor, json) => ({ governor, llm: async () => ({ json, usage: { prompt_tokens: 3000, completion_tokens: 350 }, model: 'gpt-5.4-mini' }),
  fetchContext: async (s) => AE_CONTEXT[s], fetchNews: async () => ({ items: [] }), now: () => new Date('2026-12-21T15:10:00Z') })

describe('Ask AI service', () => {
  it('stores the turn, the raw output and the views, and settles the spend', async () => {
    const db = memoryPrisma({ predictions: fixtureDay().plan.predictions.map((p) => ({ ...p })) })
    const g = fakeGovernor()
    const out = await runDeskTurn(db, { userId: 'u1', session: '2026-12-21', action: 'desk_view' },
      deps(g, reply({ stance_updates: [{ idea_id: NV_PD, stance: 'wait', reasons: [{ text: 'No proven edge.', source: 'measured' }], condition: 'Only above $141.72.' }] })))
    expect(g.log).toEqual([['reserve', 'desk:2026-12-21'], ['settle', 350]])
    expect(db.aiDeskTurn.rows).toHaveLength(1)
    expect(db.aiDeskTurn.rows[0]).toMatchObject({ action: 'desk_view', model: 'gpt-5.4-mini', costCents: 1 })
    expect(out.stances[NV_PD]).toMatchObject({ stance: 'wait', cause: 'desk_view' })
    expect((await thread(db, { userId: 'u1', session: '2026-12-21' })).turns).toHaveLength(1)
  })

  it('releases the reservation when the model fails, and refuses an empty chat', async () => {
    const db = memoryPrisma({ predictions: fixtureDay().plan.predictions.map((p) => ({ ...p })) })
    const g = fakeGovernor()
    const broken = { ...deps(g, null), llm: async () => { throw Object.assign(new Error('x'), { code: 'UPSTREAM' }) } }
    await expect(runDeskTurn(db, { userId: 'u1', session: '2026-12-21', message: 'hi' }, broken)).rejects.toMatchObject({ statusCode: 502 })
    expect(g.log.at(-1)).toEqual(['release', 'UPSTREAM'])
    await expect(runDeskTurn(db, { userId: 'u1', session: '2026-12-21', message: '  ' }, broken)).rejects.toMatchObject({ statusCode: 400 })
  })

  it('is off unless enabled', async () => {
    const g = fakeGovernor({ assertEnabled() { throw Object.assign(new Error('Ask AI is off'), { statusCode: 403 }) } })
    await expect(runDeskTurn(memoryPrisma(), { userId: 'u1', session: '2026-12-21', message: 'hi' }, deps(g, reply({})))).rejects.toMatchObject({ statusCode: 403 })
  })
})

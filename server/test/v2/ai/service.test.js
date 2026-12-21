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

import { decideProposal, ctOn } from '../../../src/v2/ai/service.js'
import { deskTurn } from '../../../src/v2/ai/desk.js'
import { fixtureDeps } from './fixtures.js'

describe('proposals: apply and ignore', () => {
  const NOW = new Date('2026-12-21T15:10:00Z')
  const seed = (proposal) => {
    const db = memoryPrisma({ predictions: fixtureDay().plan.predictions.map((p) => ({ ...p })) })
    db.aiDeskTurn.rows.push({ id: 't1', userId: 'u1', session: '2026-12-21', action: 'chat', message: 'm', reply: { claims: [], proposal }, raw: {}, reads: [], model: 'x', costCents: 1, createdAt: NOW })
    return db
  }
  const P = (after) => ({ idea_id: NV_PD, symbol: 'NVDA', before: { entry: 141.72, stop: 139.9, goal: 145.36 }, after: { entry: 141.72, stop: 139.9, goal: 145.36, window_end_ct: null, ...after }, shares: 54, risk_dollars: 98.28, reason: { text: 'r', source: 'opinion' }, status: 'pending' })

  it('apply plans the idea and writes a version authored ai with the approval', async () => {
    const db = seed(P({ goal: 144.5, window_end_ct: '12:30 PM' }))
    const out = await decideProposal(db, { userId: 'u1', turnId: 't1', decision: 'apply', now: NOW })
    expect(out.proposal.status).toBe('applied')
    const v = db.calendarEventVersion.rows.at(-1)
    expect(v).toMatchObject({ version: 2, author: 'ai', goalPrice: 144.5, sizedQty: 54, windowEndAt: new Date('2026-12-21T18:30:00Z') })
    expect(v.sizingInputs.note).toMatchObject({ proposalTurnId: 't1', approvedBy: 'user' })
    expect(db.predictionAdjustment.rows.at(-1)).toMatchObject({ author: 'ai', diff: { goalPrice: { before: 145.36, after: 144.5 } } })
    await expect(decideProposal(db, { userId: 'u1', turnId: 't1', decision: 'apply', now: NOW })).rejects.toMatchObject({ statusCode: 409 })
  })

  it('re-checks at apply time, ignores cleanly, and hides other users’ turns', async () => {
    await expect(decideProposal(seed(P({ goal: 150 })), { userId: 'u1', turnId: 't1', decision: 'apply', now: NOW })).rejects.toThrow(/whole typical day/)
    const db = seed(P({ goal: 144.5 }))
    expect((await decideProposal(db, { userId: 'u1', turnId: 't1', decision: 'ignore', now: NOW })).proposal.status).toBe('ignored')
    expect(db.calendarEvent.rows).toHaveLength(0)
    await expect(decideProposal(seed(P({})), { userId: 'u2', turnId: 't1', decision: 'apply', now: NOW })).rejects.toMatchObject({ statusCode: 404 })
  })

  it('converts Central times across standard and daylight time', () => {
    expect(ctOn('2026-12-21', '1:30 PM').toISOString()).toBe('2026-12-21T19:30:00.000Z')
    expect(ctOn('2026-07-15', '1:30 PM').toISOString()).toBe('2026-07-15T18:30:00.000Z')
    expect(ctOn('2026-12-21', 'soon')).toBeNull()
  })
})

describe('impact card', () => {
  const r = (impact, proposal = null) => ({ input_kind: 'new_fact', new_fact: 'x', request_reads: [], claims: [], stance_updates: [], proposal, impact })
  const llm = (json) => async () => ({ json, usage: null, model: 'f' })
  it('keeps a grounded card, drops one with an invented number, and never promises a change it did not propose', async () => {
    const ok = { symbol: 'NVDA', headline: 'Senate passes chip export package', level: 'watch', relevance_today: 'Could add volatility, but nothing dated for today.', conflicts_with_plan: null, action: 'propose_change', source: 'user' }
    const t = await deskTurn({ day: fixtureDay(), message: 'US Senate Passes AI Chip Export-Control Package', deps: fixtureDeps(llm(r(ok))) })
    expect(t.reply.impact).toMatchObject({ level: 'watch', action: 'hold_steady' })
    const bad = await deskTurn({ day: fixtureDay(), message: 'news', deps: fixtureDeps(llm(r({ ...ok, relevance_today: 'Stocks fall 7.5% on days like this.' }))) })
    expect(bad.reply.impact).toBeNull()
    expect(bad.reply.removed[0]).toMatchObject({ where: 'impact', numbers: [7.5] })
  })
})

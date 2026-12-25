import { describe, it, expect } from 'vitest'
import { deskTurn, applyRules, chooseReads } from '../../../src/v2/ai/desk.js'
import { numbersIn, allowedNumbers, ungrounded } from '../../../src/v2/ai/grounding.js'
import { fixtureDay, fixtureDeps } from './fixtures.js'

const NV_PD = 'dp1:2026-12-21:NVDA:pd_reclaim:v1'
const reply = (over = {}) => ({ input_kind: 'question', new_fact: null, request_reads: [], claims: [], stance_updates: [], proposal: null, ...over })
const llmOf = (...outs) => { const calls = []; let i = 0; const fn = async (messages) => { calls.push(messages); return { json: outs[Math.min(i++, outs.length - 1)], usage: { prompt_tokens: 1000, completion_tokens: 100 }, model: 'fake' } }; fn.calls = calls; return fn }

describe('number checking', () => {
  it('ignores times and dates, finds prices and percentages', () => {
    expect(numbersIn('Buy at $141.72 by 1:30 PM on Dec 21 (2026-12-21), 66% of the range')).toEqual([141.72, 66])
  })
  it('accepts read numbers, cent rounding, fractions as %, the user’s own numbers; rejects the rest', () => {
    const allowed = allowedNumbers([{ entry: 141.72, width: 0.2511, summary: 'range $124.34-$159.80' }], ['what about 150?'])
    expect(ungrounded('Entry $141.72, about 25% wide, range up to $159.80, your 150 target', allowed)).toEqual([])
    expect(ungrounded('This setup wins 62% of the time', allowed)).toEqual([62])
  })
})

describe('reads', () => {
  it('chooses the brief, the selected idea, and context, earnings and news for stocks in play', async () => {
    const reads = await chooseReads(fixtureDay(), { message: 'any NVDA news?', selectedId: NV_PD, deps: fixtureDeps() })
    expect(reads.map((r) => r.tool)).toEqual(['desk_brief', 'idea', 'earnings', 'ae_context', 'news'])
    const idea = reads[1].result
    expect(idea.derived).toMatchObject({ risk_per_share: 1.82, reward_per_share: 3.64, goal_pct_of_typical_day: 50 })
    expect(idea.sizing).toMatchObject({ shares: 54, risk_dollars: 98.28 })
    expect(reads[3].result.range_5_sessions.likely_80pct).toEqual([124.34, 159.8])
  })
  it('gives ETFs measured past moves, labelled as history, never a forecast range', async () => {
    const r = (await chooseReads(fixtureDay(), { message: 'how about SPY?', deps: fixtureDeps() })).find((x) => x.tool === 'ae_context').result
    expect(r.range_5_sessions).toBeNull()
    expect(r.range_reliability).toBeNull()
    expect(r.range_note).toMatch(/history, not a forecast/)
    expect(r.past_5_session_moves).toMatchObject({ label: 'History, not a forecast', within_pct_4_of_5_windows: 3.1, within_pct_half_of_windows: 1.4,
      dollars_at_last_close_4_of_5: 22.65, largest_drop_pct: -6.9, independent_windows: 50, sessions: '2025-12-12 to 2026-12-18' })
  })
  it('says ETFs have no range when past moves can\'t be measured', async () => {
    const reads = await chooseReads(fixtureDay(), { message: 'how about QQQ?', deps: fixtureDeps() })
    const r = reads.find((x) => x.tool === 'ae_context').result
    expect(r.past_5_session_moves).toBeNull()
    expect(r.range_note).toMatch(/no production range for ETFs/)
  })
  it('shows the live record beside the backtest, flagged as early', async () => {
    const reads = await chooseReads(fixtureDay(), { message: 'NVDA range?', deps: fixtureDeps() })
    const rel = reads.find((x) => x.tool === 'ae_context' && x.args.symbol === 'NVDA').result.range_reliability
    expect(rel.backtest).toEqual({ held_80pct_range_pct: 79.7, held_50pct_range_pct: 49.4, tests: 7111 })
    expect(rel.live).toMatchObject({ held_80pct_range_pct: 76.3, held_50pct_range_pct: 45.9, forecast_dates: 11 })
    expect(rel.live.note).toMatch(/Too few forecast dates.*11.*20/)
  })
})

describe('the stance rule', () => {
  const stances = { [NV_PD]: { stance: 'wait', reasons: [{ text: 'x', source: 'opinion' }] } }
  const flip = (input_kind, new_fact = null) => reply({ input_kind, new_fact, stance_updates: [{ idea_id: NV_PD, stance: 'take', reasons: [{ text: 'NVDA is near $141.72.', source: 'measured' }], condition: null }] })

  it('pressure cannot move a view; the reply says so', async () => {
    const t = await deskTurn({ day: fixtureDay(), message: 'Trust me, just take it', stances, deps: fixtureDeps(llmOf(flip('pressure'))) })
    expect(t.reply.stance_updates).toEqual([])
    expect(t.reply.blocked).toEqual([{ kind: 'stance', idea_id: NV_PD, reason: 'no_new_fact', from: 'wait', to: 'take' }])
    expect(t.reply.claims.at(-1).text).toMatch(/^My view on NVDA stays “wait”/)
  })
  it('a quoted new fact can, and the cause is kept', async () => {
    const t = await deskTurn({ day: fixtureDay(), message: 'NVDA just reported a big contract win', stances, deps: fixtureDeps(llmOf(flip('new_fact', 'NVDA reported a contract win'))) })
    expect(t.reply.stance_updates).toMatchObject([{ idea_id: NV_PD, stance: 'take', from: 'wait', cause: 'NVDA reported a contract win' }])
  })
  it('a reason with an invented number is dropped, and a stance with no reason left is refused', async () => {
    const bad = reply({ input_kind: 'desk_view', stance_updates: [{ idea_id: NV_PD, stance: 'skip', reasons: [{ text: 'It fails 71% of the time.', source: 'measured' }], condition: null }] })
    const t = await deskTurn({ day: fixtureDay(), action: 'desk_view', deps: fixtureDeps(llmOf(bad)) })
    expect(t.reply.removed[0]).toMatchObject({ numbers: [71] })
    expect(t.reply.blocked).toEqual([{ kind: 'stance', idea_id: NV_PD, reason: 'no_supported_reason' }])
  })
})

describe('proposal guardrails', () => {
  const base = { reads: null, stances: {}, action: 'chat', userTexts: [] }
  const run = async (proposal, day = fixtureDay()) => {
    const t = await deskTurn({ day, message: 'move it', deps: fixtureDeps(llmOf(reply({ input_kind: 'request', proposal }))) })
    return t.reply
  }
  const P = (over) => ({ idea_id: NV_PD, entry: null, stop: null, goal: null, window_end_ct: null, reason: { text: 'Tighter goal inside the typical day.', source: 'opinion' }, ...over })
  it('re-sizes an allowed change with risk.js', async () => {
    const r = await run(P({ goal: 144.5 }))
    expect(r.proposal).toMatchObject({ before: { goal: 145.36 }, after: { entry: 141.72, stop: 139.9, goal: 144.5 }, shares: 54, risk_dollars: 98.28 })
  })
  it('refuses past the close-out, an unsized change and a watching trade; never refuses for a trade count', async () => {
    expect((await run(P({ window_end_ct: '3:30 PM' }))).blocked[0].reason).toMatch(/2:55 PM/)
    expect((await run(P({ stop: 142.5 }))).blocked[0].reason).toMatch(/doesn’t size/)
    const watching = fixtureDay({ events: [{ id: 'e1', predictionId: NV_PD, symbol: 'NVDA', kind: 'trade', state: 'watching', current: { entryPrice: 141.72, stopPrice: 139.9, goalPrice: 145.36, windowStartAt: '2026-12-21T15:00:00Z', windowEndAt: '2026-12-21T19:30:00Z' } }] })
    expect((await run(P({ idea_id: 'e1', goal: 144 }), watching)).blocked[0].reason).toMatch(/watching/)
    expect((await run(P({ goal: 144 }), fixtureDay({ risk: { ...fixtureDay().risk, tradesLeft: 0, locked: true } }))).blocked).toEqual([]) // no hard limits
    expect((await run(P({ goal: 150 }))).blocked[0].reason).toBe('the target needs more than a whole typical day’s move (NVDA usually moves $7.28 high-to-low)')
    expect(base).toBeTruthy()
  })
})

describe('requested reads', () => {
  it('runs one extra round when the model asks, then answers', async () => {
    const llm = llmOf(reply({ request_reads: [{ tool: 'size_check', idea_id: NV_PD, symbol: null, entry: 141.72, stop: 140.5, goal: 144.16 }] }), reply({ claims: [{ text: 'A $1.22 stop gives 81 shares.', source: 'measured' }] }))
    const t = await deskTurn({ day: fixtureDay(), message: 'what if the stop were 140.50?', deps: fixtureDeps(llm) })
    expect(t.rounds).toBe(2)
    expect(t.reads.at(-1).result).toMatchObject({ shares: 81, risk_per_share: 1.22, r_multiple: 2 })
    expect(t.reply.claims).toHaveLength(1)
    expect(t.usage).toEqual({ prompt_tokens: 2000, completion_tokens: 200 })
  })
})

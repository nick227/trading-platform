// Ask AI, persisted: governor → desk turn → stored turn + views. Off unless V2_AI_ENABLED=true.
import { deskTurn, replyText, REPLY_SCHEMA } from './desk.js'
import { chatJson } from './openai.js'
import { newsFor } from '../marketContext.js'
import { loadDay } from '../dayView.js'
import { alpacaBarsFetcher, pastFiveSessionMoves } from '../chart.js'
import { proposalProblem } from './desk.js'
import { readDeskBrief } from './reads.js'
import { planFromIdea, editBlock, EventError } from '../events.js'
import { loadSharedIexAccess } from '../sharedIex.js'
import { loadWeeklyReview } from '../weeklyReview.js'

const ACTIONS = new Set(['chat', 'desk_view', 'news', 'weekly_review'])
const DEFAULT_WEEKLY_REVIEW_PROMPT = 'Review my week: compare my results when I followed the plan vs. broke rules, and name one habit to focus on next.'

export async function currentStances(prisma, { userId, session }) {
  const rows = await prisma.aiStance.findMany({ where: { userId, session }, orderBy: { createdAt: 'asc' } })
  const out = {}
  for (const r of rows) out[r.ideaId] = { stance: r.stance, reasons: r.reasons, condition: r.condition, cause: r.cause, at: r.createdAt }
  return out
}

export async function thread(prisma, { userId, session }) {
  const turns = await prisma.aiDeskTurn.findMany({ where: { userId, session }, orderBy: { createdAt: 'asc' } })
  return { turns: turns.map((t) => ({ id: t.id, action: t.action, selectedId: t.selectedId, message: t.message, reply: t.reply, at: t.createdAt })), stances: await currentStances(prisma, { userId, session }) }
}

/**
 * deps (injectable for tests): governor, llm(messages, model), fetchContext(symbol, session), fetchNews(symbol), now.
 */
export async function runDeskTurn(prisma, { userId, session, message = '', action = 'chat', selectedId = null, days = 7 }, deps) {
  if (!ACTIONS.has(action)) throw Object.assign(new Error('Unknown action'), { statusCode: 400 })
  const rawText = String(message ?? '').trim().slice(0, 2000)
  const text = action === 'weekly_review' && !rawText ? DEFAULT_WEEKLY_REVIEW_PROMPT : rawText
  if (action === 'chat' && !text) throw Object.assign(new Error('Write a message first'), { statusCode: 400 })
  deps.governor.assertEnabled()
  const now = deps.now?.() ?? new Date()
  const day = await loadDay(prisma, { userId, session, now, sharedIex: await loadSharedIexAccess(prisma, userId) })
  const prior = await prisma.aiDeskTurn.findMany({ where: { userId, session }, orderBy: { createdAt: 'desc' }, take: 6 })
  const history = prior.reverse().filter((t) => t.action === 'chat').map((t) => ({ message: t.message, replyText: replyText(t.reply) }))
  const stances = await currentStances(prisma, { userId, session })
  const reservation = await deps.governor.reserve({ userId, model: deps.governor.model, jobKey: `desk:${session}` })
  let turn
  try {
    turn = await deskTurn({
      day,
      message: text,
      action,
      selectedId,
      days,
      history,
      stances,
      deps: {
        llm: (messages) => deps.llm(messages, deps.governor.model),
        fetchContext: deps.fetchContext,
        fetchNews: deps.fetchNews,
        fetchPastMoves: deps.fetchPastMoves,
        fetchWeeklyReview: deps.fetchWeeklyReview ?? ((d) => loadWeeklyReview(prisma, { userId, days: d ?? days, now })),
      },
    })
  } catch (err) {
    await deps.governor.release(reservation, err?.code ?? 'failed')
    throw Object.assign(new Error(err?.code === 'NO_KEY' ? 'Partner AI isn’t set up yet.' : 'Partner couldn’t answer just now. Try again in a minute.'), { statusCode: 502, cause: err })
  }
  const costCents = await deps.governor.settle(reservation, { usage: turn.usage })
  const saved = await prisma.aiDeskTurn.create({ data: {
    userId, session, action, selectedId, message: text, reply: turn.reply, raw: turn.raw,
    reads: turn.reads.map((r) => ({ tool: r.tool, args: r.args, result: r.result })), model: turn.model, costCents,
  } })
  for (const u of turn.reply.stance_updates) {
    await prisma.aiStance.create({ data: { userId, session, ideaId: u.idea_id, symbol: u.symbol, stance: u.stance, previous: u.from ?? null,
      reasons: u.reasons, condition: u.condition ?? null, cause: u.cause ?? null, turnId: saved.id } })
  }
  return { turn: { id: saved.id, action, selectedId, message: text, reply: turn.reply, at: saved.createdAt }, stances: await currentStances(prisma, { userId, session }), usage: await deps.governor.usage() }
}

let barsFetcher
const dailyBars = () => (barsFetcher === undefined ? (barsFetcher = alpacaBarsFetcher()) : barsFetcher)

export function liveDeps({ governor }) {
  return {
    governor,
    llm: (messages, model) => chatJson({ model, messages, schema: REPLY_SCHEMA }),
    fetchContext: async (symbol, session) => (await import('../../clients/engine.js')).engineClient.getMarketResearchContext(symbol, session),
    fetchNews: (symbol) => newsFor(symbol),
    fetchPastMoves: (symbol, through) => pastFiveSessionMoves({ symbol, through, fetchBars: dailyBars() }),
  }
}

/** "1:30 PM" (Central) on a session date → Date. */
export function ctOn(session, text) {
  const m = /^(\d{1,2}):(\d{2})\s*([AP]M)$/i.exec(String(text ?? '').trim())
  if (!m) return null
  let h = Number(m[1]) % 12
  if (m[3].toUpperCase() === 'PM') h += 12
  const guess = Date.UTC(Number(session.slice(0, 4)), Number(session.slice(5, 7)) - 1, Number(session.slice(8, 10)), h + 6, Number(m[2]))
  const shown = new Date(guess).toLocaleString('en-US', { timeZone: 'America/Chicago', hour: 'numeric', hour12: false })
  return new Date(guess - (Number(shown) % 24 - h) * 3_600_000)
}

/**
 * Apply or ignore a turn's proposal. Apply re-checks it against the day as it is now (the same guardrails),
 * plans the idea if needed, and writes a version authored "ai" with the turn id and the user's approval.
 */
export async function decideProposal(prisma, { userId, turnId, decision, now = new Date() }) {
  const t = await prisma.aiDeskTurn.findUnique({ where: { id: turnId } })
  if (!t || t.userId !== userId) throw Object.assign(new Error('Not found'), { statusCode: 404 })
  const p = t.reply?.proposal
  if (!p) throw Object.assign(new Error('That reply has no proposal'), { statusCode: 400 })
  if (p.status !== 'pending') throw Object.assign(new Error(`Already ${p.status}`), { statusCode: 409 })
  if (decision === 'ignore') {
    const reply = { ...t.reply, proposal: { ...p, status: 'ignored', decidedAt: now.toISOString() } }
    await prisma.aiDeskTurn.update({ where: { id: t.id }, data: { reply } })
    return { proposal: reply.proposal }
  }
  if (decision !== 'apply') throw Object.assign(new Error('decision must be apply or ignore'), { statusCode: 400 })
  const day = await loadDay(prisma, { userId, session: t.session, now, sharedIex: await loadSharedIexAccess(prisma, userId) })
  const brief = readDeskBrief(day)
  const open = new Map([...brief.ideas, ...brief.trades].map((i) => [i.id, i]))
  const asRaw = { idea_id: p.idea_id, entry: p.after.entry, stop: p.after.stop, goal: p.after.goal, window_end_ct: p.after.window_end_ct ?? null }
  let target = open.get(p.idea_id)
  // An idea planned since the proposal: apply to its trade.
  if (!target) {
    const ev = (day.events ?? []).find((e) => e.predictionId === p.idea_id && e.kind === 'trade')
    if (ev) { target = open.get(ev.id); asRaw.idea_id = ev.id }
  }
  const why = proposalProblem(asRaw, { day, open })
  if (why) throw Object.assign(new Error(`Can’t apply it now: ${why}`), { statusCode: 409 })
  const changes = { entryPrice: asRaw.entry, stopPrice: asRaw.stop, goalPrice: asRaw.goal }
  if (asRaw.window_end_ct) changes.windowEndAt = ctOn(t.session, asRaw.window_end_ct)
  try {
    let eventId = target.state === 'idea' ? null : target.id
    if (!eventId) eventId = (await planFromIdea(prisma, { userId, predictionId: target.id, now })).event.id
    const { current } = await editBlock(prisma, { userId, eventId, changes, author: 'ai', note: { proposalTurnId: t.id, approvedBy: 'user', approvedAt: now.toISOString() } })
    const reply = { ...t.reply, proposal: { ...p, status: 'applied', decidedAt: now.toISOString(), eventId, versionId: current.id } }
    await prisma.aiDeskTurn.update({ where: { id: t.id }, data: { reply } })
    return { proposal: reply.proposal, eventId }
  } catch (err) {
    if (err instanceof EventError) throw Object.assign(new Error(`Can’t apply it now: ${err.message}`), { statusCode: 409 })
    throw err
  }
}

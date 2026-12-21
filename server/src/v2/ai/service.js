// Ask AI, persisted: governor → desk turn → stored turn + views. Off unless V2_AI_ENABLED=true.
import { deskTurn, replyText, REPLY_SCHEMA } from './desk.js'
import { chatJson } from './openai.js'
import { newsFor } from '../marketContext.js'
import { loadDay } from '../dayView.js'

const ACTIONS = new Set(['chat', 'desk_view', 'news'])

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
export async function runDeskTurn(prisma, { userId, session, message = '', action = 'chat', selectedId = null }, deps) {
  if (!ACTIONS.has(action)) throw Object.assign(new Error('Unknown action'), { statusCode: 400 })
  const text = String(message ?? '').trim().slice(0, 2000)
  if (action === 'chat' && !text) throw Object.assign(new Error('Write a message first'), { statusCode: 400 })
  deps.governor.assertEnabled()
  const day = await loadDay(prisma, { userId, session, now: deps.now?.() ?? new Date() })
  const prior = await prisma.aiDeskTurn.findMany({ where: { userId, session }, orderBy: { createdAt: 'desc' }, take: 6 })
  const history = prior.reverse().filter((t) => t.action === 'chat').map((t) => ({ message: t.message, replyText: replyText(t.reply) }))
  const stances = await currentStances(prisma, { userId, session })
  const reservation = await deps.governor.reserve({ userId, model: deps.governor.model, jobKey: `desk:${session}` })
  let turn
  try {
    turn = await deskTurn({ day, message: text, action, selectedId, history, stances,
      deps: { llm: (messages) => deps.llm(messages, deps.governor.model), fetchContext: deps.fetchContext, fetchNews: deps.fetchNews } })
  } catch (err) {
    await deps.governor.release(reservation, err?.code ?? 'failed')
    throw Object.assign(new Error(err?.code === 'NO_KEY' ? 'Ask AI isn’t configured' : 'Ask AI couldn’t answer just now — try again'), { statusCode: 502, cause: err })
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

export function liveDeps({ governor }) {
  return {
    governor,
    llm: (messages, model) => chatJson({ model, messages, schema: REPLY_SCHEMA }),
    fetchContext: async (symbol, session) => (await import('../../clients/engine.js')).engineClient.getMarketResearchContext(symbol, session),
    fetchNews: (symbol) => newsFor(symbol),
  }
}

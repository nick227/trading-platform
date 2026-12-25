// The Partner panel's feed: system messages (DeskMessage) and Ask AI turns (AiDeskTurn) in one timeline. System
// messages are written from deskTemplates.js and cost no AI call (event messages: deskEvents.js); AiDeskTurn stays as it was, for the evals.
import { DeskError } from './deskError.js'
import { TEMPLATES, WELCOME_KEY, CHECKLIST_KEY, QA, qaByKey, allowedActions, allowedRows, allowedPreview, checklistSteps } from './deskTemplates.js'
import { thread } from './ai/service.js'
import { deskEventState, deskEvents, emitDeskEvents, renderEvent } from './deskEvents.js'

const SCHEDULED_STATES = ['planned', 'watching', 'in_trade', 'done']
// Cards that need the user to do something while open; the panel groups them above everything else.
const OPEN_ACTION = new Set(['stop_guard', 'loss_lock', 'schwab_reconnect'])
// RiskProfile is created at signup with the defaults; a later save (onboarding or Settings → Risk) is "set".
const SAVED_AFTER_MS = 1000

/** The account facts the checklist ticks off. Four small indexed reads; skipped once the checklist is dismissed. */
export async function checklistFacts(prisma, userId) {
  const [risk, alpaca, scheduled, checkedIn, evening] = await Promise.all([
    prisma.riskProfile.findUnique({ where: { userId } }),
    prisma.brokerConnection.count({ where: { userId, provider: 'alpaca', environment: 'alpaca_paper', status: 'active', revokedAt: null } }),
    prisma.calendarEvent.count({ where: { userId, kind: 'trade', state: { in: SCHEDULED_STATES } } }),
    prisma.calendarEvent.count({ where: { userId, checkInAt: { not: null } } }),
    prisma.sessionRitual.count({ where: { userId, eveningCompletedAt: { not: null } } }),
  ])
  const riskSet = Boolean(risk && risk.updatedAt && risk.createdAt
    && new Date(risk.updatedAt).getTime() - new Date(risk.createdAt).getTime() > SAVED_AFTER_MS)
  return { riskSet, alpacaPaper: alpaca > 0, scheduled: scheduled > 0, reviewed: checkedIn + evening > 0 }
}

/** Retired 2026-12-25 (cockpit lift): kept so the old rows can be recognised and hidden. */
const RETIRED_TEMPLATES = new Set(['welcome', 'getting_started', 'loss_lock'])

/** First visit seeding (retired with the cockpit lift; kept for reference by tests of the templates). */
export async function seed(prisma, userId, rows, now) {
  const have = new Set(rows.map((r) => r.dedupeKey))
  const missing = [
    { key: WELCOME_KEY, templateKey: 'welcome', at: now },
    { key: CHECKLIST_KEY, templateKey: 'getting_started', at: new Date(now.getTime() + 1) },
  ].filter((m) => !have.has(m.key))
  if (!missing.length) return rows
  for (const m of missing) {
    const t = TEMPLATES[m.templateKey]
    try {
      rows.push(await prisma.deskMessage.create({ data: { userId, kind: 'system', templateKey: m.templateKey, dedupeKey: m.key, session: null,
        body: t.body, actions: t.actions, createdAt: m.at } }))
    } catch (err) {
      if (err?.code !== 'P2002') throw err // two tabs seeding at once: the other one won
      const row = await prisma.deskMessage.findUnique({ where: { userId_dedupeKey: { userId, dedupeKey: m.key } } })
      if (row) rows.push(row)
    }
  }
  return rows
}

/** A row as the panel reads it. Copy comes from the template when there is one, so edits reach old rows. */
function present(row, facts, state = null) {
  const base = { type: 'system', id: row.id, templateKey: row.templateKey, at: row.createdAt, dismissible: true }
  if (row.kind === 'event') {
    const m = renderEvent(row, state)
    if (!m) return null
    return m.resolved
      ? { ...base, resolved: true, resolvedText: m.resolvedText, resolvedAt: m.resolvedAt ?? null, title: null, body: null, actions: [] }
      : { ...base, title: m.title, body: m.body, actions: allowedActions(m.actions), open: OPEN_ACTION.has(row.templateKey),
          rows: allowedRows(m.rows), preview: allowedPreview(m.preview), previewLabel: m.preview ? m.previewLabel ?? null : null,
          previewNote: m.preview ? m.previewNote ?? null : null }
  }
  if (row.templateKey === 'getting_started') {
    const steps = checklistSteps(facts ?? {})
    const complete = steps.every((s) => s.done)
    const t = TEMPLATES.getting_started
    return { ...base, title: t.title, body: complete ? t.doneBody : t.body, checklist: steps, complete, actions: [] }
  }
  if (row.templateKey.startsWith('qa.')) {
    const q = qaByKey(row.templateKey.slice(3))
    return { ...base, question: q?.question ?? null, title: null, body: q?.answer ?? row.body, actions: allowedActions(q?.actions ?? row.actions) }
  }
  const t = TEMPLATES[row.templateKey]
  return { ...base, title: t?.title ?? null, body: t?.body ?? row.body, actions: allowedActions(t?.actions ?? row.actions) }
}

/**
 * GET /v2/feed: undismissed system messages for the account (session = null) and for this session, then the
 * session's Ask AI turns, oldest first. Seeds the welcome on first visit.
 */
export async function loadFeed(prisma, { userId, session, now = new Date() }) {
  let rows = await prisma.deskMessage.findMany({ where: { userId, OR: [{ session: null }, { session }] }, orderBy: { createdAt: 'asc' } })
  // Cockpit lift: no welcome or getting-started cards any more (and old ones stay hidden).
  rows = rows.filter((r) => !RETIRED_TEMPLATES.has(r.templateKey))
  const state = await deskEventState(prisma, { userId, session, now })
  rows = await emitDeskEvents(prisma, { userId, rows, events: deskEvents(state) })
  const visible = rows.filter((r) => !r.dismissedAt)
  const facts = visible.some((r) => r.templateKey === 'getting_started') ? await checklistFacts(prisma, userId) : null
  const ai = await thread(prisma, { userId, session })
  const items = [
    ...visible.map((r) => present(r, facts, state)).filter(Boolean),
    ...ai.turns.map((t) => ({ type: 'ai', ...t })),
  ].sort((a, b) => new Date(a.at) - new Date(b.at))
  return { items, stances: ai.stances, questions: QA.map(({ key, question }) => ({ key, question })) }
}

/** POST /v2/feed/qa { key, session }: record a canned answer in the session's feed (asked again: moves to the end). */
export async function askCanned(prisma, { userId, session, key, now = new Date() }) {
  const q = qaByKey(key)
  if (!q) throw new DeskError('Unknown question', 'UNKNOWN_QUESTION', 400)
  const dedupeKey = `qa:${key}:${session}`
  const data = { kind: 'system', templateKey: `qa.${key}`, session, body: q.answer, actions: q.actions, dismissedAt: null, createdAt: now }
  const row = await prisma.deskMessage.upsert({ where: { userId_dedupeKey: { userId, dedupeKey } }, create: { userId, dedupeKey, ...data }, update: data })
  return present(row, null)
}

/** POST /v2/feed/:id/dismiss. Only the owner's own rows. */
export async function dismissMessage(prisma, { userId, id, now = new Date() }) {
  const { count } = await prisma.deskMessage.updateMany({ where: { id, userId }, data: { dismissedAt: now } })
  if (!count) throw new DeskError('Message not found', 'NOT_FOUND', 404)
  return { id, dismissedAt: now }
}

/**
 * The research calendar: one dated view of the public analysts' ledgers. Corporate events and
 * economic releases they are watching, expectations that close (graded by Alpha Engine), theses
 * due for review, open questions due, and outlooks reaching the end of their horizon.
 * Public personalities only; never Research Partner ledgers.
 */
import prisma from '../../loaders/prisma.js'
import { author, visibleHandles } from './publications.js'
import { easternSession } from './ledger.js'
import { PERSONALITY_METHODOLOGIES } from './methodologies.js'

const AGENT = 'platform_agent'
const DAY = 86400000
const shift = (session, days) => new Date(Date.parse(`${session}T12:00:00Z`) + days * DAY).toISOString().slice(0, 10)
const valid = s => /^\d{4}-\d{2}-\d{2}$/.test(String(s ?? ''))
const EVENT = Object.freeze({ earnings: 'corporate', filing: 'corporate', corporate: 'corporate', macro: 'economic', economic: 'economic', scheduled_review: 'expectation' })

export async function researchCalendar({ from = null, to = null, now = new Date() } = {}, { prismaClient = prisma } = {}) {
  const today = easternSession(now)
  const start = valid(from) ? from : shift(today, -14)
  const end = valid(to) && to >= start ? to : shift(start, 104)
  const open = await visibleHandles(prismaClient)
  const handles = Object.keys(PERSONALITY_METHODOLOGIES).filter(h => open.has(h))
  if (!handles.length) return { today, from: start, to: end, items: [] }

  const entries = await prismaClient.researchLedgerEntry.findMany({
    where: { ownerKind: AGENT, ownerId: { in: handles }, kind: { in: ['watch_item', 'thesis', 'question', 'outlook'] } }
  })
  const bodyOf = async e => (await prismaClient.researchLedgerRevision.findFirst({ where: { entryId: e.id, revision: e.currentRevision } }))?.body ?? {}
  const inRange = d => valid(d) && d >= start && d <= end
  const items = []
  const latestOutlook = new Map()

  for (const e of entries) {
    if (e.kind === 'watch_item' && inRange(e.eventDate) && e.status !== 'cancelled') {
      const b = await bodyOf(e)
      items.push({ id: e.id, date: e.eventDate, dateBasis: e.eventDateBasis ?? null, type: EVENT[b.eventType] ?? 'event', title: e.title, symbol: e.symbol,
        author: author(e.ownerId), status: e.status, text: b.expectation ?? null, check: b.check ?? null, grade: b.grade ?? null, outcome: b.outcome ?? null })
    } else if (e.kind === 'thesis' && ['active', 'investigating'].includes(e.status) && inRange(e.dueSession)) {
      const b = await bodyOf(e)
      items.push({ id: e.id, date: e.dueSession, dateBasis: 'scheduled', type: 'thesis_review', title: e.title, symbol: e.symbol, author: author(e.ownerId), status: e.status,
        text: b.statement ?? null, conviction: typeof b.conviction === 'number' ? b.conviction : null })
    } else if (e.kind === 'question' && ['open', 'investigating'].includes(e.status) && inRange(e.dueSession)) {
      const b = await bodyOf(e)
      items.push({ id: e.id, date: e.dueSession, dateBasis: 'scheduled', type: 'investigation', title: e.title, symbol: e.symbol, author: author(e.ownerId), status: e.status,
        text: b.question ?? null })
    } else if (e.kind === 'outlook') {
      const b = await bodyOf(e)
      if (!b.horizon || !inRange(b.coversThrough)) continue
      const k = `${e.ownerId}|${b.horizon}`
      const prev = latestOutlook.get(k)
      if (!prev || e.openedSession > prev.e.openedSession) latestOutlook.set(k, { e, b })
    }
  }
  for (const { e, b } of latestOutlook.values()) {
    items.push({ id: e.id, date: b.coversThrough, dateBasis: 'scheduled', type: 'outlook_revisit', title: e.title, symbol: null, author: author(e.ownerId), status: e.status,
      text: b.stance ?? null, horizon: b.horizon })
  }
  items.sort((a, b) => a.date.localeCompare(b.date) || a.type.localeCompare(b.type) || a.title.localeCompare(b.title))
  return { today, from: start, to: end, items }
}

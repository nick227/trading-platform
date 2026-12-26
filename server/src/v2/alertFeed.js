// Read side of alerts: the user's AlertFire rows since a time, with a plain sentence each.
import { alertSentence } from './alerts.js'
import { orderTicket } from './explain.js'

export async function listAlerts(prisma, { userId, since, limit = 50 }) {
  const sinceAt = since ? new Date(since) : new Date(Date.now() - 12 * 3600_000)
  if (Number.isNaN(sinceAt.getTime())) { const e = new Error('Bad since'); e.statusCode = 400; throw e }
  const events = await prisma.calendarEvent.findMany({ where: { userId, updatedAt: { gte: new Date(sinceAt.getTime() - 24 * 3600_000) } }, select: { id: true, symbol: true, title: true } })
  if (!events.length) return { alerts: [], now: new Date().toISOString() }
  const bySymbol = new Map(events.map((e) => [e.id, e.symbol]))
  const byTitle = new Map(events.map((e) => [e.id, e.title ?? null]))
  const rows = await prisma.alertFire.findMany({
    where: { eventId: { in: [...bySymbol.keys()] }, firedAt: { gt: sinceAt }, feed: { not: 'practice' } }, orderBy: { firedAt: 'asc' }, take: limit,
  })
  const versionIds = [...new Set(rows.map((r) => r.versionId))]
  const versions = versionIds.length ? await prisma.calendarEventVersion.findMany({ where: { id: { in: versionIds } } }) : []
  const vmap = new Map(versions.map((v) => [v.id, v]))
  return {
    now: new Date().toISOString(),
    alerts: rows.map((r) => {
      const v = vmap.get(r.versionId)
      const price = r.price == null ? null : Number(r.price)
      const sym = bySymbol.get(r.eventId) ?? null
      return {
        id: r.id, eventId: r.eventId, symbol: sym, kind: r.kind, price, firedAt: r.firedAt, feed: r.feed,
        sentence: alertSentence(r.kind, { symbol: sym, price, entry: v?.entryPrice, stop: v?.stopPrice, goal: v?.goalPrice, title: byTitle.get(r.eventId), direction: v?.side }),
        ticket: r.kind === 'trigger' && v && !v.sizingInputs?.practiceOnly ? orderTicket({ symbol: sym, kind: 'trade', entry: v.entryPrice, stop: v.stopPrice, goal: v.goalPrice,
          riskCents: v.sizingInputs?.riskCents ?? 10_000, windowStartAt: v.windowStartAt, windowEndAt: v.windowEndAt })?.text ?? null : null,
      }
    }),
  }
}

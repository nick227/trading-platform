// Close-Out payload: buildReconciliationReport from the session's live fills and the connected broker snapshot.
import { buildReconciliationReport } from './reconciliationReport.js'
import { loadBroker } from './dayView.js'

// Exact micro-shares (6 decimal places, matching TradeFill.qty Decimal(18, 6)).
// Avoids rounding legitimate fractional holdings down to zero or inflating them to whole shares.
const QTY_SCALE = 1_000_000
const cents = (dollars) => Math.round(Number(dollars) * 100)
const microShares = (qty) => {
  const n = Number(qty)
  if (!Number.isFinite(n) || n <= 0) return 0
  return Math.round(n * QTY_SCALE)
}

function plannedEvent(event) {
  const entry = event.versions?.[0]?.entryPrice
  return {
    id: event.id,
    origin: event.origin,
    ...(entry == null ? {} : { entryPriceCents: cents(entry) }),
  }
}

function reportFill(fill, symbol) {
  return {
    eventId: fill.eventId,
    symbol,
    side: fill.side,
    qty: microShares(fill.qty),
    priceCents: cents(fill.price),
    filledAt: fill.filledAt,
    supersededById: fill.supersededById ?? null,
  }
}

/** Inactive / missing connection → { connected: false, report: null }. Otherwise the pure report. */
export async function eveningReconciliation(prisma, { userId, session }) {
  const broker = await loadBroker(prisma, { userId })
  if (!broker.connected) return { connected: false, report: null }
  const fills = await prisma.tradeFill.findMany({
    where: { userId, session, supersededById: null },
    orderBy: { filledAt: 'asc' },
  })
  const ids = [...new Set(fills.map((f) => f.eventId))]
  const events = ids.length
    ? await prisma.calendarEvent.findMany({
      where: { id: { in: ids }, userId },
      include: { versions: { orderBy: { version: 'desc' }, take: 1 } },
    })
    : []
  const byId = new Map(events.map((e) => [e.id, e]))
  const plannedEvents = events.map(plannedEvent)
  const validFills = fills.filter((f) => byId.get(f.eventId)?.symbol && microShares(f.qty) > 0)
  const mapped = validFills.map((f) => reportFill(f, byId.get(f.eventId).symbol))
  const brokerFills = mapped.filter((_, i) => validFills[i].source === 'broker')
  const brokerRealizedPnlCents = buildReconciliationReport({ plannedEvents, fills: brokerFills, qtyScale: QTY_SCALE }).deskRealizedPnlCents
  const brokerOpenSymbols = broker.positions.filter((p) => Number(p.qty) !== 0).map((p) => p.symbol)
  return {
    connected: true,
    report: buildReconciliationReport({ plannedEvents, fills: mapped, brokerRealizedPnlCents, brokerOpenSymbols, qtyScale: QTY_SCALE }),
  }
}

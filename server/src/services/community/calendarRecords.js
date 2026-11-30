/** Recorded simulated activity for one calendar month. Caller already excluded brokerage and viewer rows. */
export function recordCalendarActivity(days, { fills, events, sessions, botName, partnerName, etDate, push }) {
  for (const fill of fills) {
    const date = etDate(fill.filledAt)
    const day = days.get(date)
    if (!day) continue
    day.activity.fills += 1
    push(date, day.items, {
      kind: 'fill',
      at: fill.filledAt,
      botId: fill.botId,
      botName: botName.get(fill.botId) ?? null,
      label: `${String(fill.direction).toLowerCase() === 'buy' ? 'Bought' : 'Sold'} ${Number(fill.filledQuantity)} ${String(fill.ticker).toUpperCase()}`,
      price: Number(fill.filledPrice)
    })
  }
  for (const event of events) {
    const date = etDate(event.createdAt)
    const day = days.get(date)
    if (!day) continue
    const hold = event.type === 'execution_blocked_by_risk'
    if (hold) day.activity.riskHolds += 1
    else day.activity.decisions += 1
    push(date, day.items, {
      kind: hold ? 'risk_hold' : 'decision',
      at: event.createdAt,
      botId: event.botId,
      botName: botName.get(event.botId) ?? null,
      label: hold ? 'Risk check held a trade' : String(event.detail ?? 'Decision').slice(0, 140)
    })
  }
  for (const session of sessions) {
    const queued = session.status === 'queued'
    const date = etDate(queued ? session.createdAt : session.completedAt)
    const day = days.get(date)
    if (!day) continue
    const agentName = partnerName.get(session.partnerId) ?? null
    if (queued) {
      push(date, day.items, {
        kind: 'research_queued',
        at: session.createdAt,
        agentName,
        label: `Research queued: ${String(session.question).slice(0, 110)}`
      })
    } else {
      day.activity.research += 1
      push(date, day.items, {
        kind: 'research',
        at: session.completedAt,
        agentName,
        sessionId: session.id,
        partnerId: session.partnerId,
        label: `Research completed: ${String(session.question).slice(0, 110)}`
      })
    }
  }
}

const SESSION_DATE = /^\d{4}-\d{2}-\d{2}$/

function sessionOf(event) {
  const session = event.metadata?.asOfSession || event.metadata?.session
  return typeof session === 'string' && SESSION_DATE.test(session) ? session : null
}

function evidenceLines(event) {
  const evidence = event.metadata?.evidence
  return Array.isArray(evidence) ? evidence.map(item => String(item)).filter(Boolean) : []
}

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
    const detail = String(event.detail ?? '')
    if (detail.startsWith('[Pipeline:')) continue
    const session = sessionOf(event)
    const date = session || etDate(event.createdAt)
    const day = days.get(date)
    if (!day) continue
    const hold = event.type === 'execution_blocked_by_risk'
    if (hold) day.activity.riskHolds += 1
    else day.activity.decisions += 1
    const lines = evidenceLines(event)
    push(date, day.items, {
      kind: hold ? 'risk_hold' : 'decision',
      at: session ? `${session}T21:00:00.000Z` : event.createdAt,
      botId: event.botId,
      botName: botName.get(event.botId) ?? null,
      label: hold ? 'Risk check held a trade' : detail.slice(0, 180),
      ...(lines.length ? { evidence: lines } : {})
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

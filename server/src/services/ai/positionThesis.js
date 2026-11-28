/**
 * One thesis per simulated position, read from stored decisions and fills.
 * Pause does not close a position and this does not call a model.
 */

function researchEvents(events) {
  return events.map(event => {
    if (event?.asOfSession && Array.isArray(event.decisions)) return event
    const decision = event?.metadata?.researchBundle?.decision || event?.metadata?.decision
    if (!decision?.asOfSession || !Array.isArray(decision.decisions)) return null
    return {
      id: event.id,
      asOfSession: decision.asOfSession,
      decisions: decision.decisions,
      evidenceReferences: event.metadata?.researchBundle?.evidenceReferences || []
    }
  }).filter(Boolean)
}

function findDecision(events, symbol, action, beforeSession) {
  const ordered = events
    .filter(event => event.asOfSession < beforeSession)
    .sort((a, b) => b.asOfSession.localeCompare(a.asOfSession) || String(b.id).localeCompare(String(a.id)))
  for (const event of ordered) {
    const row = event.decisions.find(decision => decision.symbol === symbol && decision.action === action)
    if (row) return { event, row }
  }
  return null
}

function referenceKey(references) {
  return JSON.stringify((references || []).map(reference =>
    `${reference.source}:${reference.sourceItemId}:${reference.asOf}`).sort())
}

function evidenceChanges(events, position, closeSession) {
  const seen = new Set([referenceKey(position.evidenceReferences)])
  return events
    .filter(event => event.asOfSession > position.openDecisionSession &&
      (!closeSession || event.asOfSession < closeSession))
    .filter(event => event.decisions.some(decision => decision.symbol === position.symbol))
    .sort((a, b) => a.asOfSession.localeCompare(b.asOfSession) || String(a.id).localeCompare(String(b.id)))
    .flatMap(event => {
      const key = referenceKey(event.evidenceReferences)
      if (seen.has(key)) return []
      seen.add(key)
      return [{
        session: event.asOfSession,
        researchEventId: event.id,
        evidenceReferences: event.evidenceReferences
      }]
    })
}

function present(position) {
  return {
    id: position.id,
    symbol: position.symbol,
    status: position.status,
    paused: position.paused,
    openSession: position.openSession,
    openFillId: position.openFillId,
    openReason: position.openReason,
    openResearchEventId: position.openResearchEventId,
    evidenceReferences: position.evidenceReferences,
    evidenceChanges: position.evidenceChanges,
    closeSession: position.closeSession,
    closeReason: position.closeReason,
    closeFillId: position.closeFillId,
    whyOpen: position.openReason,
    whyClosed: position.status === 'closed' ? position.closeReason : null
  }
}

function normalizedFills(fills) {
  return fills.map(fill => ({
    id: fill.id,
    symbol: fill.ticker || fill.symbol,
    action: String(fill.direction || fill.action || '').toLowerCase(),
    session: typeof fill.simSession === 'string' ? fill.simSession : null,
    quantity: Number(fill.filledQuantity ?? fill.quantity)
  })).filter(fill => fill.id && fill.symbol && fill.session &&
    ['buy', 'sell'].includes(fill.action) && Number.isFinite(fill.quantity) && fill.quantity > 0)
    .sort((a, b) => a.session.localeCompare(b.session) || String(a.id).localeCompare(String(b.id)))
}

export function buildPositionTheses({ researchEvents: rawEvents = [], fills = [], paused = false } = {}) {
  const events = researchEvents(rawEvents)
  const open = new Map()
  const records = []

  for (const fill of normalizedFills(fills)) {
    if (fill.action === 'buy') {
      let position = open.get(fill.symbol)
      if (!position) {
        const opening = findDecision(events, fill.symbol, 'BUY', fill.session)
        position = {
          id: `${fill.symbol}:${fill.id}`,
          symbol: fill.symbol,
          status: 'open',
          paused: Boolean(paused),
          openSession: fill.session,
          openFillId: fill.id,
          openReason: opening?.row.thesis || null,
          openResearchEventId: opening?.event.id || null,
          openDecisionSession: opening?.event.asOfSession || '',
          evidenceReferences: opening?.event.evidenceReferences || [],
          closeSession: null,
          closeReason: null,
          closeFillId: null,
          quantity: 0
        }
        open.set(fill.symbol, position)
      }
      position.quantity += fill.quantity
      continue
    }
    const position = open.get(fill.symbol)
    if (!position) continue
    position.quantity -= fill.quantity
    if (position.quantity > 1e-8) continue
    const closing = findDecision(events, fill.symbol, 'SELL', fill.session)
    position.status = 'closed'
    position.closeSession = fill.session
    position.closeFillId = fill.id
    position.closeReason = closing?.row.thesis || null
    position.evidenceChanges = evidenceChanges(events, position, fill.session)
    records.push(present(position))
    open.delete(fill.symbol)
  }

  for (const position of open.values()) {
    position.evidenceChanges = evidenceChanges(events, position, null)
    records.push(present(position))
  }

  return records.sort((a, b) => a.openSession.localeCompare(b.openSession) || a.symbol.localeCompare(b.symbol))
}

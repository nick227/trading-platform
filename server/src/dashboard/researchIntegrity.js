import { presentQuote } from '../services/quotePresentation.js'

const SESSION_RE = /^\d{4}-\d{2}-\d{2}$/

/**
 * End of the US exchange session (21:00 UTC / 16:00-17:00 ET) for prospective checks,
 * or 23:59:59.999Z when comparing calendar-day publication cutoffs.
 */
export function sessionCutoffUtc(sessionDate) {
  if (!SESSION_RE.test(String(sessionDate ?? ''))) return null
  return new Date(`${sessionDate}T23:59:59.999Z`)
}

/**
 * Classify whether a research entry's original revision (revision 1) was actually
 * published on or before the session it covers. Never classifies retrospective/backfilled
 * records as prospective predictions.
 */
export function classifyPublicationTiming(entry, targetSession) {
  const rev1 = (entry?.revisions ?? []).find(r => r.revision === 1) ?? null
  const publishedAt = rev1?.createdAt ?? entry?.createdAt ?? null
  const cutoff = sessionCutoffUtc(targetSession)
  if (!publishedAt || !cutoff) {
    return { isProspective: false, timing: 'unknown', publishedAt: null }
  }
  const pubMs = new Date(publishedAt).getTime()
  const opened = entry?.openedSession ?? rev1?.session ?? null
  // A record is prospective for targetSession only if it was created by targetSession's cutoff
  // AND its openedSession is not after targetSession.
  const createdInTime = Number.isFinite(pubMs) && pubMs <= cutoff.getTime()
  const sessionMatches = !opened || opened <= targetSession
  if (createdInTime && sessionMatches) {
    return { isProspective: true, timing: 'prospective', publishedAt: new Date(pubMs).toISOString() }
  }
  return { isProspective: false, timing: 'retrospective', publishedAt: new Date(pubMs).toISOString() }
}

/**
 * Extract immutable original expectation (revision 1) and deterministic assessment
 * without rewriting earlier expectations.
 */
export function extractExpectationRecord(entry) {
  const revisions = [...(entry?.revisions ?? [])].sort((a, b) => a.revision - b.revision)
  const rev1 = revisions.find(r => r.revision === 1) ?? revisions[0] ?? null
  const latest = revisions.at(-1) ?? rev1
  const origBody = rev1?.body ?? {}
  const latestBody = latest?.body ?? {}
  const timing = classifyPublicationTiming(entry, entry?.openedSession ?? rev1?.session)

  let assessmentStatus = 'pending'
  if (entry?.status === 'reviewed' || latestBody.grade != null || latestBody.expectationMet != null) {
    const met = latestBody.expectationMet ?? latestBody.grade?.passed ?? null
    if (met === true) assessmentStatus = 'supported'
    else if (met === false) assessmentStatus = 'not_supported'
    else assessmentStatus = 'inconclusive'
  }

  return {
    id: entry.id,
    kind: entry.kind,
    title: entry.title,
    symbol: entry.symbol ?? null,
    ownerId: entry.ownerId,
    openedSession: entry.openedSession,
    closedSession: entry.closedSession ?? null,
    dueSession: entry.dueSession ?? entry.eventDate ?? null,
    isProspective: timing.isProspective,
    publicationTiming: timing.timing,
    publishedAt: timing.publishedAt,
    original: {
      revision: rev1?.revision ?? 1,
      stance: origBody.stance ?? null,
      expectation: origBody.expectation ?? origBody.expectations?.[0]?.statement ?? origBody.claim ?? null,
      check: origBody.expectations?.[0]?.check ?? null,
      horizon: origBody.horizon ?? null
    },
    assessment: {
      status: assessmentStatus,
      outcome: latestBody.outcome ?? null,
      grade: latestBody.grade ?? null,
      isDeterministic: Boolean(latestBody.grade || entry?.status === 'reviewed')
    }
  }
}

/**
 * Summarize LiveQuote rows with honest freshness & priceKind (never claiming live ticks
 * when only daily_close / 1d_close rows exist).
 */
export function summarizeMarketQuotes(rows = [], now = Date.now()) {
  const items = rows.map(row => presentQuote(row, now))
  const hasIntraday = items.some(q => q.priceKind !== '1d_close' && q.priceKind !== 'daily_close' && q.freshness === 'live')
  return {
    quotes: items,
    granularity: hasIntraday ? 'intraday' : 'daily_close',
    asOf: items.map(q => q.observedAt).filter(Boolean).sort().at(-1) ?? null
  }
}

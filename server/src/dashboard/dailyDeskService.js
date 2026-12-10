import prisma from '../loaders/prisma.js'
import { engineClient } from '../clients/engine.js'
import { getPersonalityByHandle } from '../services/community/personalityRoster.js'
import { getExpectedCompletedExchangeSession } from '../utils/marketCalendar.js'
import {
  classifyPublicationTiming,
  extractExpectationRecord,
  sessionCutoffUtc,
  summarizeMarketQuotes
} from './researchIntegrity.js'
import { buildSetupResearchMap, evaluateSessionsDailySetups } from './setupResearch.js'
import { clip } from './nightlyDigest.js'

const BENCHMARKS = ['SPY', 'QQQ', 'IWM']

function plainRegime(regime) {
  if (!regime) return null
  return regime === 'risk_on' ? 'constructive trend' : 'cautious (risk-off)'
}

function pctText(frac) {
  if (frac == null || !Number.isFinite(Number(frac))) return null
  const pct = Number(frac) * 100
  return `${pct >= 0 ? '+' : '−'}${Math.abs(pct).toFixed(2)}%`
}

function buildHeadline({ close, prevClose, regime, sma20, sma200, primaryOutlook }) {
  if (primaryOutlook?.title && !/^Outlook\s+\d{4}-\d{2}-\d{2}$/i.test(primaryOutlook.title)) {
    return primaryOutlook.title
  }
  const change = close != null && prevClose ? (close - prevClose) / prevClose : null
  if (change != null) {
    if (change > 0.001 && close < (sma200 ?? Infinity)) {
      return 'Markets recover slightly, though key trend averages remain overhead'
    }
    if (change > 0.001) {
      return 'Markets advance as upward trend holds'
    }
    if (change < -0.001 && regime === 'risk_off') {
      return 'Market weakness deepens below key trend averages'
    }
    if (change < -0.001) {
      return 'Markets pull back while longer-term trend holds'
    }
  }
  if (close != null && sma20 != null && sma200 != null) {
    return close < sma20 && close < sma200
      ? 'Markets remain below short- and long-term trend averages'
      : 'Markets hold above key trend averages'
  }
  return 'Morning market research and trend assessment'
}

function sessionEditorialHeadline({ close, prevClose, qqq1d, xlk1d, regime }) {
  const change = close != null && prevClose ? (close - prevClose) / prevClose : null
  if (change != null && change > 0.001) {
    return 'Market recovers following prior weakness'
  }
  if (xlk1d != null && Number(xlk1d) < -0.02) {
    return 'Technology stocks lead market decline'
  }
  if (change != null && change < -0.001) {
    return 'Market weakness intensifies'
  }
  if (qqq1d != null && Number(qqq1d) < -0.015) {
    return 'Growth and technology stocks weigh on the index'
  }
  return regime === 'risk_on' ? 'Constructive trend continues' : 'Cautious trading below trend'
}

function buildMorningBriefing({ date, latestContext, prevContext, latestRegime, activeOutlooks, findings, watchItems }) {
  const ctx = latestContext ?? null
  const close = ctx?.regime?.close ?? latestRegime?.priceClose ?? null
  const prevClose = prevContext?.regime?.close ?? null
  const regime = ctx?.regime?.regime ?? latestRegime?.regime ?? null
  const sma20 = ctx?.regime?.sma20 ?? latestRegime?.sma20 ?? null
  const sma200 = ctx?.regime?.sma200 ?? latestRegime?.sma200 ?? null

  const primaryOutlook = activeOutlooks[0] ?? null
  const headline = buildHeadline({ close, prevClose, regime, sma20, sma200, primaryOutlook })

  const changeFrac = close != null && prevClose ? (close - prevClose) / prevClose : null
  const changeStr = changeFrac != null ? pctText(changeFrac) : null

  const messages = []

  if (changeFrac != null) {
    if (changeFrac > 0.001 && sma200 != null && close < sma200) {
      messages.push({
        id: 'market-posture',
        headline: 'Market recovery remains limited',
        body: `SPY gained ${changeStr.replace('+', '')} yesterday but remains below its recent 20-day and 200-day price averages.`
      })
    } else if (changeFrac > 0.001) {
      messages.push({
        id: 'market-posture',
        headline: 'Upward trend holds',
        body: `SPY gained ${changeStr.replace('+', '')} yesterday and remains above its recent price averages.`
      })
    } else {
      messages.push({
        id: 'market-posture',
        headline: 'Market weakness continues',
        body: `SPY moved ${changeStr} yesterday and remains below its recent price averages.`
      })
    }
  } else if (close != null) {
    messages.push({
      id: 'market-posture',
      headline: regime === 'risk_on' ? 'Constructive trend continues' : 'Market remains cautious',
      body: `SPY closed at $${Number(close).toFixed(2)}, ${sma200 != null && close < sma200 ? 'below' : 'near'} its recent price averages.`
    })
  }

  if (primaryOutlook) {
    messages.push({
      id: 'active-outlook',
      headline: primaryOutlook.title || 'Active expectation',
      body: primaryOutlook.original.expectation ?? primaryOutlook.original.stance ?? ''
    })
  }

  if (ctx?.analogs?.summary) {
    messages.push({
      id: 'historical-volatility',
      headline: 'Larger price swings',
      body: 'Similar historical markets experienced wider price movements than usual over the following five days.'
    })
  }

  messages.push({
    id: 'direction-evidence',
    headline: 'No clear direction',
    body: 'Historical research has not established whether prices are more likely to rise or fall under these conditions.'
  })

  return {
    sessionDate: date,
    headline,
    messages: messages.filter(m => m.body),
    whatHappened: messages[0]?.body ?? '',
    whatWeStudy: messages[1]?.body ?? '',
    evidenceSummary: messages.at(-1)?.body ?? '',
    activeOutlook: primaryOutlook,
    findings: findings.slice(0, 4),
    upcomingWatches: watchItems.slice(0, 4)
  }
}

export async function readDailyDesk({
  date = null,
  prismaClient = prisma,
  engine = engineClient,
  now = new Date()
} = {}) {
  const targetDate = date && /^\d{4}-\d{2}-\d{2}$/.test(date)
    ? date
    : getExpectedCompletedExchangeSession(now)
  const cutoff = sessionCutoffUtc(targetDate) ?? now
  const startDt = new Date(`${targetDate}T00:00:00.000Z`)
  startDt.setUTCDate(startDt.getUTCDate() - 400)
  const barsStartDate = startDt.toISOString().slice(0, 10)

  const [quoteRows, regimeRows, ledgerRows, evidenceCounts, aeSessionsRes, dailyBarsRes] = await Promise.all([
    prismaClient.liveQuote.findMany({ where: { ticker: { in: BENCHMARKS } } }).catch(() => []),
    prismaClient.marketRegime.findMany({
      where: { symbol: 'SPY', asOf: { lte: cutoff } },
      orderBy: { asOf: 'desc' },
      take: 6
    }).catch(() => []),
    prismaClient.researchLedgerEntry.findMany({
      where: {
        ownerKind: 'platform_agent',
        kind: { in: ['outlook', 'finding', 'watch_item'] },
        createdAt: { lte: cutoff }
      },
      orderBy: { createdAt: 'desc' },
      take: 40,
      include: { revisions: { orderBy: { revision: 'asc' } } }
    }).catch(() => []),
    prismaClient.researchLedgerEvidence.groupBy({
      by: ['evidenceClass'],
      _count: true
    }).catch(() => []),
    engine.getSessions({ limit: 5 }).catch(() => null),
    typeof engine.getDailyBars === 'function'
      ? engine.getDailyBars('SPY', barsStartDate, targetDate).catch(() => null)
      : Promise.resolve(null)
  ])

  const market = summarizeMarketQuotes(quoteRows, now.getTime())
  const latestRegime = regimeRows[0] ?? null

  const outlooks = ledgerRows
    .filter(r => r.kind === 'outlook' && r.status === 'published')
    .map(extractExpectationRecord)

  const findings = ledgerRows
    .filter(r => r.kind === 'finding' && r.status === 'published')
    .map(entry => {
      const rev = entry.revisions.at(-1)
      const timing = classifyPublicationTiming(entry, entry.openedSession)
      const author = getPersonalityByHandle(entry.ownerId)?.name ?? entry.ownerId
      return {
        id: entry.id,
        title: entry.title,
        symbol: entry.symbol ?? null,
        author,
        openedSession: entry.openedSession,
        publishedAt: timing.publishedAt,
        isProspective: timing.isProspective,
        summary: clip(rev?.body?.claim ?? rev?.body?.summary ?? '', 260),
        href: `/research/${entry.id}`
      }
    })

  const watches = ledgerRows
    .filter(r => r.kind === 'watch_item')
    .map(extractExpectationRecord)

  const upcomingWatches = watches.filter(w => w.assessment.status === 'pending' && (!w.dueSession || w.dueSession >= targetDate))

  const aeSessions = (aeSessionsRes?.sessions ?? [])
    .filter(s => s.session <= targetDate)
    .slice(0, 4)

  const contextEntries = await Promise.all(
    aeSessions.map(async s => {
      const ctx = await engine.getMarketResearchContext('SPY', s.session).catch(() => null)
      return [s.session, ctx]
    })
  )
  const contextBySession = new Map(contextEntries)
  const latestSessionKey = aeSessions[0]?.session ?? targetDate
  const prevSessionKey = aeSessions[1]?.session ?? null
  const latestContext = contextBySession.get(latestSessionKey) ?? null
  const prevContext = prevSessionKey ? (contextBySession.get(prevSessionKey) ?? null) : null

  if (latestContext?.regime?.close != null) {
    const spyIdx = market.quotes.findIndex(q => q.symbol === 'SPY')
    const spyDate = spyIdx >= 0 && market.quotes[spyIdx].observedAt
      ? market.quotes[spyIdx].observedAt.slice(0, 10)
      : null
    if (spyIdx >= 0 && (!spyDate || spyDate < latestSessionKey)) {
      market.quotes[spyIdx] = {
        ...market.quotes[spyIdx],
        price: latestContext.regime.close,
        observedAt: `${latestSessionKey}T00:00:00.000Z`
      }
      market.asOf = `${latestSessionKey}T00:00:00.000Z`
    }
  }

  const morning = buildMorningBriefing({
    date: targetDate,
    latestContext,
    prevContext,
    latestRegime,
    activeOutlooks: outlooks,
    findings,
    watchItems: upcomingWatches
  })

  const rawBars = dailyBarsRes?.bars ?? dailyBarsRes
  // Alpha Engine daily bars carry no ingestion timestamp, so completeness is decided by the
  // exchange calendar: a session's bar is only used once that session has closed.
  const lastCompleted = getExpectedCompletedExchangeSession(now)
  const dataDate = lastCompleted && lastCompleted < targetDate ? lastCompleted : targetDate
  const setupResearch = buildSetupResearchMap(rawBars, dataDate)
  const sessionSetups = evaluateSessionsDailySetups(rawBars, aeSessions.map(s => s.session), dataDate)

  const history = aeSessions.map((s, idx) => {
    const ctx = contextBySession.get(s.session) ?? null
    const nextOlder = aeSessions[idx + 1] ? contextBySession.get(aeSessions[idx + 1].session) : null
    const reg = regimeRows.find(r => new Date(r.asOf).toISOString().slice(0, 10) === s.session) ?? null
    const close = ctx?.regime?.close ?? reg?.priceClose ?? null
    const prevClose = nextOlder?.regime?.close ?? null
    const changeFrac = close != null && prevClose ? (close - prevClose) / prevClose : null
    const regime = ctx?.regime?.regime ?? reg?.regime ?? null
    const expectations = [...outlooks, ...watches].filter(
      item => item.isProspective && (item.openedSession === s.session || item.dueSession === s.session)
    )
    const setupChecks = sessionSetups.get(s.session) ?? null
    return {
      session: s.session,
      status: s.status,
      close,
      changePct: pctText(changeFrac),
      regime,
      setupChecks,
      editorialHeadline: sessionEditorialHeadline({
        close,
        prevClose,
        qqq1d: ctx?.benchmarks?.QQQ?.return_1d,
        xlk1d: ctx?.benchmarks?.XLK?.return_1d,
        regime
      }),
      summary: ctx?.summary ?? (reg ? `SPY closed at $${Number(reg.priceClose).toFixed(2)} (${plainRegime(reg.regime)}).` : null),
      analogSummary: ctx?.analogs?.summary ?? null,
      outcomesScored: s.headline?.outcomes_scored ?? null,
      expectations
    }
  })

  return {
    date: targetDate,
    market,
    morning,
    setupResearch,
    evidenceCounts: evidenceCounts.map(e => ({ evidenceClass: e.evidenceClass ?? 'unclassified', count: e._count })),
    history
  }
}

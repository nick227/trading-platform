// Operational Risk Score Service
// Measures if the system can execute safely right now

// Real schema: executions (not a 'trade' model), BotEventType enum values, LiveQuote.
const PENDING_EXECUTION_STATUSES = ['queued', 'processing']
const ERROR_EVENT_TYPES = ['error_occurred', 'strategy_error', 'execution_failed', 'risk_evaluation_failed']
import prisma from '../../db/prisma.js'

const EASTERN_DTF = new Intl.DateTimeFormat('en-US', {
  timeZone: 'America/New_York',
  weekday: 'short',
  hour: '2-digit',
  minute: '2-digit',
  hour12: false
})

function getEasternClock(now = new Date()) {
  const parts = EASTERN_DTF.formatToParts(now)
  let weekday = ''
  let hour = 0
  let minute = 0
  for (const p of parts) {
    if (p.type === 'weekday') weekday = p.value
    else if (p.type === 'hour') hour = Number(p.value) % 24
    else if (p.type === 'minute') minute = Number(p.value)
  }
  const isWeekend = weekday === 'Sat' || weekday === 'Sun'
  const timeInMinutes = hour * 60 + minute
  return { isWeekend, timeInMinutes }
}

export class OperationalRiskService {
  constructor() {
    this.thresholds = {
      quoteFreshnessMax: 10000, // 10 seconds
      dbLatencyMax: 1000, // 1 second
      queueBacklogMax: 50,
      recentErrorMax: 5 // errors in last 5 minutes
    }

    this.penalties = {
      brokerDown: 60,
      staleQuotes: 25,
      recentOrderFailures: 20,
      dbLatencyHigh: 15,
      queueBacklog: 10,
      clockUncertainty: 5
    }

    this.healthCache = new Map()
    this.cacheTtl = 5000 // 5 seconds
  }

  // Calculate operational risk score (0-100)
  async calculateOperationalRisk(portfolioId) {
    try {
      const cacheKey = `ops_risk_${portfolioId}`
      const cached = this.healthCache.get(cacheKey)

      if (cached && Date.now() - cached.timestamp < this.cacheTtl) {
        return cached.data
      }

      const [brokerHealth, quoteFreshness, dbLatency, queueBacklog, recentErrors] = await Promise.all([
        this.scoreBrokerHealth(portfolioId),
        this.scoreQuoteFreshness(portfolioId),
        this.scoreDbLatency(),
        this.scoreQueueBacklog(),
        this.scoreRecentErrors(portfolioId)
      ])
      const scores = {
        brokerHealth,
        quoteFreshness,
        dbLatency,
        queueBacklog,
        recentErrors,
        clockCertainty: this.scoreClockCertainty()
      }

      // Start at 100, subtract penalties
      let score = 100
      score -= scores.brokerHealth.penalty
      score -= scores.quoteFreshness.penalty
      score -= scores.dbLatency.penalty
      score -= scores.queueBacklog.penalty
      score -= scores.recentErrors.penalty
      score -= scores.clockCertainty.penalty

      // Correlated-failure cap: if broker is down, cap penalties from related failures
      // Broker outage causes: failed orders, queue backlog, recent errors - count once
      if (scores.brokerHealth.status === 'down') {
        const brokerRelatedPenalties = 
          scores.queueBacklog.penalty + 
          scores.recentErrors.penalty
        // Cap broker-related penalties to brokerDown penalty
        const maxBrokerPenalty = this.penalties.brokerDown
        if (brokerRelatedPenalties > maxBrokerPenalty) {
          // Refund excess penalties
          score += (brokerRelatedPenalties - maxBrokerPenalty)
        }
      }

      score = Math.max(0, score) // Ensure non-negative

      const result = {
        score: Math.round(score),
        label: this.getLabel(score),
        breakdown: scores,
        recommendation: this.getRecommendation(score),
        details: {
          lastQuoteUpdate: quoteFreshness.updatedAt ?? null,
          quoteAge: quoteFreshness.age ?? null,
          failedOrdersLast5min: brokerHealth.failedOrders ?? 0,
          errorEventsLast5min: recentErrors.count ?? 0,
          pendingQueueSize: queueBacklog.count ?? 0,
          currentTime: new Date(),
          isMarketHours: scores.clockCertainty.status === 'market_hours'
        }
      }

      if (this.healthCache.size >= 200) {
        const oldestKey = this.healthCache.keys().next().value
        if (oldestKey !== undefined) this.healthCache.delete(oldestKey)
      }
      this.healthCache.set(cacheKey, { data: result, timestamp: Date.now() })
      return result

    } catch (error) {
      console.error('Failed to calculate operational risk:', error)
      return {
        score: 0,
        label: 'weak',
        breakdown: {},
        recommendation: 'pause_auto_trading',
        error: error.message
      }
    }
  }

  // Score broker health (0-100, penalty to subtract)
  async scoreBrokerHealth(portfolioId) {
    try {
      // Check recent order failures
      const fiveMinutesAgo = new Date(Date.now() - 5 * 60 * 1000)
      
      const failedOrders = await prisma.execution.count({
        where: {
          portfolioId,
          status: 'failed',
          createdAt: { gte: fiveMinutesAgo }
        }
      })

      if (failedOrders >= 3) {
        return { score: 0, penalty: this.penalties.brokerDown, status: 'down', failedOrders }
      }

      if (failedOrders >= 1) {
        return { score: 40, penalty: this.penalties.recentOrderFailures, status: 'degraded', failedOrders }
      }

      return { score: 100, penalty: 0, status: 'healthy', failedOrders }

    } catch (error) {
      console.error('Failed to score broker health:', error)
      return { score: 50, penalty: 30, status: 'unknown' }
    }
  }

  // Score quote freshness (0-100, penalty to subtract)
  async scoreQuoteFreshness(portfolioId) {
    try {
      // Most recent quote written by the worker's quote sync (live stream or replay feed)
      const latest = await prisma.liveQuote.findFirst({ orderBy: { updatedAt: 'desc' }, select: { updatedAt: true } })

      if (!latest?.updatedAt) {
        return { score: 50, penalty: 15, status: 'no_quotes' }
      }

      const freshness = Date.now() - latest.updatedAt.getTime()

      if (freshness > this.thresholds.quoteFreshnessMax) {
        return { score: 20, penalty: this.penalties.staleQuotes, status: 'stale', age: freshness, updatedAt: latest.updatedAt }
      }

      return { score: 100, penalty: 0, status: 'fresh', age: freshness, updatedAt: latest.updatedAt }

    } catch (error) {
      console.error('Failed to score quote freshness:', error)
      return { score: 50, penalty: 10, status: 'unknown' }
    }
  }

  // Score DB latency (0-100, penalty to subtract)
  async scoreDbLatency() {
    try {
      const start = Date.now()
      await prisma.$queryRaw`SELECT 1`
      const latency = Date.now() - start

      if (latency > this.thresholds.dbLatencyMax) {
        return { score: 40, penalty: this.penalties.dbLatencyHigh, status: 'slow', latency }
      }

      if (latency > 500) {
        return { score: 70, penalty: 5, status: 'moderate', latency }
      }

      return { score: 100, penalty: 0, status: 'fast', latency }

    } catch (error) {
      console.error('Failed to score DB latency:', error)
      return { score: 0, penalty: 50, status: 'error' }
    }
  }

  // Score queue backlog (0-100, penalty to subtract)
  async scoreQueueBacklog() {
    try {
      // Check pending execution queue size
      // This would need to connect to your queue system
      // For V1, we'll use trade count with 'pending' status
      const pendingTrades = await prisma.execution.count({
        where: { status: { in: PENDING_EXECUTION_STATUSES } }
      })

      if (pendingTrades > this.thresholds.queueBacklogMax) {
        return { 
          score: 50, 
          penalty: this.penalties.queueBacklog, 
          status: 'backlogged', 
          count: pendingTrades 
        }
      }

      if (pendingTrades > 20) {
        return { score: 80, penalty: 5, status: 'moderate', count: pendingTrades }
      }

      return { score: 100, penalty: 0, status: 'clear', count: pendingTrades }

    } catch (error) {
      console.error('Failed to score queue backlog:', error)
      return { score: 50, penalty: 10, status: 'unknown' }
    }
  }

  // Score recent errors (0-100, penalty to subtract)
  async scoreRecentErrors(portfolioId) {
    try {
      const fiveMinutesAgo = new Date(Date.now() - 5 * 60 * 1000)

      const errorEvents = await prisma.botEvent.count({
        where: {
          portfolioId,
          type: { in: ERROR_EVENT_TYPES },
          createdAt: { gte: fiveMinutesAgo }
        }
      })

      if (errorEvents >= this.thresholds.recentErrorMax) {
        return { score: 30, penalty: 15, status: 'high_errors', count: errorEvents }
      }

      if (errorEvents >= 2) {
        return { score: 70, penalty: 5, status: 'some_errors', count: errorEvents }
      }

      return { score: 100, penalty: 0, status: 'clean', count: errorEvents }

    } catch (error) {
      console.error('Failed to score recent errors:', error)
      return { score: 50, penalty: 10, status: 'unknown' }
    }
  }

  // Score clock/market-hours certainty (0-100, penalty to subtract)
  scoreClockCertainty() {
    try {
      const { isWeekend, timeInMinutes } = getEasternClock(new Date())

      // Weekends are uncertain for trading
      if (isWeekend) {
        return { score: 60, penalty: this.penalties.clockUncertainty, status: 'weekend' }
      }

      // Outside market hours (9:30 AM - 4:00 PM ET)
      const marketOpen = 9 * 60 + 30 // 9:30 AM
      const marketClose = 16 * 60 // 4:00 PM

      if (timeInMinutes < marketOpen || timeInMinutes >= marketClose) {
        return { score: 80, penalty: this.penalties.clockUncertainty / 2, status: 'after_hours' }
      }

      return { score: 100, penalty: 0, status: 'market_hours' }

    } catch (error) {
      console.error('Failed to score clock certainty:', error)
      return { score: 50, penalty: 5, status: 'unknown' }
    }
  }

  // Get detailed operational information
  async getOperationalDetails(portfolioId) {
    try {
      const latestQuote = await prisma.liveQuote.findFirst({ orderBy: { updatedAt: 'desc' }, select: { updatedAt: true } })

      const fiveMinutesAgo = new Date(Date.now() - 5 * 60 * 1000)

      const [failedOrders, errorEvents, pendingTrades] = await Promise.all([
        prisma.execution.count({
          where: {
            portfolioId,
            status: 'failed',
            createdAt: { gte: fiveMinutesAgo }
          }
        }),
        prisma.botEvent.count({
          where: {
            portfolioId,
            type: { in: ERROR_EVENT_TYPES },
            createdAt: { gte: fiveMinutesAgo }
          }
        }),
        prisma.execution.count({
          where: { status: { in: PENDING_EXECUTION_STATUSES } }
        })
      ])

      return {
        lastQuoteUpdate: latestQuote?.updatedAt ?? null,
        quoteAge: latestQuote?.updatedAt ? Date.now() - latestQuote.updatedAt.getTime() : null,
        failedOrdersLast5min: failedOrders,
        errorEventsLast5min: errorEvents,
        pendingQueueSize: pendingTrades,
        currentTime: new Date(),
        isMarketHours: this.isMarketHours()
      }

    } catch (error) {
      console.error('Failed to get operational details:', error)
      return null
    }
  }

  // Check if currently in market hours (timezone-aware US Eastern)
  isMarketHours() {
    const { isWeekend, timeInMinutes } = getEasternClock(new Date())
    if (isWeekend) return false
    const marketOpen = 9 * 60 + 30 // 9:30 AM
    const marketClose = 16 * 60 // 4:00 PM
    return timeInMinutes >= marketOpen && timeInMinutes < marketClose
  }

  // Get label for score
  getLabel(score) {
    if (score >= 75) return 'good'
    if (score >= 50) return 'moderate'
    return 'weak'
  }

  // Get recommendation based on score
  getRecommendation(score) {
    if (score >= 75) return 'normal_trading'
    if (score >= 60) return 'safe_mode'
    if (score >= 40) return 'disable_market_orders'
    return 'pause_auto_trading'
  }

  // Clear cache
  clearCache(portfolioId = null) {
    if (portfolioId) {
      this.healthCache.delete(`ops_risk_${portfolioId}`)
    } else {
      this.healthCache.clear()
    }
  }

  // Update thresholds
  updateThresholds(newThresholds) {
    this.thresholds = { ...this.thresholds, ...newThresholds }
  }

  // Update penalties
  updatePenalties(newPenalties) {
    this.penalties = { ...this.penalties, ...newPenalties }
  }
}

export const operationalRiskService = new OperationalRiskService()

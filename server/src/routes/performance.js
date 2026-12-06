import prisma from '../loaders/prisma.js'
import { authenticate } from '../middleware/authenticate.js'
import { valueHistory } from '../services/portfolioValuationService.js'

export default async function performanceRoutes(app, opts) {
  // GET /api/performance/stats
  app.get('/stats', { preHandler: [authenticate] }, async (request, reply) => {
    try {
      return reply.send(await calculatePerformanceStats(request.user.id))
    } catch (error) {
      return reply.code(500).send({ error: error.message })
    }
  })

  // GET /api/performance/today
  app.get('/today', { preHandler: [authenticate] }, async (request, reply) => {
    try {
      const today = new Date()
      today.setHours(0, 0, 0, 0)

      const userId = request.user.id
      const executions = await prisma.execution.findMany({
        where: {
          userId,
          createdAt: { gte: today }
        }
      })

      const totalPnL      = executions.reduce((sum, e) => sum + Number(e.pnl ?? 0), 0)
      const winningTrades = executions.filter(e => Number(e.pnl ?? 0) > 0).length

      return reply.send({
        pnl:          totalPnL,
        trades:       executions.length,
        winningTrades,
        winRate:      executions.length > 0 ? (winningTrades / executions.length) * 100 : 0
      })
    } catch (error) {
      return reply.code(500).send({ error: error.message })
    }
  })

  // GET /api/performance/daily-snapshots — the caller's own daily values only.
  // (The legacy DailySnapshot table is a single global account with no owner, so it is
  // never served to users.)
  app.get('/daily-snapshots', { preHandler: [authenticate] }, async (request, reply) => {
    try {
      const history = await valueHistory(request.user.id, { range: '1M' })
      return reply.send(
        history.points
          .filter((p) => p.value !== null)
          .reverse()
          .map((p) => ({ snapshotDate: p.date, equity: p.value, cash: p.cash, positionsValue: Number((p.value - p.cash).toFixed(2)) }))
      )
    } catch (error) {
      return reply.code(500).send({ error: error.message })
    }
  })
}

async function calculatePerformanceStats(userId) {
  if (!userId) {
    return {
      total_trades:       0,
      win_rate:           0,
      total_pnl:          0,
      most_traded_asset:  '—',
      avg_hold_time:      0,
      winning_trades:     0,
      losing_trades:      0
    }
  }

  const canAggregate =
    typeof prisma.execution?.aggregate === 'function' &&
    typeof prisma.execution?.groupBy === 'function'

  if (canAggregate) {
    const [agg, winningTrades, topTickers, holdExecutions] = await Promise.all([
      prisma.execution.aggregate({
        where: { userId },
        _count: { _all: true },
        _sum: { pnl: true }
      }),
      prisma.execution.count({
        where: { userId, pnl: { gt: 0 } }
      }),
      prisma.execution.groupBy({
        by: ['ticker'],
        where: { userId },
        _count: { ticker: true },
        orderBy: { _count: { ticker: 'desc' } },
        take: 1
      }),
      prisma.execution.findMany({
        where: { userId, filledAt: { not: null }, submittedAt: { not: null } },
        select: { filledAt: true, submittedAt: true }
      })
    ])

    const totalTrades = agg._count?._all ?? 0
    const totalPnL = Number(agg._sum?.pnl ?? 0)
    const mostTradedAsset = topTickers[0]?.ticker ?? '—'
    let holdMinutesSum = 0
    for (const e of holdExecutions) {
      holdMinutesSum += (e.filledAt - e.submittedAt) / 60000
    }
    const avgHoldTime = holdExecutions.length > 0 ? holdMinutesSum / holdExecutions.length : 0

    return {
      total_trades:       totalTrades,
      win_rate:           totalTrades > 0 ? (winningTrades / totalTrades) * 100 : 0,
      total_pnl:          totalPnL,
      most_traded_asset:  mostTradedAsset,
      avg_hold_time:      Math.round(avgHoldTime * 10) / 10,
      winning_trades:     winningTrades,
      losing_trades:      totalTrades - winningTrades
    }
  }

  const executions = await prisma.execution.findMany({
    where:   { userId },
    orderBy: { createdAt: 'desc' },
    select:  { pnl: true, ticker: true, filledAt: true, submittedAt: true }
  })

  const totalTrades = executions.length
  let winningTrades = 0
  let totalPnL = 0
  const tickerCounts = {}
  let holdMinutesSum = 0
  let holdCount = 0

  for (const e of executions) {
    const pnl = Number(e.pnl ?? 0)
    totalPnL += pnl
    if (pnl > 0) winningTrades++
    tickerCounts[e.ticker] = (tickerCounts[e.ticker] ?? 0) + 1
    if (e.filledAt && e.submittedAt) {
      holdMinutesSum += (e.filledAt - e.submittedAt) / 60000
      holdCount++
    }
  }

  let mostTradedAsset = '—'
  let topCount = 0
  for (const [ticker, count] of Object.entries(tickerCounts)) {
    if (count > topCount) {
      topCount = count
      mostTradedAsset = ticker
    }
  }
  const avgHoldTime = holdCount > 0 ? holdMinutesSum / holdCount : 0

  return {
    total_trades:       totalTrades,
    win_rate:           totalTrades > 0 ? (winningTrades / totalTrades) * 100 : 0,
    total_pnl:          totalPnL,
    most_traded_asset:  mostTradedAsset,
    avg_hold_time:      Math.round(avgHoldTime * 10) / 10,
    winning_trades:     winningTrades,
    losing_trades:      totalTrades - winningTrades
  }
}

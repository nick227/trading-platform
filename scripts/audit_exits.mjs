import { readFileSync } from 'node:fs'
import { runBacktest } from '../worker/src/backtest/historicalRunner.js'

const dataset = JSON.parse(readFileSync('tmp/spy_eval.json', 'utf8'))
const templates = JSON.parse(readFileSync('server/prisma/seeds/bot-templates.json', 'utf8'))

const holdoutRange = { start: '2025-11-22', end: '2026-11-20' }

// 1. Check Momentum Exit (tmpl_momentum_sell)
console.log('=== AUDIT: Momentum Exit in Holdout ===')
const momTemplate = templates.find((t) => t.id === 'tmpl_momentum_sell')
const momBot = { id: 'eval_mom', config: { ...momTemplate.config, tickers: ['SPY'] }, rules: momTemplate.rules ?? [] }
const momRes = await runBacktest({
  bot: momBot, symbols: ['SPY'], start: holdoutRange.start, end: holdoutRange.end,
  executionModel: 'next_open', startingCash: 100_000, riskSettings: {}, restrictMode: 'block', data: dataset,
})
console.log('Momentum trades count:', momRes.trades.length)
for (const t of momRes.trades) {
  console.log(`  Trade: session=${t.session}, side=${t.side}, qty=${t.quantity}, price=$${t.price.toFixed(2)}, exit=${t.exit}`)
}
console.log('Momentum open positions:', momRes.openPositions)
console.log('Momentum skips:', momRes.skips)

// Let's inspect the prices during the period when Momentum held shares
// First buy was 2025-12-05 @ $681.59
const spyBars = dataset.bars.SPY.filter(b => b[0] >= '2025-12-05' && b[0] <= holdoutRange.end)
const closes = spyBars.map(b => ({ date: b[0], close: b[4] }))
const minClose = Math.min(...closes.map(c => c.close))
const maxClose = Math.max(...closes.map(c => c.close))
console.log(`SPY price range after first buy: min=$${minClose.toFixed(2)}, max=$${maxClose.toFixed(2)}`)

// Check if stop-loss (8% below cost) was ever triggered:
// Average cost of first buy = $681.59. 8% stop level = 681.59 * 0.92 = $627.06
console.log(`8% Stop-loss level from first buy: $${(681.59 * 0.92).toFixed(2)}`)
const breachedStop = closes.filter(c => c.close <= 681.59 * 0.92)
console.log(`Sessions where 8% stop was breached: ${breachedStop.length}`)

// Check 10-session price fall (5% fall over 10 sessions)
let tenSessionFallCount = 0
for (let i = 10; i < closes.length; i++) {
  const p0 = closes[i - 10].close
  const p1 = closes[i].close
  const change = (p1 - p0) / p0
  if (change <= -0.05) {
    tenSessionFallCount++
  }
}
console.log(`Sessions with >= 5% fall over 10 sessions while holding: ${tenSessionFallCount}`)


// 2. Check Loss Guard (tmpl_loss_guard)
console.log('\n=== AUDIT: Loss Guard in Holdout ===')
const lgTemplate = templates.find((t) => t.id === 'tmpl_loss_guard')
const lgBot = { id: 'eval_lg', config: { ...lgTemplate.config, tickers: ['SPY'] }, rules: lgTemplate.rules ?? [] }
const lgRes = await runBacktest({
  bot: lgBot, symbols: ['SPY'], start: holdoutRange.start, end: holdoutRange.end,
  executionModel: 'next_open', startingCash: 100_000, riskSettings: {}, restrictMode: 'block', data: dataset,
})
console.log('Loss Guard trades count:', lgRes.trades.length)
for (const t of lgRes.trades) {
  console.log(`  Trade: session=${t.session}, side=${t.side}, qty=${t.quantity}, price=$${t.price.toFixed(2)}, exit=${t.exit}`)
}
console.log('Loss Guard open positions:', lgRes.openPositions)
const lgAvgCost = lgRes.openPositions.SPY.avgPrice
console.log(`Loss Guard avg price at end: $${lgAvgCost.toFixed(2)}`)
console.log(`10% Stop-loss level: $${(lgAvgCost * 0.90).toFixed(2)}`)
const lgBreachedStop = closes.filter(c => c.close <= lgAvgCost * 0.90)
console.log(`Sessions where Loss Guard 10% stop was breached: ${lgBreachedStop.length}`)

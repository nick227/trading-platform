import { readFileSync } from 'node:fs'
import { runBacktest } from '../worker/src/backtest/historicalRunner.js'

const dataset = JSON.parse(readFileSync('tmp/spy_eval.json', 'utf8'))
const templates = JSON.parse(readFileSync('server/prisma/seeds/bot-templates.json', 'utf8'))

const holdoutRange = { start: '2025-11-22', end: '2026-11-20' }
const sessions = dataset.calendar.filter((d) => d >= holdoutRange.start && d <= holdoutRange.end)
console.log(`Holdout sessions count: ${sessions.length} sessions (First: ${sessions[0]}, Last: ${sessions[sessions.length - 1]})`)

for (const id of ['tmpl_spy_trend_filter', 'tmpl_momentum_sell', 'tmpl_dca_accumulator', 'tmpl_loss_guard']) {
  const template = templates.find((t) => t.id === id)
  const bot = { id: `eval_${id}`, config: { ...template.config, tickers: ['SPY'] }, rules: template.rules ?? [] }
  const res = await runBacktest({
    bot, symbols: ['SPY'], start: holdoutRange.start, end: holdoutRange.end,
    executionModel: 'next_open', startingCash: 100_000, riskSettings: {}, restrictMode: 'block', data: dataset,
  })
  
  const fills = res.trades
  console.log(`\n==================================================`)
  console.log(`Strategy: ${template.name} (${id})`)
  console.log(`  timeInMarketPct: ${res.metrics.timeInMarketPct}%`)
  console.log(`  Fills count: ${fills.length}`)
  for (let i = 0; i < Math.min(fills.length, 3); i++) {
    const f = fills[i]
    console.log(`    Fill #${i+1}: session=${f.session}, side=${f.side}, qty=${f.quantity}, price=$${f.price}, exit=${f.exit}`)
  }
  const exits = fills.filter(f => f.exit)
  console.log(`  Exits count: ${exits.length}`)
  for (const ex of exits) {
    console.log(`    Exit fill: session=${ex.session}, side=${ex.side}, qty=${ex.quantity}, price=$${ex.price}, exitRule=${ex.exit}`)
  }
}

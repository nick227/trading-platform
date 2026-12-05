import { readFileSync } from 'node:fs'
import { runBacktest } from '../worker/src/backtest/historicalRunner.js'

const dataset = JSON.parse(readFileSync('tmp/spy_eval.json', 'utf8'))
const templates = JSON.parse(readFileSync('server/prisma/seeds/bot-templates.json', 'utf8'))

const template = templates.find((t) => t.id === 'tmpl_dca_accumulator')
const bot = { id: `eval_test`, config: { ...template.config, tickers: ['SPY'] }, rules: template.rules ?? [] }
const res = await runBacktest({
  bot, symbols: ['SPY'], start: '2025-11-22', end: '2026-11-20',
  executionModel: 'next_open', startingCash: 100_000, riskSettings: {}, restrictMode: 'block', data: dataset,
})

console.log('Events in first month:')
console.log(res.events.slice(0, 15))
console.log('Skips:', res.skips)
console.log('Sessions total:', res.range.sessions)
console.log('Exposure days count:', res.curve.filter(p => p.equity !== 10000).length) // let's see how exposureDays was counted

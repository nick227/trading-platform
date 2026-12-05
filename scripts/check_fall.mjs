import { readFileSync } from 'node:fs'
import { runBacktest } from '../worker/src/backtest/historicalRunner.js'

const dataset = JSON.parse(readFileSync('tmp/spy_eval.json', 'utf8'))
const templates = JSON.parse(readFileSync('server/prisma/seeds/bot-templates.json', 'utf8'))
const holdoutRange = { start: '2025-11-22', end: '2026-11-20' }

const spyBars = dataset.bars.SPY.filter(b => b[0] >= '2025-12-05' && b[0] <= holdoutRange.end)
const closes = spyBars.map(b => ({ date: b[0], close: b[4] }))

for (let i = 10; i < closes.length; i++) {
  const p0 = closes[i - 10].close
  const p1 = closes[i].close
  const pct = ((p1 - p0) / p0) * 100
  if (pct <= -5) {
    console.log(`Date: ${closes[i].date}, p0(${closes[i-10].date})=${p0.toFixed(2)}, p1=${p1.toFixed(2)}, change=${pct.toFixed(2)}%`)
  }
}

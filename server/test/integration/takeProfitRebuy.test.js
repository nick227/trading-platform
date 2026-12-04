import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { runBacktest } from '../../../worker/src/backtest/historicalRunner.js'
import { PLATFORM_FLEET_TEMPLATE_IDS } from '../../src/services/platformFleetService.js'
import { isUnpublishedTemplate } from '../../src/services/unpublishedTemplates.js'

const seed = JSON.parse(readFileSync(new URL('../../prisma/seeds/bot-templates.json', import.meta.url), 'utf8'))
const template = seed.find((t) => t.id === 'tmpl_take_profit_rebuy')

function calendar(n) {
  const days = []
  for (let t = Date.UTC(2025, 0, 6); days.length < n; t += 86_400_000) {
    const d = new Date(t)
    if (d.getUTCDay() % 6) days.push(d.toISOString().slice(0, 10))
  }
  return days
}

function run(closes) {
  const cal = calendar(closes.length)
  const bars = cal.map((d, i) => [d, closes[i], closes[i], closes[i], closes[i], 2e6])
  const bot = {
    id: 'bot_canary',
    botType: 'rule_based',
    templateId: template.id,
    config: template.config,
    rules: template.rules,
  }
  return runBacktest({
    bot,
    symbols: ['SPY'],
    start: cal[0],
    end: cal[cal.length - 1],
    executionModel: 'next_open',
    // A full-capital order has to stay inside the 2% per-trade risk cap.
    startingCash: 600_000,
    data: { bars: { SPY: bars }, calendar: cal, regimes: {}, unusable: [] },
  })
}

describe('take profit and rebuy canary', () => {
  it('is provisioned in the platform paper fleet while staying out of the workshop catalog', () => {
    expect(template.name).toBe('Take profit and rebuy')
    expect(template.config.maxOrderNotional).toBe(10800)
    expect(PLATFORM_FLEET_TEMPLATE_IDS).toContain(template.id)
    expect(isUnpublishedTemplate(template.id)).toBe(true)
  })

  it('buys, sells at the profit target, and buys again only after the drop from that sale', async () => {
    const roundTrip = await run([100, 100, 108, 108, 106, 104, 104])
    expect(roundTrip.trades.map((t) => [t.side, t.exit])).toEqual([
      ['buy', null],
      ['sell', 'take_profit'],
      ['buy', null],
    ])
    expect(roundTrip.trades[1].quantity).toBe(roundTrip.trades[0].quantity)

    const tooSmallADip = await run([100, 100, 108, 108, 106, 106, 106])
    expect(tooSmallADip.trades.map((t) => t.side)).toEqual(['buy', 'sell'])
  })
})
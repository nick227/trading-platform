// #17: the trade card after a partial sale, the Half / All shortcuts, split buy fills, and Open Heat on shares still held.
import { describe, it, expect, vi } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import { openHeat } from '../phase.js'

const input = { symbol: 'NVDA', kind: 'trade', entry: 100, stop: 99, goal: 102, riskCents: 10000, live: { state: 'LIVE', price: 101 } }
const day = { session: '2026-12-21', today: '2026-12-21', now: '2026-12-21T15:00:00Z', risk: {} }
const f = (side, price, qty, hhmm) => ({ side, price, qty, filledAt: `2026-12-21T${hhmm}:00Z` })

describe('trade card with scale-outs', () => {
})

describe('Open Heat', () => {
  it('counts only the shares still held', () => {
    const e = (fills) => ({ state: 'in_trade', current: { stopPrice: 99 }, fills })
    expect(openHeat({ events: [e([f('buy', 100, 88, '14:40')])] }).cents).toBe(8800)
    expect(openHeat({ events: [e([f('buy', 100, 88, '14:40'), f('sell', 101, 44, '14:50')])] }).cents).toBe(4400)
  })
})

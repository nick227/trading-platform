import { describe, it, expect, vi } from 'vitest'
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react'

const BASE_EVENT = {
  id: 'e1',
  kind: 'trade',
  state: 'watching',
  fills: [],
  current: { id: 'v1', version: 1, sizedQty: 35 },
}
const BASE_INPUT = {
  symbol: 'NVDA',
  kind: 'trade',
  entry: 141.72,
  stop: 139.0,
  goal: 146.0,
  riskCents: 10_000,
  live: { state: 'LIVE', price: 141.7 },
}
const BASE_DAY = {
  session: '2026-12-22',
  today: '2026-12-22',
  now: '2026-12-22T15:00:00Z',
  risk: {},
}

describe('TradeSection Alpaca Paper execution UI', () => {
})

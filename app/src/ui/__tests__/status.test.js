import { describe, expect, it } from 'vitest'
import { OPEN_ORDER_STATUSES, ORDER_STATUS_LABEL, botStatusLabel, orderStatusLabel, orderStatusTone } from '../status'

// The server's Execution.status values (server/prisma/schema.prisma).
const OPEN = ['queued', 'processing', 'submitted', 'partially_filled', 'needs_reconciliation']
const ENDED = ['filled', 'cancelled', 'failed', 'refused']

describe('status vocabulary', () => {
  it('labels every server order status and nothing else', () => {
    expect(Object.keys(ORDER_STATUS_LABEL).sort()).toEqual([...OPEN, ...ENDED].sort())
    expect([...OPEN_ORDER_STATUSES].sort()).toEqual([...OPEN].sort())
  })

  it('tones an order by whether it filled, ended, or is still open', () => {
    expect(orderStatusTone('filled')).toBe('pos')
    for (const s of ['cancelled', 'failed', 'refused']) expect(orderStatusTone(s)).toBe('neg')
    for (const s of OPEN) expect(orderStatusTone(s)).toBe('warn')
  })

  it('falls back to the raw status for anything unknown', () => {
    expect(orderStatusLabel('needs_reconciliation')).toBe('Being checked')
    expect(orderStatusLabel('mystery')).toBe('mystery')
    expect(botStatusLabel('paused')).toBe('Paused')
    expect(botStatusLabel('mystery')).toBe('mystery')
  })
})

/**
 * Exchange calendar parity (P7). Trading Platform derives the NYSE calendar by rule
 * (server/src/execution/simulation/calendar.js); Alpha Engine ships it as a contract file
 * (app/market_data/contracts/xnys_2020_2028_v1.json). Both must describe the same sessions.
 *
 * Each repository pins the same digest of the canonical session list, one `date,openUtc,closeUtc`
 * line per session, so each CI enforces its half without the other checkout. With an Alpha Engine
 * checkout beside this one (or ALPHA_ENGINE_CHECKOUT), the two lists are also compared directly.
 */
import { createHash } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import {
  SIMULATION_CALENDAR_VERSION, isSimulationTradingDay, simulationSession
} from '../../src/execution/simulation/calendar.js'

// Same constant as alpha-engine tests/test_exchange_calendar_contract.py.
const XNYS_2020_2028_V1_SHA256 = '943b44e9069d14c74942456840e58fd03ee6036b8bb55b7540e08497d9f63d05'
const iso = v => (v instanceof Date ? v.toISOString() : String(v))

function tradingPlatformSessions() {
  const out = []
  for (let t = Date.UTC(2020, 0, 1); t <= Date.UTC(2028, 11, 31); t += 86_400_000) {
    const day = new Date(t).toISOString().slice(0, 10)
    if (!isSimulationTradingDay(day)) continue
    const s = simulationSession(day)
    out.push(`${day},${iso(s.open ?? s.opensAt ?? s.openAt)},${iso(s.close ?? s.closesAt ?? s.closeAt)}`)
  }
  return out
}

describe('exchange calendar parity with Alpha Engine (xnys_2020_2028_v1)', () => {
  const lines = tradingPlatformSessions()

  it('derives the pinned session list, including early closes', () => {
    expect(SIMULATION_CALENDAR_VERSION).toBe('xnys_2020_2028_v1')
    expect(lines).toHaveLength(2261)
    expect(lines).toContain('2026-11-27,2026-11-27T14:30:00.000Z,2026-11-27T18:00:00.000Z')
    expect(createHash('sha256').update(lines.join('\n')).digest('hex')).toBe(XNYS_2020_2028_V1_SHA256)
  })

  it('matches the Alpha Engine contract file when a checkout is available', (ctx) => {
    const here = dirname(fileURLToPath(import.meta.url))
    const file = [process.env.ALPHA_ENGINE_CHECKOUT, resolve(here, '../../../../alpha-engine')]
      .filter(Boolean).map(d => resolve(d, 'app/market_data/contracts/xnys_2020_2028_v1.json')).find(existsSync)
    if (!file) return ctx.skip()
    const ae = JSON.parse(readFileSync(file, 'utf8'))
    expect(ae.version).toBe(SIMULATION_CALENDAR_VERSION)
    const aeLines = ae.sessions.map(r => r.join(','))
    expect(lines.filter(l => !aeLines.includes(l))).toEqual([])
    expect(aeLines.filter(l => !lines.includes(l))).toEqual([])
  })
})

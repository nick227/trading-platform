/**
 * Deterministic Alpha Engine stand-in for AI pipeline tests, backed by daily bars recorded from
 * Alpha Engine (test/fixtures/alpha-engine/daily-bars-2026.json). Mirrors the endpoint contracts
 * the pipeline uses: daily-bars (inclusive range), session-close (latest bar on/before a session),
 * and regime (null = insufficient history, which the pipeline already handles).
 */
import { readFileSync } from 'node:fs'
import { engineClient } from '../../src/clients/engine.js'

const { bars: BARS } = JSON.parse(readFileSync(new URL('../fixtures/alpha-engine/daily-bars-2026.json', import.meta.url), 'utf8'))

const avg = (xs) => xs.reduce((a, b) => a + b, 0) / xs.length

export const fixtureEngine = {
  async getDailyBars(ticker, start, end) {
    const rows = BARS[String(ticker).toUpperCase()] ?? []
    return { ticker: String(ticker).toUpperCase(), bars: rows.filter((b) => (!start || b[0] >= start) && (!end || b[0] <= end)) }
  },
  async getSessionClose(ticker, session = null) {
    const t = String(ticker).toUpperCase()
    const rows = (BARS[t] ?? []).filter((b) => !session || b[0] <= session)
    if (!rows.length) return null
    const i = rows.length - 1
    const [date, open, , , close, volume] = rows[i]
    return {
      ticker: t, session: date, open, close, volume,
      avgVolume20: avg(rows.slice(Math.max(0, i - 19), i + 1).map((b) => b[5])),
      timeframe: '1d', source: 'alpha-engine price_bars'
    }
  },
  async getRegime() { return null }
}

/** Routes the shared engineClient's market-data reads to the fixture; returns a restore fn. */
export function useFixtureEngine() {
  const original = {}
  for (const k of Object.keys(fixtureEngine)) {
    original[k] = engineClient[k]
    engineClient[k] = fixtureEngine[k]
  }
  return () => Object.assign(engineClient, original)
}

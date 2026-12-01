/**
 * The eight starter personalities. Each one points at an existing platform bot.
 * The name and settings are the public identity. They do not create another bot.
 */
import { simulationStance } from './simulationStance.js'

const ROSTER = Object.freeze([
  { key: 'trend-hold', handle: 'evelyn', name: 'Evelyn', personality: 'Methodical, composed, disciplined', methodology: 'Evidence-first', universe: 'SPY', aggressiveness: 5, riskTolerance: 3 },
  { key: 'buy-with-a-stop', handle: 'marcus', name: 'Marcus', personality: 'Critical, patient, independent-minded', methodology: 'Contradiction-seeking', universe: 'SPY', aggressiveness: 5, riskTolerance: 3 },
  { key: 'momentum-ai', handle: 'julian', name: 'Julian', personality: 'Curious, adaptable, inventive', methodology: 'Hypothesis-seeking', universe: 'SPY', aggressiveness: 5, riskTolerance: 3 },
  { key: 'price-trigger', handle: 'claire', name: 'Claire', personality: 'Analytical, precise', methodology: 'Evidence-first', universe: 'SPY', aggressiveness: 5, riskTolerance: 3 },
  { key: 'rise-and-exit', handle: 'adrian', name: 'Adrian', personality: 'Independent, adaptable', methodology: 'Hypothesis-seeking', universe: 'SPY', aggressiveness: 5, riskTolerance: 3 },
  { key: 'stock-trader-ai', handle: 'maya', name: 'Maya', personality: 'Technology-focused, precise', methodology: 'Evidence-first', universe: 'QQQ', aggressiveness: 5, riskTolerance: 5 },
  { key: 'alpha-research-follower', handle: 'victor', name: 'Victor', personality: 'Macroeconomic, patient', methodology: 'Contradiction-seeking', universe: 'Broad-market and sector ETFs', aggressiveness: 3, riskTolerance: 3 },
  { key: 'scheduled-buy', handle: 'eleanor', name: 'Eleanor', personality: 'Fundamental, business-oriented', methodology: 'Evidence-first', universe: 'Large-cap equities', aggressiveness: 3, riskTolerance: 3 }
])

const byHandle = new Map(ROSTER.flatMap(row => [[row.handle, row], [row.key, row]]))

/** Old public handles. The profile row is unchanged; only the handle string moves. */
export const LEGACY_PROFILE_HANDLES = Object.freeze(Object.fromEntries(ROSTER.map(row => [row.key, row.handle])))

export function canonicalProfileHandle(raw) {
  const cleaned = String(raw ?? '').trim().replace(/^@/, '').toLowerCase()
  return LEGACY_PROFILE_HANDLES[cleaned] || cleaned
}

export function listPersonalityRoster() {
  return ROSTER.map(row => {
    const stance = simulationStance(row.aggressiveness, row.riskTolerance)
    return {
      key: row.key,
      handle: row.handle,
      name: row.name,
      personality: row.personality,
      methodology: row.methodology,
      universe: row.universe,
      aggressiveness: stance.aggressiveness,
      riskTolerance: stance.riskTolerance
    }
  })
}

export function personalityStarter(handle) {
  const row = byHandle.get(canonicalProfileHandle(handle))
  if (!row) return null
  const stance = simulationStance(row.aggressiveness, row.riskTolerance)
  return {
    name: row.name,
    personality: row.personality,
    methodology: row.methodology,
    universe: row.universe,
    aggressiveness: stance.aggressiveness,
    riskTolerance: stance.riskTolerance,
    aggressivenessLabel: stance.aggressivenessLabel,
    riskLabel: stance.riskLabel,
    maxRiskPerTrade: stance.maxRiskPerTrade,
    minConfidence: stance.minConfidence,
    accountRiskCap: stance.accountRiskCap,
    paperOnly: true,
    replicatesTrades: false
  }
}

export const SPY_STARTER_HANDLES = Object.freeze(
  ROSTER.filter(row => row.universe === 'SPY').map(row => row.handle)
)

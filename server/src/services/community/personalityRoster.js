/**
 * The eight starter personalities. Each one points at an existing platform bot.
 * The name and settings are the public identity. They do not create another bot.
 */
import { simulationStance } from './simulationStance.js'

const ROSTER = Object.freeze([
  { handle: 'trend-hold', name: 'Evelyn', personality: 'Methodical, composed, disciplined', methodology: 'Evidence-first', universe: 'SPY', aggressiveness: 5, riskTolerance: 3 },
  { handle: 'buy-with-a-stop', name: 'Marcus', personality: 'Critical, patient, independent-minded', methodology: 'Contradiction-seeking', universe: 'SPY', aggressiveness: 5, riskTolerance: 3 },
  { handle: 'momentum-ai', name: 'Julian', personality: 'Curious, adaptable, inventive', methodology: 'Hypothesis-seeking', universe: 'SPY', aggressiveness: 5, riskTolerance: 3 },
  { handle: 'price-trigger', name: 'Claire', personality: 'Analytical, precise', methodology: 'Evidence-first', universe: 'SPY', aggressiveness: 5, riskTolerance: 3 },
  { handle: 'rise-and-exit', name: 'Adrian', personality: 'Independent, adaptable', methodology: 'Hypothesis-seeking', universe: 'SPY', aggressiveness: 5, riskTolerance: 3 },
  { handle: 'stock-trader-ai', name: 'Maya', personality: 'Technology-focused, precise', methodology: 'Evidence-first', universe: 'QQQ', aggressiveness: 5, riskTolerance: 5 },
  { handle: 'alpha-research-follower', name: 'Victor', personality: 'Macroeconomic, patient', methodology: 'Contradiction-seeking', universe: 'Broad-market and sector ETFs', aggressiveness: 3, riskTolerance: 3 },
  { handle: 'scheduled-buy', name: 'Eleanor', personality: 'Fundamental, business-oriented', methodology: 'Evidence-first', universe: 'Large-cap equities', aggressiveness: 3, riskTolerance: 3 }
])

const byHandle = new Map(ROSTER.map(row => [row.handle, row]))

export function listPersonalityRoster() {
  return ROSTER.map(row => {
    const stance = simulationStance(row.aggressiveness, row.riskTolerance)
    return {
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
  const row = byHandle.get(String(handle || '').trim())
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
